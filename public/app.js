import {dashboardChannel} from './channels.js'
import {offers,products,brl} from './offers.js'

const channel=dashboardChannel(new URLSearchParams(location.search).get('canal'))
// Throttle each link independently so each channel can record a visit.
const visitHour=Math.floor(Date.now()/3600000)
function markVisit(){
 const key='pingo-visit-hour'+(channel?'-'+channel:'')
 try{if(localStorage.getItem(key)===String(visitHour))return}catch{}
 fetch('/api/visit'+(channel?'?canal='+channel:''),{method:'POST',headers:{'X-Pingo':'1'},keepalive:true}).then(r=>{
  if(r.ok){try{localStorage.setItem(key,String(visitHour))}catch{}}
 }).catch(()=>{})
}
if(document.visibilityState==='visible')markVisit()
else document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')markVisit()},{once:true})

const $=selector=>document.querySelector(selector)
const all=selector=>[...document.querySelectorAll(selector)]
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const player=$('#play')
const motion=[
 $('.float').animate([{transform:'translateY(0)'},{transform:'translateY(-2.7%) rotate(2deg)'},{transform:'translateY(0)'}],{duration:4000,iterations:3,easing:'ease-in-out'}),
 ...all('.spark').map((el,i)=>el.animate([{transform:'scale(1)'},{transform:'rotate(45deg) scale(.56)'},{transform:'scale(1)'}],{duration:i%2?3000:4000,iterations:i%2?4:3,easing:'ease-in-out'}))
]
function paint(){
 const t=Math.min(12,(motion[0].currentTime||0)/1000)
 $('progress').value=t
 $('#time').textContent='00:'+String(Math.floor(t)).padStart(2,'0')
 const paused=motion[0].playState!=='running'
 player.classList.toggle('stopped',paused)
 player.setAttribute('aria-label',paused?'Reproduzir animação':'Pausar animação')
 if(!paused) frame=requestAnimationFrame(paint)
}
let frame
function toggle(pause){
 cancelAnimationFrame(frame)
 motion.forEach(m=>pause?m.pause():m.play())
 paint()
}
player.onclick=()=>toggle(motion[0].playState==='running')
toggle(reduce.matches)
reduce.onchange=()=>toggle(reduce.matches)
if(!reduce.matches){
 const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
  if(!entry.isIntersecting)return
  observer.unobserve(entry.target)
  if(!reduce.matches)entry.target.animate([{opacity:.2,transform:'translateY(26px)'},{opacity:1,transform:'none'}],{duration:550,easing:'ease-out'})
 }))
 all('.reveal').forEach(el=>observer.observe(el))
}
const viewer=$('#viewer'),panel=$('#panel'),body=$('#body')
let page=1
function showPage(n){
 page=Math.max(1,Math.min(6,n))
 for(const img of all('.page img,#viewer img')){
  img.src='/pagina-'+page+'.jpg'
  img.alt='Amostra de Vídeos com IA, página '+page
 }
 all('.number').forEach(el=>el.textContent=page+' / 6')
 all('[data-step]').forEach(el=>el.disabled=page===1&&el.dataset.step==='-1'||page===6&&el.dataset.step==='1')
}
showPage(1)
all('[data-step]').forEach(el=>el.onclick=()=>showPage(page+Number(el.dataset.step)))
$('.page').onclick=()=>viewer.showModal()
viewer.onkeydown=e=>{
 if(e.key==='ArrowLeft')showPage(page-1)
 if(e.key==='ArrowRight')showPage(page+1)
}
all('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close())
all('dialog').forEach(el=>el.onclick=e=>{if(e.target===el&&e.clientX<el.getBoundingClientRect().left)el.close()})
let config={},seq=0
let selections={ebook:true,kit:false}
const comboSavings=brl(offers.ebook.cents+offers.kit.cents+offers.virais.cents-offers.trio.cents)
const cfg=fetch('/api/config'+(channel==='cog'?'?canal=cog':''),{cache:'no-store'})
 .then(r=>r.ok?r.json():{}).then(v=>{
  config=v
  if(v.cogOffers){
   $('#virais').hidden=false
   for(const el of all('[data-cog-label]'))el.textContent='Ver opções de compra '
   $('[data-combo-price]').textContent=brl(offers.trio.cents)
   $('[data-combo-savings]').textContent=comboSavings
   $('#cog-combo').hidden=false
   $('#cog-combo-footer').hidden=false
   $('#cog-offers-summary').hidden=false
  }
 }).catch(()=>{})
function node(tag,text,cls=''){
 const el=document.createElement(tag)
 el.textContent=text
 el.className=cls
 body.append(el)
 return el
}
function action(text,fn,cls='buy'){
 const btn=node('button',text,cls)
 btn.onclick=fn
 return btn
}
function openPanel(title){
 $('#title').textContent=title
 body.replaceChildren()
 if(!panel.open)panel.showModal()
 panel.scrollTop=0
}
function contact(){
 const s=config.seller
 if(!s)return
 node('p',[s.name,s.id,s.address].join(' • '),'seller')
 node('a',s.email).href='mailto:'+s.email
}
function info(back=false){
 openPanel('Termos e privacidade')
 node('p',config.cogOffers?`${products.ebook.name} por ${brl(offers.ebook.cents)}, ${products.kit.name} por ${brl(offers.kit.cents)} ou os dois por ${brl(offers.combo.cents)}. Animações Virais custa R$ 19,99, com o kit R$ 21,99, com Vídeos com IA e SuperSkill R$ 24,99 ou com ambos R$ 27,99. As referências são para estudo e não incluem licença de republicação. O kit inclui o guia em português e links oficiais de instalação. As skills de terceiros seguem os termos de cada autor. O e-book e a SuperSkill são para uso pessoal.`:
  'R$ 14,99 pelo e-book Vídeos com IA e pela superskill de animação para uso pessoal. Não inclui ferramentas, assinaturas ou licença de revenda. Você pode aplicar os exercícios em seus próprios projetos.')
 node('p','Após a confirmação, faça o download pelo mesmo navegador em até 7 dias a partir do pedido. Salve os arquivos da sua compra. Para recuperar acesso ou solicitar cancelamento, informe ao suporte o identificador da compra, sem enviar dados do cartão. Você pode exercer o direito de arrependimento em até 7 dias do recebimento.')
 node('p','O Asaas processa o pagamento. A loja usa um cookie essencial por 7 dias. Um identificador de navegador com duração de até um ano ajuda a contar visitantes, sem usar o nome do comprador. A loja registra na Cloudflare referências de pedido, confirmação, número de downloads e um identificador protegido de sessão. Limites temporários por rede ajudam a prevenir abuso. A limpeza dos registros da loja acontece nas novas compras após 30 dias.')
 if(config.emailEnabled)node('p','Quando a entrega por e-mail está ativa, consultamos o cadastro do pagador no Asaas e enviamos o pacote pelo Resend. Registramos o estado do envio e um identificador protegido do destinatário.')
 node('p','Para atendimento ou pedidos sobre seus dados, use o contato do vendedor.')
 contact()
 if(!config.seller)node('p','Loja em preparação. Atendimento e vendas ainda não disponíveis.')
 if(back)action('Voltar à compra',buy)
}
async function call(route,data={}){
 const r=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Pingo':'1'},body:JSON.stringify(data),cache:'no-store'})
 if(!r.ok)throw new Error(r.status===429?'Muitas tentativas. Aguarde dez minutos antes de tentar de novo.':'Não foi possível confirmar agora. Tente novamente em alguns minutos ou fale com o suporte.')
 return route==='download'?r.blob():r.json()
}
function fail(e){
 openPanel('Verifique sua compra')
 node('p',e.message)
 node('p','Se você já pagou, não faça um novo pagamento.')
 action('Consultar pedido',()=>order())
 contact()
}
function offline(){
 openPanel('Vendas em breve')
 node('p','O pagamento ainda não está disponível. Nenhuma cobrança foi feita. Enquanto isso, você já pode ler o primeiro capítulo.')
 action('Ver amostra gratuita',()=>{panel.close();location.hash='amostra'})
 contact()
}
async function buy(initialOffer){
 ++seq
 await cfg
 if(!config.ready)return offline()
 if(config.cogOffers&&Object.hasOwn(offers,initialOffer))selections=Object.fromEntries(offers[initialOffer].products.map(id=>[id,true]))
 openPanel(config.cogOffers?'Sua compra':'Vídeos com IA')
 const choices=[]
 let summary,comboNote,total
 if(config.cogOffers){
  const group=node('fieldset','','offer-list')
  const legend=document.createElement('legend')
  legend.textContent='Escolha seus produtos'
  group.append(legend)
  for(const id of ['ebook','kit','virais']){
   const label=document.createElement('label')
   const input=document.createElement('input')
   input.type='checkbox'
   input.checked=selections[id]
   const detail=document.createElement('span')
   const name=document.createElement('strong')
   name.textContent=offers[id].name
   const description=document.createElement('small')
   description.textContent=id==='virais'?'40 vídeos de referência + 80 prompts':id==='ebook'?'52 páginas + SuperSkill de animação':'Guia em português com exemplos e links oficiais'
   detail.append(name,description)
   const price=document.createElement('strong')
   price.className='offer-price'
   price.textContent=brl(offers[id].cents)
   label.append(input,detail,price)
   group.append(label)
   choices.push(input)
   input.onchange=()=>{selections[id]=input.checked;update()}
  }
  summary=node('div','','offer-summary')
  summary.setAttribute('role','status')
  comboNote=document.createElement('div')
  comboNote.className='combo-note'
  const badge=document.createElement('strong')
  badge.className='combo-badge'
  badge.textContent='Melhor oferta'
  const savings=document.createElement('span')
  savings.textContent='Você economiza '+comboSavings
  comboNote.append(badge,savings)
  total=document.createElement('p')
  total.className='offer-total'
  summary.append(comboNote,total)
 }
 if(!config.cogOffers){
  node('p',config.pixEnabled?'E-book de 52 páginas + superskill de animação por R$ 14,99 via Pix.':'E-book de 52 páginas + superskill de animação por R$ 14,99 à vista. Pix ou cartão de crédito no Asaas.')
  node('p','Após a confirmação, baixe os arquivos em “Minha compra” neste navegador em até 7 dias a partir do pedido.')
  if(!config.pixEnabled && config.emailEnabled && config.mode==='production')node('p','Também enviaremos os arquivos ao e-mail informado no Asaas.')
  contact()
 }
 if(config.mode==='sandbox')node('p','TESTE • Pagamento simulado. O download libera apenas a amostra.')
 const label=node('label','')
 const check=document.createElement('input')
 check.type='checkbox'
 const span=document.createElement('span')
 const terms=document.createElement('button')
 terms.textContent='termos e aviso de privacidade'
 terms.onclick=e=>{e.preventDefault();info(true)}
 span.append('Li e aceito os ',terms,'.')
 label.append(check,span)
 const selected=()=>!config.cogOffers?'ebook':Object.keys(offers).find(id=>Object.keys(products).every(p=>Boolean(selections[p])===offers[id].products.includes(p)))
 const paymentLabel=config.pixEnabled?'Gerar Pix':'Ir ao Asaas'
 const btn=action(paymentLabel,async()=>{
  const offer=selected()
  btn.disabled=true
  check.disabled=true
  choices.forEach(input=>input.disabled=true)
  btn.textContent='Preparando pagamento…'
  try{
   const result=await call('checkout',{accepted:true,channel,offer})
   if(result.state==='different_pending'){
    openPanel('Você tem um pedido aberto')
    node('p','Pedido em aberto de '+offers[result.offer].name+' por '+brl(result.amount)+'. Para escolher outros itens, aguarde esse pedido expirar.')
    action('Ver pedido aberto',()=>order(0,++seq,result.checkout))
    return contact()
   }
   if(result.state||result.pix)return order(0,++seq,result.checkout)
   const dest=new URL(result.url)
   if(!['https://asaas.com','https://sandbox.asaas.com'].includes(dest.origin))throw Error('Destino inválido.')
   const saved=await call('status',{checkout:result.checkout})
   if(saved.state!=='pending')throw Error('Permita cookies deste site antes de pagar. O pedido não pôde ser recuperado.')
   location.assign(dest.href)
  }catch(e){fail(e)}
 })
 if(config.cogOffers){
  if(!config.pixEnabled)node('p','Pagamento à vista via Pix ou cartão de crédito no Asaas.')
  node('p','Após pagar, baixe os arquivos em “Minha compra” neste navegador em até 7 dias.')
  if(!config.pixEnabled && config.emailEnabled && config.mode==='production')node('p','Também enviaremos os arquivos ao e-mail informado no Asaas.')
  contact()
 }
 function update(){
  const offer=selected()
  const price=offer?brl(offers[offer].cents):null
  if(summary){
   const items=offers[offer]?.products||[]
   const isCombo=items.length>1
   if(isCombo){
    comboNote.firstChild.textContent=offer==='trio'?'Melhor oferta':'Combo'
    comboNote.lastChild.textContent='Você economiza '+brl(items.reduce((n,id)=>n+offers[id].cents,0)-offers[offer].cents)
   }
   comboNote.hidden=!isCombo
   summary.classList.toggle('offer-summary-highlight',isCombo)
   total.textContent=price?'Total '+price:'Selecione pelo menos um produto.'
  }
  btn.textContent=price?paymentLabel+' • '+price:paymentLabel
  btn.disabled=!check.checked||!offer
 }
 check.onchange=update
 update()
}
async function download(e,checkout,product){
 e.target.disabled=true
 try{
  const blob=await call('download',{checkout,product})
  const a=document.createElement('a')
  a.download=config.mode==='production'?products[product].file:'Amostra-teste.pdf'
  a.href=URL.createObjectURL(blob);a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  node('p','Confira a pasta de downloads do navegador.')
 }catch(err){fail(err)}finally{e.target.disabled=false}
}
function showPix(pix,checkout){
 const amount=brl(pix.amount??offers.ebook.cents)
 openPanel('Pague '+amount+' com Pix')
 node('p','Escaneie no app do banco ou copie o código.')
 const img=node('img','','pix-qr')
 img.alt='QR Code Pix para pagar '+amount
 img.src='data:image/'+(pix.image.startsWith('/9j/')?'jpeg':'png')+';base64,'+pix.image
 const field=node('textarea','','pix-code')
 field.setAttribute('aria-label','Código Pix Copia e Cola')
 field.readOnly=true
 field.value=pix.payload
 const copy=action('Copiar código Pix',async()=>{
  try{await navigator.clipboard.writeText(pix.payload);copy.textContent='Código copiado'}
  catch{field.focus();field.select();copy.textContent='Copie o código selecionado'}
 })
 node('p','Aguardando pagamento. O download libera aqui após a confirmação.')
 action('Verificar pagamento',()=>order(0,++seq,checkout),'outline')
}
function paidDownloads(paidOrders,activeOrder){
 const list=activeOrder?[activeOrder,...paidOrders]:paidOrders
 const available=new Map()
 for(const entry of list){
  for(const product of offers[entry.offer].products){
   if(!available.has(product))available.set(product,entry.checkout)
  }
 }
 if(config.mode==='sandbox'&&list.length){
  const entry=list[0]
  action('Baixar amostra de teste',e=>download(e,entry.checkout,offers[entry.offer].products[0]),'outline')
 }else{
  for(const [product,checkout] of available)action(products[product].download,e=>download(e,checkout,product),'outline')
 }
}
async function order(attempt=0,id=++seq,checkout){
 await cfg
 if(!config.ready)return offline()
 if(!attempt)openPanel('Consultando pedido…')
 try{
  const {state,mail,pix,order:activeOrder,paidOrders=[]}=await call('status',{checkout})
  if(id!==seq||!panel.open)return
  if(state==='paid'){
   openPanel('Pagamento confirmado')
   node('p',config.mode==='sandbox'?'Simulação concluída. A amostra de teste está disponível.':'Baixe e extraia os arquivos da sua compra.')
   if(!config.pixEnabled && config.emailEnabled && config.mode==='production'){
    if(mail==='accepted')node('p','O serviço de e-mail aceitou o envio. Confira a caixa de entrada e o spam do endereço usado no Asaas.')
    else if(mail==='review'||mail==='unavailable')node('p','A entrega por e-mail precisa de atendimento. Baixe agora ou fale com o suporte abaixo.')
    else node('p','Estamos preparando o envio para o e-mail do Asaas. Você já pode baixar aqui.')
   }
   paidDownloads(paidOrders,activeOrder)
  }else if(state==='pending'&&pix){
   if(!attempt || !$('.pix-qr')){
    showPix(pix,activeOrder?.checkout)
    paidDownloads(paidOrders)
    contact()
   }
   const remaining=Math.max(0,pix.expires*1000-Date.now())
   if(attempt<185)setTimeout(()=>{if(seq===id&&panel.open)order(attempt+1,id,activeOrder?.checkout)},Math.min(10000,Math.max(5000,remaining)))
   return
  }else if(state==='legacy_pending'){
   openPanel('Você tem um pedido aberto')
   node('p','Se já pagou no Asaas, aguarde a confirmação. Se ainda não pagou, gere o Pix aqui e use apenas o novo código.')
   action('Ainda não paguei. Gerar Pix',async e=>{
    e.currentTarget.disabled=true
    try{
     const previousOffer=activeOrder?.offer??'ebook'
     const result=await call('checkout',{accepted:true,replaceLegacy:true,channel:previousOffer==='ebook'?channel:'cog',offer:previousOffer})
     await order(0,++seq,result.checkout)
    }catch(err){fail(err)}
   })
   action('Verificar pagamento',()=>order(0,++seq,checkout),'outline')
  }else if(state==='expired'){
   openPanel('Seu Pix expirou')
   node('p','Se já pagou, aguarde a confirmação e consulte o pedido. Se ainda não pagou, gere um novo Pix.')
   action('Gerar novo Pix',buy)
  }else if(state==='pending'){
   openPanel('Aguardando confirmação')
   node('p','Se você já pagou, aguarde a atualização ou consulte “Minha compra” mais tarde. Não pague novamente.')
   if(attempt<10)setTimeout(()=>{if(seq===id&&panel.open)order(attempt+1,id,activeOrder?.checkout)},5000)
   else action('Atualizar pedido',()=>order(0,++seq,checkout))
   if(attempt===0)action('Voltar à loja',()=>panel.close(),'outline')
  }else{
   openPanel('Minha compra')
   node('p',state==='closed'?'Este checkout foi cancelado ou expirou.':state==='revoked'?'O acesso foi suspenso. Entre em contato com o atendimento.':'Não encontramos uma compra ativa neste navegador. Se já pagou, abra o navegador usado na compra ou fale com o suporte.')
   if(state==='closed')action('Novo checkout',buy)
  }
  if(state!=='paid')paidDownloads(paidOrders)
  contact()
 }catch(e){fail(e)}
}
panel.onclose=()=>seq++
all('[data-buy]').forEach(button=>button.onclick=()=>buy(button.dataset.buy))
$('[data-info]').onclick=()=>info()
$('[data-order]').onclick=()=>order()
const params=new URLSearchParams(location.search)
if(params.has('pedido')){
 params.delete('pedido')
 history.replaceState(null,'',location.pathname+(params.size?'?'+params:''))
 order()
}
window.addEventListener('pageshow',e=>{if(e.persisted&&panel.open)order()})
