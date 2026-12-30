# Pagamento pelo Asaas (Pix e cartão)

O dev.kit.page cobra a compra individual (plano Básico ou Pro, mensal ou anual) pelo [Asaas](https://docs.asaas.com/docs).
A compra vira uma **assinatura** (assinaturas-e-leads, item 3), renovada de um jeito em cada forma:

- **Cartão**: é uma assinatura **do Asaas**, contratada na página dele (o Asaas Checkout). O Asaas cobra sozinho a cada período. Os
  dados do cartão não passam pela API nem pelo log, então o dev.kit.page fica fora do escopo PCI.
- **Pix**: é o Pix de sempre, uma cobrança avulsa com QR Code e copia-e-cola no próprio site. Quem renova é o **site**: ele manda por
  e-mail o link da cobrança de cada período. Não usa o Pix Automático nem o `POST /v3/subscriptions`.
- O **boleto saiu da venda** (decisão de 23/12/2026): a compra nova com ele é recusada, mesmo que a configuração o liste. O já emitido
  continua reconhecido: pago depois, ele ativa a conta, e segue no histórico do admin.
- O preço é o gravado pelo admin na aba Planos **na hora da compra**. A mudança de preço vale só para compras novas: a renovação cobra
  o valor contratado.
- **Sem a chave de API, o checkout continua SIMULADO**, exatamente como antes. É o modo de desenvolvimento e do e2e.

## Configuração (seção `Pagamentos:Asaas`)

| Chave | O que é | Onde mora |
|---|---|---|
| `ApiKey` | A chave de API do Asaas (o header `access_token`). As de sandbox começam com `$aact_hmlg_`, as de produção com `$aact_prod_` | **Segredo**: app setting `Pagamentos__Asaas__ApiKey` do App Service (ou referência ao Key Vault); em desenvolvimento, `dotnet user-secrets` |
| `TokenDoWebhook` | O token que o Asaas manda no header `asaas-access-token` de cada webhook (o `authToken` do cadastro do webhook: 32 a 255 caracteres, sem espaços e diferente da chave de API) | **Segredo**: `Pagamentos__Asaas__TokenDoWebhook` |
| `BaseUrl` | A URL da API v3. O padrão é `https://api-sandbox.asaas.com/v3` (sandbox); a produção é `https://api.asaas.com/v3` | App setting comum |
| `Formas` | Os `billingType` habilitados, separados por vírgula: `PIX,CREDIT_CARD` (o padrão). O `BOLETO` é ignorado | App setting comum |
| `DiasDeVencimento` | Quantos dias, contados de hoje no horário de Brasília, até o vencimento da cobrança (padrão 3) | App setting comum |
| `MinutosDoCheckout` | Por quantos minutos a página do cartão vale (padrão 60; o Asaas aceita de 10 a 1440) | App setting comum |
| `TimeoutSegundos` | O tempo máximo de cada chamada ao Asaas (padrão 30, limitado entre 5 e 120) | App setting comum |
| `UserAgent` | O `User-Agent` das chamadas (padrão `dev.kit.page/1.0`). O Asaas exige esse header nas contas criadas a partir de 13/06/2024 | App setting comum |

A renovação do Pix fica na seção `Renovacao`: `DiasDoAviso` (o primeiro aviso, 5 dias antes; 0 o desliga), `DiasDoLink` (por quantos
dias o link do e-mail vale, 30) e `IntervaloMinutos` (de quantos em quantos minutos a rotina roda, 5; de 1 a 60). O último aviso sai no
fim de `Licencas:ToleranciaDoPagamentoDias` (3). O cartão precisa do `Conta:UrlDoSite`, para onde o Asaas devolve o comprador: sem
ele, o checkout do cartão responde 503.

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
     `PAYMENT_DELETED`, e as recusas do cartão, `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED` e `PAYMENT_REPROVED_BY_RISK_ANALYSIS`;
   - **A cobrança criada**: `PAYMENT_CREATED`. Ela não muda a compra, mas liga a assinatura do cartão à conta quando o
     `SUBSCRIPTION_CREATED` não chega;
   - **Eventos de assinatura**: `SUBSCRIPTION_CREATED`, `SUBSCRIPTION_INACTIVATED` e `SUBSCRIPTION_DELETED`;
   - **Eventos de checkout**: `CHECKOUT_PAID`, `CHECKOUT_CANCELED` e `CHECKOUT_EXPIRED`.
     Os outros eventos são aceitos, registrados e ignorados.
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
     ainda não houver cliente, cria um (`POST /v3/customers`, com `name`, `cpfCnpj`, `email`, `mobilePhone`,
     `externalReference` e `notificationDisabled`, porque quem avisa é o site; o cliente que esta API criou antes tem os avisos do
     Asaas desligados na compra seguinte, por `PUT /v3/customers/{id}`);
   - **Pix**: cria a cobrança (`POST /v3/payments`) com o `value` gravado em `PrecosDosPlanos` (um valor mandado pelo cliente é
     ignorado), o `dueDate`, a `description` e o `externalReference` igual ao **código da compra**, e busca o QR em
     `GET /v3/payments/{id}/pixQrCode` (`encodedImage`, `payload`, `expirationDate`). Se o QR falhar (por exemplo, a conta sem
     chave Pix ativa), a compra segue com a `invoiceUrl`, que também mostra o Pix;
   - **cartão**: exige o CEP e o número do endereço de cobrança e o celular (bugs-v9): o cliente novo nasce com `postalCode` e
     `addressNumber`, e o que já existia os recebe por `PUT /v3/customers/{id}` (com o `mobilePhone`, quando vem) antes da
     página. Depois cria a página (`POST /v3/checkouts`) com `billingTypes: ["CREDIT_CARD"]`, `chargeTypes: ["RECURRENT"]`, o `cycle` da
     periodicidade, o `nextDueDate` de hoje e o código da compra no `externalReference`. O comprador digita o cartão lá. O Pix
     continua sem endereço;
   - grava a compra **pendente** em `ComprasDePagamento`.
2. **Acompanhamento** (`GET /api/pagamentos/compras/{codigo}`): a situação da compra para a tela consultar a cada
   intervalo. A situação é atualizada pelo webhook.
3. **Webhook** (`POST /api/pagamentos/asaas/webhook`): o `id` do evento é gravado em `EventosDePagamento` (índice único) na
   mesma transação do efeito, então o reenvio não duplica nada. A compra é achada pelo `externalReference` ou, sem ele,
   pelo id da cobrança; a do cartão, também pela assinatura (a seção da assinatura, abaixo).
   - `PAYMENT_RECEIVED` e `PAYMENT_CONFIRMED` levam a compra a `paga` e **ativam o plano comprado** na conta do e-mail, até o
     fim do período (a seção seguinte). O cartão manda `CONFIRMED` e depois `RECEIVED`, e só o primeiro ativa, mesmo que os
     dois cheguem ao mesmo tempo.
   - `PAYMENT_OVERDUE` leva a compra a `vencida`, `PAYMENT_REFUNDED` a `estornada` e `PAYMENT_DELETED` a `cancelada`.
     Nenhum dos três cria conta. O estorno, feito no painel do Asaas, tira o período daquela compra. Se ela é da forma que renova
     hoje (a que a contratou ou uma renovação dela), também cancela a assinatura. A compra que outra já substituiu pode ser
     estornada: a assinatura nova segue ativa.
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
- **Pro dado pelo admin sobre um Pro comprado** (`PUT /api/usuarios/{id}/plano`, ou o clique no Pro na aba Planos, com confirmação):
  o Pro deixa de ter prazo (`proPagoAte` nulo) e nenhuma compra posterior lhe põe outro. `PagoAteUtc`, as compras e a assinatura não
  mudam: **a cobrança no Asaas continua** até alguém cancelar a assinatura, e a licença do dev.kit segue o período pago ou a validade
  que o admin definir. Voltar ao período pago não é automático.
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
  **Pagamentos** (`GET /api/planos/sem-periodo`) — inclusive quem pagou com uma conta de teste e nunca foi ativado —, com as compras pagas e até
  quando iria o período delas, e decide pela licença (`PUT /api/usuarios/{id}/licenca`) e pelo plano
  (`PUT /api/usuarios/{id}/plano`): no Básico basta a validade da licença; no Pro são **as duas decisões**, e o Pro mantido pelo admin fica
  sem prazo no site até ele mudar o plano. Se a pessoa comprar de novo antes disso, o que resta das compras do Asaas é somado.

### A assinatura (assinaturas-e-leads, item 3)

Há **uma assinatura por usuário** (`Assinaturas`): o plano, a periodicidade, o valor contratado, o período pago e a situação (`ativa`,
`vencida` ou `cancelada`). Ela tem **uma forma ativa** (`FormasDaAssinatura`), e as anteriores ficam no histórico. Assinar de novo usa a
mesma linha. As compras de antes desta versão valem pelo período pago e **não** viram assinatura.

**Cartão.** O pagamento na página do Asaas cria a assinatura lá, e cada cobrança dela chega pelo webhook:

- a ligação entre a assinatura do Asaas e a compra é feita, nesta ordem, pelo id já gravado, pelo `externalReference` e pela sessão do
  checkout (`checkoutSession`), do evento ou de `GET /v3/subscriptions/{id}`. Se nada disso vier, vale o cliente com uma compra no
  cartão do mesmo valor ainda sem assinatura, com um aviso no log;
- a consulta que falha por credencial (401, 403), limite, demora ou queda responde **erro** ao webhook, e o Asaas reenvia o evento: a
  compra paga não se perde. Só o 400 e o 404 são definitivos. Com a chave errada, os eventos esperam na fila do Asaas até ela ser
  corrigida;
- cada renovação vira uma compra própria, e é ela que só é paga uma vez: o `CONFIRMED` e o `RECEIVED` somam **um** período;
- a cobrança que não passa (`PAYMENT_OVERDUE` ou as recusas do cartão) manda **um** e-mail por período, com a fatura para pagar e a conta
  para trocar a forma. Ninguém conta com uma nova tentativa automática do Asaas.

**Pix.** O `WorkerDeAssinaturas` roda a cada 5 minutos, e tudo o que ele já fez está no banco:

- os três avisos saem 5 dias antes, no dia do vencimento e no último dia da tolerância, no horário de Brasília. O índice único de
  `AvisosDaAssinatura` faz cada um sair uma vez por período, com reinício ou com duas instâncias. A API que ficou parada manda só o
  último devido;
- o link (`<site>/renovar?token=…`) dispensa o login. O banco guarda só o **hash** do token, e a resposta tem o plano, o valor, as
  datas e o Pix, sem nome, e-mail nem documento;
- a cobrança nasce na **primeira abertura** do link, ou no "Renovar agora" da conta, com o cliente do Asaas já gravado. É uma por
  período: abrir de novo mostra a mesma. A vencida é trocada por outra e removida (`DELETE /v3/payments/{id}`);
- paga com acesso (antes do vencimento ou na tolerância), a renovação soma a partir do fim do período atual, e os avisos que
  faltavam não saem. Paga depois disso, conta a partir do pagamento;
- sem pagamento até o fim da tolerância, a assinatura fica `vencida`. Pagar depois a reativa.

**Cancelar** (`POST /api/conta/assinatura/cancelar`):

- no cartão, primeiro `DELETE /v3/subscriptions/{id}`. Se o Asaas falhar, **nada é gravado** e a pessoa vê o motivo;
- no Pix, os avisos param, os links deixam de valer e a cobrança em aberto é removida;
- o acesso vai até o fim do período pago, **sem a tolerância** (não há atraso a esperar). Depois, a renovação da licença responde 402;
- ficam gravados quando, por quem e o motivo opcional, e sai um e-mail com a data final;
- a assinatura removida no painel do Asaas (`SUBSCRIPTION_DELETED` ou `SUBSCRIPTION_INACTIVATED`) marca o mesmo cancelamento aqui;
- quem assina de novo e troca de forma tem a assinatura anterior do cartão removida no Asaas pela rotina, que tenta até conseguir;
- a troca da forma em andamento (seção seguinte) é encerrada, e a página do cartão dela, fechada.

**A confirmar no sandbox** (a documentação não diz, ou se contradiz; nada disto foi testado contra o Asaas real, nem no item 3 nem na
validação do item 9):

- qual campo do `SUBSCRIPTION_CREATED` e da cobrança liga a assinatura ao checkout (por isso os quatro caminhos acima);
- o formato do `subscription.nextDueDate` do checkout: a referência diz `yyyy-MM-dd`, que é o usado, e o guia mostra data e hora;
- se o `customer` é aceito no checkout (está no guia, e não no schema da referência) e se o item pode ir sem `imageBase64`;
- se o `notificationDisabled` cala todos os e-mails do Asaas, inclusive os da assinatura no cartão;
- qual evento chega quando o cartão é recusado na renovação. O `PAYMENT_OVERDUE` é o documentado.

### A troca da forma de pagamento (assinaturas-e-leads, item 11)

O assinante troca o cartão pelo Pix, o Pix pelo cartão ou um cartão por outro. **Nada é cobrado na troca**, e o plano, o valor contratado,
a periodicidade e o fim do período pago não mudam. Há sempre uma forma só valendo. O `PUT /v3/subscriptions/{id}/creditCard` **não é
usado**: ele exigiria os dados do cartão, ou um token dele, na nossa API.

**Para o Pix**, primeiro `DELETE /v3/subscriptions/{id}`, que leva junto as cobranças pendentes e vencidas. Só depois o Pix é gravado:

- se o Asaas falhar, o cartão continua e a resposta é 502 com o motivo. Se ele removeu e a resposta se perdeu, o `SUBSCRIPTION_DELETED`
  que chegar em até um dia **conclui a troca**, em vez de cancelar a assinatura;
- a renovação segue pelos avisos por e-mail. Faltando menos de 5 dias, ou em atraso, o aviso que cabe sai na hora.

**Para o cartão**, uma página nova do Asaas Checkout, com o valor contratado e o `nextDueDate` no fim do período pago. A forma antiga vale
até o webhook confirmar o cartão novo:

- a página concluída (`CHECKOUT_PAID`) ou uma cobrança paga do cartão novo conclui. O que só diz que ele foi criado
  (`SUBSCRIPTION_CREATED`, `PAYMENT_CREATED`) espera um desses, porque o cartão ainda pode ser recusado. Se nenhum vier em 10 minutos, e
  sem recusa, a rotina conclui: a documentação não garante o `CHECKOUT_PAID` com a data futura. Os eventos seguintes só completam o que
  falta, e os repetidos não mudam nada;
- **recusado antes de valer, o cartão novo não muda nada**: a troca termina como `recusada`, e a assinatura nova sai do Asaas, em qualquer
  ordem dos eventos. A recusa que chegar depois de ele valer é a de uma renovação: o e-mail do cartão recusado sai, e dá para trocar de novo;
- com o cartão já informado (qualquer um dos eventos acima), desistir ou pedir outra troca responde 409 até a decisão;
- concluída, a cobrança Pix em aberto é removida e os avisos param, ou o cartão antigo sai do Asaas. **Se a remoção falhar**, a rotina
  repete a cada volta, e a pendência aparece em `GET /api/admin/pagamentos/trocas`, com as tentativas e o último erro;
- a página expirada, cancelada ou largada não muda nada. Um cartão contratado numa página que já não vale é removido do Asaas;
- **em atraso**, a primeira cobrança é hoje: o cartão novo paga o período em aberto, e a troca só se conclui com o pagamento. Recusado, a
  forma antiga continua (`recusada`);
- **o período pago com a página aberta** (o Pix que estava em aberto, por exemplo) soma, e a página é refeita com a data nova, na mesma
  troca. Se o pagamento chega depois de o cartão novo valer, a próxima cobrança dele vai para o fim novo: a cobrança já gerada fora do dia
  — a vencer ou vencida — é removida (`DELETE /v3/payments/{id}`) e o `nextDueDate`, alterado (`PUT /v3/subscriptions/{id}`, só com ele).
  Também é repetido até conseguir.

**O que é recusado**: a assinatura cancelada, a compra avulsa e a conta de teste (é preciso assinar de novo) e a cobrança do cartão em
processamento, conferida em `GET /v3/payments?subscription=` — em análise de risco, com o vencimento de hoje e sem recusa, ou paga no Asaas
sem que o aviso tenha chegado. Uma troca por vez: pedir outra encerra a anterior.

**O registro**: `TrocasDeForma` guarda quem pediu, de qual para qual, quando e como terminou, e sai um e-mail quando a troca se conclui. Do
cartão ficam só a bandeira e o final, quando o webhook os traz.

**A confirmar no sandbox** (não havia chave do sandbox no item 11 nem no 9, e a documentação não diz; nada disto foi testado contra o
Asaas real):

- se a página com o `nextDueDate` no futuro cobra algo na hora. A referência diz que é a data da primeira cobrança. Se cobrar, o valor
  soma um período, e a próxima cobrança é acertada para o fim dele;
- qual evento chega nesse caso, e em que ordem: por isso o prazo de 10 minutos para o cartão que só se sabe criado;
- se `POST /v3/checkouts/{id}/cancel` recusa a página já paga. A recusa definitiva não é repetida;
- se o `PUT /v3/subscriptions/{id}` aceita antecipar o `nextDueDate`, que só acontece quando o cartão novo paga o atraso.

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
| Desligar os avisos do Asaas | `PUT /v3/customers/{id}` (`notificationDisabled`) | https://docs.asaas.com/reference/update-existing-customer |
| Achar a cobrança pelo código da compra | `GET /v3/payments?externalReference=` | https://docs.asaas.com/reference/list-payments |
| Remover a cobrança Pix | `DELETE /v3/payments/{id}` | https://docs.asaas.com/reference/delete-payment |
| Página do cartão (Asaas Checkout) | `POST /v3/checkouts` | https://docs.asaas.com/reference/create-new-checkout, https://docs.asaas.com/docs/asaas-checkout |
| Checkout com assinatura | `chargeTypes: ["RECURRENT"]`, `subscription` | https://docs.asaas.com/docs/checkout-with-subscription-recurring |
| Endereço da página e retorno ao site | `link`, `callback` | https://docs.asaas.com/docs/checkout-link-and-customer-redirection |
| Cliente no checkout | `customer` | https://docs.asaas.com/docs/how-to-provide-customer-data |
| Consultar a assinatura | `GET /v3/subscriptions/{id}` | https://docs.asaas.com/reference/retrieve-a-single-subscription |
| Cancelar a assinatura | `DELETE /v3/subscriptions/{id}` | https://docs.asaas.com/reference/remove-subscription |
| Mudar o dia da próxima cobrança | `PUT /v3/subscriptions/{id}` (`nextDueDate`) | https://docs.asaas.com/reference/update-existing-subscription |
| Cobranças de uma assinatura | `GET /v3/payments?subscription=` | https://docs.asaas.com/reference/list-payments |
| Fechar a página do cartão | `POST /v3/checkouts/{id}/cancel` | https://docs.asaas.com/reference/cancel-a-checkout |
| Webhook das cobranças (`subscription`, recusas do cartão) | `PAYMENT_*` | https://docs.asaas.com/docs/payment-events |
| Webhook das assinaturas | `SUBSCRIPTION_*` | https://docs.asaas.com/docs/subscription-events |
| Webhook do checkout | `CHECKOUT_*` | https://docs.asaas.com/docs/checkout-events |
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
{ "simulado": false, "formas": ["pix", "cartao"], "exigeDocumento": true }
```

No simulado, `simulado` é `true`, `formas` traz as duas (a tela é a mesma) e `exigeDocumento` é `false`. (bugs-v9, item 3)
`formas` são as do teto (`Pagamentos:Asaas:Formas` com o Asaas; as duas no simulado) que o admin não tirou da venda — ver
[A Venda no site](#a-venda-no-site-bugs-v9-item-3).

### `POST /api/pagamentos/checkout` (anônima, limitada por IP)

```json
{ "email": "rui@solo.com", "nome": "Rui Solo", "plano": "pro", "periodicidade": "anual",
  "documento": "529.982.247-25", "telefone": "(11) 98765-4321", "forma": "pix" }
```

- `documento` é o CPF ou CNPJ, com ou sem pontuação. É obrigatório com o Asaas e conferido no simulado quando vem.
- `telefone` tem 10 ou 11 dígitos. É opcional no Pix e no simulado, e obrigatório no **cartão** com o Asaas (bugs-v9), porque o
  Asaas Checkout recusa o cliente sem telefone.
- `forma` é `pix` ou `cartao`. É obrigatória com o Asaas; no simulado, ausente vale, e a que vem é conferida (bugs-v9, item 3):
  o `boleto`, a desconhecida e a que o admin tirou da venda são recusados nos dois.
- `cep` e `numeroDoEndereco` (campos novos, bugs-v9) são o endereço de cobrança: obrigatórios no **cartão** com o Asaas (o CEP
  com 8 dígitos, com ou sem hífen; o número com até 10 caracteres, `S/N` vale), ignorados no Pix e no simulado. Opcionais no
  contrato: o cliente antigo que não os manda continua comprando no Pix.

Resposta **200**:

```json
{ "url": "https://sandbox.asaas.com/i/pay_...", "simulado": false, "plano": "pro", "periodicidade": "anual", "valor": 990.00,
  "compra": "3f2a...32 hex", "forma": "pix",
  "pix": { "qrCodeBase64": "iVBOR...", "copiaECola": "00020101...", "expiraEm": "2026-12-21T23:59:59-03:00" },
  "boleto": null }
```

- No **cartão**, `pix` vem nulo: abra a `url` (a página do Asaas Checkout), que vale por `MinutosDoCheckout`.
- `boleto` vem sempre nulo. O campo fica pelo site publicado antes.
- `pix` nulo numa compra Pix quer dizer que o Asaas não devolveu o QR: mostre a `url`.
- No **simulado**, a resposta é a de antes (`url` = `/compra-concluida?simulado=1&plano=...&periodicidade=...`,
  `simulado: true`), sem `compra`.

Recusas:

| Status | Código | Quando |
|---|---|---|
| 400 | — | E-mail, plano, periodicidade, nome ou telefone inválidos |
| 400 | `documento-invalido` | CPF/CNPJ ausente (com o Asaas) ou com dígito errado |
| 400 | `endereco-invalido` | Cartão sem o CEP de 8 dígitos ou sem o número do endereço: "Informe o CEP e o número do endereço de cobrança." |
| 400 | `telefone-obrigatorio` | Cartão sem o celular: "Informe o celular com DDD: o Asaas o exige no cartão." |
| 400 | `forma-desabilitada` | Forma ausente, desconhecida, fora de `Pagamentos:Asaas:Formas` ou fora da venda pelo admin ("O Cartão de crédito não está à venda no site agora. Escolha a forma de pagamento: pix."); o `boleto`, sempre |
| 409 | `plano-fora-da-venda` | (bugs-v9, item 3) O admin tirou o plano da venda: "O plano Pro não está à venda no site agora. Escolha o Básico." |
| 409 | `preco-indefinido` | O admin ainda não gravou o preço do plano e da periodicidade |
| 429 | — | Limite por IP |
| 502 | `gateway-indisponivel` | O Asaas recusou o pedido ou não respondeu. A mensagem diz o porquê, sem a chave |
| 503 | `gateway-nao-configurado` | Cartão sem o `Conta:UrlDoSite` |

### `GET /api/pagamentos/compras/{codigo}` (anônima pelo código aleatório de 32 hexadecimais)

```json
{ "codigo": "3f2a...", "situacao": "pendente", "forma": "pix", "plano": "pro", "periodicidade": "anual", "valor": 990.00,
  "criadaEm": "...", "pagaEm": null, "vencimento": "2026-12-21", "urlDaFatura": "https://...",
  "pixCopiaECola": "00020101...", "boleto": null, "acessoAte": null, "ativacao": null, "email": null }
```

- `situacao` é uma de `pendente`, `paga`, `vencida`, `estornada` ou `cancelada`. A tela consulta a cada poucos segundos e
  para em `paga`, que é quando a compra foi tratada.
- A resposta não traz e-mail, nome nem documento.
- Os três últimos campos (assinaturas-e-leads, item 6) são opcionais e só vêm na compra `paga`:

| Campo | Valores |
|---|---|
| `acessoAte` | O dia (`yyyy-MM-dd`) em que acaba o período que **esta** compra pagou; nulo quando ela não ativou o plano. O tempo que a conta já tinha é somado, mas não aparece aqui: diria que a conta já existia. A data final está em `GET /api/conta` |
| `ativacao` | `ativada`, ou `sem-ativacao` quando o suporte trata; nulo na compra paga antes de o campo existir |
| `email` | O último e-mail do resultado: `enviado`, `tentando` (não saiu, e a API tenta de novo) ou `falhou` (não há outra tentativa marcada); nulo quando não há registro do envio |

- Uma compra que não existe recebe **404**.
- A compra de uma renovação vem sem `urlDaFatura`: a página da fatura mostra quem paga.

### `POST /api/pagamentos/compras/{codigo}/reenviar-email` (anônima, limitada por IP)

Sem corpo. Responde sempre **202** com a mesma `{ "mensagem": "..." }`, exista ou não a compra, e o texto traz as condições em vez
de afirmar o envio: o pedido dentro da espera ou acima do limite não manda nada. A situação nova está no campo
`email` de `GET /api/pagamentos/compras/{codigo}`. Acima do limite por IP (`Conta:LimitePorMinuto`), **429**.

- Só a compra `paga` manda o e-mail, e sempre para o endereço já gravado. A compra que tem outra mais nova do mesmo dono não reenvia.
- O que está em nova tentativa é antecipado no mesmo envio, sem um segundo e-mail.
- Entre dois envios da mesma compra há um minuto de espera, contado da última tentativa, e ela manda no máximo cinco a mais. O site
  abre o botão só depois da espera do envio que acabou de acontecer. Além disso, o admin reenvia em **E-mail**.

### `GET /api/conta`, campo `assinatura` (a do próprio usuário)

```json
{ "situacao": "ativa", "plano": "pro", "periodicidade": "mensal", "valor": 49.90, "forma": "pix", "acessoAte": "2027-01-23T23:59:59Z",
  "proximaCobranca": "2027-01-23", "finalDoCartao": null, "canceladaEm": null, "cobrancaEnviadaEm": "...", "proximoAvisoEm": "2027-01-23",
  "bandeiraDoCartao": null, "troca": null, "urlDaFatura": null }
```

Nulo em quem não tem assinatura. `situacao` é `ativa`, `vencida` ou `cancelada`, e `acessoAte` é o fim do período pago, sem a tolerância.
`proximaCobranca` é nula na cancelada e na vencida. `finalDoCartao` e `bandeiraDoCartao` só vêm quando o Asaas os informa. `troca` é a
troca da forma **em andamento** (o formato da seção seguinte), e nula quando não há; enquanto ela durar, `forma` é a antiga.
`urlDaFatura` é a página do Asaas da renovação que não passou no cartão: só vem com o período acabado ou com o cartão recusado, e nunca
na cancelada nem com o pagamento em dia.

A mesma resposta traz `testeAte`, o fim do teste grátis, também depois de ele passar. É nulo em quem já pagou, no usuário de empresa, no
admin e em quem tem o Pro dado pelo admin.

### `POST /api/conta/assinatura/troca`, `GET` da mesma rota e `POST /api/conta/assinatura/troca/desistir` (com login)

O pedido é `{ "forma": "pix" | "cartao" }`. Responde **200** com a assinatura (o formato de `GET /api/conta`): para o Pix, já com a `forma`
nova; para o cartão, com a `troca` aberta e a página do Asaas em `troca.url`:

```json
{ "situacao": "aberta", "de": "pix", "para": "cartao", "valor": 49.90, "iniciadaEm": "...", "primeiraCobranca": "2027-01-23",
  "url": "https://sandbox.asaas.com/checkoutSession/show?id=...", "expiraEm": "...", "encerradaEm": null }
```

- O `GET` devolve a **última** troca, neste formato e em qualquer situação: `aberta`, `concluida`, `desistida`, `expirada`, `recusada`,
  `substituida` ou `falhou`. É o que a tela consulta na volta da página.
- O Asaas devolve o assinante a `/conta?troca=confirmando`, `cancelada` ou `expirada`. `confirmando` não quer dizer concluída: quem conclui é o webhook.
- `url` é nula depois que o cartão foi digitado (falta o resultado da cobrança) e enquanto a página é refeita.
- Desistir responde **200** com a assinatura, e sem troca aberta não faz nada.
- As rotas não recebem número de assinatura nem dado de cartão: a assinatura é sempre a de quem está logado.

| Status | Código | Quando |
|---|---|---|
| 400 | `forma-desabilitada` | Forma ausente, desconhecida ou desabilitada; o `boleto`, sempre |
| 404 | `sem-assinatura` | Conta de teste ou compra avulsa: é preciso assinar |
| 404 | `sem-troca` | Só no `GET`: nunca houve uma troca |
| 409 | `mesma-forma` | Já renova pelo Pix (de um cartão para outro, pode) |
| 409 | `assinatura-cancelada` | É preciso assinar de novo |
| 409 | `cobranca-em-processamento` | Há uma cobrança no cartão sem resultado. Vale também para desistir |
| 409 | `assinatura-em-confirmacao` | O Asaas ainda não informou a assinatura do cartão, ou a troca para o Pix está sendo confirmada |
| 409 | — | O acesso está suspenso pelo admin, ou a assinatura mudou durante o pedido |
| 502 | `gateway-indisponivel` | O Asaas não confirmou: **a forma não foi trocada**, e a mensagem diz o motivo |
| 503 | `gateway-nao-configurado` | Sem a chave do Asaas, ou o cartão sem o `Conta:UrlDoSite` |

### `POST /api/conta/assinatura/cancelar` (com login)

Corpo opcional: `{ "motivo": "..." }`, até 500 caracteres. Responde **200** com a assinatura (o mesmo formato de `GET /api/conta`), e
repetir devolve o mesmo, sem outro e-mail. A rota não recebe número de assinatura: é sempre a de quem está logado.

| Status | Código | Quando |
|---|---|---|
| 404 | `sem-assinatura` | O usuário não tem assinatura |
| 409 | `assinatura-em-confirmacao` | O cartão acabou de ser contratado, e o Asaas ainda não informou a assinatura |
| 502 | `gateway-indisponivel` | O Asaas não confirmou: **nada foi cancelado**, e a mensagem diz o motivo |

### `POST /api/conta/assinatura/renovar` (com login) e `POST /api/pagamentos/renovacao/abrir` (anônima, limitada por IP)

A segunda recebe `{ "token": "..." }`, o do link do e-mail, **no corpo**: o endereço que chega ao log não leva o token, e o leitor de
e-mail que segue o link não gera cobrança. As duas respondem **200**:

```json
{ "situacao": "aberta", "plano": "pro", "periodicidade": "mensal", "valor": 49.90, "acessoAte": "2027-01-23", "novoAcessoAte": "2027-02-23",
  "compra": "3f2a...", "vencimento": "2027-01-23", "pix": { "qrCodeBase64": "iVBOR...", "copiaECola": "00020101...", "expiraEm": null } }
```

Com `situacao: "paga"`, o período do link já foi pago: só o plano, o valor e o `acessoAte`. Acompanhe o pagamento por
`GET /api/pagamentos/compras/{compra}`.

| Status | Código | Quando |
|---|---|---|
| 404 | `link-invalido` | O token não existe ou foi adulterado |
| 410 | `link-vencido` | Passou a validade do link (`Renovacao:DiasDoLink`) |
| 410 | `link-cancelado` | A assinatura foi cancelada, ou renova no cartão |
| 404 / 409 | `sem-assinatura` / `assinatura-cancelada`, `renova-no-cartao` | As recusas da rota com login |
| 502 | `gateway-indisponivel` | O Asaas não gerou o Pix agora |

### `POST /api/pagamentos/asaas/webhook` (o Asaas; header `asaas-access-token`)

Responde **200** `{ "processado": true|false }`, **401** sem o token certo e **400** com um corpo inválido.

### Admin (`/api/admin/pagamentos`, PoliticaAdmin: dev e gestor 403, anônimo 401)

| Rota | Resposta |
|---|---|
| `GET /api/admin/pagamentos` | `{ gateway: "asaas", modo: "simulado"\|"sandbox"\|"producao", baseUrl, chaveConfigurada, webhookConfigurado, formas, diasDeVencimento, rotaDoWebhook }` |
| `GET /api/admin/pagamentos/chaves-pix` | `{ chaves: [{ id, chave, tipo, situacao, criadaEm }] }`, com `situacao` igual ao status do Asaas: `ACTIVE`, `AWAITING_ACTIVATION`... |
| `POST /api/admin/pagamentos/chaves-pix` | A chave EVP criada (`ChavePixV1`) |
| `GET /api/admin/pagamentos/compras` | As últimas 100 compras (`CompraDoAdminV1`: código, e-mail, nome, plano, periodicidade, valor, forma, situação, cobrança, datas e `ativacao`: `ativada`, `sem-ativacao` ou nula na não paga e na anterior ao campo) |
| `GET /api/admin/pagamentos/assinaturas` | As assinaturas em atraso ou canceladas, até 100, com as em atraso antes (`AssinaturaDoAdminV1`: usuário, e-mail, nome, situação, plano, periodicidade, valor, forma, `acessoAte`, `canceladaEm` e `canceladaPor`). A `ativa` desta lista já venceu e está na tolerância; a que está em dia não aparece |
| `GET /api/admin/pagamentos/trocas` | `{ pendencias: [{ tipo, usuario, externo, desde, tentativas, erro }], trocas: [{ id, usuario, pedidaPor, de, para, situacao, iniciadaEm, encerradaEm }] }`: o que falta fazer no Asaas (`encerrar-cartao`, `acertar-data`, `remover-pix`, `fechar-pagina`), do mais antigo, e as últimas 100 trocas |
| `POST /api/admin/pagamentos/compras/{codigo}/simular` | `{ compra, cobranca, situacaoNoGateway }`. Só no sandbox; em produção, **409** `apenas-sandbox` |

Sem a chave configurada, as chaves Pix e a simulação respondem **503** `gateway-nao-configurado`. Quando o Asaas recusa
ou não responde, a resposta é **502** `gateway-indisponivel`. Compra desconhecida na simulação recebe **404**.

### A Venda no site (bugs-v9, item 3)

O admin liga e desliga a venda de cada plano (`basico`, `pro`) e de cada forma (`pix`, `cartao`) no cartão **Venda no site** da aba
Planos. A escolha mora na tabela `VendaNoSite` (só a linha do que o admin já gravou, com quem gravou e quando; sem linha, à venda) e
é lida a cada pedido, sem cache.

| Rota | O quê |
|---|---|
| `GET /api/planos/venda` (PoliticaAdmin) | `{ planos: [{ id, ligado, permitido, alteradoEm, alteradoPor }], formas: [...] }`, na ordem da tela. `permitido` é o teto: os planos sempre; a forma, quando está em `Pagamentos:Asaas:Formas` (no simulado, as duas) |
| `PUT /api/planos/venda` (PoliticaAdmin) | `{ planos: ["basico"], formas: ["pix"] }`: os LIGADOS; os outros saem da venda. Responde a venda gravada. **400** `nada-a-venda` sem nenhum plano ou nenhuma forma; **400** `forma-fora-da-configuracao` ao ligar uma forma fora do teto; **400** sem código para nome desconhecido ou repetido; **409** sem a tabela (o `VendaNoSite.sql` não aplicado) |
| `GET /api/planos/precos` (anônima) | Campo novo `aVenda`: os planos à venda — a landing e o `/comprar` mostram só eles |
| `GET /api/pagamentos/configuracao` (anônima) | `formas` já sem as desligadas |

- Gravar o mesmo não reescreve a auditoria; dev e gestor recebem **403**, anônimo **401**.
- A **compra nova** do plano ou da forma desligados é recusada no checkout (`plano-fora-da-venda`, `forma-desabilitada`), mesmo
  pedida por uma tela antiga ou direto à API, e nada chega ao Asaas.
- **Quem já assina não muda** (decisão do pedido): a renovação (o Pix pelo link ou pela conta, o cartão pelo Asaas), a troca da forma
  de uma assinatura ativa — inclusive para uma forma desligada — e o acesso ao plano continuam. Desligar não cancela nada nem
  chama o Asaas.
- Se o teto mudar depois e não sobrar forma ligada dentro dele, vale o teto inteiro: a configuração de quem publica não deixa o
  site sem pagamento sem o admin saber.
- Sem a tabela no Azure SQL, tudo continua à venda (sem 500), e só a gravação responde 409 com o script a aplicar.

## O site (item 2 do pagamento-asaas)

A compra sem boleto, a página `/renovar` e a compra concluída são do item 6 de assinaturas-e-leads; a assinatura em `/conta`, do
item 7.

- **`/conta`, o cartão Assinatura** (`componentes/Assinatura.tsx`, com as regras em `assinatura.ts`; propostas `conta-assinatura`,
  `conta-assinatura-pix`, `conta-trocar-pagamento` e `conta-cancelar`):
  - mostra o plano, o valor, as datas, a situação e a forma. Em atraso no cartão, tem o link da fatura; no Pix, o **Renovar agora com
    Pix** aparece a partir do primeiro e-mail de cobrança e abre `/renovar` com a sessão. A conta de teste vê os dias restantes, e a compra
    avulsa, a validade, as duas com **Assinar**. O usuário de empresa e o admin não têm o cartão.
    A exceção é quem está numa empresa e ainda paga uma assinatura própria: o cartão aparece só para ela ser cancelada, sem a troca nem a
    data de acesso (a compra não ativou nada, e a API recusa a troca), e diz que o acesso pela empresa não muda;
  - **cancelar** pede uma confirmação com a data final. Se a API falhar, a tela lê a conta de novo e mostra a situação dela, com o motivo;
  - **trocar** diz antes o que acontece. O Pix vale com a resposta da API. Para o cartão, a mesma aba vai à página do Asaas; na volta, a tela
    consulta `GET /api/conta/assinatura/troca` a cada 4 s e **só diz que mudou quando ela vier `concluida`**. O `?troca=` da volta não
    prova nada, e sai do endereço depois de lido;
  - a conta é relida quando a aba volta a ficar visível, e a compra concluída também a lê: o plano da sessão muda sem outro login;
  - o roteiro `web/e2e/conta-assinatura.e2e.ts` (`playwright.conta.config.ts`) captura cada estado em 1440 e 390 px, sem API nem Asaas.

- **`/comprar`** lê `GET /api/pagamentos/configuracao`. Com o Asaas, pede o nome, o e-mail, o **CPF ou CNPJ** (máscara e
  dígitos verificadores, inclusive o CNPJ alfanumérico — as mesmas regras da API em `web/src/pagamentos.ts`), o telefone
  opcional e a **forma**, só entre as habilitadas (o Pix e o cartão; o boleto não aparece nem se a API o listar). Antes de
  pagar, o resumo diz o valor, até quando o acesso vale e como renova, e muda com a forma escolhida. A tela confere o documento e o telefone antes de enviar; a API confere de
  novo. O site nunca manda preço.
  - **Pix**: o QR Code (`pix.qrCodeBase64`), o copia-e-cola com o botão copiar e a expiração (horário de Brasília);
  - **cartão**: a página hospedada do Asaas (`url`) abre numa aba nova (sem `window.opener`); bloqueada pelo navegador, o
    botão "Pagar com cartão no Asaas" a abre. Nenhum campo de cartão existe no site;
  - sem o QR (`pix` nulo), o botão "Abrir a fatura no Asaas".
- A tela consulta `GET /api/pagamentos/compras/{codigo}` a cada 4 s: `paga` leva a
  `/compra-concluida?compra=<codigo>`; `vencida`, `estornada` ou `cancelada` explicam e oferecem **Gerar nova cobrança** (os dados continuam
  preenchidos) ou mudar a forma. Uma falha de rede não encerra a compra: a tela avisa e continua consultando. A recusa do
  checkout (400, 409, 502) mostra a mensagem da API e mantém o formulário.
- **`/compra-concluida?compra=<codigo>`** (também a volta da página do cartão) lê a compra pelo código e só afirma o que a
  resposta traz: o plano ativo, a validade e o e-mail que saiu, está em nova tentativa ou falhou, com o **Reenviar o e-mail**.
  A compra `sem-ativacao` diz que o suporte trata. A página mostra sempre os dois caminhos, entrar e definir a senha pelo
  e-mail, porque não sabe se a conta já existia. O `?pago=1` antigo não prova pagamento.
- **`/renovar?token=...`** abre a renovação pelo link do e-mail, sem login: o plano, o valor, as datas e o Pix. A cobrança que
  vence oferece **Gerar outra cobrança**; o link inválido, vencido ou cancelado leva a Minha conta. Sem o `token` e com a sessão, abre a
  renovação da própria assinatura (`POST /api/conta/assinatura/renovar`).
- O cadastro, a demonstração e o checkout mandam a **origem** da visita (`utm_*` e só o endereço do site de referência), guardada
  na aba na primeira página aberta.
- **Sem gateway** (`simulado: true`, ou sem resposta da configuração), a tela é a mesma, o documento é opcional, a forma não
  vai à API e o checkout simulado de antes leva a `/compra-concluida?simulado=1`.
- **Admin > Pagamentos** (`/pagamentos`, só o admin; no menu Administração): o modo (Simulado, Sandbox ou Produção), a URL em
  uso, se a chave e o token estão configurados (nunca os valores), a rota do webhook, as formas e o vencimento; as chaves Pix
  (listar e **Criar chave aleatória**, EVP; no simulado, nem consulta); as cobranças recentes e, **só no sandbox**, o
  **Simular pagamento** da compra pendente — o efeito chega pelo webhook, e o **Atualizar** o traz. A compra paga **sem ativação** fica
  destacada; as **assinaturas em atraso ou canceladas** e as **compras anteriores, sem validade definida** têm cada uma a sua tabela, e a
  última diz o que falta em cada linha (a validade, o plano ou os dois) e leva à licença do usuário e aos planos, onde o admin decide. Em
  **Planos**, clicar no **Pro** de quem comprou antes do período gravado confirma que ele fica sem prazo (assinaturas-e-leads, item 8).
- Testes: `npx vitest run src/pagamentos.test.ts src/paginas/Comprar.test.tsx src/paginas/PagamentosAdmin.test.tsx` e o e2e
  contra a API falsa (`web/e2e/servidor-pagamentos.mjs`, sem chamar o Asaas): `npx playwright test -c playwright.pagamentos.config.ts`,
  que grava as capturas em `web/test-results/pagamentos-asaas/`.

## Validação ponta a ponta no sandbox (item 3 do pagamento-asaas)

É a validação da cobrança avulsa, de antes da assinatura: o boleto ainda era vendido, e o cartão usava a fatura hospedada.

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
6. A tela do comprador sai sozinha para `/compra-concluida?compra=<codigo>`; em Development, o e-mail de definir a senha vai para o log da API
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

## Validação de ponta a ponta da assinatura (assinaturas-e-leads, item 9)

Feita em 25/12/2026 sobre o conjunto integrado (`89ebb1e5`), com a API, o worker da provisão e o site do branch do projeto rodando
juntos. **Não havia chave do sandbox do Asaas disponível: nada desta seção foi confirmado no Asaas real.** O Asaas, o SMTP e o GitHub
foram servidores locais de teste, e o relógio foi adiantado de dezembro de 2026 a fevereiro de 2027. O duble do Asaas segue a
documentação e o que os itens 3 e 11 supuseram dela. Ele prova o nosso lado, e não que o Asaas se comporta assim.

### O que o percurso local provou

| Passo | Resultado |
|---|---|
| Teste de 14 dias | Sem o link não há download (401 sem login, 403 com a conta de teste, 404 com o link adulterado). Pelo link do e-mail, o pacote chega com o mesmo SHA-256 |
| Compra do Básico (Pix, e-mail novo) | Conta criada, licença renovada e 403 em Projetos, Design e Remote control |
| Compra do Pro (cartão com a conta de teste; Pix com e-mail novo) | Os três recursos abertos, a licença renovada e a fila do controle remoto em `pronto`, com `Provisao__Provedor=simulado` |
| Segunda cobrança do cartão | Uma cobrança e um mês somado. Recusada, sai um e-mail, e o acesso acaba depois da tolerância |
| Renovação do Pix | Os três avisos saem, uma vez cada. Paga antes do vencimento ou na tolerância, soma a partir do fim do período. Sem pagamento, o acesso acaba depois dos 3 dias |
| Cartão → Pix, Pix → cartão, cartão → cartão | Nada cobrado na troca: três períodos, três cobranças |
| Cancelamento | O acesso vai até o último dia pago e acaba no dia seguinte, sem tolerância. Não há cobrança nova |
| Estorno | O acesso acaba na hora, e a assinatura sai do Asaas |
| Lead | Um só por e-mail, do pedido do teste ao cancelamento, com as datas certas e sem CPF |

### O que falta confirmar no sandbox

Precisa da chave do sandbox e de um webhook que alcance a API (os dois caminhos estão em "Como repetir", acima). O pagamento na página do
cartão é manual, por causa do reCAPTCHA.

1. **Assinar no cartão.** Se o `POST /v3/checkouts` aceita o `customer`, o item sem `imageBase64` e o `nextDueDate` em `yyyy-MM-dd`; e
   qual campo do `SUBSCRIPTION_CREATED` e da cobrança traz o código da compra ou a sessão do checkout.
2. **Segunda cobrança.** Se ela chega como `PAYMENT_CREATED` e `PAYMENT_CONFIRMED` com o `subscription` da primeira, e qual evento
   chega quando o cartão é recusado.
3. **Trocar para o cartão.** Se a página com a data no futuro **não cobra na hora**, e qual evento confirma o cartão. A API conclui com
   o `CHECKOUT_PAID` ou, sem ele, 10 minutos depois da assinatura criada sem recusa. No percurso local o cartão foi confirmado pelo
   `CHECKOUT_PAID`, porque o duble o envia.
4. **Fechar a página já paga** (`POST /v3/checkouts/{id}/cancel`) e **antecipar o `nextDueDate`** (`PUT /v3/subscriptions/{id}`).
5. **Trocar para o Pix e cancelar.** Se o `DELETE /v3/subscriptions/{id}` remove também as cobranças pendentes.
6. **Avisos do Asaas.** Se o `notificationDisabled` cala todos os e-mails dele, inclusive os da assinatura.

### O endereço do cliente no cartão (bugs-v9, confirmado no sandbox em 28/12/2026)

O `POST /v3/checkouts` do cartão recusa (400 `invalid_object`) o cliente criado só com nome, documento e e-mail: "O campo
phone / address / addressNumber / postalCode / province / city deve existir para o customer informado." O erro é na criação da
página, não na do cliente. Com o `postalCode` e o `addressNumber` o Asaas completa sozinho o `address`, a `province` e a `city`
pelo CEP, e com o `mobilePhone` a página é criada (200, com o `link`). Por isso o cartão exige o CEP, o número e o celular
(decisão do Orquestrador sobre o diagnóstico: o telefone só é obrigatório no cartão; no Pix continua opcional).

Faça estas confirmações **antes de vender no cartão com a chave de produção**. As de 1 a 3 mexem com dinheiro: uma compra paga sem
ligação com a conta, ou uma cobrança na hora da troca.

### Defeitos conhecidos

- **Renovação paga depois do cancelamento, até 3 dias depois do fim do período**: `/compra-concluida` mostra uma data menor que a real. Com o
  período acabando em 25/01 e o pagamento em 27/01, ela diz 25/02, e a conta, o e-mail e o banco dizem 27/02. Vale a data da
  conta. Causa: `AcessoDaCompra` (`PagamentosEmailDaCompra.cs`) aplica a tolerância sem olhar o cancelamento. Paga dentro do período,
  ou depois dos 3 dias, as quatro datas são iguais. Responsável: item 6.
- **Comprador antigo do Pro que hoje está numa empresa comum**: a tela **Pagamentos** pede a validade e o plano, mas ele sai da lista só com a
  validade e fica com o **Pro sem prazo**. A tela usa `proEsperaDecisao` (`web/src/planos.ts`), e a API, `ProDoAdmin`
  (`PeriodoPago.cs`), que trata o Pro sem prazo em empresa comum como dado pelo admin. Até a correção, decida o **plano primeiro**, em
  **Planos**, e a validade depois. Responsáveis: item 2 (a regra) e item 8 (a tela).
- **(bugs-v9) Troca para o cartão** (`POST /api/conta/assinatura/troca`, a tela Assinatura): abre a página do cartão para o cliente
  da compra anterior sem pedir o endereço. O cliente que comprou no Pix não tem `postalCode` nem `addressNumber`, e o Asaas
  recusa a página como na compra. Fora do item 2 do bugs-v9 (a tela de compra); levado ao Orquestrador como impacto novo.

## Banco

A tabela `ComprasDePagamento` vem da migration `ComprasDePagamento` no SQLite e do script
`api/scripts/sqlserver/ComprasDePagamento.sql` no Azure SQL. A coluna `Ativacao` e as datas do período em `Usuarios` vêm da
migration `PeriodoPago` e do `PeriodoPago.sql`; as tabelas da assinatura, os links (só o hash) e as colunas dela nas compras, da
migration `Assinaturas` e do `Assinaturas.sql`. Os scripts rodam no job `sql` do `main_devkit.yml` e do `develop_devkit.yml`. Ver
[publicacao-azure.md](publicacao-azure.md).

A tabela `VendaNoSite` (bugs-v9, item 3) vem da migration `VendaNoSite` no SQLite e do `VendaNoSite.sql` no Azure SQL, também nos
dois workflows. Nasce vazia: tudo continua à venda até o admin gravar.
