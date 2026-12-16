import {channels,dashboardChannel} from '../channels.js'

const el=id=>document.getElementById(id)
const fmt=new Intl.NumberFormat('pt-BR')
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const tz='America/Sao_Paulo'
const dateCode=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'})
const displayDay=new Intl.DateTimeFormat('pt-BR',{timeZone:tz,day:'2-digit',month:'2-digit'})
const displayTime=new Intl.DateTimeFormat('pt-BR',{timeZone:tz,dateStyle:'short',timeStyle:'short'})
const params=new URLSearchParams(location.search)
const channel=dashboardChannel(params.get('canal'))
const range=el('range')
const views=document.querySelector('.views')
if(['7','30'].includes(params.get('dias')))range.value=params.get('dias')

function viewUrl(key){
 const url=new URL('/admin/',location.origin)
 if(key)url.searchParams.set('canal',key)
 if(range.value!=='all')url.searchParams.set('dias',range.value)
 return url.pathname+url.search
}
const links=new Map()
for(const [key,label] of [[null,'Visão geral'],...channels]){
 const link=document.createElement('a')
 link.textContent=label
 link.href=viewUrl(key)
 if(key===channel)link.setAttribute('aria-current','page')
 links.set(key,link)
 views.append(link)
}
if(channel){
 const title=channels.get(channel)
 el('view-title').textContent=title
 el('view-description').textContent='Visitas, vendas e entregas do link deste canal'
 document.title=title==='Pingo Studio'?'Pingo Studio · Painel de vendas':title+' · Pingo Studio'
 const publicUrl=new URL('/',location.origin)
 publicUrl.searchParams.set('canal',channel)
 el('public-link').value=publicUrl.href
 el('share').hidden=false
}
let activeRequest=0
async function api(path,body={}){
 const response=await fetch('/api/admin/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Pingo':'1'},body:JSON.stringify(body),cache:'no-store'})
 if(!response.ok)throw Object.assign(new Error('dashboard'),{status:response.status})
 return response.json()
}
function loggedIn(active){
 el('dashboard').hidden=!active
 el('sign-in').hidden=active
 el('logout').hidden=!active
}
function notice(message=''){el('notice').textContent=message}
function render(data){
 const s=data.sales
 el('gross').textContent=money.format((s.gross||0)/100)
 el('cash').textContent=money.format((s.cash||0)/100)
 el('visitors').textContent=fmt.format(data.visitors)
 el('buyers').textContent=fmt.format(s.buyers)
 el('downloaders').textContent=fmt.format(s.downloaders||0)
 const downloads=s.downloads||0
 el('delivery-detail').textContent=fmt.format(downloads)+(downloads===1?' download no total':' downloads no total')
 const detail=['Atualizado em '+displayTime.format(data.generatedAt*1000)]
 if(s.awaiting)detail.push(fmt.format(s.awaiting)+(s.awaiting===1?' pedido aguardando conciliação do líquido':' pedidos aguardando conciliação do líquido'))
 if(s.adjusted)detail.push(fmt.format(s.adjusted)+(s.adjusted===1?' pedido com ajuste no caixa':' pedidos com ajustes no caixa'))
 el('timestamp').textContent=detail.join(' · ')
 const groups=new Map(data.chart.map(d=>[d.day,d.count]))
 const max=Math.max(1,...groups.values())
 const bars=[]
 for(let i=6;i>=0;i--){
  const t=(data.generatedAt-i*86400)*1000
  const count=groups.get(dateCode.format(t))||0
  const item=document.createElement('li')
  const amount=document.createElement('b')
  amount.textContent=fmt.format(count)
  const track=document.createElement('div')
  track.className='track'
  track.setAttribute('aria-hidden','true')
  const bar=document.createElement('div')
  bar.className='bar'
  bar.style.height=String(count/max*100)+'%'
  track.append(bar)
  const day=document.createElement('span')
  day.textContent=displayDay.format(t)
  item.append(amount,track,day)
  bars.push(item)
 }
 el('chart').replaceChildren(...bars)
}
async function load(sync=false){
 const attempt=++activeRequest
 el('refresh').disabled=true
 el('retry').hidden=true
 notice(sync?'Atualizando indicadores…':'Carregando painel…')
 try{
  const params=new URLSearchParams({days:range.value})
  if(channel)params.set('canal',channel)
  if(sync)params.set('sync','1')
  const data=await api('stats?'+params)
  if(attempt!==activeRequest)return
  render(data)
  loggedIn(true)
  notice()
 }catch(error){
  if(attempt!==activeRequest)return
  if(error.status===401){loggedIn(false);notice()}
  else{
   const visible=!el('dashboard').hidden
   el('retry').hidden=visible
   const message=error.status===429?'Aguarde alguns minutos antes de atualizar de novo.':'Não foi possível carregar os indicadores agora.'
   notice(message+(visible?' Os números exibidos são da última consulta.':''))
  }
 }finally{
  if(attempt===activeRequest)el('refresh').disabled=false
 }
}
el('login').addEventListener('submit',async e=>{
 e.preventDefault()
 const button=e.currentTarget.querySelector('button')
 button.disabled=true
 try{
  await api('login',{password:el('password').value})
  el('password').value=''
  await load()
 }catch(error){
  notice(error.status===429?'Muitas tentativas. Tente novamente em alguns minutos.':error.status===401?'A senha não confere.':'Não foi possível entrar agora.')
 }finally{button.disabled=false}
})
el('logout').addEventListener('click',async()=>{
 try{await api('logout');++activeRequest;loggedIn(false);notice()}
 catch{notice('Não foi possível sair agora.')}
})
el('refresh').addEventListener('click',()=>load(true))
el('retry').addEventListener('click',()=>load())
range.addEventListener('change',()=>{
 history.replaceState(null,'',viewUrl(channel))
 for(const [key,link] of links)link.href=viewUrl(key)
 load()
})
el('copy-link').addEventListener('click',async()=>{
 const input=el('public-link')
 try{
  await navigator.clipboard.writeText(input.value)
  el('copy-status').textContent='Link copiado.'
 }catch{
  input.focus()
  input.select()
  el('copy-status').textContent='Link selecionado. Use o comando Copiar.'
 }
})
load()
