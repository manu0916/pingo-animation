export const products={
 ebook:{name:'E-book Vídeos com IA + SuperSkill',file:'pingo-completo.zip',download:'Baixar e-book + SuperSkill'},
 kit:{name:'Kit com 20 Skills Atualizadas',file:'kit-20-skills.zip',download:'Baixar Kit com 20 Skills'}
}

export const offers={
 ebook:{name:products.ebook.name,cents:1499,products:['ebook'],description:'E-book em PDF + SuperSkill de animação'},
 kit:{name:products.kit.name,cents:999,products:['kit'],description:'Guia em português e links oficiais de instalação das 20 skills'},
 combo:{name:'Combo E-book + SuperSkill e Kit com 20 Skills',cents:1799,products:['ebook','kit'],description:'E-book em PDF, SuperSkill de animação e guia de 20 skills'}
}

export const brl=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
