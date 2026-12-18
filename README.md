# Pingo Studio · Vídeos com IA

Na página principal e em todos os canais, a loja oferece Vídeos com IA + SuperSkill por R$ 14,99, o Kit com as Melhores Skills do Momento por R$ 9,99 e Animações Virais por R$ 19,99. O comprador pode combinar dois produtos ou levar os três por R$ 27,99. Os preços de cada combinação estão em `public/offers.js`. O canal identifica a origem das visitas e vendas.

O backend usa Cloudflare Pages Functions, D1 e R2 privado. Em instalações existentes, aplique as migrações pendentes até `0005_animacoes.sql` em ordem e mantenha `pingo-completo.zip`, `kit-melhores-skills.zip` e `animacoes-virais.zip` no bucket privado. Cada combo gera uma cobrança e libera os arquivos dos produtos escolhidos em “Minha compra”.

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
| ASAAS_KEY | **Segredo** | Chave de API do ambiente correto, com permissões `CHECKOUT:WRITE` e `PAYMENT:READ`. Se habilitar a entrega por e-mail, inclua `CUSTOMER:READ` |
| RESEND_API_KEY | **Segredo opcional** | Chave exclusiva de envio do Resend |
| MAIL_FROM | Texto opcional | Endereço simples do remetente, sem nome nem sinais de menor e maior |
| MAIL_TEST_TO | Texto para envio opcional no sandbox | Endereço da conta de teste do Resend. Ignorado na produção |
| MAIL_RETRY_TOKEN | **Segredo opcional** | Exclusivo do agendador, pelo menos 32 caracteres aleatórios |
| WEBHOOK_TOKEN | **Segredo** | Valor aleatório exclusivo de 32 a 255 caracteres sem espaços, diferente da chave de API |
| SELLER_NAME | Variável pública | Nome do fornecedor ou razão social |
| SELLER_ID | Variável pública | Identificação pública do vendedor, CPF ou CNPJ conforme o caso |
| SELLER_ADDRESS | Variável pública | Endereço comercial de atendimento |
| SUPPORT_EMAIL | Variável pública | E-mail monitorado para suporte, privacidade, cancelamento e recuperação |

