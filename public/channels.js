export const channels = new Map([
 ['historias','Pingo Histórias'],
 ['explica','Pingo Explica'],
 ['roca','Pingo da Roça'],
 ['studio','Pingo Studio']
])

export const dashboardChannel = value => channels.has(value) ? value : null
