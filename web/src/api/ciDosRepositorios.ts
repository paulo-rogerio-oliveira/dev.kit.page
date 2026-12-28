/**
 * O CI dos repositórios (Contracts/V1/CiDosRepositoriosV1.cs, docs/ci-dos-repositorios.md), que o site SÓ LÊ: quem descobre é o
 * dev.kit, e o ajuste é lá. O `PUT` da leitura e do ajuste não tem cliente aqui de propósito.
 */
export type OrigemDoCi = 'arquivo' | 'ajuste' | 'automatico' | 'sem-ci' | 'sem-leitura';

export interface MudancaDoCi { tipo: 'novo' | 'removido' | 'renomeado'; workflow: string; anterior?: string | null }

/** O CI que vale num repositório, com as duas fontes dele (`GET /api/repositorios/ci`). */
export interface CiDoRepositorio {
  /** O caminho normalizado, como `github.com/acme/portal`. */
  repositorio: string;
  origem: OrigemDoCi; workflows: string[]; regressaoCompleta?: string | null;
  leitura?: { lidaEm: string; mudancas: MudancaDoCi[] } | null;
  ajuste?: { autor: string; ajustadoEm: string } | null;
}

/** O CI usado num projeto, por repositório: o retrato que explica com que CI ele encerra e o que mudou. */
export interface CiNoProjeto {
  repositorio: string; origem: OrigemDoCi; workflows?: string[] | null; lidaEm?: string | null; regressaoCompleta?: string | null;
  mudancas?: MudancaDoCi[] | null;
}

/** O que as duas telas mostram de um CI, venha do cadastro ou do projeto; nulo é o repositório que ninguém leu. */
type CiExibido = Pick<CiNoProjeto, 'origem' | 'workflows' | 'regressaoCompleta'> | null | undefined;

/** A mesma linha para https, ssh, com ou sem `.git` e em qualquer caixa: a regra de `DesignV1.ChaveDoRepositorio`. */
export function chaveDoRepositorio(repositorio: string): string {
  const caminho = repositorio.trim().replace(/\\/g, '/');
  const semEsquema = caminho.replace(/^.+?:\/\//, '');
  const semUsuario = semEsquema.replace(/^[^/@]+@/, '');
  // O ssh `host:org/repo`: não vale para a letra de drive (C:/...) nem para a porta de uma URL.
  const comBarra = semEsquema === caminho ? semUsuario.replace(/^([^/:]{2,}):\/*/, '$1/') : semUsuario;
  return comBarra.replace(/\/+$/, '').replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase();
}

/** Lido e sem nada a cobrar. O que ninguém leu NÃO entra aqui: "Ainda sem leitura" nunca vira "Sem CI". */
const semCi = (ci: NonNullable<CiExibido>) => ci.origem !== 'sem-leitura' && !ci.workflows?.length;

/** O CI cobrado, em texto: os workflows e o job que vale como a suíte inteira. */
export function textoDoCi(ci: CiExibido): string {
  if (!ci || ci.origem === 'sem-leitura') return 'Ainda sem leitura';
  if (semCi(ci)) return 'Sem CI';
  return ci.workflows!.join(', ') + (ci.regressaoCompleta ? ` · job ${ci.regressaoCompleta}` : '');
}

/** De onde o CI veio, no selo: os nomes das Configurações do dev.kit. */
export function origemDoCi(ci: CiExibido): { rotulo: string; variante: 'neutro' | 'sucesso' | 'info' } {
  switch (ci?.origem) {
    case 'arquivo': return { rotulo: 'Arquivo do repositório', variante: 'neutro' };
    case 'ajuste': return { rotulo: 'Ajustado', variante: 'info' };
    case 'automatico': case 'sem-ci': return { rotulo: 'Automático', variante: 'sucesso' };
    default: return { rotulo: 'Automático', variante: 'neutro' };
  }
}

/** Onde a suíte inteira roda, quando nenhum job do CI a comprova. */
export function ondeRodaASuite(ci: CiExibido): string {
  if (!ci || ci.origem === 'sem-leitura') return 'O dev.kit ainda não leu o CI deste repositório.';
  if (semCi(ci)) return 'A suíte roda na máquina de quem encerra.';
  return ci.regressaoCompleta ? '' : 'A suíte inteira também roda na máquina.';
}

/** O que mudou desde a leitura anterior, em frases curtas: "Testes virou Testes do portal". */
export function textoDasMudancas(mudancas: MudancaDoCi[] | null | undefined): string {
  return (mudancas ?? []).map(m => m.tipo === 'renomeado' ? `${m.anterior || 'Um workflow'} virou ${m.workflow}`
    : m.tipo === 'removido' ? `${m.workflow} saiu` : `${m.workflow} é novo`).join(', ');
}
