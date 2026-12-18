import {storedChannel} from '../public/channels.js'

const encoder=new TextEncoder()
const bytesToHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const seconds=()=>Math.floor(Date.now()/1000)
const random=()=>bytesToHex(crypto.getRandomValues(new Uint8Array(24)))
async function hash(text){
 return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))))
}
const query=(db,sql,...args)=>db.prepare(sql).bind(...args)
const sealCookie=(name,value,age)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`
const cookieValue=(req,name)=>req.headers.get('Cookie')?.split(/;\s*/).find(c=>c.startsWith(name+'='))?.slice(name.length+1)
const adminCookie='__Host-pingo-admin'
const visitorCookie='__Host-pingo-visitor'
const day=86400
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}
const reply=(data,status=200,cookie)=>Response.json(data,{status,headers:cookie?{...headers,'Set-Cookie':cookie}:headers})
const fail=(status)=>reply({error:true},status)
const cents=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.round(value*100):null

// Record cash only after the Asaas settlement event or a confirmed lookup.
function refundTotal(payment){
 if(Array.isArray(payment.refunds)){
  const done=payment.refunds.filter(refund=>refund?.status==='DONE')
  const values=done.map(refund=>cents(refund.value))
  if(done.length && values.every(value=>value!==null))return values.reduce((total,value)=>total+value,0)
 }
 return cents(payment.refundedValue)
}

export function financeChange(db,mode,payment,event){
 const orderId=payment?.pixQrCodeId||payment?.checkoutSession
 const paymentId=payment?.id
 const valid=id=>typeof id==='string'&&/^[\w-]{5,100}$/.test(id)
 if(!valid(paymentId))return
 if(event==='PAYMENT_RECEIVED'&&payment.status==='RECEIVED'){
  const net=cents(payment.netValue),gross=cents(payment.value)
  if(gross===null||net===null||net>gross)return
  return query(db,`UPDATE dashboard_sales SET payment=COALESCE(payment,?),net=COALESCE(net,?)
   WHERE mode=? AND gross=? AND (payment=? OR (checkout=? AND (payment IS NULL OR payment=?)))`,
   paymentId,net,mode,gross,paymentId,valid(orderId)?orderId:'',paymentId)
 }
 if(event==='PAYMENT_PARTIALLY_REFUNDED'){
  const amount=refundTotal(payment)
  if(amount===null||amount<=0){
   return query(db,'UPDATE dashboard_sales SET withheld=1 WHERE mode=? AND (payment=? OR checkout=?)',
    mode,paymentId,valid(orderId)?orderId:'')
  }
  return query(db,`UPDATE dashboard_sales SET refund=CASE WHEN ?>gross THEN refund ELSE MAX(refund,?) END,
   withheld=CASE WHEN ?>gross THEN 1 ELSE withheld END WHERE mode=? AND (payment=? OR checkout=?)`,
   amount,amount,amount,mode,paymentId,valid(orderId)?orderId:'')
 }
 if(['PAYMENT_REFUNDED','PAYMENT_DELETED','PAYMENT_REFUND_IN_PROGRESS','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_CHARGEBACK_DISPUTE'].includes(event)){
  return query(db,'UPDATE dashboard_sales SET withheld=1 WHERE mode=? AND (payment=? OR checkout=?)',
   mode,paymentId,valid(orderId)?orderId:'')
 }
}

async function signature(secret,value){
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(value))))
}
function equal(a,b){
 if(a.length!==b.length)return false
 let result=0
 for(let i=0;i<a.length;i++)result|=a.charCodeAt(i)^b.charCodeAt(i)
 return result===0
}
async function session(req,secret){
 const value=cookieValue(req,adminCookie)||''
 const m=/^(\d{10})\.([a-f0-9]{48})\.([a-f0-9]{64})$/.exec(value)
 if(!m||Number(m[1])<=seconds())return false
 return equal(await signature(secret,m[1]+'.'+m[2]),m[3])
}
async function limited(db,secret,req,kind,max){
 const window=Math.floor(seconds()/600)
 const key=await hash(secret+'|dashboard|'+kind+'|'+window+'|'+(req.headers.get('CF-Connecting-IP')||'local'))
 const r=await query(db,`INSERT INTO quotas(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n`,key,(window+1)*600).first()
 return r.n>max
}
async function collectMissing(env,send,mode,channel){
 const {results}=await query(env.DB,`SELECT checkout,payment,gross FROM dashboard_sales WHERE mode=? AND net IS NULL AND withheld=0
  ${channel?'AND checkout IN (SELECT checkout FROM dashboard_order_channels WHERE channel=?)':''}
  ORDER BY paid_at DESC LIMIT 12`,mode,...(channel?[channel]:[])).all()
 const api=mode==='production'?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3'
 const credential={'User-Agent':'PingoStudio/1.0',access_token:env.ASAAS_KEY}
 async function get(path){
  const r=await send(api+path,{headers:credential,redirect:'manual',signal:AbortSignal.timeout(6500)})
  return r.ok?r.json():null
 }
 // The fallback identifies legacy checkout orders whose payment was not stored before a download.
 await Promise.allSettled(results.map(async row=>{
  const id=encodeURIComponent(row.checkout)
  let p=null
  if(row.payment){
   p=await get('/payments/'+encodeURIComponent(row.payment))
   if(p?.id!==row.payment)return
  }else{
   const data=await get('/payments?checkoutSession='+id)
   if(data?.data?.length!==1||data.hasMore)return
   p=data.data[0]
   if(p.checkoutSession!==row.checkout)return
  }
  if(!p)return
  if(p.deleted||p.chargeback||p.status==='REFUNDED'||p.status==='REFUND_REQUESTED'||p.status==='REFUND_IN_PROGRESS'){
   await query(env.DB,'UPDATE dashboard_sales SET withheld=1 WHERE checkout=? AND mode=?',row.checkout,mode).run()
   return
  }
  if(refundTotal(p)>0){
   await query(env.DB,'UPDATE dashboard_sales SET withheld=1 WHERE checkout=? AND mode=?',row.checkout,mode).run()
   return
  }
  const net=cents(p.netValue)
  if(p.status==='RECEIVED'&&p.value===row.gross/100&&net!==null&&net<=row.gross){
   await query(env.DB,'UPDATE dashboard_sales SET net=COALESCE(net,?),payment=COALESCE(payment,?) WHERE checkout=? AND mode=?',
    net,p.id,row.checkout,mode).run()
  }
 }))
}

export async function analytics(req,env,send=fetch){
 const url=new URL(req.url),db=env.DB,secret=env.DASHBOARD_PASSWORD
 if(!db||url.origin!==env.SITE_ORIGIN||url.protocol!=='https:')return fail(503)
 if(req.method!=='POST')return fail(405)
 if(req.headers.get('Origin')!==url.origin||req.headers.get('X-Pingo')!=='1')return fail(403)
 const route=url.pathname.slice(5)
 const now=seconds()
 const requestedChannel=url.searchParams.get('canal')
 const channel=storedChannel(requestedChannel)
 if(route==='visit'){
  if(env.ASAAS_MODE!=='production')return new Response(null,{status:204,headers})
  const old=cookieValue(req,visitorCookie)
  const id=/^[a-f0-9]{48}$/.test(old||'')?old:random()
  const visitor=await hash(id)
  const visit=query(db,`INSERT INTO dashboard_visitors(visitor,last_seen) VALUES(?,?)
   ON CONFLICT(visitor) DO UPDATE SET last_seen=excluded.last_seen
   WHERE dashboard_visitors.last_seen<=excluded.last_seen-3600`,visitor,now)
  if(channel){
   await db.batch([visit,query(db,`INSERT INTO dashboard_channel_visitors(channel,visitor,last_seen) VALUES(?,?,?)
    ON CONFLICT(channel,visitor) DO UPDATE SET last_seen=excluded.last_seen
    WHERE dashboard_channel_visitors.last_seen<=excluded.last_seen-3600`,channel,visitor,now)])
  }else await visit.run()
  const extra=old===id?{}:{'Set-Cookie':sealCookie(visitorCookie,id,365*day)}
  return new Response(null,{status:204,headers:{...headers,...extra}})
 }
 if(!secret||secret.length<24)return fail(503)
 if(route==='admin/login'){
  if(await limited(db,secret,req,'login',8))return fail(429)
  if(!req.body)return fail(400)
  const reader=req.body.getReader()
  let size=0,input=''
  const decoder=new TextDecoder()
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.length
   if(size>512){await reader.cancel();return fail(400)}
   input+=decoder.decode(value,{stream:true})
  }
  let candidate
  try{candidate=JSON.parse(input+decoder.decode()).password}catch{return fail(400)}
  if(typeof candidate!=='string'||!equal(await hash(candidate),await hash(secret)))return fail(401)
  const ttl=8*3600
  const value=(now+ttl)+'.'+random()
  return reply({ok:true},200,sealCookie(adminCookie,value+'.'+await signature(secret,value),ttl))
 }
 if(route==='admin/logout')return reply({ok:true},200,sealCookie(adminCookie,'',0))
 if(!await session(req,secret))return fail(401)
 if(route!=='admin/stats')return fail(404)
 if(requestedChannel!==null&&!channel)return fail(400)
 const mode='production'
 if(url.searchParams.get('sync')==='1'){
  if(env.ASAAS_MODE!=='production'||!env.ASAAS_KEY)return fail(503)
  if(await limited(db,secret,req,'sync',6))return fail(429)
  await collectMissing(env,send,mode,channel)
 }
 const period=url.searchParams.get('days')
 const days=period==='7'?7:period==='30'?30:0
 const start=days?Math.floor((now-10800)/day)*day+10800-(days-1)*day:0
 const chartStart=Math.floor((now-10800)/day)*day+10800-6*day
 const salesScope=channel?'AND checkout IN (SELECT checkout FROM dashboard_order_channels WHERE channel=?)':''
 const scopeArgs=channel?[channel]:[]
 const visitStats=channel?
  query(db,'SELECT COUNT(*) AS visitors FROM dashboard_channel_visitors WHERE channel=? AND last_seen>=?',channel,start):
  query(db,'SELECT COUNT(*) AS visitors FROM dashboard_visitors WHERE last_seen>=?',start)
 const [sales,visits,chart]=await db.batch([
  query(db,`SELECT COUNT(*) AS buyers,SUM(downloads>0) AS downloaders,SUM(downloads) AS downloads,
   SUM(gross) AS gross, SUM(CASE WHEN withheld=0 AND net IS NOT NULL THEN MAX(net-refund,0) ELSE 0 END) AS cash,
   SUM(withheld=0 AND net IS NULL) AS awaiting,SUM(withheld=1 OR refund>0) AS adjusted
   FROM dashboard_sales WHERE mode=? AND paid_at>=? ${salesScope}`,mode,start,...scopeArgs),
  visitStats,
  query(db,`SELECT date(paid_at,'unixepoch','-3 hours') AS day,COUNT(*) AS count
   FROM dashboard_sales WHERE mode=? AND paid_at>=? ${salesScope} GROUP BY day ORDER BY day`,mode,chartStart,...scopeArgs)
 ])
 return reply({sales:sales.results[0],visitors:visits.results[0].visitors,chart:chart.results,generatedAt:now})
}
