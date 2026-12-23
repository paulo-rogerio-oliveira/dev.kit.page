import type { ReactNode } from 'react';

/**
 * (new-direction, item 6) O markdown da documentação por tópico, renderizado SEM HTML cru: o texto vira elementos do React
 * (nada de innerHTML), então um `<script>` no tópico aparece como texto. Cobre o que o dev.kit.docs usa — títulos, parágrafos,
 * listas, bloco de código, tabela e citação; no texto, `código`, **negrito**, *itálico* e [links](...).
 * O link para outro tópico (`../recursos/x.md`, `x.md`) vira um link da própria aba (`resolverLink`); http(s) abre em outra
 * aba; o resto (javascript:, caminho que não é tópico) fica só o texto.
 */
export type Bloco =
  | { tipo: 'titulo'; nivel: number; texto: string }
  | { tipo: 'paragrafo'; texto: string }
  | { tipo: 'lista'; ordenada: boolean; itens: string[] }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'tabela'; cabecalho: string[]; linhas: string[][] }
  | { tipo: 'citacao'; texto: string };

const celulas = (linha: string) => linha.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
const ehSeparadorDeTabela = (linha: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(linha);
const MARCADOR = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;

/** Os blocos do markdown, na ordem. Linhas em branco separam blocos; a continuação recuada fica no item da lista. */
export function blocosDoMarkdown(markdown: string): Bloco[] {
  const linhas = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocos: Bloco[] = [];
  let i = 0;
  while (i < linhas.length) {
    const linha = linhas[i];
    if (!linha.trim()) { i++; continue; }

    const cerca = /^\s*(```|~~~)/.exec(linha);
    if (cerca) {
      const corpo: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i].trim().startsWith(cerca[1])) corpo.push(linhas[i++]);
      i++; // a cerca de fechamento (ou o fim)
      blocos.push({ tipo: 'codigo', texto: corpo.join('\n') });
      continue;
    }

    const titulo = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(linha);
    if (titulo) { blocos.push({ tipo: 'titulo', nivel: titulo[1].length, texto: titulo[2] }); i++; continue; }

    if (linha.includes('|') && i + 1 < linhas.length && ehSeparadorDeTabela(linhas[i + 1])) {
      const cabecalho = celulas(linha);
      const corpo: string[][] = [];
      i += 2;
      while (i < linhas.length && linhas[i].includes('|') && linhas[i].trim()) corpo.push(celulas(linhas[i++]));
      blocos.push({ tipo: 'tabela', cabecalho, linhas: corpo });
      continue;
    }

    if (/^\s*>/.test(linha)) {
      const corpo: string[] = [];
      while (i < linhas.length && /^\s*>/.test(linhas[i])) corpo.push(linhas[i++].replace(/^\s*>\s?/, ''));
      blocos.push({ tipo: 'citacao', texto: corpo.join(' ') });
      continue;
    }

    const marcador = MARCADOR.exec(linha);
    if (marcador) {
      const ordenada = marcador[2] !== undefined;
      const itens: string[] = [];
      while (i < linhas.length) {
        const item = MARCADOR.exec(linhas[i]);
        if (item && (item[2] !== undefined) === ordenada) { itens.push(item[3]); i++; continue; }
        // A continuação recuada do item anterior.
        if (itens.length && linhas[i].trim() && /^\s{2,}/.test(linhas[i]) && !MARCADOR.exec(linhas[i])) { itens[itens.length - 1] += ' ' + linhas[i].trim(); i++; continue; }
        break;
      }
      blocos.push({ tipo: 'lista', ordenada, itens });
      continue;
    }

    const corpo: string[] = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,6})\s/.test(linhas[i]) && !/^\s*(```|~~~|>)/.test(linhas[i]) && !MARCADOR.exec(linhas[i])
           && !(linhas[i].includes('|') && i + 1 < linhas.length && ehSeparadorDeTabela(linhas[i + 1])))
      corpo.push(linhas[i++].trim());
    blocos.push({ tipo: 'paragrafo', texto: corpo.join(' ') });
  }
  return blocos;
}

