# Prévia local com a API do mesmo commit (modo demonstração)

Projeto **previa-completa**, item 1. A prévia local do artefato (dev.kit: Desktop, Board "Abrir no app do dev" e devcli)
sobe a **API real do mesmo commit**, em **modo demonstração**: banco SQLite temporário, semente versionada e só as
integrações externas simuladas. Nenhum mock escrito à mão, nenhum segredo de produção, nenhuma rede externa, nada do Azure.

Este documento é o contrato que o dev.kit (git.kit, item 2) lê em `.devkit/previa.json`.

## O manifesto `.devkit/previa.json`

```json
{
  "versao": 1,
  "api": {
    "projeto": "api/src/DevKitPage.Api/DevKitPage.Api.csproj",
    "dll": "DevKitPage.Api.dll",
    "prefixo": "/api",
    "saude": "/health",
    "estado": "/api/previa",
    "ambiente": { "ASPNETCORE_URLS": "http://127.0.0.1:{porta}", "Demo__Ativo": "true", "...": "..." }
  },
  "front": { "ambiente": { "VITE_API_URL": "" } },
  "contas": [ { "login": "admin", "senha": "demo-admin-2026", "perfil": "Admin", "papel": "admin", "rotaInicial": "/dashboard" } ]
}
```

| Campo | O que o dev.kit faz com ele |
| --- | --- |
| `versao` | A versão do contrato (1). Uma versão desconhecida não deve ser interpretada. |
| `api.projeto` | O `.csproj` da API, relativo à raiz do repositório: é o que o `dotnet publish` do pacote da API publica. |
| `api.dll` | A dll de entrada na pasta publicada: `dotnet <pasta publicada>/DevKitPage.Api.dll`. |
| `api.prefixo` | O prefixo das rotas da API (`/api`): o servidor da prévia encaminha para a API tudo o que começa por ele. |
| `api.saude` | A rota de saúde (`/health`), que responde `200 Healthy` com o banco, o esquema e a licença prontos. O dev.kit espera por ela antes de abrir a prévia. |
| `api.estado` | A rota anônima `GET /api/previa`, que diz se a API está em demonstração e lista as contas (ver abaixo). |
| `api.ambiente` | As variáveis de ambiente do processo da API. O dev.kit substitui os marcadores **`{porta}`** (a porta local livre escolhida para a API) e **`{pasta}`** (a pasta temporária da prévia, com barras `/`). |
| `front.ambiente` | As variáveis do build do site: `VITE_API_URL` vazia faz o site falar com a **mesma origem**, e o servidor da prévia encaminha `/api`. |
| `contas` | As contas da semente, que o dev.kit mostra junto da prévia: login, senha, perfil, papel da API e rota inicial. |

### As variáveis de `api.ambiente`

| Variável | Valor | Por quê |
| --- | --- | --- |
| `ASPNETCORE_ENVIRONMENT` | `Development` | Nunca `Production`: com ela, o modo demonstração **recusa a subida**. |
| `ASPNETCORE_URLS` | `http://127.0.0.1:{porta}` | Só a interface local. |
| `Demo__Ativo` | `true` | Liga o modo demonstração. |
| `Banco__Provider` | `Sqlite` | O modo só sobe no SQLite. Com outro provider, **recusa a subida**. |
| `ConnectionStrings__DevKitPage` | `Data Source={pasta}/demo.db` | O banco descartável. As migrations são aplicadas na subida. |
| `Design__Pasta`, `Artefatos__Pasta`, `ProtecaoDeDados__Pasta` | `{pasta}/...` | As imagens, os zips e o key ring na mesma pasta temporária. |

Nenhum segredo vai no manifesto. O segredo do JWT é gerado na subida, como em todo ambiente que não é Production. A chave
da licença é **efêmera**. Um teste (`O_manifesto_da_previa_descreve_a_API_e_as_mesmas_contas_sem_segredo`) recusa uma
variável de segredo no manifesto.

Ao fechar a prévia, o dev.kit derruba o processo da API e apaga a `{pasta}`, e com ela o banco.

## O modo demonstração da API (`Demo:Ativo`)

- **Recusa na subida.** Com `ASPNETCORE_ENVIRONMENT=Production` ou com `Banco:Provider` diferente de `Sqlite`, a API
  **não sobe**: o motivo vai ao log como crítico e à exceção da subida (`RegrasDoModoDeDemonstracao.MotivoDaRecusa`).
