// Optional separate Cloudflare Worker. No public HTTP handler and no Asaas/Resend keys.
export default {
 async scheduled(event,env){
  const url=new URL(env.SITE_ORIGIN)
  if(url.protocol!=='https:' || url.origin!==env.SITE_ORIGIN || !env.MAIL_RETRY_TOKEN)throw Error('Invalid configuration')
  const r=await fetch(url.origin+'/api/mail-retry',{
   method:'POST',redirect:'manual',headers:{'X-Mail-Retry':env.MAIL_RETRY_TOKEN}
  })
  if(!r.ok)throw Error('Retry HTTP '+r.status)
 }
}