/** O destino de um link: interno (outro tópico da aba), externo (http/https) ou nenhum (só o texto). */
export type DestinoDoLink = { interno: string } | { externo: string } | null;

const INLINE = /(`[^`]+`)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** O texto com `código`, **negrito**, *itálico* e [link](destino), sem HTML cru. */
export function Trecho({ texto, resolverLink, renderInterno }: {
  texto: string;
  resolverLink: (href: string) => DestinoDoLink;
  renderInterno: (para: string, filhos: ReactNode, chave: string) => ReactNode;
}) {
  const partes: ReactNode[] = [];
  let ultimo = 0;
  let n = 0;
  for (const m of texto.matchAll(INLINE)) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    const chave = `t${n++}`;
    if (m[1]) partes.push(<code key={chave}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) partes.push(<strong key={chave}><Trecho texto={m[2]} resolverLink={resolverLink} renderInterno={renderInterno} /></strong>);
    else if (m[3]) partes.push(<em key={chave}><Trecho texto={m[3]} resolverLink={resolverLink} renderInterno={renderInterno} /></em>);
    else {
      const rotulo = <Trecho texto={m[4]} resolverLink={resolverLink} renderInterno={renderInterno} />;
      const destino = resolverLink(m[5]);
      if (destino && 'interno' in destino) partes.push(renderInterno(destino.interno, rotulo, chave));
      else if (destino && 'externo' in destino) partes.push(<a key={chave} href={destino.externo} target="_blank" rel="noopener noreferrer">{rotulo}</a>);
      else partes.push(<span key={chave}>{rotulo}</span>);
    }
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

/** O link externo aceito: só http e https. */
export function linkExterno(href: string): string | null {
  return /^https?:\/\/[^\s]+$/i.test(href) ? href : null;
}

/** O markdown renderizado. `semTitulo` tira o primeiro `# título` (a página já o mostra). */
export function Markdown({ texto, semTitulo = false, resolverLink, renderInterno }: {
  texto: string;
  semTitulo?: boolean;
  resolverLink: (href: string) => DestinoDoLink;
  renderInterno: (para: string, filhos: ReactNode, chave: string) => ReactNode;
}) {
  let blocos = blocosDoMarkdown(texto);
  if (semTitulo && blocos[0]?.tipo === 'titulo' && blocos[0].nivel === 1) blocos = blocos.slice(1);
  const t = (s: string) => <Trecho texto={s} resolverLink={resolverLink} renderInterno={renderInterno} />;
  return <div className="markdown">
    {blocos.map((b, i) => {
      switch (b.tipo) {
        case 'titulo': {
          // O h1 da página é o título do tópico: os títulos do conteúdo descem um nível (# vira h2, ## vira h3).
          const Nivel = `h${Math.min(6, b.nivel + 1)}` as 'h2';
          return <Nivel key={i}>{t(b.texto)}</Nivel>;
        }
        case 'paragrafo': return <p key={i}>{t(b.texto)}</p>;
        case 'lista': return b.ordenada
          ? <ol key={i} className="markdown-etapas">{b.itens.map((item, j) => <li key={j}><span className="markdown-etapa-numero" aria-hidden="true">{j + 1}</span><span>{t(item)}</span></li>)}</ol>
          : <ul key={i}>{b.itens.map((item, j) => <li key={j}>{t(item)}</li>)}</ul>;
        case 'codigo': return <pre key={i}><code>{b.texto}</code></pre>;
        case 'citacao': return <blockquote key={i}><p>{t(b.texto)}</p></blockquote>;
        case 'tabela': return <div key={i} className="markdown-tabela"><table>
          <thead><tr>{b.cabecalho.map((c, j) => <th key={j} scope="col">{t(c)}</th>)}</tr></thead>
          <tbody>{b.linhas.map((l, j) => <tr key={j}>{l.map((c, k) => <td key={k}>{t(c)}</td>)}</tr>)}</tbody>
        </table></div>;
      }
    })}
  </div>;
}
