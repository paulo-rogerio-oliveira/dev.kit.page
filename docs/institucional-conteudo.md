# As páginas institucionais: Termos de uso e Sobre nós

Projeto *termos*, item 3; propostas **termos-de-uso v001** e **sobre-nos v005**. O texto mora em
[`web/src/conteudo/institucional.ts`](../web/src/conteudo/institucional.ts), separado das páginas
(`web/src/paginas/Termos.tsx` e `Sobre.tsx`).

- `/termos` e `/sobre` são públicas: abrem com e sem sessão (`podeAbrir`, em `web/src/navegacao.ts`).
- A política de privacidade é a seção 6 dos termos, com o link próprio `/termos#privacidade`.
- O rodapé é um só (`RodapePublico`): Início, Novidades, Sobre nós e Termos de uso, os mesmos na landing, depois das seções dela.
- O cadastro do teste e a compra só citam os termos, e o que vai à API não mudou. **O aceite dos termos não é gravado**: do
  cadastro continua só a data do consentimento de antes, o de receber o link e os avisos do teste
  (`Lead.AceiteDoTesteEmUtc`), sem dizer que versão dos termos a pessoa leu.

**Mudou o que o site guarda, um prazo ou uma regra de cobrança?** Mude o texto, a data em `TERMOS.versao` e a tabela abaixo.
Os prazos e os dias do teste têm teste contra a API (`web/src/conteudo/institucional.test.ts`).

## O que os termos afirmam e onde o código comprova

Conferido em 30/12/2026. Os caminhos são de `api/src`, salvo quando dizem outro.

| Seção | Afirmação | Onde está |
|---|---|---|
| 2 | O teste dura 14 dias e começa com um cadastro | `DevKitPage.Core/Licencas.cs` (`DiasDoTeste`, `FimDoTeste`, contado do cadastro) |
| 3 | O preço e o período aparecem antes do pagamento, feito pelo Asaas | `web/src/paginas/Comprar.tsx` e `web/src/pagamentos.ts`; `DevKitPage.Core/PagamentosDoAsaas.cs` |
| 3 | No cartão a renovação é automática; no Pix a cobrança chega por e-mail | `DevKitPage.Core/Assinaturas.cs` (`RegrasDaAssinatura.Avisos`) |
| 3 | Cancela em Minha conta, com acesso até o fim do período pago | `DevKitPage.Api/EndpointsDaAssinatura.cs` (`/cancelar`), `DevKitPage.Core/Assinaturas.cs` e `PeriodoPago.cs` |
| 5 | O site guarda projetos, design, produtos, Remote control, relatos e uso | As rotas de cada recurso em `DevKitPage.Api`; relatos em `EndpointsDaUs602.cs` |
| 6, Conta | Nome, e-mail, empresa e o site ou a campanha de origem | `DevKitPage.Core/Entidades.cs` (`Usuario`) e `Leads.cs` (`Origem`, `Midia`, `Campanha`, `Site`) |
| 6, Compra | CPF ou CNPJ e telefone, usados na cobrança | `DevKitPage.Core/PagamentosDoAsaas.cs` (`CompraDePagamento`) |
| 6, Compra | No cartão, o CEP e o número do endereço vão ao Asaas e não ficam guardados | `web/src/paginas/Comprar.tsx`; `DevKitPage.Infrastructure/PagamentosDoAsaas.cs` (`EnderecoNoAsaas`); `CompraDePagamento` não tem o campo |
| 6, Compra | Do cartão ficam só a bandeira e os quatro últimos dígitos | `DevKitPage.Core/Assinaturas.cs` (`FinalDoCartao`, `BandeiraDoCartao`); o número é digitado na página do Asaas |
| 6, Prazos | Registros detalhados de uso: 180 dias | `Telemetria:RetencaoDias` (`appsettings.json`, `Opcoes.cs`), `ExpurgoDiario.cs`; os totais diários ficam |
| 6, Prazos | Conversas do Remote control: 30 dias | `Remoto:RetencaoDaConversaDias` (`Opcoes.cs`), `ExpurgoDiario.cs` |
| 6, Prazos | Contato sem atividade: 365 dias | `Leads:RetencaoDias` (`appsettings.json`, `Opcoes.cs`), `ExpurgoDiario.cs` |
| 9 | Relato em Minha conta e Fale com a gente | `/conta?aba=relatos` (a aba é do item 2 do projeto) e `/#contato` |

São compromissos ou regras de uso, sem código que os comprove: o acesso pessoal (2), a revisão pelo usuário e as contas
próprias dos provedores de IA (4), o código que continua do usuário e o que o agente envia ao provedor (5), o atendimento dos
pedidos sobre os dados (6), o uso aceitável (7) e a mudança da data (8). O pedido de exclusão é atendido por pessoa: não há
botão para isso no site.

**Não constam, porque ninguém informou:** razão social, CNPJ, e-mail de contato e foro.

## Os números do Sobre nós

Medidos em 30/12/2026. O app é o repositório `git.kit`, em `origin/develop` (`4366e8d3d649de6c793dabfa8f919b8d2085ecce`).

| Na página | Medido | Como medir de novo |
|---|---|---|
| 8 versões desde outubro de 2026 | 8 (v1 em 13/10/2026 a v8 em 15/12/2026) | As releases `v*` do `git.kit`, sem rascunho nem prévia; as `catalogo-v*` não contam |
| +11 mil testes no app e na API | 11.783 (10.430 no app e 1.353 na API) | `git grep -hE '^\s*\[(\w*Fact\|\w*Theory)(\(\|\]\|,)' -- '*.cs'` no `git.kit` e em `api/` daqui: conta métodos, não os casos de cada `Theory` |
| +1.800 commits no app desde junho de 2026 | 1.850 (o primeiro em 30/06/2026) | `git rev-list --count origin/develop` no `git.kit` |

A experiência traz só o cargo atual e o resumo que o desenvolvedor aprovou na proposta: sem tempo de empresa nem outros cargos.
