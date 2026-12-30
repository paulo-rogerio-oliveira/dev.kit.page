# Horas

Tópico `horas` · categoria recurso.

## O que é

O dev.kit lança as horas do dia, ou de um intervalo, nas **Tasks filhas** dos work items trabalhados, no campo CompletedWork do Azure Boards. Há dois modos:

- **Rateio:** o total do dia é dividido pelos **turnos do agente** registrados no período. Uma US com 42 turnos e um bug com 20 dividem o dia em 68% e 32%.
- **Manual:** você diz quanto vai para cada item.

## Onde fica

A ação **Horas** da janela principal mostra o resumo do período (semanal ou mensal), o total, a barra de rateio por work item e a porcentagem de cada um. No projeto new-direction, ela fica em linha ao lado de **+ Novo projeto**; antes era o card Horas. Ali também ficam:

- a **engrenagem**, que abre a regra: "Horas por dia" (a jornada), "Apropriação (%)" e **Salvar regra**;
- **Configurar ferramenta de horas**, que leva às Configurações.

A tela não tem botão de lançar: o lançamento é feito pelo devcli ou pela skill `lancar-horas`, inclusive num agendamento.

## Pelo devcli

- `devcli horas [--dia AAAA-MM-DD | --de AAAA-MM-DD --ate AAAA-MM-DD] [--horas N] [--item ID=HORAS ...] [--baixar-restante] [--aplicar] [--json]`:
  - sem `--item`, faz o **rateio**: o total (jornada × apropriação, ou `--horas`) dividido pelos turnos de cada item;
  - com `--item ID=HORAS` (repetível), faz o **manual**. Numa US ou num Bug, as horas se dividem igualmente entre as tasks do dev; sem task, uma é criada. Numa Task, vão inteiras para ela;
  - `--baixar-restante` abate o lançado do RemainingWork.
- `devcli lancamentos [--dia] [--mes]`: as horas já lançadas, só leitura.
- `devcli config --diaria N --granularidade N --apropriacao N`: a jornada (padrão 8 h), a menor fração lançável (padrão 0,25 h) e a apropriação (padrão 100%). A skill `configurar-devcli` cobre esse ajuste.

## Regras e limites

- O `horas` **simula por padrão**. A simulação não cria task nenhuma; as que seriam criadas aparecem com `"criada": true`.
- O rateio usa unidades inteiras da granularidade, pelo maior resto, e a soma fecha exatamente com o total. Um item que não alcança uma unidade sai com zero e é reportado mesmo assim.
- Entre as tasks filhas de um item, a divisão é igual, e a sobra vai para as mais antigas.
- A apropriação vai de 0 (exclusivo) a 100% e **volta a 100%** depois de cada lançamento aplicado.
- O `config --diaria/--granularidade/--apropriacao` grava direto, sem `--aplicar`.
- A tarefa avulsa, sem work item, não gera lançamento.
- Nunca lance pela API do Azure DevOps por outro caminho: o CompletedWork é acumulativo.

## Fonte no código

`git.kit`: `BoardSideView.xaml`, `HoursSummaryViewModel.cs`, `TimesheetRulesViewModel.cs`, `TimesheetTool.cs`, `ConfigTool.cs`, `TimesheetCalculator.cs`, `TimesheetSettings.cs`, `TimesheetService.cs`.