- **Integrações simuladas**, por cima de qualquer configuração:
  - e-mail: `Email:Host` vazio, e a mensagem vai ao log;
  - checkout: `Pagamentos:UrlDoCheckout` vazio, e o site vai direto a `/compra-concluida?simulado=1`;
  - fila do controle remoto: a simulada;
  - design e artefatos: no disco;
  - key ring: na pasta, sem blob nem cofre.
- **Licença** assinada com uma semente Ed25519 **gerada na subida** e nunca gravada: mesmo que alguém configure
  `Licencas:ChavePrivada`, o modo a ignora.
- **Semente de demonstração** (`SementeDeDemonstracao`, versionada e idempotente). Ela roda a cada subida, antes do admin
  do `Seed`, e não duplica nada: cada parte é procurada pela chave natural (login, nome da empresa, slug do projeto,
  número e hash da versão do design, texto do relato).

## As contas de demonstração

As senhas são fixas e **não são segredo**: o modo só sobe na máquina do dev, fora de Production, com um banco temporário.
As contas entram **sem a troca de senha obrigatória**, e isso só acontece neste modo.

| Login | Senha | Perfil | Papel | Rota inicial | O que a semente traz |
| --- | --- | --- | --- | --- | --- |
| `admin` | `demo-admin-2026` | Admin | admin | `/dashboard` | Empresas, Usuários e Relatos com conteúdo. |
| `gestora.demo` | `demo-gestor-2026` | Gestor | gestor | `/dashboard` | A "Empresa de demonstração" (Empresarial, 10 assentos) e o dev dela. |
| `dev.demo` | `demo-dev-2026` | Usuário da empresa | dev | `/board` | O dev da empresa e o autor do relato de exemplo. |
| `pro.demo` | `demo-pro-2026` | Usuário Pro | dev | `/board` | A assinatura individual ativa (plano `individual-anual`, licença de assinante), o projeto em ondas "Portal de demonstração" (3 itens) e o design de exemplo (tela `painel-inicial`). |
| `gratis.demo` | `demo-gratis-2026` | Usuário gratuito | dev | `/board` | Nenhuma empresa, assinatura ou projeto. |

A fonte das contas é `RegrasDoModoDeDemonstracao.Contas` (`api/src/DevKitPage.Core/ModoDeDemonstracao.cs`). O
manifesto e esta tabela repetem a mesma lista, e o teste do manifesto falha se ela divergir.

## `GET /api/previa`

A rota é anônima: o login a lê antes de haver sessão.

- No modo demonstração: `{ "demonstracao": true, "contas": [ { "login", "senha", "perfil", "papel", "rotaInicial", "descricao" } ] }`.
- Fora dele (produção): `{ "demonstracao": false, "contas": [] }`. Nenhuma conta sai da API.

Com `demonstracao: true`, a tela de login do site mostra o aviso **"Prévia de demonstração"** com as contas e um botão
**Entrar** por conta, que entra direto na rota inicial do perfil.

## Rodar à mão e o e2e

O e2e sobe a API exatamente como o manifesto manda e serve o site com o proxy de `/api` (o papel do servidor da prévia do
dev.kit):

```
cd web
npx playwright test -c playwright.previa.config.ts
```

As portas padrão são `5299` (API) e `4299` (site), trocáveis por `DEVKIT_PREVIA_API_PORT` e `DEVKIT_PREVIA_WEB_PORT`.
Para usar o Edge instalado, defina `DEVKIT_E2E_BROWSER_CHANNEL=msedge`.

A prova com as contas bernado e admin (`playwright.prova-sync.config.ts`) usa a mesma prévia, ou o site publicado. Cada conta entra pela tela
e vê só os seus projetos e produtos; o que a prova cria é apagado no fim. O comando está em `docs/sincronia-de-projetos.md` do git.kit.

## Planos e preços (projeto sync)

- A semente grava `Plano = "pro"` no `pro.demo` (o único que abre o controle remoto, os Projetos e o Design); as demais
  contas ficam no Básico, o padrão do cadastro — no Board, o `dev.demo` e o `gratis.demo` veem o aviso do plano (403
  `plano-basico`), e o admin acessa tudo pelo papel.
- Os preços (`PrecoDePlano`) de Básico e Pro, mensal e anual (39, 390, 79 e 790 reais), entram só quando faltam: o que o
  admin mudar na aba Planos da prévia não é reescrito. O checkout é sempre o simulado — o modo zera também a chave e o
  token do Asaas (`Pagamentos:Asaas`).

## Outros contratos

- O `.devkit/preview.json` (anterior) continua sendo o contrato do preview com segredos locais gerados pelo dev.kit. O
  `previa.json` é o da prévia em modo demonstração.
