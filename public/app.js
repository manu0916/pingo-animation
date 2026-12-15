const requestedChannel=new URLSearchParams(location.search).get('canal')
const channel=['historias','explica'].includes(requestedChannel)?requestedChannel:null
// Throttle each link independently so opening both records both channels.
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
const cfg=fetch('/api/config',{cache:'no-store'}).then(r=>r.ok?r.json():{}).then(v=>config=v).catch(()=>{})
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
 node('p','R$ 14,99 pelo e-book Vídeos com IA e pela superskill de animação para uso pessoal. Não inclui ferramentas, assinaturas ou licença de revenda. Você pode aplicar os exercícios em seus próprios projetos.')
 node('p','Após a confirmação, faça o download pelo mesmo navegador em até 7 dias a partir do pedido. Salve o ZIP para manter o livro e a superskill. Para recuperar acesso ou solicitar cancelamento, informe ao suporte o identificador da compra, sem enviar dados do cartão. Você pode exercer o direito de arrependimento em até 7 dias do recebimento.')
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
async function buy(){
 ++seq
 await cfg
 if(!config.ready)return offline()
 openPanel('Vídeos com IA')
 node('p',config.pixEnabled?'E-book de 52 páginas + superskill de animação por R$ 14,99 via Pix.':'E-book de 52 páginas + superskill de animação por R$ 14,99 à vista. Pix ou cartão de crédito no Asaas.')
 node('p','Após a confirmação, baixe o ZIP em “Minha compra” neste navegador. O download fica disponível por 7 dias a partir do pedido.')
 if(!config.pixEnabled && config.emailEnabled && config.mode==='production')node('p','Também enviaremos o ZIP ao e-mail informado no Asaas.')
 if(config.mode==='sandbox')node('p','TESTE • Pagamento simulado. O download libera apenas a amostra.')
 contact()
 const label=node('label','')
 const check=document.createElement('input')
 check.type='checkbox'
 const span=document.createElement('span')
 const terms=document.createElement('button')
 terms.textContent='termos e aviso de privacidade'
 terms.onclick=e=>{e.preventDefault();info(true)}
 span.append('Li e aceito os ',terms,'.')
 label.append(check,span)
 const btn=action(config.pixEnabled?'Gerar Pix • R$ 14,99':'Ir ao Asaas • R$ 14,99',async()=>{
  btn.disabled=true
  btn.textContent='Preparando pagamento…'
  try{
   const result=await call('checkout',{accepted:true,channel})
   if(result.state||result.pix)return order()
   const dest=new URL(result.url)
   if(!['https://asaas.com','https://sandbox.asaas.com'].includes(dest.origin))throw Error('Destino inválido.')
   const saved=await call('status')
   if(saved.state!=='pending')throw Error('Permita cookies deste site antes de pagar. O pedido não pôde ser recuperado.')
   location.assign(dest.href)
  }catch(e){fail(e)}
 })
 btn.disabled=true
 check.onchange=()=>btn.disabled=!check.checked
}
async function download(e){
 e.target.disabled=true
 try{
  const blob=await call('download')
  const a=document.createElement('a')
  a.download=config.mode==='production'?'pingo-completo.zip':'Amostra-teste.pdf'
  a.href=URL.createObjectURL(blob);a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  node('p','Confira a pasta de downloads do navegador.')
 }catch(err){fail(err)}finally{e.target.disabled=false}
}
function showPix(pix){
 openPanel('Pague R$ 14,99 com Pix')
 node('p','Escaneie no app do banco ou copie o código.')
 const img=node('img','','pix-qr')
 img.alt='QR Code Pix para pagar R$ 14,99'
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
 action('Verificar pagamento',()=>order(),'outline')
}
async function order(attempt=0,id=++seq){
 await cfg
 if(!config.ready)return offline()
 if(!attempt)openPanel('Consultando pedido…')
 try{
  const {state,mail,pix}=await call('status')
  if(id!==seq||!panel.open)return
  if(state==='paid'){
   openPanel('Pagamento confirmado')
   node('p',config.mode==='sandbox'?'Simulação concluída. A amostra de teste está disponível.':'Extraia o ZIP e abra LEIA-PRIMEIRO.txt para usar o e-book e a superskill.')
   if(!config.pixEnabled && config.emailEnabled && config.mode==='production'){
    if(mail==='accepted')node('p','O serviço de e-mail aceitou o envio. Confira a caixa de entrada e o spam do endereço usado no Asaas.')
    else if(mail==='review'||mail==='unavailable')node('p','A entrega por e-mail precisa de atendimento. Baixe agora ou fale com o suporte abaixo.')
    else node('p','Estamos preparando o envio para o e-mail do Asaas. Você já pode baixar aqui.')
   }
   action(config.mode==='sandbox'?'Baixar amostra de teste':'Baixar e-book + superskill',download)
  }else if(state==='pending'&&pix){
   if(!attempt || $('#title').textContent!=='Pague R$ 14,99 com Pix'){
    showPix(pix)
    contact()
   }
   const remaining=Math.max(0,pix.expires*1000-Date.now())
   if(attempt<185)setTimeout(()=>{if(seq===id&&panel.open)order(attempt+1,id)},Math.min(10000,Math.max(5000,remaining)))
   return
  }else if(state==='legacy_pending'){
   openPanel('Você tem um pedido aberto')
   node('p','Se já pagou no Asaas, aguarde a confirmação. Se ainda não pagou, gere o Pix aqui e use apenas o novo código.')
   action('Ainda não paguei. Gerar Pix',async e=>{
    e.currentTarget.disabled=true
    try{
     await call('checkout',{accepted:true,replaceLegacy:true,channel})
     await order()
    }catch(err){fail(err)}
   })
   action('Verificar pagamento',()=>order(),'outline')
  }else if(state==='expired'){
   openPanel('Seu Pix expirou')
   node('p','Se já pagou, aguarde a confirmação e consulte o pedido. Se ainda não pagou, gere um novo Pix.')
   action('Gerar novo Pix',buy)
  }else if(state==='pending'){
   openPanel('Aguardando confirmação')
   node('p','Se você já pagou, aguarde a atualização ou consulte “Minha compra” mais tarde. Não pague novamente.')
   if(attempt<10)setTimeout(()=>{if(seq===id&&panel.open)order(attempt+1,id)},5000)
   else action('Atualizar pedido',()=>order())
   if(attempt===0)action('Voltar à loja',()=>panel.close(),'outline')
  }else{
   openPanel('Minha compra')
   node('p',state==='closed'?'Este checkout foi cancelado ou expirou.':state==='revoked'?'O acesso foi suspenso. Entre em contato com o atendimento.':'Não encontramos uma compra ativa neste navegador. Se já pagou, abra o navegador usado na compra ou fale com o suporte.')
   if(state==='closed')action('Novo checkout',buy)
  }
  contact()
 }catch(e){fail(e)}
}
panel.onclose=()=>seq++
all('[data-buy]').forEach(b=>b.onclick=buy)
$('[data-info]').onclick=()=>info()
$('[data-order]').onclick=()=>order()
if(new URLSearchParams(location.search).has('pedido')){
 history.replaceState(null,'','/')
 order()
}
window.addEventListener('pageshow',e=>{if(e.persisted&&panel.open)order()})
