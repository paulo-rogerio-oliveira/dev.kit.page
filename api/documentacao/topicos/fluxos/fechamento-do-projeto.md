# Fechamento do projeto

Tópico `fluxo-fechamento-do-projeto` · categoria fluxo · identidade `basico:fechamento-do-projeto` · tipo Finalização de projeto.

## Propósito

Fecha o projeto completo e autorizado, **uma única vez** ao fim de todas as ondas, com uma PR por repositório.

## Quando usar

Somente quando todos os itens do [projeto](../recursos/projetos-e-ondas.md) estão integrados e avaliados. Não é por item e não aparece no menu `/` do chat.

## Quem controla

O agente executa a operação final pelo `devcli projeto`, dentro das autorizações do projeto. O merge segue a autorização declarada. Se depender de um portão humano, a pendência fica registrada com o link da PR, sem anunciar merge.

## Como funciona

```text
task (fecha o projeto uma vez ao fim das ondas)   — sem avaliador e sem task nova
```

1. Identifica o projeto e consulta `devcli projeto --id <slug> --mostrar --json`. Não cria work item: funciona com ou sem board.
2. Usa só os repositórios, o branch do projeto e o destino cadastrados. Faz fetch e confere o **SHA remoto** de cada repositório.
3. Consulta o CI desse SHA (`devcli github-actions --repo <url> --commit <sha>` ou a skill `pipelines-ado`). Os workflows cobrados são os que o dev.kit [descobriu](../recursos/projetos-e-ondas.md#o-ci-de-cada-repositório): ninguém os confirma. CI vermelho **impede** abrir a PR; rodando, espera; GitHub sem resposta, confere de novo. Sem execução no SHA, vale a regressão completa local. O workflow que mudou no meio do projeto não pede decisão: vale o atual, a regressão completa roda na máquina, e a mudança vai ao texto da PR.
4. Confere conflitos com o destino e PR já existente do mesmo projeto.
5. Simula `devcli projeto --id <slug> --fechar --pasta <clones> --json` e aplica com `--aplicar`. Reutiliza a correlação e a PR existente: uma PR por repositório, nunca uma por item.
6. Confirma o merge pelo SHA remoto do destino contendo a revisão do projeto. PR aberta ou projeto marcado concluído, sozinhos, não comprovam merge.

## O que fecha sozinho

A PR única por repositório, quando o CI do SHA final está verde. O run verde vale como a regressão completa da composição final quando o job final dele conta todas as suítes (a linha `ci-completo:` do log) e o CI não mudou no meio do projeto. O merge só acontece com autorização declarada.

## Limites

- Não contorna recusas nem força envio. Conflito ou mudança de SHA exige corrigir, testar e conferir de novo.
- Não tem avaliador de implementação nem abre task nova: é a regra do tipo Finalização de projeto.

## Fonte no código

`git.kit`: `FlowExamplesFechamentoProjeto.cs` (`FechamentoDoProjeto`), `FlowAgentCatalogTela.cs` (`FechamentoFinalDoProjeto`), `TiposDosFluxos.ValidarDesenho`, `README.md` (seção CI).
