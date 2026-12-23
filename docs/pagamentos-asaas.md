# Pagamento pelo Asaas (Pix, boleto e cartão)

O dev.kit.page cobra a compra individual (plano Básico ou Pro, mensal ou anual) pelo [Asaas](https://docs.asaas.com/docs).
O fluxo segue o do próprio Asaas: **cliente → cobrança → pagamento → webhook → conta ativa**.

- **Pix** e **boleto** aparecem no próprio site: o QR Code com o copia-e-cola, e a linha digitável com o PDF.
- O **cartão** é pago na página hospedada do Asaas (a `invoiceUrl` da cobrança). Os dados do cartão não passam pela API,
  então o dev.kit.page fica fora do escopo PCI.
- A cobrança é **avulsa por período** e usa o preço gravado pelo admin na aba Planos. A licença renova pelo login até
  o fim do período pago. A assinatura recorrente do Asaas fica para depois.
- **Sem a chave de API, o checkout continua SIMULADO**, exatamente como antes. É o modo de desenvolvimento e do e2e.

## Configuração (seção `Pagamentos:Asaas`)

| Chave | O que é | Onde mora |
|---|---|---|
| `ApiKey` | A chave de API do Asaas (o header `access_token`). As de sandbox começam com `$aact_hmlg_`, as de produção com `$aact_prod_` | **Segredo**: app setting `Pagamentos__Asaas__ApiKey` do App Service (ou referência ao Key Vault); em desenvolvimento, `dotnet user-secrets` |
| `TokenDoWebhook` | O token que o Asaas manda no header `asaas-access-token` de cada webhook (o `authToken` do cadastro do webhook: 32 a 255 caracteres, sem espaços e diferente da chave de API) | **Segredo**: `Pagamentos__Asaas__TokenDoWebhook` |
| `BaseUrl` | A URL da API v3. O padrão é `https://api-sandbox.asaas.com/v3` (sandbox); a produção é `https://api.asaas.com/v3` | App setting comum |
| `Formas` | Os `billingType` habilitados, separados por vírgula: `PIX,BOLETO,CREDIT_CARD` (o padrão) | App setting comum |
| `DiasDeVencimento` | Quantos dias, contados de hoje no horário de Brasília, até o vencimento da cobrança (padrão 3) | App setting comum |
| `TimeoutSegundos` | O tempo máximo de cada chamada ao Asaas (padrão 30, limitado entre 5 e 120) | App setting comum |
| `UserAgent` | O `User-Agent` das chamadas (padrão `dev.kit.page/1.0`). O Asaas exige esse header nas contas criadas a partir de 13/06/2024 | App setting comum |

**Os segredos nunca entram no repositório, num log ou numa resposta.** Nenhum `appsettings*.json` versionado tem a
`ApiKey` ou o `TokenDoWebhook`, e o teste `Nenhuma_chave_do_asaas_no_repositorio` reprova uma chave real em qualquer
arquivo. A API não registra a chave: os loggers do HttpClient do Asaas ficam desligados, porque a URL da busca de
cliente leva o CPF/CNPJ e o e-mail. Uma recusa do Asaas vira uma mensagem clara (`O Asaas recusou a chave de API (401) —
confira Pagamentos:Asaas:ApiKey...`), e a chave é retirada até do texto que o Asaas devolve. O admin vê só se a chave e o
token estão configurados (`GET /api/admin/pagamentos`), e nunca os valores.

Em desenvolvimento, grave os segredos no projeto da API:

```bash
cd api/src/DevKitPage.Api
dotnet user-secrets set "Pagamentos:Asaas:ApiKey" "<a chave do sandbox>"
dotnet user-secrets set "Pagamentos:Asaas:TokenDoWebhook" "<um token de 32+ caracteres>"
```

No App Service `devkit`, grave em *Settings → Environment variables*, como as outras app settings secretas
([publicacao-azure.md](publicacao-azure.md)).

### Sandbox × produção

| | Sandbox | Produção |
|---|---|---|
| `BaseUrl` | `https://api-sandbox.asaas.com/v3` (o padrão) | `https://api.asaas.com/v3` |
| Chave | `$aact_hmlg_...`, da conta de sandbox | `$aact_prod_...`, da conta aprovada |
| Modo em `GET /api/admin/pagamentos` | `sandbox` (a URL tem `sandbox` no host) | `producao` |
| Simular pagamento (admin) | Sim, por `POST /v3/sandbox/payment/{id}/confirm` | Não (409 `apenas-sandbox`): o pagamento é real |

A chave e a URL têm de ser do mesmo ambiente. Uma chave de produção mandada ao sandbox, ou o contrário, recebe 401 do
Asaas, que a API devolve como 502 com a mensagem acima. Por isso o padrão é o sandbox: esquecer a URL não cobra ninguém.

## Cadastro do webhook no painel do Asaas

1. No painel do Asaas, abra **Integrações → Webhooks** (no sandbox, o painel de sandbox) e crie um webhook:
   - **URL**: `https://<a API>/api/pagamentos/asaas/webhook`;
   - **Token de autenticação**: o mesmo valor de `Pagamentos:Asaas:TokenDoWebhook`;
   - **Tipo de envio**: *sequencial* (`SEQUENTIALLY`), que preserva a ordem dos eventos;
   - **Eventos de cobrança**: pelo menos `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED` e
     `PAYMENT_DELETED`. Os outros eventos são aceitos, registrados e ignorados.
2. O cadastro também pode ser feito pela API (`POST /v3/webhooks`, com `authToken`). Não há rota nossa para isso: o token é
   um segredo do desenvolvedor.
3. Confira com um checkout no sandbox e a simulação do pagamento pelo admin. A compra deve passar a `paga`, e a conta do
   comprador deve receber o e-mail para definir a senha.

O webhook responde **200** logo depois de gravar o evento, inclusive para o evento repetido e para a cobrança que não é
desta API. Responder outro status faria o Asaas reenviar o evento, e depois de 15 falhas seguidas a fila é interrompida.
Token ausente ou errado recebe **401**, e o token é conferido em tempo constante. Um corpo que não é JSON, ou um evento
sem `id` e `event`, recebe **400**.

## O que a API faz

1. **Checkout** (`POST /api/pagamentos/checkout`). Valida o e-mail, o plano, a periodicidade, o CPF/CNPJ (pelos dígitos
   verificadores, inclusive o CNPJ alfanumérico), o nome, o telefone opcional e a forma, que precisa estar habilitada.
   Depois:
   - **cliente**: busca o cliente pelo CPF/CNPJ (`GET /v3/customers?cpfCnpj=`). Se não achar, busca pelo e-mail
     (`GET /v3/customers?email=`) e só o reaproveita quando o documento dele é o mesmo, para não cobrar outra pessoa. Se
     ainda não houver cliente, cria um (`POST /v3/customers`, com `name`, `cpfCnpj`, `email`, `mobilePhone` e
     `externalReference`);
   - **cobrança**: cria a cobrança (`POST /v3/payments`) com o `billingType` da forma, o `value` gravado em `PrecosDosPlanos`
     (um valor mandado pelo cliente é ignorado), o `dueDate`, a `description` e o `externalReference` igual ao **código da
     compra**;
   - **detalhes por forma**: no Pix, `GET /v3/payments/{id}/pixQrCode` (`encodedImage`, `payload`, `expirationDate`); no
     boleto, `GET /v3/payments/{id}/identificationField` (`identificationField`) e a `bankSlipUrl` da cobrança; no cartão,
     só a `invoiceUrl`. Se o QR ou a linha falharem (por exemplo, a conta sem chave Pix ativa), a compra segue com a
     `invoiceUrl`, que também mostra o Pix e o boleto;
   - grava a compra **pendente** em `ComprasDePagamento`.
2. **Acompanhamento** (`GET /api/pagamentos/compras/{codigo}`): a situação da compra para a tela consultar a cada
   intervalo. A situação é atualizada pelo webhook.
3. **Webhook** (`POST /api/pagamentos/asaas/webhook`): o `id` do evento é gravado em `EventosDePagamento` (índice único) na
   mesma transação do efeito, então o reenvio não duplica nada. A compra é achada pelo `externalReference` ou, sem ele,
   pelo id da cobrança.
   - `PAYMENT_RECEIVED` e `PAYMENT_CONFIRMED` levam a compra a `paga` e **ativam o plano comprado** na conta do e-mail, até o
     fim do período (a seção seguinte). O cartão manda `CONFIRMED` e depois `RECEIVED`, e só o primeiro ativa, mesmo que os
     dois cheguem ao mesmo tempo.
   - `PAYMENT_OVERDUE` leva a compra a `vencida`, `PAYMENT_REFUNDED` a `estornada` e `PAYMENT_DELETED` a `cancelada`.
     Nenhum dos três cria conta. A licença continua seguindo a renovação pelo login.
4. **Admin** (somente o papel admin):
   - ver o ambiente: o modo, a URL e se a chave e o token estão configurados, sem os valores;
   - listar as chaves Pix da conta (`GET /v3/pix/addressKeys`) e criar a aleatória (`POST /v3/pix/addressKeys` com
     `type: EVP`). O Pix depende de uma chave ativa; a conta precisa estar aprovada, e o Asaas pede 1 minuto entre criações;
   - listar as últimas 100 compras;
   - no sandbox, **simular o pagamento** de uma compra (`POST /v3/sandbox/payment/{id}/confirm`). Nenhum dinheiro é movido, e
     o efeito chega pelo webhook, como num pagamento real.

### A ativação do plano comprado (assinaturas-e-leads, item 2)

| Quem compra | O que a compra faz |
|---|---|
| E-mail novo | Cria a conta e a empresa individual (um assento) no plano comprado |
| Conta de teste (sem empresa), no prazo ou vencida | Cria a empresa individual, liga a conta a ela e aplica o plano |
| Conta individual, ativa ou cancelada | Reativa e aplica o plano; a recompra soma o período ao que ainda resta |
| Conta de uma empresa, ou de administração | Não muda nada: a compra fica `paga` com `ativacao: "sem-ativacao"` na lista do admin, e o comprador recebe um e-mail dizendo que o suporte vai tratar |
| Conta bloqueada ou com a licença revogada pelo admin | Grava o período, mas não devolve o acesso: também fica `sem-ativacao` |

- **O período**: um mês ou um ano, até o fim do dia (UTC). `Usuarios.PagoAteUtc` é o fim de tudo o que foi pago, e
  `Usuarios.ProPagoAteUtc`, o fim do Pro comprado.
- **Básico comprado com o Pro**: com o Pro comprado no prazo, ele vale até o fim e o Básico pago começa depois; com o Pro
  vencido, o Básico vale na hora. O Pro **dado pelo admin** não vence nem é rebaixado por compra.
- **Pro comprado com Básico no prazo**: o Pro vale na hora, e os dias de Básico que restavam vêm depois dele.
- **O fim do período**: a licença renova e o Pro abre por mais `Licencas:ToleranciaDoPagamentoDias` dias (3; app setting
  opcional `Licencas__ToleranciaDoPagamentoDias`). Depois, a renovação responde a recusa `LicencaVencida` (403) e as rotas do
  Pro, 403 `plano-basico`. O plano comprado continua gravado, e um novo pagamento devolve tudo. Entre o Pro e um Básico já
  pago não há tolerância: não há atraso.
- **A validade do admin vem antes** do período pago. A compra só retira a que já passou e a extensão do teste que terminaria
  antes do período pago.
- **Uma regra só** (`RegrasDoPeriodoPago.Vigente`) diz o plano que vale agora: as rotas do Pro, o heartbeat, o login, a renovação
  da sessão, `GET /api/conta` (com `pagoAte` e `proPagoAte`) e as listas do admin.
- **O e-mail** sai em toda compra aprovada, com o plano e a validade: quem ainda não tem senha recebe o link para defini-la;
  quem já tem recebe a confirmação, sem link.
- **Quem comprou antes desta versão** não tem o fim do período gravado e continua com o acesso que tinha. O admin vê a lista em
  `GET /api/planos/sem-periodo` — inclusive quem pagou com uma conta de teste e nunca foi ativado —, com as compras pagas e até
  quando iria o período delas, e decide pela licença (`PUT /api/usuarios/{id}/licenca`) e pelo plano
  (`PUT /api/usuarios/{id}/plano`). Se a pessoa comprar de novo antes disso, o que resta das compras do Asaas é somado.

### A fila do controle remoto do Pro comprado (assinaturas-e-leads, item 10)

- **A compra do Pro pede a fila sozinha**, sem a liberação do admin: depois do commit do pagamento e do e-mail, pelo mesmo pedido
  da provisão, na região padrão e com `pagamento` como autor da auditoria. O Básico não pede nada. O evento repetido, a
  renovação e quem já tem fila ficam na mesma.
- **A falha do pedido não desfaz a compra.** A conferência periódica (`ConferenciaDasFilasDoPro`, 1 minuto depois da subida e a
  cada 5) pede a fila de todo Pro comprado em vigor sem fila ativa, inclusive o comprado antes desta versão. A fila que falhou de
  vez no worker não é pedida de novo: aparece para o admin e para o usuário, com o Repetir.
- **Só a fila.** Os aplicativos pagos, criar e remover recursos continuam com a liberação do admin
  ([arquitetura.md](arquitetura.md), "Fila pela compra do Pro").
- **O fim do Pro não apaga a fila**: o controle remoto recusa pelo plano, o admin a vê em `/usuarios` e a remove quando quiser, e um
  novo pagamento volta a usá-la.

### Endpoints do Asaas usados (documentação oficial)

| Uso | Endpoint | Referência |
|---|---|---|
| Autenticação (`access_token`, `User-Agent`, URLs) | — | https://docs.asaas.com/docs/authentication-2 |
| Buscar cliente | `GET /v3/customers?cpfCnpj=` / `?email=` | https://docs.asaas.com/reference/list-customers |
| Criar cliente | `POST /v3/customers` | https://docs.asaas.com/reference/create-new-customer |
| Criar cobrança | `POST /v3/payments` | https://docs.asaas.com/reference/create-new-payment |
| QR Code Pix | `GET /v3/payments/{id}/pixQrCode` | https://docs.asaas.com/reference/get-qr-code-for-pix-payments |
| Linha digitável | `GET /v3/payments/{id}/identificationField` | https://docs.asaas.com/reference/get-digitable-bill-line |
| Fatura hospedada (cartão) | `invoiceUrl` da cobrança | https://docs.asaas.com/reference/create-new-payment |
| Chaves Pix | `GET` / `POST /v3/pix/addressKeys` | https://docs.asaas.com/reference/list-keys, https://docs.asaas.com/reference/create-a-key |
| Webhook (eventos e corpo) | `PAYMENT_*` | https://docs.asaas.com/docs/webhook-para-cobrancas |
| Webhook (token `asaas-access-token`) | — | https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook |
| Idempotência pelo `id` do evento | — | https://docs.asaas.com/docs/como-implementar-idempotencia-em-webhooks |
| Cadastro de webhook pela API | `POST /v3/webhooks` | https://docs.asaas.com/reference/create-new-webhook |
| Confirmar pagamento no sandbox | `POST /v3/sandbox/payment/{id}/confirm` | https://docs.asaas.com/reference/confirm-payment |

## Contrato das rotas (para o site, item 2)

Os tipos estão em `api/src/DevKitPage.Contracts/V1/PagamentosV1.cs` e `ContaV1.cs`. O JSON usa camelCase, e os erros
seguem o ProblemDetails, com o campo `codigo` quando há.

### `GET /api/pagamentos/configuracao` (anônima)

```json
{ "simulado": false, "formas": ["pix", "boleto", "cartao"], "exigeDocumento": true }
```

No simulado, `simulado` é `true`, `formas` traz as três (a tela é a mesma) e `exigeDocumento` é `false`.

### `POST /api/pagamentos/checkout` (anônima, limitada por IP)

```json
{ "email": "rui@solo.com", "nome": "Rui Solo", "plano": "pro", "periodicidade": "anual",
  "documento": "529.982.247-25", "telefone": "(11) 98765-4321", "forma": "pix" }
```

- `documento` é o CPF ou CNPJ, com ou sem pontuação. É obrigatório com o Asaas e conferido no simulado quando vem.
- `telefone` é opcional, com 10 ou 11 dígitos.
- `forma` é `pix`, `boleto` ou `cartao`. É obrigatória com o Asaas e ignorada no simulado.

Resposta **200**:

```json
{ "url": "https://sandbox.asaas.com/i/pay_...", "simulado": false, "plano": "pro", "periodicidade": "anual", "valor": 990.00,
  "compra": "3f2a...32 hex", "forma": "pix",
  "pix": { "qrCodeBase64": "iVBOR...", "copiaECola": "00020101...", "expiraEm": "2026-12-21T23:59:59-03:00" },
  "boleto": null }
```

- No **boleto**, `boleto` vem como `{ "linhaDigitavel", "url" (o PDF), "vencimento": "2026-12-21" }` e `pix` vem nulo.
- No **cartão**, `pix` e `boleto` vêm nulos: redirecione para a `url` (a página do Asaas).
- `pix` nulo numa compra Pix quer dizer que o Asaas não devolveu o QR: mostre a `url`.
- No **simulado**, a resposta é a de antes (`url` = `/compra-concluida?simulado=1&plano=...&periodicidade=...`,
  `simulado: true`), sem `compra`.

Recusas:

| Status | Código | Quando |
|---|---|---|
| 400 | — | E-mail, plano, periodicidade, nome ou telefone inválidos |
| 400 | `documento-invalido` | CPF/CNPJ ausente (com o Asaas) ou com dígito errado |
| 400 | `forma-desabilitada` | Forma ausente, desconhecida ou fora de `Pagamentos:Asaas:Formas` |
| 409 | `preco-indefinido` | O admin ainda não gravou o preço do plano e da periodicidade |
| 429 | — | Limite por IP |
| 502 | `gateway-indisponivel` | O Asaas recusou o pedido ou não respondeu. A mensagem diz o porquê, sem a chave |

### `GET /api/pagamentos/compras/{codigo}` (anônima pelo código aleatório de 32 hexadecimais)

```json
{ "codigo": "3f2a...", "situacao": "pendente", "forma": "pix", "plano": "pro", "periodicidade": "anual", "valor": 990.00,
  "criadaEm": "...", "pagaEm": null, "vencimento": "2026-12-21", "urlDaFatura": "https://...",
  "pixCopiaECola": "00020101...", "boleto": null }
```

- `situacao` é uma de `pendente`, `paga`, `vencida`, `estornada` ou `cancelada`. A tela consulta a cada poucos segundos e
  para em `paga`, que é quando a compra foi tratada e o e-mail com o resultado foi enviado.
- A resposta não traz e-mail, nome nem documento.
- Uma compra que não existe recebe **404**.

### `POST /api/pagamentos/asaas/webhook` (o Asaas; header `asaas-access-token`)

Responde **200** `{ "processado": true|false }`, **401** sem o token certo e **400** com um corpo inválido.

### Admin (`/api/admin/pagamentos`, PoliticaAdmin: dev e gestor 403, anônimo 401)

| Rota | Resposta |
|---|---|
| `GET /api/admin/pagamentos` | `{ gateway: "asaas", modo: "simulado"\|"sandbox"\|"producao", baseUrl, chaveConfigurada, webhookConfigurado, formas, diasDeVencimento, rotaDoWebhook }` |
| `GET /api/admin/pagamentos/chaves-pix` | `{ chaves: [{ id, chave, tipo, situacao, criadaEm }] }`, com `situacao` igual ao status do Asaas: `ACTIVE`, `AWAITING_ACTIVATION`... |
| `POST /api/admin/pagamentos/chaves-pix` | A chave EVP criada (`ChavePixV1`) |
| `GET /api/admin/pagamentos/compras` | As últimas 100 compras (`CompraDoAdminV1`: código, e-mail, nome, plano, periodicidade, valor, forma, situação, cobrança, datas e `ativacao`: `ativada`, `sem-ativacao` ou nula na não paga e na anterior ao campo) |
| `POST /api/admin/pagamentos/compras/{codigo}/simular` | `{ compra, cobranca, situacaoNoGateway }`. Só no sandbox; em produção, **409** `apenas-sandbox` |

Sem a chave configurada, as chaves Pix e a simulação respondem **503** `gateway-nao-configurado`. Quando o Asaas recusa
ou não responde, a resposta é **502** `gateway-indisponivel`. Compra desconhecida na simulação recebe **404**.

## O site (item 2)

- **`/comprar`** lê `GET /api/pagamentos/configuracao`. Com o Asaas, pede o nome, o e-mail, o **CPF ou CNPJ** (máscara e
  dígitos verificadores, inclusive o CNPJ alfanumérico — as mesmas regras da API em `web/src/pagamentos.ts`), o telefone
  opcional e a **forma**, só entre as habilitadas. A tela confere o documento e o telefone antes de enviar; a API confere de
  novo. O site nunca manda preço.
  - **Pix**: o QR Code (`pix.qrCodeBase64`), o copia-e-cola com o botão copiar e a expiração (horário de Brasília);
  - **boleto**: a linha digitável com o botão copiar, o vencimento e o PDF (`boleto.url`), numa aba nova;
  - **cartão**: a página hospedada do Asaas (`url`) abre numa aba nova (sem `window.opener`); bloqueada pelo navegador, o
    botão "Pagar com cartão no Asaas" a abre. Nenhum campo de cartão existe no site;
  - sem o QR ou a linha (`pix`/`boleto` nulos), o botão "Abrir a fatura no Asaas".
- A tela consulta `GET /api/pagamentos/compras/{codigo}` a cada 4 s: `paga` leva a `/compra-concluida?pago=1` ("Pagamento
  confirmado"); `vencida`, `estornada` ou `cancelada` explicam e oferecem **Gerar nova cobrança** (os dados continuam
  preenchidos) ou mudar a forma. Uma falha de rede não encerra a compra: a tela avisa e continua consultando. A recusa do
  checkout (400, 409, 502) mostra a mensagem da API e mantém o formulário.
- **Sem gateway** (`simulado: true`, ou sem resposta da configuração), a tela é a mesma, o documento é opcional, a forma não
  vai à API e o checkout simulado de antes leva a `/compra-concluida?simulado=1`.
- **Admin > Pagamentos** (`/pagamentos`, só o admin; no menu Administração): o modo (Simulado, Sandbox ou Produção), a URL em
  uso, se a chave e o token estão configurados (nunca os valores), a rota do webhook, as formas e o vencimento; as chaves Pix
  (listar e **Criar chave aleatória**, EVP; no simulado, nem consulta); as cobranças recentes e, **só no sandbox**, o
  **Simular pagamento** da compra pendente — o efeito chega pelo webhook, e o **Atualizar** o traz.
- Testes: `npx vitest run src/pagamentos.test.ts src/paginas/Comprar.test.tsx src/paginas/PagamentosAdmin.test.tsx` e o e2e
  contra a API falsa (`web/e2e/servidor-pagamentos.mjs`, sem chamar o Asaas): `npx playwright test -c playwright.pagamentos.config.ts`,
  que grava as capturas em `web/test-results/pagamentos-asaas/`.

## Validação ponta a ponta no sandbox (item 3)

Feita em 19/12/2026 com a chave do sandbox cadastrada como segredo do dev.kit (exposta só como variável de ambiente da API
local, nunca em arquivo), a API do branch rodando local com `Pagamentos:Asaas:BaseUrl` no sandbox e o site (`vite dev`)
apontado para ela. Resultado: **Pix, boleto e cartão pagos no sandbox, o webhook real processado, a compra `paga`, a conta
criada no plano comprado (Pro ou Básico), o login dela e a licença renovada**.

### Como repetir

1. Suba a API com os segredos no ambiente (`Pagamentos__Asaas__ApiKey`, `Pagamentos__Asaas__TokenDoWebhook`) e uma base SQLite
   descartável; grave os preços em **Planos** (sem eles, o checkout responde 409 `preco-indefinido`).
2. Em **Admin > Pagamentos**, crie a chave Pix aleatória: no sandbox ela nasce `ACTIVE` na hora, e o QR passa a vir no checkout.
3. Faça o checkout de cada forma em `/comprar`. O cliente é criado (ou reaproveitado pelo CPF/CNPJ) e a cobrança leva o código da
   compra no `externalReference`.
4. Pague:
   - **Pix e boleto**: **Simular pagamento** no admin (`POST /v3/sandbox/payment/{id}/confirm`) → `PAYMENT_RECEIVED`;
   - **cartão**: a página hospedada (`invoiceUrl`) com um cartão de teste de aprovação da documentação
     ([testando pagamento com cartão](https://docs.asaas.com/docs/testando-pagamento-com-cartão-de-crédito.md), ex.: Visa
     4539 6560 4839 2220, validade futura, CVV qualquer) → `PAYMENT_CONFIRMED`. A página tem reCAPTCHA Enterprise: um navegador
     **automatizado** chega ao "Confirmar", mas o pagamento não é aceito; para automatizar, a rota oficial
     `POST /v3/payments/{id}/payWithCreditCard` do sandbox com o mesmo cartão de teste (os dados do cartão vão direto ao Asaas,
     nunca à nossa API). O `PAYMENT_RECEIVED` do cartão só vem depois do prazo de crédito (32 dias).
5. **O webhook precisa alcançar a API**. Local, há dois caminhos: um túnel (`cloudflared`, `ngrok`) apontado para
   `/api/pagamentos/asaas/webhook`; ou um webhook cadastrado num inspetor público (ex.: webhook.site) e o **repasse** de cada
   entrega — o corpo e o header `asaas-access-token` exatamente como o Asaas mandou — para a rota local. Foi o segundo, sem
   instalar nada: o token entregue pelo Asaas conferiu com o segredo em todos os eventos.
6. A tela do comprador sai sozinha para `/compra-concluida?pago=1`; em Development, o e-mail de definir a senha vai para o log da API
   quando `Email:Host` está vazio (o link sai relativo, `/definir-senha?token=…`, quando `Conta:UrlDoSite` está vazio). Fora de
   Development o log não leva o link: o envio fica registrado como falha e é reenviado (`GET /api/admin/email`).

### O que a validação real mostrou

- **A sequência real dos eventos** de uma compra: `PAYMENT_CREATED` (no checkout) → `PAYMENT_RECEIVED` (Pix e boleto) ou
  `PAYMENT_CONFIRMED` (cartão). Com o webhook em envio **não sequencial**, o `PAYMENT_CHECKOUT_VIEWED` do cartão chegou depois
  da aprovação e antes do `PAYMENT_CONFIRMED`. Todos respondem 200; só o RECEIVED/CONFIRMED muda a compra, uma vez. O teste
  `Webhook_com_o_corpo_real_do_sandbox_segue_a_sequencia_do_cartao_e_ativa_uma_vez` guarda o corpo completo real (anonimizado).
- **O id do evento tem `&`** (`evt_…&30036401`) e o id da cobrança no sandbox tem 20 caracteres (`pay_0_wrc4s9d5b9iv12`).
- **A expiração do QR Pix** vem um ano depois do vencimento (`2027-12-22 23:59:59` numa cobrança que vence em 22/12/2026): é o
  Pix com vencimento (`cobv`) do Asaas, e a tela mostra o que ele devolve.
- **O copia-e-cola e o QR do Pix trazem o nome e a cidade do titular da conta Asaas** (o padrão EMV do Pix): não os registre em
  evidência sem máscara.
- **O admin com dados reais**: com uma compra pendente, os ids de 20 caracteres e e-mails longos, a coluna só do "Simular
  pagamento" levava a tabela além do cartão a 1440 px (o botão cortado). A ação passou para baixo do selo da situação, e o e2e
  `(item 3) 1440 px com os dados do sandbox real` falha se a tabela voltar a passar da largura.

## Banco

A tabela `ComprasDePagamento` vem da migration `ComprasDePagamento` no SQLite e do script
`api/scripts/sqlserver/ComprasDePagamento.sql` no Azure SQL. A coluna `Ativacao` e as datas do período em `Usuarios` vêm da
migration `PeriodoPago` e do `PeriodoPago.sql`. Os scripts rodam no job `sql` do `main_devkit.yml` e do `develop_devkit.yml`. Ver
[publicacao-azure.md](publicacao-azure.md).
