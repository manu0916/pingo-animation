import { shop } from '../../lib/shop.js'
export const onRequest = ({request,env}) => shop(request,env)
