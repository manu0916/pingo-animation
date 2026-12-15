import { shop } from '../../lib/shop.js'
export const onRequest = context => shop(context.request,context.env,fetch,task=>context.waitUntil(task))
