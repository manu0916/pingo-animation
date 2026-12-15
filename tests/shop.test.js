import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {shop} from '../lib/shop.js'

const origin='https://exemplo.test'
const checkout='a1112222-1234-1234-abcd-000000000011'
const auth='A'.repeat(44)
const charge={id:'pay_11111',checkoutSession:checkout,value:14.99,status:'RECEIVED'}
const paid={id:'evt_1',event:'CHECKOUT_PAID',checkout:{id:checkout,items:[{quantity:1,value:14.99}]}}
function setup(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'))
 const DB={
  prepare(text){
   const s=sql.prepare(text)
   return {bind:(...args)=>({run:()=>({meta:s.run(...args)}),first:()=>s.get(...args)})}
  },
  batch(ops){
   sql.exec('BEGIN')
   try{const v=ops.map(o=>o.run());sql.exec('COMMIT');return v}
   catch(err){sql.exec('ROLLBACK');throw err}
  }
 }
 const env={SITE_ORIGIN:origin,SELLER_ID:'teste',SELLER_ADDRESS:'teste',SELLER_NAME:'teste',SUPPORT_EMAIL:'teste@example.org',DB,
  BOOKS:{head:async()=>({size:100}),get:async key=>({body:key,size:100})},ASAAS_KEY:'fixture',WEBHOOK_TOKEN:auth,ASAAS_MODE:'production'}
 const calls=[]
 const gateway=async(url,opts)=>{
  calls.push({url,opts})
  return Response.json(opts.method==='POST'?{id:checkout}:{data:[env.payment||charge]})
 }
 function req(path,data={},headers={},method='POST'){
  return shop(new Request(origin+'/api/'+path,{method,headers:{'Content-Type':'application/json','X-Pingo':'1',Origin:origin,...headers},
    body:method==='POST'?JSON.stringify(data):undefined}),env,gateway)
 }
 const event=(obj=paid)=>req('webhook',obj,{'asaas-access-token':auth})
 async function buy(){
  const r=await req('checkout',{accepted:true,price:0.01})
  assert.equal(r.status,200)
  const raw=r.headers.get('Set-Cookie')
  assert.match(raw,/Path=\/; Secure; HttpOnly; SameSite=Lax/)
  const Cookie=raw.split(';')[0]
  return {Cookie}
 }
 return {sql,env,calls,req,buy,event}
}
test('sem configuração não cobra e não expõe chave',async()=>{
 const {env,req,calls}=setup()
 const config=await req('config',{}, {},'GET')
 assert.equal((await config.text()).includes(env.ASAAS_KEY),false)
 env.WEBHOOK_TOKEN=''
 assert.equal((await req('checkout',{accepted:true})).status,503)
 assert.equal(calls.length,0)
})
test('exige origem, aceite e arquivo disponível',async()=>{
 const {req,calls,env}=setup()
 assert.equal((await req('checkout',{accepted:true},{Origin:'https://outra.test'})).status,403)
 assert.equal((await req('checkout')).status,400)
 env.BOOKS.head=async()=>null
 assert.equal((await req('checkout',{accepted:true})).status,503)
 assert.equal(calls.length,0)
})
test('preço e redirecionamento definidos pelo servidor, reutiliza checkout pendente',async()=>{
 const {calls,buy,req,sql}=setup(),cookie=await buy()
 const payload=JSON.parse(calls[0].opts.body)
 assert.equal(payload.items[0].value,14.99)
 assert.deepEqual(payload.chargeTypes,['DETACHED'])
 assert.equal(payload.callback.successUrl,origin+'/?pedido=retorno')
 assert.ok(!cookie.Cookie.includes(sql.prepare('SELECT session_hash FROM orders').get().session_hash))
 const r=await req('checkout',{accepted:true},cookie)
 assert.equal((await r.json()).url,'https://asaas.com/checkoutSession/show?id='+checkout)
 assert.equal(calls.length,1)
})
test('bloqueia acesso direto, sessão ausente e webhook forjado',async()=>{
 const {buy,req,event}=setup(),cookie=await buy()
 assert.equal((await req('download',{},cookie,'GET')).status,405)
 assert.equal((await req('webhook',paid)).status,401)
 assert.equal((await req('download?pedido=retorno',{},cookie)).status,403)
 assert.equal((await event({...paid,checkout:{id:checkout,items:[{quantity:1,value:1}]}})).status,422)
 assert.equal((await req('download',{},cookie)).status,403)
 await event()
 assert.equal((await req('download')).status,403)
})
test('duplicata não reaplica o efeito, consulta a cobrança antes da entrega',async()=>{
 const {buy,event,sql,req,calls,env}=setup(),cookie=await buy()
 await event()
 assert.equal((await event()).status,200)
 assert.equal(sql.prepare('SELECT count(*) AS n FROM events').get().n,1)
 for(const wrong of [{value:1},{checkoutSession:'outra'},{status:'PENDING'},{status:'REFUNDED'},{deleted:true},{chargeback:{}}]){
  env.payment={...charge,...wrong}
  assert.equal((await req('download',{},cookie)).status,409)
 }
 env.payment={...charge,status:'CONFIRMED'}
 const r=await req('download',{},cookie)
 assert.equal(await r.text(),'pingo-completo.zip')
 assert.equal(r.headers.get('content-type'),'application/zip')
 assert.equal(r.headers.get('content-disposition'),'attachment; filename="pingo-completo.zip"')
 assert.equal(r.headers.get('cache-control'),'private, no-store')
 assert.equal(calls.at(-1).url,'https://api.asaas.com/v3/payments?checkoutSession='+checkout)
 await event({event:'PAYMENT_REFUNDED',payment:{id:charge.id},id:'evt_2'})
 await event({...paid,id:'evt_3'})
 assert.equal((await req('download',{},cookie)).status,403)
})
test('sandbox só entrega amostra e sessão expira',async()=>{
 const {env,buy,event,sql,req,calls}=setup()
 env.ASAAS_MODE='sandbox'
 const cookie=await buy()
 assert.ok(calls[0].url.startsWith('https://api-sandbox.asaas.com/'))
 await event()
 const sample=await req('download',{},cookie)
 assert.equal(await sample.text(),'amostra.pdf')
 assert.equal(sample.headers.get('content-type'),'application/pdf')
 sql.exec('UPDATE orders SET created=0')
 assert.equal((await req('download',{},cookie)).status,403)
})
test('limite de requisições e isolamento de ambiente',async()=>{
 const {buy,req,event,env}=setup(),cookie=await buy()
 await event()
 env.ASAAS_MODE='sandbox'
 assert.equal((await req('download',{},cookie)).status,403)
 for(let i=0;i<7;i++)await req('checkout',{})
 assert.equal((await req('checkout',{})).status,429)
})
test('checkout expirado não libera e callback tardio não retira acesso pago',async()=>{
 const {buy,event,req}=setup(),cookie=await buy()
 await event({...paid,id:'evt_expire',event:'CHECKOUT_EXPIRED'})
 assert.equal((await (await req('status',{},cookie)).json()).state,'closed')
 await event()
 await event({...paid,id:'evt_expire2',event:'CHECKOUT_EXPIRED'})
 assert.equal((await (await req('status',{},cookie)).json()).state,'paid')
})
