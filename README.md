# Pingo Studio · Vídeos com IA

Loja em português para um e-book em PDF e uma superskill de animação, em um único pacote ZIP, por R$ 14,99. A página usa HTML, CSS, JavaScript, fontes locais e uma amostra com o primeiro capítulo. O backend usa Cloudflare Pages Functions, D1 e R2 privado. A compra abre o checkout hospedado do Asaas, com Pix e cartão de crédito à vista.

**Estado inicial** — As vendas permanecem desligadas sem configuração. A amostra pode ser lida normalmente. Os testes do repositório usam respostas simuladas. Valide o fluxo no Sandbox do Asaas antes de ativar a produção.

## Publicar no Cloudflare Pages

1. Em Workers & Pages, crie um projeto **Pages** pela [integração com GitHub](https://developers.cloudflare.com/pages/get-started/git-integration/). Selecione este repositório, branch `main`, sem framework, raiz padrão, campo de build vazio e diretório de saída **`public`**. Não use a raiz como diretório publicado.
2. Escolha o endereço HTTPS definitivo. Para evitar sessões divididas entre domínios, redirecione os demais endereços ao principal. As vendas só funcionam no domínio exato de `SITE_ORIGIN`. Confira se `/api/config` responde JSON com `ready: false` antes da configuração.
3. Crie um banco **D1**. Execute o [esquema SQL](schema.sql) no banco escolhido, pelo console do D1 ou com `npx wrangler@4 d1 execute NOME_DO_BANCO --remote --file=schema.sql`. Conecte esse banco ao Pages com o nome **`DB`**.
4. Crie um bucket **R2 privado**, com acesso público e r2.dev desativados. Adicione o vínculo **`BOOKS`** no Pages. Em testes use apenas `amostra.pdf`. Em produção envie o pacote completo diretamente ao R2 na raiz, com a chave exata **`pingo-completo.zip`**. Confira no painel que o objeto está presente e contém Videos-com-IA.pdf, Superskill.txt, LEIA-PRIMEIRO.txt e a pasta animacao-de-ponta. Mantenha uma cópia local.
5. Configure os valores abaixo no painel de [variáveis, segredos e vínculos](https://developers.cloudflare.com/pages/functions/bindings/). Separe os recursos de teste e de produção. Mantenha prévias de branches sem credenciais e sem vínculos de produção, especialmente em repositórios públicos. Use um projeto de teste isolado ou uma origem fixa autorizada para o Sandbox.
6. Cadastre o webhook no ambiente correto do Asaas, faça novo deploy após as mudanças e confira a lista de testes. Sem os vínculos, o arquivo ou as credenciais, a venda não é concluída.

## Valores do Pages

| Nome | Tipo | Conteúdo |
|---|---|---|
| SITE_ORIGIN | Variável | Origem HTTPS exata, por exemplo `https://loja.example.com`, sem barra final nem caminho |
| ASAAS_MODE | Variável | `sandbox` ou `production` |
| ASAAS_KEY | **Segredo** | Chave de API do ambiente correto, com permissões `CHECKOUT:WRITE` e `PAYMENT:READ` |
| WEBHOOK_TOKEN | **Segredo** | Valor aleatório exclusivo de 32 a 255 caracteres sem espaços, diferente da chave de API |
| SELLER_NAME | Variável pública | Nome do fornecedor ou razão social |
| SELLER_ID | Variável pública | Identificação pública do vendedor, CPF ou CNPJ conforme o caso |
| SELLER_ADDRESS | Variável pública | Endereço comercial de atendimento |
| SUPPORT_EMAIL | Variável pública | E-mail monitorado para suporte, privacidade, cancelamento e recuperação |

Os quatro valores públicos aparecem para visitantes. Revise os dados comerciais e o texto dos termos antes de vender. Configure os segredos diretamente no painel. Use um gerenciador de senhas para criar o token. Nunca envie chaves, tokens ou documentos de clientes ao GitHub ou ao chat. A [autenticação do Asaas](https://docs.asaas.com/docs/autentica%C3%A7%C3%A3o-1) usa uma chave diferente em cada ambiente.

## Webhook no Asaas

Use a URL `https://SEU-DOMINIO/api/webhook`, versão de API v3, entrega sequencial, e-mail de monitoramento e o mesmo token do segredo WEBHOOK_TOKEN no campo de autenticação. O Asaas envia o token no cabeçalho `asaas-access-token`. Ative os seguintes eventos no painel.

- CHECKOUT_PAID, CHECKOUT_CANCELED, CHECKOUT_EXPIRED
- PAYMENT_REFUNDED, PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUND_IN_PROGRESS, PAYMENT_CHARGEBACK_REQUESTED, PAYMENT_CHARGEBACK_DISPUTE, PAYMENT_DELETED

O [evento de pagamento do checkout](https://docs.asaas.com/docs/eventos-para-checkout) atualiza o pedido em transação atômica junto com o identificador único do evento. O retorno do navegador só abre a consulta. Antes de cada download, o servidor [consulta as cobranças](https://docs.asaas.com/reference/listar-cobrancas) pelo checkout e verifica o valor e o estado. Um estorno ou contestação pode suspender novos downloads. A loja não consegue revogar um arquivo já salvo.

## Entrega e atendimento

O download é feito no mesmo navegador pelo botão **Minha compra**, no rodapé. A sessão expira 7 dias depois da abertura do pedido. Extraia o arquivo ZIP. O livro e a skill salvos continuam disponíveis no aparelho. A implementação não envia e-mails automáticos e não inclui conta de aluno. O navegador precisa aceitar o cookie essencial. Oriente compradores a não compartilhar o link de checkout nem concluir a operação em outro navegador.

Se o cliente perder o acesso, confirme a cobrança e a identidade pelo canal de atendimento. Nunca solicite o número completo do cartão. Envie a cópia ao comprador verificado por canal privado. Processe os pedidos de reembolso pelo Asaas. Quando houver disputa resolvida a favor da loja, revise o pedido manualmente. Ajuste a operação ao [Decreto do comércio eletrônico](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm) e ao [Código de Defesa do Consumidor](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm).

O D1 armazena identificadores de checkout e pagamento, resumo criptográfico do cookie, estado e contagem de downloads. O limite de requisições usa identificadores derivados do IP em janelas de dez minutos. A limpeza oportunista remove pedidos e eventos com mais de 30 dias ao iniciar novos checkouts. Sem novas compras, execute a limpeza periodicamente no D1 se precisar de prazo fixo. A retenção do Asaas e os logs da infraestrutura são administrados à parte.

## Verificação antes de vender

- Rode `npm test` com Node 24. Para prévia local, rode `npm run dev`. O Wrangler abre uma versão local sem cobranças. O site não exige dependências de runtime instaladas via npm.
- Use somente dados de teste no Sandbox. Valide o link de checkout no seu ambiente, Pix, cartão, cancelamento, expiração e retorno antes do webhook. Confirme que o site exibe o aviso de simulação e recebe o evento com a lista de itens. O modo sandbox entrega exclusivamente a amostra.
- Confira o primeiro download, uma repetição no mesmo navegador e o bloqueio em janela anônima. Simule estorno e repita a tentativa. Monitore a fila no Asaas. Um evento de valor ou formato inesperado é rejeitado e requer investigação.
- Confira o domínio e os termos. Faça a mudança de ambiente, banco, bucket, chave e token em conjunto. Cadastre o webhook de produção. Confira a resposta de configuração, sem expor segredos. O campo ready indica presença da configuração, não validade financeira.
- Mantenha a autenticação em duas etapas das contas administrativas. Configure alertas de gastos e limites de tráfego no Cloudflare sem colocar desafio de navegador na rota do webhook. Proteja a branch principal e revise alterações antes de implantá-las.
- Para pausar novas vendas preservando a consulta de pedidos, desative a criação de checkout no Asaas ou bloqueie apenas a rota POST `/api/checkout` no Cloudflare. Não remova os segredos de consulta enquanto houver entregas pendentes.

As fontes Nunito e DM Sans acompanham suas licenças em `public`. O ZIP pago com a superskill, o PDF integral, os materiais internos de produção e os segredos ficam fora do repositório.
