import {shop} from '../../lib/shop.js'
import {analytics} from '../../lib/analytics.js'

export const onRequest = context => {
 const {request,env}=context
 const path=new URL(request.url).pathname
 if(path==='/api/visit'||path.startsWith('/api/admin/')){
  return analytics(request,env).catch(()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}}))
 }
 return shop(request,env,fetch,task=>context.waitUntil(task))
}