Os quatro valores públicos aparecem para visitantes. Revise os dados comerciais e o texto dos termos antes de vender. Configure os segredos diretamente no painel. Use um gerenciador de senhas para criar o token. Nunca envie chaves, tokens ou documentos de clientes ao GitHub ou ao chat. A [autenticação do Asaas](https://docs.asaas.com/docs/autentica%C3%A7%C3%A3o-1) usa uma chave diferente em cada ambiente.

## Pix direto na loja

No modo Pix direto, a loja apresenta o QR Code e o Pix Copia e Cola na janela de compra. Cada pedido recebe um código com o valor da oferta, 30 minutos de validade e um único pagamento permitido. O Asaas envia PAYMENT_RECEIVED e a loja valida a cobrança para liberar os arquivos no navegador.

1. Cadastre uma chave Pix na conta do Asaas do ambiente usado pela loja. Em produção, use uma chave da conta de produção. Consulte o [cadastro de chaves Pix](https://central.ajuda.asaas.com/hc/pt-br/articles/32012176043931-Como-cadastrar-chaves-Pix-no-Asaas).
2. Garanta as permissões PIX_CREDIT:WRITE e PAYMENT:READ na chave de API. O checkout hospedado também usa CHECKOUT:WRITE. Consulte a [referência de criação do QR Code](https://docs.asaas.com/reference/criar-qrcode-estatico).
3. Em Integrações → Webhooks no Asaas, edite o webhook da loja e adicione PAYMENT_RECEIVED. Preserve os eventos de estorno e os eventos dos pedidos existentes.
4. No Pages, adicione PIX_ADDRESS_KEY como Secret, com o valor da chave Pix cadastrada. ASAAS_KEY continua sendo a chave de API. WEBHOOK_TOKEN continua sendo o token de autenticação do Asaas. Reimplante a branch main. O modo está ativo quando /api/config mostra pixEnabled true.
5. Teste a geração do QR Code, o botão Copiar código Pix e a confirmação pelo Asaas. Abra Minha compra no mesmo navegador para recuperar o pedido. Se o código expirar e já tiver pago, aguarde a confirmação antes de gerar outro.

Se PIX_ADDRESS_KEY estiver ausente, a loja oferece o checkout hospedado. Compras já abertas continuam vinculadas à sessão original. Para conferir o Pix, consulte o campo pixQrCodeId da cobrança no Asaas.

## Webhook no Asaas

Use a URL `https://SEU-DOMINIO/api/webhook`, versão de API v3, entrega sequencial, e-mail de monitoramento e o mesmo token do segredo WEBHOOK_TOKEN no campo de autenticação. O Asaas envia o token no cabeçalho `asaas-access-token`. Ative os seguintes eventos no painel.

- CHECKOUT_PAID, CHECKOUT_CANCELED, CHECKOUT_EXPIRED
- PAYMENT_REFUNDED, PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUND_IN_PROGRESS, PAYMENT_CHARGEBACK_REQUESTED, PAYMENT_CHARGEBACK_DISPUTE, PAYMENT_DELETED

O [evento de pagamento do checkout](https://docs.asaas.com/docs/eventos-para-checkout) atualiza o pedido em transação atômica junto com o identificador único do evento. O retorno do navegador só abre a consulta. Antes de cada download, o servidor [consulta as cobranças](https://docs.asaas.com/reference/listar-cobrancas) pelo checkout e verifica o valor e o estado. Um estorno ou contestação pode suspender novos downloads. A loja não consegue revogar um arquivo já salvo.

## Envio automático pelo Resend

O envio por e-mail é opcional. Para vender com download pelo navegador, deixe as variáveis do Resend vazias. A aplicação cria a tabela D1 `mail_jobs` automaticamente no primeiro checkout ou aviso de pagamento. A função grava a venda e o trabalho de envio na mesma transação. Ao receber CHECKOUT_PAID, ela agenda o envio mesmo que o comprador feche o navegador. O arquivo fica no R2 privado e é enviado como anexo. O limite da loja por anexo é 8 MiB.

1. Entre em [Resend → API Keys](https://resend.com/api-keys) e crie uma chave com permissão de envio. Em Settings → Variables and Secrets no Pages, defina RESEND_API_KEY como Secret. Nunca coloque a chave em public.
2. Para [testar com o remetente do Resend](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), use ASAAS_MODE=sandbox, MAIL_FROM=onboarding@resend.dev e MAIL_TEST_TO igual ao e-mail da conta Resend. Reimplante a main e simule uma compra. O teste envia só amostra.pdf para o endereço definido pelo lojista. Confira o resultado no [painel de e-mails](https://resend.com/emails). A simulação usa um envio de e-mail real quando configurada.
3. Para vender, verifique um domínio de envio sob seu controle em [Domains](https://resend.com/domains). O site pode permanecer em pages.dev. Exemplo de subdomínio de e-mail — envios.seudominio.com.br. Use [Domain Connect ou os registros DNS indicados pelo Resend](https://resend.com/docs/guides/dns/cloudflare). Aguarde Verified. Configure uma chave de produção com Sending access restrita ao domínio e MAIL_FROM como entrega@envios.seudominio.com.br, usando seu domínio real. Respostas vão para SUPPORT_EMAIL.
4. Ative [CUSTOMER:READ](https://docs.asaas.com/reference/recuperar-um-unico-cliente) na chave do Asaas, além das outras duas permissões. Confira as configurações de produção, remova MAIL_TEST_TO, troque para ASAAS_MODE=production e reimplante. O servidor confere a cobrança de R$ 14,99 e consulta o cliente do pagamento na API. O arquivo pingo-completo.zip é enviado ao e-mail desse cadastro. A aplicação não recebe um destinatário arbitrário no webhook ou no navegador.
5. Consulte a entrega no painel do Resend. O estado accepted indica que o provedor aceitou o envio. Uma rejeição posterior pelo destinatário requer acompanhamento. Se o cadastro estiver incompleto, a consulta falhar, o pacote estiver inválido ou o e-mail for bloqueado, ajude o comprador verificado pelo suporte. O link Minha compra permanece disponível.

### Retentativas e monitoramento

Cada checkout cria um único registro. Uma reserva no D1 impede envios simultâneos e a [chave de idempotência do Resend](https://resend.com/docs/dashboard/emails/idempotency-keys) protege contra repetições. A primeira falha temporária gera uma retentativa curta dentro do tempo de execução disponível. Consultar o pedido também pode retomar a fila. Para novas tentativas mesmo sem visitas, configure o agendador opcional.

- Crie um segredo exclusivo MAIL_RETRY_TOKEN com 32 ou mais caracteres aleatórios no Pages e reimplante.
- Crie um Worker separado no painel da Cloudflare. Substitua o código do Hello World pelo conteúdo de [retry-worker.js](retry-worker.js). Defina apenas SITE_ORIGIN e o mesmo segredo MAIL_RETRY_TOKEN nesse Worker e publique.
- Em [Settings → Triggers → Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/), selecione `*/5 * * * *`. Cada execução verifica até três pedidos elegíveis. O limite de reenvio é de oito tentativas em até 23 horas. Antes de cada uma, a cobrança é conferida novamente. Não use as chaves do Asaas ou do Resend no agendador.
- No D1, rode `SELECT checkout, state, attempts, last_error, provider_id FROM mail_jobs ORDER BY created DESC LIMIT 20;`. Os códigos customer_lookup e customer_email pedem revisão da permissão e do cadastro. O estado review requer análise manual. Antes de qualquer reenvio manual, confira os registros do provedor para evitar duplicatas. O D1 guarda um resumo do endereço por pedido, sem o endereço em texto aberto.

## Entrega e atendimento

O download é feito no mesmo navegador pelo botão **Minha compra**, no rodapé. A sessão expira 7 dias depois da abertura do pedido. Extraia o arquivo ZIP. O livro e a skill salvos continuam disponíveis no aparelho. Se o Resend estiver configurado, o anexo também será enviado por e-mail. A loja não exige conta de aluno. O navegador precisa aceitar o cookie essencial. Oriente compradores a não compartilhar o link de checkout nem concluir a operação em outro navegador.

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

## Painel administrativo

O painel em `/admin/` usa o mesmo D1 da loja. Aplique `dashboard.sql` no D1 depois do esquema principal e antes de publicar o código. Defina `DASHBOARD_PASSWORD` como Secret no ambiente Production. A senha deve ter pelo menos 24 caracteres. Use uma senha exclusiva e guarde-a em local privado. O painel usa uma sessão de oito horas. Alterar o segredo encerra todas as sessões do painel.

Os pedidos de produção entram nas estatísticas quando o Asaas confirma o pagamento. O total em vendas usa o valor bruto. O caixa usa o valor líquido dos recebimentos conciliados, com deduções de estornos conhecidos e exclusão de valores em disputa. O botão Atualizar concilia com o Asaas até doze pedidos com valor líquido faltando. A migração aproveita pedidos pagos e downloads ainda disponíveis no banco. As visitas são contadas desde a publicação por navegador, com um cookie próprio da loja. A fórmula do caixa está detalhada no painel.

### Links por canal

| Perfil | Link público | Painel privado |
| --- | --- | --- |
| Pingo Histórias | `/?canal=historias` | `/admin/?canal=historias` |
| Pingo Explica | `/?canal=explica` | `/admin/?canal=explica` |
| Pingo da Roça | `/?canal=roca` | `/admin/?canal=roca` |
| Pingo Studio | `/?canal=noticias` | `/admin/?canal=noticias` |
| Pingo.Cog | `/?canal=cog` | `/admin/?canal=cog` |
| YouTube | `/?canal=youtube` | `/admin/?canal=youtube` |

Os endereços anteriores com `canal=studio` continuam usando o mesmo histórico.
Os atalhos `/youtube` e `/cog` abrem os links da loja para YouTube e Pingo.Cog.

Use o domínio principal em todos os links. Em uma instalação que já tem Pingo Histórias e Pingo Explica, aplique `npx wrangler@4 d1 migrations apply NOME_DO_BANCO --remote --config CAMINHO_DA_CONFIG` antes de publicar a atualização. A configuração local do Wrangler deve indicar o banco D1 da loja e apontar `migrations_dir` para a pasta `migrations/` deste repositório. A migração mantém os registros existentes. Uma instalação nova pode usar diretamente o `dashboard.sql` atualizado. O painel usa o mesmo login em todas as visões. Abra um canal para copiar seu link público.

Cada canal conta os navegadores que acessaram seu link e os pedidos abertos por ele. A origem é registrada quando um pedido novo é criado. Um checkout reutilizado mantém a origem inicial. A visão geral em `/admin/` mantém o histórico e deduplica o mesmo navegador entre canais.
