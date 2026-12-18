export const products={
 virais:{name:'Animações Virais',file:'animacoes-virais.zip',download:'Baixar Animações Virais'},
 ebook:{name:'E-book Vídeos com IA + SuperSkill',file:'pingo-completo.zip',download:'Baixar e-book + SuperSkill'},
 kit:{name:'Kit com as Melhores Skills do Momento',file:'kit-melhores-skills.zip',download:'Baixar Kit de Skills'}
}

export const offers={
 virais:{name:products.virais.name,cents:1999,products:['virais'],description:'E-book com 40 vídeos de referência e 80 prompts'},
 dupla:{name:'Vídeos com IA + SuperSkill + Animações Virais',cents:2499,products:['ebook','virais'],description:'Dois e-books e SuperSkill de animação'},
 colecao:{name:'Kit de Skills + Animações Virais',cents:2199,products:['kit','virais'],description:'Kit de Skills e e-book com 40 referências'},
 trio:{name:'Trio completo Pingo Studio',cents:2799,products:['ebook','kit','virais'],description:'Vídeos com IA, SuperSkill, Kit de Skills e Animações Virais'},
 ebook:{name:products.ebook.name,cents:1499,products:['ebook'],description:'E-book em PDF + SuperSkill de animação'},
 kit:{name:products.kit.name,cents:999,products:['kit'],description:'Guia em português com exemplos e links oficiais de instalação'},
 combo:{name:'Combo E-book + SuperSkill + Kit de Skills',cents:1799,products:['ebook','kit'],description:'E-book em PDF, SuperSkill de animação e Kit com as Melhores Skills do Momento'}
}

export const brl=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
