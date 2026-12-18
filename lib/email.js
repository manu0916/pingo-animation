// No customer address, checkout URL or file contents are logged or stored in D1.
import {offers,products} from '../public/offers.js'

const validEmail = s => typeof s==='string' && s.length<=254 &&
 /^[a-z0-9_+.-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(s) && !s.includes('..')

export function mailReady(env){
 return Boolean(env.RESEND_API_KEY && validEmail(env.MAIL_FROM) && validEmail(env.SUPPORT_EMAIL) &&
  (env.ASAAS_MODE==='sandbox' ? validEmail(env.MAIL_TEST_TO) :
   env.ASAAS_MODE==='production' && !/@resend\.dev$/i.test(env.MAIL_FROM)))
}

// Also works on existing installations with the original orders schema.
export const mailSchema = `CREATE TABLE IF NOT EXISTS mail_jobs (
 checkout TEXT PRIMARY KEY REFERENCES orders(checkout) ON DELETE CASCADE,
 mode TEXT NOT NULL, created INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
 next_at INTEGER NOT NULL DEFAULT 0, recipient_hash TEXT,
 provider_id TEXT, last_error TEXT
)`

export function enqueue(db,mode,checkout,now){
 return db.prepare(`INSERT OR IGNORE INTO mail_jobs(checkout,mode,created)
 SELECT checkout,mode,? FROM orders WHERE mode=? AND checkout=? AND state='paid'`).bind(now,mode,checkout)
}

function encode(bytes){
 if(typeof bytes.toBase64==='function')return bytes.toBase64()
 // 24 KiB chunks are multiples of three, so padding occurs only on the last one.
 const parts=[]
 for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
 return parts.join('')
}
function check(condition,code,manual=false){
 if(!condition)throw Object.assign(new Error('delivery'),{code,manual})
}

function message(env,to,offerId,attachments){
 const test=env.ASAAS_MODE==='sandbox'
 const ebook=offerId==='ebook'
 const title=test?'Teste de entrega • Pingo Studio':ebook?'Seu e-book e a superskill de animação':offers[offerId].name
 const intro=test?'Esta é uma simulação do Pingo Studio. O anexo contém somente o primeiro capítulo em PDF.':
  ebook?'Pagamento confirmado! Seu e-book Vídeos com IA e a superskill de animação estão juntos no arquivo pingo-completo.zip.':
   'Pagamento confirmado! Os arquivos da sua compra estão anexados a este e-mail.'
 const how=test?'Abra amostra.pdf e confira se recebeu as seis páginas da amostra.':
  ebook?'Extraia o ZIP no celular ou computador. Abra Videos-com-IA.pdf para ler o livro e LEIA-PRIMEIRO.txt para usar a superskill. Você pode copiar Superskill.txt na sua IA ou instalar a pasta em um aplicativo compatível.':
  offers[offerId].products.includes('virais')?'Extraia os arquivos ZIP. Abra Animacoes Virais.pdf e use o botão de cada página para baixar a referência correspondente.':
   'Extraia os arquivos ZIP. No kit, abra Guia-das-Melhores-Skills.html no navegador para ver os links oficiais e o passo a passo de instalação.'
 const backup='Você também pode baixar pelo botão “Minha compra” no navegador da compra por 7 dias a partir do pedido.'
 const support='Se precisar de ajuda, responda a esta mensagem ou escreva para '+env.SUPPORT_EMAIL+'.'
 return {
  from:'Pingo Studio <'+env.MAIL_FROM+'>',to:[to],reply_to:env.SUPPORT_EMAIL,subject:title,
  text:[title,intro,how,backup,env.SITE_ORIGIN,support].join('\n\n'),
  html:`<!doctype html><html lang="pt-BR"><body style="margin:0;background:#edf4fb;color:#102445;font:16px/1.6 Arial,sans-serif">
  <div style="max-width:560px;margin:24px auto;background:white;border-radius:18px;overflow:hidden">
  <div style="background:#081834;color:#ffcf34;padding:24px 28px;font-size:21px"><b>Pingo Studio</b></div>
  <div style="padding:8px 28px 24px"><h1 style="font-size:25px;line-height:1.2">${title}</h1>
  <p>${intro}</p><p>${how}</p><p>${backup}</p>
  <p><a style="display:inline-block;padding:10px 18px;background:#ffcf34;color:#071027;text-decoration:none;border-radius:10px" href="${env.SITE_ORIGIN}/"><b>Abrir a loja</b></a></p>
  <p style="font-size:14px">${support}</p></div></div></body></html>`,
  attachments
 }
}

// Claim before doing any I/O. A single job covers duplicate events and worker retries.
export async function deliver(ctx,checkout){
 const {env,send,asaas,charge,hash}=ctx
 const db=env.DB,mode=env.ASAAS_MODE,now=Math.floor(Date.now()/1000)
 if(!mailReady(env))return
 const job=await db.prepare(`UPDATE mail_jobs SET state='sending',attempts=attempts+1,next_at=?
  WHERE checkout=? AND mode=? AND state IN ('queued','sending') AND next_at<=?
  AND EXISTS(SELECT 1 FROM orders o WHERE o.checkout=mail_jobs.checkout AND o.mode=mail_jobs.mode AND o.state='paid')
  RETURNING *`).bind(now+90,checkout,mode,now).first()
 if(!job)return
 let stage='payment'
 try{
  // Limit retries to the lifetime of the provider's deduplication key.
  check(now-job.created<23*3600 && job.attempts<=8,'expired',true)
  const order=await db.prepare('SELECT checkout,offer,amount FROM orders WHERE checkout=? AND mode=? AND state=\'paid\'').bind(checkout,mode).first()
  check(order,'order_changed',true)
  const p=await charge(order)
  check(p,'unconfirmed')
  let to=env.MAIL_TEST_TO
  if(mode==='production'){
   stage='customer_lookup'
   check(typeof p.customer==='string' && /^[a-zA-Z0-9_-]{5,100}$/.test(p.customer),'customer_missing')
   const customer=await asaas('/customers/'+encodeURIComponent(p.customer))
   check(customer.id===p.customer && !customer.deleted && validEmail(customer.email),'customer_email')
   to=customer.email
  }
  const recipientHash=await hash(checkout+'|'+to.toLowerCase())
  check(!job.recipient_hash||job.recipient_hash===recipientHash,'recipient_changed',true)
  stage='attachment'
  const keys=mode==='production'?offers[order.offer].products.map(product=>products[product].file):['amostra.pdf']
  const attachments=[]
  let total=0
  for(const key of keys){
   const file=await env.BOOKS.get(key)
   check(file?.size>0 && total+file.size<=8*1024*1024,'attachment_size')
   total+=file.size
   const bytes=new Uint8Array(await file.arrayBuffer())
   const magic=mode==='production'?[80,75,3,4]:[37,80,68,70]
   check(magic.every((b,i)=>bytes[i]===b),'attachment_format',true)
   attachments.push({filename:key,content:encode(bytes)})
  }
  const body=JSON.stringify(message(env,to,order.offer,attachments))
  stage='order_check'
  const ok=await db.prepare(`UPDATE orders SET payment=? WHERE checkout=? AND mode=? AND state='paid'
   AND (payment IS NULL OR payment=?)`).bind(p.id,checkout,mode,p.id).run()
  check(ok.meta.changes===1,'order_changed',true)
  const held=await db.prepare(`UPDATE mail_jobs SET recipient_hash=? WHERE checkout=? AND mode=? AND attempts=? AND state='sending'
   AND EXISTS(SELECT 1 FROM orders WHERE checkout=? AND state='paid')`).bind(recipientHash,checkout,mode,job.attempts,checkout).run()
  check(held.meta.changes===1,'order_changed',true)
  stage='resend_request'
  const response=await send('https://api.resend.com/emails',{
   method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
    'Idempotency-Key':'pingo-'+mode+'-'+checkout},body
  })
  check(response.ok,'resend_'+response.status)
  const result=await response.json()
  check(typeof result.id==='string' && result.id.length>0,'resend_id')
  stage='save_receipt'
  await db.prepare(`UPDATE mail_jobs SET state='accepted',provider_id=?,last_error=NULL WHERE checkout=? AND mode=?`).bind(result.id,checkout,mode).run()
 }catch(e){
  const reason=e.message==='delivery'?e.code:stage
  const manual=e.manual===true || job.attempts>=8
  const delay=[5,60,180,600,1800,3600,7200,14400][job.attempts-1]||60
  await db.prepare(`UPDATE mail_jobs SET state=?,next_at=?,last_error=?
   WHERE checkout=? AND mode=? AND attempts=? AND state='sending'`).bind(manual?'review':'queued',now+delay,reason,checkout,mode,job.attempts).run()
  if(!manual && job.attempts===1)return 'retry'
 }
}

export async function retryDue(ctx){
 const {env}=ctx
 const due=await env.DB.prepare(`SELECT j.checkout FROM mail_jobs j JOIN orders o ON j.checkout=o.checkout
  WHERE j.mode=? AND j.state IN ('queued','sending') AND j.next_at<=? AND o.state='paid'
  ORDER BY j.next_at LIMIT 3`).bind(env.ASAAS_MODE,Math.floor(Date.now()/1000)).all()
 for(const row of due.results)await deliver(ctx,row.checkout)
 return due.results.length
}
