export const channels = new Map([
 ['historias','Pingo Histórias'],
 ['explica','Pingo Explica'],
 ['roca','Pingo da Roça'],
 ['noticias','Pingo Studio'],
 ['youtube','YouTube'],
 ['cog','Pingo.Cog']
])

export function dashboardChannel(value){
 if(value==='studio')return 'noticias'
 return channels.has(value)?value:null
}

// Retain the original database key for visits and purchases.
export function storedChannel(value){
 const channel=dashboardChannel(value)
 return channel==='noticias'?'studio':channel
}
