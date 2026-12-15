const price = 14.99
const day = 86400
const cookie = '__Host-pingo'
const enc = new TextEncoder()
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const hash = async str => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(str))))
const safe = {
 'Cache-Control':'private, no-store',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox",
 'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
 'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'
}
function reply(data,status=200,headers={}) {
 return Response.json(data,{status,headers:{...safe,...headers}})
}
const error = status => reply({error:true},status)
const isId = id => typeof id==='string' && /^[\w-]{5,100}$/.test(id)
const validPrice = n => typeof n==='number' && n===price
const lookup = (db,sql,...args) => db.prepare(sql).bind(...args)
async function equal(a,b) {
 const [x,y]=await Promise.all([hash(a),hash(b)])
 let diff=0
 for(let i=0;i<64;i++) diff|=x.charCodeAt(i)^y.charCodeAt(i)
 return diff===0
}
async function parse(req,max){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||'')||!req.body) return null
 const reader=req.body.getReader(), bytes=new Uint8Array(max)
 let n=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  if(n+value.length>max){await reader.cancel();return null}
  bytes.set(value,n); n+=value.length
 }
 try{return JSON.parse(new TextDecoder().decode(bytes.subarray(0,n)))}catch{return null}
}
async function hook(req,env,now) {
 if(!await equal(req.headers.get('asaas-access-token')||'',env.WEBHOOK_TOKEN))return error(401)
 const data=await parse(req,65536)
 if(!data||typeof data.id!=='string'||!data.id||data.id.length>255)return error(400)
 const db=env.DB, name=data.event, co=data.checkout, pay=data.payment
 let change
 if(['CHECKOUT_PAID','CHECKOUT_CANCELED','CHECKOUT_EXPIRED'].includes(name)){
  if(!isId(co?.id))return error(400)
  if(name==='CHECKOUT_PAID'){
   if(co.items?.length!==1||co.items[0]?.quantity!==1||!validPrice(co.items[0].value))return error(422)
   change=lookup(db,"UPDATE orders SET state='paid' WHERE checkout=? AND mode=? AND state IN ('pending','closed')",co.id,env.ASAAS_MODE)
  }else{
   change=lookup(db,"UPDATE orders SET state='closed' WHERE checkout=? AND mode=? AND state='pending'",co.id,env.ASAAS_MODE)
  }
 }else if(['PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_DELETED','PAYMENT_REFUND_IN_PROGRESS'].includes(name)){
  if(!isId(pay?.id))return error(400)
  change=lookup(db,"UPDATE orders SET state='revoked' WHERE mode=? AND (payment=? OR checkout=?)",env.ASAAS_MODE,pay.id,isId(pay.checkoutSession)?pay.checkoutSession:'')
 }else return reply({ok:true})
 // Atomic batch. A duplicate must not reapply its state transition.
 const event=env.ASAAS_MODE+'-'+data.id
 const insert=lookup(db,'INSERT INTO events(id,received) VALUES(?,?)',event,now)
 try{await db.batch([insert,change])}
 catch(e){
  if(!await lookup(db,'SELECT id FROM events WHERE id=?',event).first())throw e
 }
 return reply({ok:true})
}
async function quota(req,env,kind,now,max){
 const bin=Math.floor(now/600)
 const key=await hash(env.WEBHOOK_TOKEN+'|'+kind+'|'+bin+'|'+(req.headers.get('CF-Connecting-IP')||'local'))
 const row=await lookup(env.DB,'INSERT INTO quotas(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n',key,(bin+1)*600).first()
 return row.n<=max
}
async function run(req,env,send){
 const url=new URL(req.url),route=url.pathname.slice(5),now=Math.floor(Date.now()/1000)
 const mode=env.ASAAS_MODE,prod=mode==='production'
 const site=env.SITE_ORIGIN,db=env.DB,books=env.BOOKS
 const key=prod?'pingo-completo.zip':'amostra.pdf'
 const seller={name:env.SELLER_NAME,id:env.SELLER_ID,address:env.SELLER_ADDRESS,email:env.SUPPORT_EMAIL}
 const identity=Object.values(seller).every(x=>typeof x==='string'&&x.trim())&&/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(seller.email)
 const ready=Boolean(site===url.origin&&url.protocol==='https:'&&db&&books&&identity&&
   (prod||mode==='sandbox')&&env.ASAAS_KEY&&/^[^\s]{32,255}$/.test(env.WEBHOOK_TOKEN||'')&&env.WEBHOOK_TOKEN!==env.ASAAS_KEY)
 if(route==='config'&&req.method==='GET')return reply({ready,mode:ready?mode:null,seller:identity&&site===url.origin?seller:null})
 if(!ready)return error(503)
 if(route==='webhook'&&req.method==='POST')return hook(req,env,now)
 if(!['checkout','status','download'].includes(route))return error(404)
 if(req.method!=='POST')return error(405)
 if(req.headers.get('Origin')!==site||req.headers.get('X-Pingo')!=='1')return error(403)
 if(!await quota(req,env,route,now,{status:120,checkout:8,download:15}[route]))return error(429)
 const session=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-pingo=([0-9a-f]{64})(?:;|$)/)?.[1]
 const token=session||hex(crypto.getRandomValues(new Uint8Array(32)))
 const digest=await hash(token)
 const order=session&&await lookup(db,`SELECT * FROM orders WHERE session_hash=? AND mode=? AND created>? ORDER BY (state='paid') DESC, created DESC LIMIT 1`,digest,mode,now-day*7).first()
 const host=prod?'asaas.com':'sandbox.asaas.com'
 const api=prod?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3'
 async function asaas(path,body){
  const res=await send(api+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(9500),
   headers:{'User-Agent':'PingoStudio/1.0',access_token:env.ASAAS_KEY,'Content-Type':'application/json'},
   body:body?JSON.stringify(body):undefined})
  if(!res.ok)throw Error('gateway')
  return res.json()
 }
 const checkoutUrl=id=>'https://'+host+'/checkoutSession/show?id='+encodeURIComponent(id)
 if(route==='status')return reply({state:order?.state||'missing'})
 if(route==='checkout'){
  if((await parse(req,1024))?.accepted!==true)return error(400)
  if(order?.state==='paid')return reply({state:'paid'})
  if(order?.state==='pending'){
   if(order.created+1800>now)return reply({url:checkoutUrl(order.checkout)})
   return reply({state:'pending'})
  }
  if(!(await books.head(key))?.size)return error(503)
  await db.batch([lookup(db,'DELETE FROM quotas WHERE expires<?',now),lookup(db,'DELETE FROM orders WHERE created<?',now-day*30),lookup(db,'DELETE FROM events WHERE received<?',now-day*30)])
  const result=await asaas('/checkouts',{billingTypes:['PIX','CREDIT_CARD'],chargeTypes:['DETACHED'],minutesToExpire:30,externalReference:crypto.randomUUID(),
   callback:{successUrl:site+'/?pedido=retorno',cancelUrl:site+'/?pedido=cancelado',expiredUrl:site+'/?pedido=expirado'},
   items:[{name:'Vídeos com IA',description:'E-book em PDF + superskill de animação • Pingo Studio',quantity:1,value:price}]})
  if(!isId(result.id))return error(502)
  await lookup(db,'INSERT INTO orders(checkout,session_hash,mode,created) VALUES(?,?,?,?)',result.id,digest,mode,now).run()
  return reply({url:checkoutUrl(result.id)},200,{'Set-Cookie':cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+7*day})
 }
 if(order?.state!=='paid')return error(403)
 // Reconcile the particular checkout at delivery time, even for repeat downloads.
 const charges=await asaas('/payments?checkoutSession='+encodeURIComponent(order.checkout))
 const p=charges?.data?.length===1?charges.data[0]:null
 if(!isId(p?.id)||charges.hasMore||p.deleted||p.refundedValue>0||p.refunds?.length||p.chargeback||
   !['RECEIVED','CONFIRMED'].includes(p.status)||!validPrice(p.value)||
   (p.checkoutSession!=null&&p.checkoutSession!==order.checkout))return error(409)
 const file=await books.get(key)
 if(!file?.size)return error(503)
 const result=await lookup(db,"UPDATE orders SET downloads=downloads+1,payment=? WHERE checkout=? AND state='paid' AND (payment IS NULL OR payment=?)",p.id,order.checkout,p.id).run()
 if(!result.meta.changes)return error(403)
 return new Response(file.body,{headers:{...safe,'Content-Type':prod?'application/zip':'application/pdf','Content-Disposition':'attachment; filename="'+key+'"'}})
}
export async function shop(req,env,send=fetch){
 try{return await run(req,env,send)}catch{return error(502)}
}
