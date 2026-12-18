import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {shop} from '../lib/shop.js'
import {analytics} from '../lib/analytics.js'

const origin='https://exemplo.test'
const checkout='a1112222-1234-1234-abcd-000000000011'
const auth='A'.repeat(44)
const charge={customer:'cus_12345',id:'pay_11111',checkoutSession:checkout,value:14.99,status:'RECEIVED'}
const paid={id:'evt_1',event:'CHECKOUT_PAID',checkout:{id:checkout,items:[{quantity:1,value:14.99}]}}
function setup({legacyChannels=false}={}){
 const sql=new DatabaseSync(':memory:')
 const readSql=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
 sql.exec(readSql('schema.sql'))
 const dashboard=readSql('dashboard.sql')
 sql.exec(legacyChannels?dashboard.replaceAll(",'roca','studio','youtube'",''):dashboard)
 const DB={
  prepare(text){
   const s=sql.prepare(text)
   return {run:()=>s.run(),bind:(...args)=>({readOnly:/^SELECT/i.test(text.trim()),run:()=>({meta:s.run(...args)}),all:()=>({results:s.all(...args)}),first:async()=>s.get(...args)})}
  },
  batch(ops){
   sql.exec('BEGIN')
   try{const v=ops.map(o=>o.readOnly?o.all():o.run());sql.exec('COMMIT');return v}
   catch(err){sql.exec('ROLLBACK');throw err}
  }
 }
 const env={SITE_ORIGIN:origin,SELLER_ID:'teste',SELLER_ADDRESS:'teste',SELLER_NAME:'teste',SUPPORT_EMAIL:'teste@example.org',DB,
  RESEND_API_KEY:'fixture-resend',MAIL_FROM:'loja@example.org',MAIL_TEST_TO:'test@example.org',MAIL_RETRY_TOKEN:'R'.repeat(44),
  BOOKS:{head:async()=>({size:100}),get:async key=>({body:key,size:100,arrayBuffer:async()=>key.endsWith('.zip')?new Uint8Array([80,75,3,4,10]):new Uint8Array([37,80,68,70,10])})},ASAAS_KEY:'fixture',WEBHOOK_TOKEN:auth,ASAAS_MODE:'production'}
 const calls=[]
 const gateway=async(url,opts)=>{
  calls.push({url,opts})
  if(url==='https://api.resend.com/emails')return Response.json({id:'mail-123'},{status:env.mailStatus||200})
  if(url.endsWith('/pix/qrCodes/static'))return Response.json({id:env.nextCheckout||checkout,payload:'000201ABCDEFGHIJKLMNO123456',encodedImage:'iVBORw0KGgoAAAAA'})
  if(url.includes('/customers/'))return Response.json(env.customer||{id:'cus_12345',email:'comprador@example.org'})
  return Response.json(opts.method==='POST'?{id:env.nextCheckout||checkout}:{data:[env.payment||charge]})
 }
 function req(path,data={},headers={},method='POST'){
  return shop(new Request(origin+'/api/'+path,{method,headers:{'Content-Type':'application/json','X-Pingo':'1',Origin:origin,...headers},
    body:method==='POST'?JSON.stringify(data):undefined}),env,gateway)
 }
 const event=(obj=paid)=>req('webhook',obj,{'asaas-access-token':auth})
 async function buy(channel){
  const r=await req('checkout',{accepted:true,price:0.01,channel})
  assert.equal(r.status,200)
  const raw=r.headers.get('Set-Cookie')
  assert.match(raw,/Path=\/; Secure; HttpOnly; SameSite=Lax/)
  const Cookie=raw.split(';')[0]
  return {Cookie}
 }
 return {sql,env,calls,req,buy,event,gateway,mails:()=>calls.filter(c=>c.url==='https://api.resend.com/emails')}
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
test('confirma e envia o ZIP ao titular consultado no Asaas sem depender do navegador',async()=>{
 const {buy,event,sql,mails,req,calls}=setup()
 const cookie=await buy()
 assert.equal(mails().length,0)
 assert.equal((await event({...paid,email:'falso@example.org'})).status,200)
 await event()
 await event({...paid,id:'evt_same_checkout'})
 assert.equal(mails().length,1)
 const mail=mails()[0].opts
 const payload=JSON.parse(mail.body)
 assert.deepEqual(payload.to,['comprador@example.org'])
 assert.equal(payload.attachments[0].filename,'pingo-completo.zip')
 assert.deepEqual([...Buffer.from(payload.attachments[0].content,'base64')],[80,75,3,4,10])
 assert.equal(mail.headers['Idempotency-Key'],'pingo-production-'+checkout)
 assert.equal(mail.headers.access_token,undefined)
 assert.equal(calls.find(c=>c.url.includes('/customers/')).opts.headers.Authorization,undefined)
 const row=sql.prepare('select * from mail_jobs').get()
 assert.equal(row.provider_id,'mail-123')
 assert.equal(JSON.stringify(row).includes('@'),false)
 assert.equal((await (await req('status',{},cookie)).json()).mail,'accepted')
})
test('sandbox só envia PDF ao endereço de teste e dispensa dados pessoais',async()=>{
 const {buy,event,env,calls,mails}=setup()
 env.ASAAS_MODE='sandbox'
 env.MAIL_FROM='onboarding@resend.dev'
 await buy()
 await event()
 assert.equal(calls.some(c=>c.url.includes('/customers/')),false)
 const body=JSON.parse(mails()[0].opts.body)
 assert.deepEqual(body.to,['test@example.org'])
 assert.equal(body.attachments[0].filename,'amostra.pdf')
 assert.equal(body.text.includes('pingo-completo.zip'),false)
})
test('não envia sem confirmação, com cobrança divergente ou para cliente incorreto',async()=>{
 for(const payment of [{...charge,status:'PENDING'},{...charge,value:1},{...charge,deleted:true},{...charge,checkoutSession:'co_other'},charge]){
  const {buy,event,env,mails}=setup()
  env.payment=payment
  env.customer={id:'cus_outro',email:'errado@example.org'}
  await buy()
  await event()
  assert.equal(mails().length,0)
 }
})
test('vende e entrega pelo navegador sem configurar Resend',async()=>{
 const {buy,event,req,env,calls}=setup()
 for(const name of ['RESEND_API_KEY','MAIL_FROM','MAIL_TEST_TO'])delete env[name]
 const config=await (await req('config',{}, {},'GET')).json()
 assert.equal(config.ready,true)
 assert.equal(config.emailEnabled,false)
 const cookie=await buy()
 assert.equal((await req('download',{},cookie)).status,403)
 assert.equal((await event()).status,200)
 assert.equal((await req('download')).status,403)
 const result=await req('download',{},cookie)
 assert.equal(await result.text(),'pingo-completo.zip')
 assert.equal(calls.some(call=>call.url.includes('resend')||call.url.includes('/customers/')),false)
})
test('falha temporária preserva o download e permite reenvio protegido e idempotente',async()=>{
 const {buy,event,env,sql,req,mails}=setup()
 const cookie=await buy()
 env.mailStatus=503
 await event()
 assert.equal(sql.prepare('SELECT last_error FROM mail_jobs').get().last_error,'resend_503')
 assert.equal((await req('download',{},cookie)).status,200)
 sql.exec('UPDATE mail_jobs SET next_at=0')
 assert.equal((await req('mail-retry')).status,401)
 env.mailStatus=200
 for(let i=0;i<2;i++)assert.equal((await req('mail-retry',{}, {'X-Mail-Retry':env.MAIL_RETRY_TOKEN})).status,200)
 assert.equal(mails().length,2)
 assert.equal(mails()[0].opts.headers['Idempotency-Key'],mails()[1].opts.headers['Idempotency-Key'])
 assert.equal(sql.prepare('SELECT state FROM mail_jobs').get().state,'accepted')
})
test('suspende novas tentativas após estorno, troca de e-mail ou prazo de deduplicação',async()=>{
 for(const why of ['revoked','changed','expired']){
  const {buy,event,env,sql,req,mails}=setup()
  await buy()
  env.mailStatus=503
  await event()
  sql.exec('UPDATE mail_jobs SET next_at=0')
  if(why==='revoked')await event({event:'PAYMENT_REFUNDED',payment:{id:charge.id},id:'evt_rev'})
  if(why==='changed')env.customer={id:'cus_12345',email:'outra@example.org'}
  if(why==='expired')sql.exec('UPDATE mail_jobs SET created=0')
  await req('mail-retry',{}, {'X-Mail-Retry':env.MAIL_RETRY_TOKEN})
  assert.equal(mails().length,1)
 }
})
test('webhooks simultâneos resultam em uma única chamada ao Resend',async()=>{
 const {buy,event,mails}=setup()
 await buy()
 await Promise.all([event(),event({...paid,id:'evt_repeat'}),event()])
 assert.equal(mails().length,1)
})
test('Pix por pedido na loja, confirmação autenticada e download restrito',async()=>{
 const {env,buy,event,req,calls,sql}=setup()
 env.PIX_ADDRESS_KEY='chave-ficticia'
 const cookie=await buy('explica')
 assert.equal(sql.prepare('SELECT channel FROM dashboard_order_channels WHERE checkout=?').get(checkout).channel,'explica')
 const body=JSON.parse(calls[0].opts.body)
 assert.ok(calls[0].url.endsWith('/pix/qrCodes/static'))
 assert.equal(body.value,14.99)
 assert.equal(body.expirationSeconds,1800)
 assert.equal(body.allowsMultiplePayments,false)
 const status=await (await req('status',{},cookie)).json()
 assert.equal(status.state,'pending')
 assert.equal(status.pix.payload,'000201ABCDEFGHIJKLMNO123456')
 assert.equal((await req('download',{},cookie)).status,403)
 const payment={...charge,checkoutSession:null,pixQrCodeId:checkout,billingType:'PIX'}
 const hook={id:'evt_pix',event:'PAYMENT_RECEIVED',payment}
 assert.equal((await req('webhook',hook)).status,401)
 assert.equal((await event({...hook,payment:{...payment,value:0.01}})).status,422)
 assert.equal((await event(hook)).status,200)
 assert.equal((await event(hook)).status,200)
 assert.equal((await req('download',{},cookie)).status,409)
 env.payment=payment
 assert.equal(await (await req('download',{},cookie)).text(),'pingo-completo.zip')
 assert.equal((await req('download')).status,403)
 assert.ok(calls.some(c=>c.url.includes('?pixQrCodeId=')))
 await event({id:'evt_refund_pix',event:'PAYMENT_REFUNDED',payment})
 assert.equal((await req('download',{},cookie)).status,403)
})
test('a página principal e todos os canais oferecem o trio sem misturar a origem dos pedidos',async()=>{
 for(const channel of [null,'historias','explica','roca','noticias','studio','youtube','cog','invalido']){
  const {req,sql,calls}=setup()
  const config=await (await req('config'+(channel?'?canal='+channel:''),{}, {},'GET')).json()
  assert.equal(config.catalogEnabled,true,channel||'página principal')
  assert.equal(config.cogOffers,true) // Compatibilidade com versões anteriores da loja.
  const result=await req('checkout',{accepted:true,channel,offer:'trio',price:0.01})
  assert.equal(result.status,200)
  const payload=JSON.parse(calls[0].opts.body)
  assert.equal(payload.items[0].value,27.99)
  const source=channel==='invalido'?null:channel==='studio'?'noticias':channel
  const stored=source==='noticias'?'studio':source
  assert.equal(sql.prepare('SELECT channel FROM dashboard_order_channels WHERE checkout=?').get(checkout)?.channel??null,stored)
  assert.equal(payload.callback.successUrl,origin+'/?'+(source?'canal='+source+'&':'')+'pedido=retorno')
 }
})
test('o catálogo depende da configuração da loja e só aceita ofertas cadastradas',async()=>{
 const {env,req,calls}=setup()
 const config=async()=> (await req('config',{}, {},'GET')).json()
 for(const offer of ['inexistente','constructor',[]]){
  assert.equal((await req('checkout',{accepted:true,offer})).status,400)
 }
 assert.equal(calls.length,0)
 env.BOOKS.head=async()=>null
 assert.equal((await config()).catalogEnabled,false)
 env.BOOKS.head=async()=>({size:100})
 env.WEBHOOK_TOKEN=''
 assert.equal((await config()).catalogEnabled,false)
})
test('ofertas usam o preço do pedido e só entregam os arquivos adquiridos',async()=>{
 for(const [offer,amount,expected] of [
  ['ebook',1499,['ebook']],
  ['kit',999,['kit']],
  ['combo',1799,['ebook','kit']],
  ['virais',1999,['virais']],
  ['dupla',2499,['ebook','virais']],
  ['colecao',2199,['kit','virais']],
  ['trio',2799,['ebook','kit','virais']]
 ]){
  const {env,req,event,calls,sql}=setup()
  env.PIX_ADDRESS_KEY='chave-ficticia'
  const request={accepted:true,channel:'youtube',offer,price:0.01}
  if(offer!=='ebook'){
   const head=env.BOOKS.head
   env.BOOKS.head=async key=>key===(expected.includes('kit')?'kit-melhores-skills.zip':'animacoes-virais.zip')?null:head(key)
   assert.equal((await req('checkout',request)).status,503)
   assert.equal(calls.length,0)
   env.BOOKS.head=head
  }
  const response=await req('checkout',request)
  assert.equal(response.status,200)
  const cookie={Cookie:response.headers.get('Set-Cookie').split(';')[0]}
  assert.equal(JSON.parse(calls[0].opts.body).value,amount/100)
  assert.equal((await response.json()).pix.amount,amount)
  const conflicting=await req('checkout',{...request,offer:offer==='kit'?'combo':'kit'},cookie)
  assert.equal((await conflicting.json()).state,'different_pending')
  assert.equal(calls.length,1)
  const payment={...charge,checkoutSession:null,pixQrCodeId:checkout,billingType:'PIX',value:amount/100,netValue:(amount-50)/100}
  const hook={id:'evt_cog_pix',event:'PAYMENT_RECEIVED',payment}
  assert.equal((await event({...hook,payment:{...payment,value:0.01}})).status,422)
  assert.equal((await event(hook)).status,200)
  assert.equal(sql.prepare('SELECT gross FROM dashboard_sales').get().gross,amount)
  assert.equal(sql.prepare('SELECT net FROM dashboard_sales').get().net,amount-50)
  assert.equal((await req('download',{checkout,product:expected[0]},{})).status,403)
  env.payment={...payment,value:0.01}
  assert.equal((await req('download',{checkout,product:expected[0]},cookie)).status,409)
  env.payment=payment
  for(const [product,file] of [['ebook','pingo-completo.zip'],['kit','kit-melhores-skills.zip'],['virais','animacoes-virais.zip']]){
   const result=await req('download',{checkout,product},cookie)
   if(expected.includes(product)){
    assert.equal(result.status,200)
    assert.equal(await result.text(),file)
   }else assert.equal(result.status,403)
  }
 }
})
test('checkout hospedado da Cog confirma o combo, envia os dois ZIPs e preserva compras anteriores',async()=>{
 const {env,req,buy,event,calls,mails}=setup()
 const cookie=await buy('cog')
 await event()
 env.nextCheckout='a1112222-1234-1234-abcd-000000000012'
 const result=await req('checkout',{accepted:true,channel:'cog',offer:'combo'},cookie)
 assert.equal(result.status,200)
 const created=calls.findLast(call=>call.url.endsWith('/checkouts'))
 const payload=JSON.parse(created.opts.body)
 assert.equal(payload.items[0].value,17.99)
 assert.equal(payload.callback.successUrl,origin+'/?canal=cog&pedido=retorno')
 const status=await (await req('status',{checkout:env.nextCheckout},cookie)).json()
 assert.equal(status.state,'pending')
 assert.equal(status.paidOrders[0].checkout,checkout)
 env.payment={...charge,id:'pay_11112',checkoutSession:env.nextCheckout,value:17.99}
 const order={id:env.nextCheckout,items:[{quantity:1,value:17.99}]}
 assert.equal((await event({id:'evt_wrong',event:'CHECKOUT_PAID',checkout:{...order,items:[{quantity:1,value:14.99}]}})).status,422)
 assert.equal((await event({id:'evt_combo',event:'CHECKOUT_PAID',checkout:order})).status,200)
 assert.deepEqual(JSON.parse(mails().at(-1).opts.body).attachments.map(file=>file.filename),['pingo-completo.zip','kit-melhores-skills.zip'])
})
test('painel privado agrega vendas, downloads e visitas por canal sem duplicar eventos',async()=>{
 const {buy,event,env,req,sql}=setup()
 env.DASHBOARD_PASSWORD='senha-exclusiva-de-teste-longuissima'
 const api=(path,{headers={},body={}}={})=>analytics(new Request(origin+'/api/'+path,{
  method:'POST',headers:{'Content-Type':'application/json','X-Pingo':'1',Origin:origin,...headers},body:JSON.stringify(body)
 }),env)
 assert.equal((await api('admin/stats')).status,401)
 assert.equal((await api('admin/stats?canal=historias')).status,401)
 assert.equal((await api('admin/login',{body:{password:env.DASHBOARD_PASSWORD},headers:{Origin:'https://fora.example'}})).status,403)
 const login=await api('admin/login',{body:{password:env.DASHBOARD_PASSWORD}})
 assert.equal(login.status,200)
 assert.match(login.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict/)
 const headers={Cookie:login.headers.get('set-cookie').split(';')[0]}
 assert.equal((await api('admin/stats?canal=invalido',{headers})).status,400)
 const visit=await api('visit?canal=historias')
 const browser={Cookie:visit.headers.get('set-cookie').split(';')[0]}
 await api('visit?canal=historias',{headers:browser})
 await api('visit?canal=explica',{headers:browser})
 await api('visit')
 const cookie=await buy('historias')
 assert.equal((await req('checkout',{accepted:true,channel:'explica'},cookie)).status,200)
 const payment={...charge,netValue:13.99}
 env.payment=payment
 await event()
 await event({id:'event_cash',event:'PAYMENT_RECEIVED',payment})
 await event({id:'event_cash',event:'PAYMENT_RECEIVED',payment})
 await req('download',{},cookie)
 await req('download',{},cookie)
 const snapshot=await (await api('admin/stats',{headers})).json()
 assert.equal(snapshot.visitors,2)
 assert.equal(snapshot.sales.buyers,1)
 assert.equal(snapshot.sales.gross,1499)
 assert.equal(snapshot.sales.cash,1399)
 assert.equal(snapshot.sales.downloaders,1)
 assert.equal(snapshot.sales.downloads,2)
 const historias=await (await api('admin/stats?canal=historias&days=7',{headers})).json()
 const explica=await (await api('admin/stats?canal=explica&days=30',{headers})).json()
 assert.equal(historias.visitors,1)
 assert.deepEqual(historias.sales,snapshot.sales)
 assert.deepEqual(historias.chart,snapshot.chart)
 assert.equal(explica.visitors,1)
 assert.equal(explica.sales.buyers,0)
 assert.deepEqual(explica.chart,[])
 await event({id:'event_refund_partial',event:'PAYMENT_PARTIALLY_REFUNDED',payment:{...payment,refundedValue:2}})
 assert.equal((await (await api('admin/stats',{headers})).json()).sales.cash,1199)
 await event({id:'event_refund_full',event:'PAYMENT_REFUNDED',payment})
 sql.exec('DELETE FROM orders')
 const persisted=await (await api('admin/stats',{headers})).json()
 assert.equal(persisted.sales.cash,0)
 assert.equal(persisted.sales.buyers,1)
 assert.equal(persisted.sales.downloads,2)
 assert.equal(persisted.sales.adjusted,1)
 assert.deepEqual((await (await api('admin/stats?canal=historias',{headers})).json()).sales,persisted.sales)
})

test('migração preserva os canais antigos e atribui visitas e compras aos novos links',async()=>{
 for(const channel of ['roca','noticias','youtube']){
  const {buy,event,env,sql}=setup({legacyChannels:true})
  env.DASHBOARD_PASSWORD='senha-exclusiva-de-teste-longuissima'
  const api=(path,body={},cookie)=>analytics(new Request(origin+'/api/'+path,{
   method:'POST',headers:{Origin:origin,'X-Pingo':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)
  }),env)
  const oldVisit=await api('visit?canal=historias')
  const visitor=oldVisit.headers.get('set-cookie').split(';')[0]
  sql.exec("INSERT INTO dashboard_order_channels VALUES('old-order','explica')")
  sql.exec(readFileSync(new URL('../migrations/0001_dashboard_channels.sql',import.meta.url),'utf8'))
  if(channel==='youtube'){
   assert.equal((await api('visit?canal=noticias',{},visitor)).status,204)
   sql.exec(readFileSync(new URL('../migrations/0002_youtube_channel.sql',import.meta.url),'utf8'))
  }
  assert.equal(sql.prepare("SELECT channel FROM dashboard_order_channels WHERE checkout='old-order'").get().channel,'explica')
  if(channel==='noticias')assert.equal((await api('visit?canal=studio',{},visitor)).status,204)
  assert.equal((await api('visit?canal='+channel,{},visitor)).status,204)
  await buy(channel)
  await event()
  const login=await api('admin/login',{password:env.DASHBOARD_PASSWORD})
  const session=login.headers.get('set-cookie').split(';')[0]
  const stats=async key=>{
   const {sales,visitors,chart}=await (await api('admin/stats'+(key?'?canal='+key:''),{},session)).json()
   return {sales,visitors,chart}
  }
  for(const key of [null,channel]){
   const report=await stats(key)
   assert.equal(report.visitors,1)
   assert.equal(report.sales.buyers,1)
  }
  if(channel==='noticias')assert.deepEqual(await stats('studio'),await stats('noticias'))
  const history=await stats('historias')
  assert.equal(history.visitors,1)
  assert.equal(history.sales.buyers,0)
  if(channel==='youtube'){
   const noticias=await stats('noticias')
   assert.equal(noticias.visitors,1)
   assert.equal(noticias.sales.buyers,0)
  }
 }
})
