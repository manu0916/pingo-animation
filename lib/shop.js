import {dashboardChannel,storedChannel} from '../public/channels.js'
import {offers,products} from '../public/offers.js'
import {financeChange} from './analytics.js'
import {mailReady,mailSchema,enqueue,deliver,retryDue} from './email.js'
const day = 86400
const pixLifetime = 1800
const pixSchema = `CREATE TABLE IF NOT EXISTS pix_orders (
 checkout TEXT PRIMARY KEY REFERENCES orders(checkout) ON DELETE CASCADE,
 payload TEXT NOT NULL,
 image TEXT NOT NULL,
 expires INTEGER NOT NULL
)`
const validPixPayload = value => typeof value==='string' && /^[ -~]{20,1000}$/.test(value) && value.startsWith('000201')
const validPixImage = value => typeof value==='string' && value.length<=250000 && /^(?:iVBORw0KGgo|\/9j\/)[A-Za-z0-9+/]*={0,2}$/.test(value)
const pixInfo = (row,order) => ({payload:row.payload,image:row.image,expires:row.expires,amount:order.amount})
const orderInfo = order => ({checkout:order.checkout,offer:order.offer,amount:order.amount})
const assetReady = async (books,key) => {
 const asset=await books.head(key)
 return Boolean(asset?.size&&asset.size<=8*1024*1024)
}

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
const error = (status,code) => reply(code?{error:true,code}:{error:true},status)
const isId = id => typeof id==='string' && /^[\w-]{5,100}$/.test(id)
const validPrice = (n,amount) => typeof n==='number' && n===amount/100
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
async function hook(req,env,now,dispatch) {
 if(!await equal(req.headers.get('asaas-access-token')||'',env.WEBHOOK_TOKEN))return error(401)
 const data=await parse(req,65536)
 if(!data||typeof data.id!=='string'||!data.id||data.id.length>255)return error(400)
 const db=env.DB, name=data.event, co=data.checkout, pay=data.payment
 let change
 if(['CHECKOUT_PAID','CHECKOUT_CANCELED','CHECKOUT_EXPIRED'].includes(name)){
  if(!isId(co?.id))return error(400)
  if(name==='CHECKOUT_PAID'){
   const order=await lookup(db,'SELECT amount FROM orders WHERE checkout=? AND mode=?',co.id,env.ASAAS_MODE).first()
   if(!order)return reply({ok:true})
   if(co.items?.length!==1||co.items[0]?.quantity!==1||!validPrice(co.items[0].value,order.amount))return error(422)
   change=lookup(db,"UPDATE orders SET state='paid' WHERE checkout=? AND mode=? AND state IN ('pending','closed')",co.id,env.ASAAS_MODE)
  }else{
   change=lookup(db,"UPDATE orders SET state='closed' WHERE checkout=? AND mode=? AND state='pending'",co.id,env.ASAAS_MODE)
  }
 }else if(name==='PAYMENT_RECEIVED' && isId(pay?.pixQrCodeId)){
  await db.prepare(pixSchema).run()
  const order=await lookup(db,`SELECT o.amount FROM orders o JOIN pix_orders p USING(checkout)
   WHERE o.checkout=? AND o.mode=?`,pay.pixQrCodeId,env.ASAAS_MODE).first()
  if(!order)return reply({ok:true})
  if(!isId(pay.id)||pay.billingType!=='PIX'||pay.status!=='RECEIVED'||!validPrice(pay.value,order.amount))return error(422)
  change=lookup(db,`UPDATE orders SET state='paid',payment=? WHERE checkout=? AND mode=?
   AND state IN ('pending','closed') AND EXISTS(SELECT 1 FROM pix_orders WHERE checkout=orders.checkout)`,
   pay.id,pay.pixQrCodeId,env.ASAAS_MODE)
 }else if(name==='PAYMENT_RECEIVED'){
  if(!isId(pay?.id))return error(400)
 }else if(['PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_DELETED','PAYMENT_REFUND_IN_PROGRESS'].includes(name)){
  if(!isId(pay?.id))return error(400)
  change=lookup(db,"UPDATE orders SET state='revoked' WHERE mode=? AND (payment=? OR checkout=?)",env.ASAAS_MODE,pay.id,isId(pay.pixQrCodeId)?pay.pixQrCodeId:isId(pay.checkoutSession)?pay.checkoutSession:'')
 }else return reply({ok:true})
 // Atomic batch. A duplicate must not reapply its state transition.
 const event=env.ASAAS_MODE+'-'+data.id
 const insert=lookup(db,'INSERT INTO events(id,received) VALUES(?,?)',event,now)
 const jobs=[insert]
 if(change)jobs.push(change)
 const finance=financeChange(db,env.ASAAS_MODE,pay,name)
 if(finance)jobs.push(finance)
 if(name==='CHECKOUT_PAID' && mailReady(env)){
  await db.prepare(mailSchema).run()
  jobs.push(enqueue(db,env.ASAAS_MODE,co.id,now))
 }
 try{await db.batch(jobs)}
 catch(e){
  if(!await lookup(db,'SELECT id FROM events WHERE id=?',event).first())throw e
 }
 if(name==='CHECKOUT_PAID' && mailReady(env))await dispatch(co.id)
 return reply({ok:true})
}
async function quota(req,env,kind,now,max){
 const bin=Math.floor(now/600)
 const key=await hash(env.WEBHOOK_TOKEN+'|'+kind+'|'+bin+'|'+(req.headers.get('CF-Connecting-IP')||'local'))
 const row=await lookup(env.DB,'INSERT INTO quotas(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n',key,(bin+1)*600).first()
 return row.n<=max
}
async function run(req,env,send,background){
 const url=new URL(req.url),route=url.pathname.slice(5),now=Math.floor(Date.now()/1000)
 const mode=env.ASAAS_MODE,prod=mode==='production'
 const site=env.SITE_ORIGIN,db=env.DB,books=env.BOOKS
 const pixEnabled=Boolean(env.PIX_ADDRESS_KEY?.trim())
 const seller={name:env.SELLER_NAME,id:env.SELLER_ID,address:env.SELLER_ADDRESS,email:env.SUPPORT_EMAIL}
 const identity=Object.values(seller).every(x=>typeof x==='string'&&x.trim())&&/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(seller.email)
 const ready=Boolean(site===url.origin&&url.protocol==='https:'&&db&&books&&identity&&
   (prod||mode==='sandbox')&&env.ASAAS_KEY&&/^[^\s]{32,255}$/.test(env.WEBHOOK_TOKEN||'')&&env.WEBHOOK_TOKEN!==env.ASAAS_KEY)
 if(route==='config'&&req.method==='GET'){
  const catalogEnabled=ready&&await assetReady(books,prod?products.kit.file:'amostra.pdf').catch(()=>false)
  // Cached versions of app.js still use cogOffers to display the full catalog.
  return reply({ready,catalogEnabled,cogOffers:catalogEnabled,pixEnabled:ready&&pixEnabled,emailEnabled:ready&&mailReady(env),mode:ready?mode:null,seller:identity&&site===url.origin?seller:null})
 }
 if(!ready)return error(503)
 const host=prod?'asaas.com':'sandbox.asaas.com'
 const api=prod?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3'
 async function asaas(path,body){
  const res=await send(api+path,{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(path.startsWith('/pix/qrCodes/')?22000:9500),
   headers:{'User-Agent':'PingoStudio/1.0',access_token:env.ASAAS_KEY,'Content-Type':'application/json'},
   body:body?JSON.stringify(body):undefined})
  if(!res.ok){
   let gatewayReason
   if(res.status===400||res.status===422){
    const detail=await res.json().catch(()=>null)
    const errors=Array.isArray(detail?.errors)?detail.errors:[]
    const description=errors.map(item=>String(item?.description||'')).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const diagnostic=errors.map(item=>String(item?.description||'')).join(' ').replace(/[^\s]+@[^\s]+/g,'[email]').replace(/\d[\d./-]{5,}/g,'[number]').slice(0,300)
    const categories=[
     ['account',/aprova|documenta|cadastro|validacao da conta|conta.*(?:bloq|inativ|suspens)|habilitacao da conta/],
     ['callback',/callback|successurl|cancelurl|expiredurl|url|dominio/],
     ['pix',/\bpix\b/],
     ['card',/credit.card|cartao/],
     ['price',/valor|value|minimum|minimo/],
     ['items',/item|image|imagem|produto|nome/],
     ['checkout_type',/chargetypes|billingtypes|detached|avulsa/]
    ]
    if(['/checkouts','/pix/qrCodes/static'].includes(path)&&diagnostic)console.warn('Asaas checkout rejected',res.status,diagnostic)
    gatewayReason=categories.find(([, pattern])=>pattern.test(description))?.[0]
    if(!gatewayReason){
     const code=errors[0]?.code
     if(typeof code==='string'&&/^[a-z][a-z_]{2,47}$/.test(code))gatewayReason=code
    }
   }
   throw Object.assign(Error('gateway'),{gatewayStatus:res.status,gatewayReason})
  }
  return res.json()
 }
 async function charge(order,pix=false){
  const {checkout,amount}=order
  const filter=pix?'pixQrCodeId=':'checkoutSession='
  const charges=await asaas('/payments?'+filter+encodeURIComponent(checkout))
  const p=charges?.data?.length===1?charges.data[0]:null
  if(!isId(p?.id)||charges.hasMore||p.deleted||p.refundedValue>0||p.refunds?.length||p.chargeback||
    !['RECEIVED','CONFIRMED'].includes(p.status)||!validPrice(p.value,amount)||
    (pix ? p.pixQrCodeId!==checkout || p.billingType!=='PIX' || p.status!=='RECEIVED'
      : p.checkoutSession!=null&&p.checkoutSession!==checkout))return null
  return p
 }
 const ctx={env,send,asaas,charge,hash}
 function dispatch(checkout){
  const task=deliver(ctx,checkout).then(async result=>{
   if(result==='retry' && background){
    await new Promise(resolve=>setTimeout(resolve,5300))
    await deliver(ctx,checkout)
   }
  }).catch(()=>console.error('Pending delivery: check mail_jobs'))
  if(background){background(task);return}
  return task
 }
 if(route==='mail-retry' && req.method==='POST'){
  const secret=env.MAIL_RETRY_TOKEN
  if(!secret||secret.length<32||[env.WEBHOOK_TOKEN,env.ASAAS_KEY,env.RESEND_API_KEY].includes(secret)||
    !await equal(secret,req.headers.get('X-Mail-Retry')||''))return error(401)
  if(!mailReady(env))return error(503)
  await db.prepare(mailSchema).run()
  return reply({checked:await retryDue(ctx)})
 }
 if(route==='webhook'&&req.method==='POST')return hook(req,env,now,dispatch)
 if(!['checkout','status','download'].includes(route))return error(404)
 if(req.method!=='POST')return error(405)
 if(req.headers.get('Origin')!==site||req.headers.get('X-Pingo')!=='1')return error(403)
 if(!await quota(req,env,route,now,{status:120,checkout:8,download:15}[route]))return error(429)
 const session=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-pingo=([0-9a-f]{64})(?:;|$)/)?.[1]
 const token=session||hex(crypto.getRandomValues(new Uint8Array(32)))
 const digest=await hash(token)
 const request=await parse(req,1024)
 if(!request||typeof request!=='object'||Array.isArray(request))return error(400)
 if(request.checkout!==undefined&&!isId(request.checkout))return error(400)
 const sessionOrders='SELECT * FROM orders WHERE session_hash=? AND mode=? AND created>?'
 const sessionArgs=[digest,mode,now-day*7]
 const paidOrders=session&&route!=='download'?(
  await lookup(db,sessionOrders+" AND state='paid' ORDER BY created DESC,rowid DESC",...sessionArgs).all()
 ).results:[]
 const order=session&&await (request.checkout&&route!=='checkout'?
  lookup(db,sessionOrders+' AND checkout=?',...sessionArgs,request.checkout):
  lookup(db,sessionOrders+` ORDER BY (state='pending' AND created>?) DESC,(state='paid') DESC,created DESC,rowid DESC LIMIT 1`,
   ...sessionArgs,now-pixLifetime)).first()
 let pix=null
 if(pixEnabled||order)await db.prepare(pixSchema).run()
 if(order)pix=await lookup(db,'SELECT payload,image,expires FROM pix_orders WHERE checkout=?',order.checkout).first()
  .catch(err=>{if(pixEnabled)throw err;return null})
 const checkoutUrl=id=>'https://'+host+'/checkoutSession/show?id='+encodeURIComponent(id)
 if(route==='status'){
  const status={order:order?orderInfo(order):null,paidOrders:paidOrders.map(orderInfo)}
  if(order?.state==='pending' && pix){
   return pix.expires>now?reply({...status,state:'pending',pix:pixInfo(pix,order)}):reply({...status,state:'expired'})
  }
  if(pixEnabled&&order?.state==='pending'&&!pix&&order.created+pixLifetime>now)return reply({...status,state:'legacy_pending'})
  if(order?.state!=='paid')return reply({...status,state:order?.state||'missing'})
  const job=await lookup(db,'SELECT state,next_at FROM mail_jobs WHERE checkout=? AND mode=?',order.checkout,mode).first().catch(()=>null)
  if(job && ['queued','sending'].includes(job.state) && job.next_at<=now)await dispatch(order.checkout)
  return reply({...status,state:'paid',mail:job?.state||'unavailable'})
 }
 if(route==='checkout'){
  if(request.accepted!==true)return error(400)
  const source=dashboardChannel(request.channel)
  const channel=prod?storedChannel(source):null
  const offerId=request.offer??'ebook'
  if(typeof offerId!=='string'||!Object.hasOwn(offers,offerId))return error(400)
  const offer=offers[offerId]
  const price=offer.cents/100
  const paidOrder=paidOrders.find(previous=>offer.products.every(product=>offers[previous.offer].products.includes(product)))
  if(paidOrder)return reply({state:'paid',...orderInfo(paidOrder)})
  if(order?.state==='pending'){
   if((pix?pix.expires:order.created+pixLifetime)>now && order.offer!==offerId){
    return reply({state:'different_pending',...orderInfo(order)})
   }
   if(pix && pix.expires>now)return reply({pix:pixInfo(pix,order),...orderInfo(order)})
   if(!pix){
    if(order.created+pixLifetime>now){
     if(!pixEnabled)return reply({url:checkoutUrl(order.checkout),...orderInfo(order)})
     if(request.replaceLegacy!==true)return reply({state:'legacy_pending',...orderInfo(order)})
    }
   }
   // Preserve the previous order so a late confirmed payment can still be found.
  }
  const keys=prod?offer.products.map(product=>products[product].file):['amostra.pdf']
  if(!(await Promise.all(keys.map(key=>assetReady(books,key)))).every(Boolean))return error(503)
  try{
   await db.prepare(mailSchema).run()
   await db.batch([lookup(db,'DELETE FROM mail_jobs WHERE created<?',now-day*30),lookup(db,'DELETE FROM quotas WHERE expires<?',now),lookup(db,'DELETE FROM orders WHERE created<?',now-day*30),lookup(db,'DELETE FROM events WHERE received<?',now-day*30)])
  }catch{
   return error(502,'checkout_database')
  }
  const sessionHeaders={'Set-Cookie':cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+7*day}
  const orderWrites=id=>[
   lookup(db,'INSERT INTO orders(checkout,session_hash,mode,created,offer,amount) VALUES(?,?,?,?,?,?)',id,digest,mode,now,offerId,offer.cents),
   ...(channel?[lookup(db,'INSERT INTO dashboard_order_channels(checkout,channel) VALUES(?,?)',id,channel)]:[])
  ]
  if(pixEnabled){
   let qr
   try{
    qr=await asaas('/pix/qrCodes/static',{
     addressKey:env.PIX_ADDRESS_KEY.trim(),description:offerId==='ebook'?'Pingo Studio':offer.name,value:price,format:'ALL',
     expirationSeconds:pixLifetime,allowsMultiplePayments:false,externalReference:crypto.randomUUID()
    })
   }catch(e){
    if(e.gatewayStatus===401||e.gatewayStatus===403)return error(502,'asaas_pix_auth')
    console.warn('Asaas checkout rejected',e.gatewayStatus||0,e.name)
    return reply({error:true,code:'asaas_pix_rejected',reason:e.gatewayReason||null,gatewayStatus:e.gatewayStatus||null},502)
   }
   if(!isId(qr?.id)||!validPixPayload(qr.payload)||!validPixImage(qr.encodedImage))return error(502,'asaas_pix_response')
   const expires=now+pixLifetime
   try{
    await db.batch([
     ...orderWrites(qr.id),
     lookup(db,'INSERT INTO pix_orders(checkout,payload,image,expires) VALUES(?,?,?,?)',qr.id,qr.payload,qr.encodedImage,expires)
    ])
   }catch{
    return error(502,'checkout_save')
   }
   return reply({pix:{payload:qr.payload,image:qr.encodedImage,expires,amount:offer.cents},checkout:qr.id,offer:offerId,amount:offer.cents},200,sessionHeaders)
  }
  let result
  try{
   const returnUrl=site+'/?'+(source?'canal='+source+'&':'')+'pedido='
   result=await asaas('/checkouts',{billingTypes:['PIX','CREDIT_CARD'],chargeTypes:['DETACHED'],minutesToExpire:30,externalReference:crypto.randomUUID(),
    callback:{successUrl:returnUrl+'retorno',cancelUrl:returnUrl+'cancelado',expiredUrl:returnUrl+'expirado'},
    items:[{name:offer.name,description:offer.description,quantity:1,value:price}]})
  }catch(e){
   const status=e.gatewayStatus
   if(status===401||status===403)return error(502,'asaas_auth')
   if(status===400||status===422)return reply({error:true,code:'asaas_checkout_rejected',reason:e.gatewayReason||null},502)
   return error(502,'asaas_unavailable')
  }
  if(!isId(result?.id))return error(502,'asaas_checkout_response')
  try{
   await db.batch(orderWrites(result.id))
  }catch{
   return error(502,'checkout_save')
  }
  return reply({url:checkoutUrl(result.id),checkout:result.id,offer:offerId,amount:offer.cents},200,sessionHeaders)
 }
 if(order?.state!=='paid')return error(403)
 // Reconcile the particular checkout at delivery time, even for repeat downloads.
 const entitlements=offers[order.offer].products
 const product=request.product??entitlements[0]
 if(!entitlements.includes(product))return error(403)
 const key=prod?products[product].file:'amostra.pdf'
 const p=await charge(order,Boolean(pix))
 if(!p)return error(409)
 const file=await books.get(key)
 if(!file?.size)return error(503)
 const download=lookup(db,"UPDATE orders SET downloads=downloads+1,payment=? WHERE checkout=? AND state='paid' AND (payment IS NULL OR payment=?)",p.id,order.checkout,p.id)
 const recordCash=financeChange(db,mode,p,'PAYMENT_RECEIVED')
 const [result]=recordCash?await db.batch([download,recordCash]):[await download.run()]
 if(!result.meta.changes)return error(403)
 return new Response(file.body,{headers:{...safe,'Content-Type':prod?'application/zip':'application/pdf','Content-Disposition':'attachment; filename="'+key+'"'}})
}
export async function shop(req,env,send=fetch,background){
 try{return await run(req,env,send,background)}catch{return error(502)}
}
