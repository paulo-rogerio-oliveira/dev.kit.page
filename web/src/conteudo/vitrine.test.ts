import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { ORCAMENTO, html } from '../../midia/gravar.mjs';
import { MIDIAS, VITRINE } from '../../midia/roteiro.mjs';

// Relativo a este arquivo (src/conteudo), e não à pasta de onde o Vitest foi chamado.
const PUBLICO = join(__dirname, '..', '..', 'public');
const arquivo = (url: string) => join(PUBLICO, ...url.split('/').filter(Boolean));

/** Os capítulos do roteiro da vitrine, na ordem em que aparecem, sem repetir. */
const capitulos = () => [...new Set(VITRINE.slides.map((s) => s.capitulo))];

/**
 * A luminância do primeiro pixel de um PNG de 8 bits, RGB(A) e sem entrelaçamento. O primeiro pixel da primeira
 * linha não tem vizinho: qualquer filtro do PNG o deixa igual ao byte lido — dá para sabê-lo sem decodificar a imagem.
 */
function luminanciaDoPrimeiroPixel(png: Buffer): number {
  const idat: Buffer[] = [];
  let bytesPorPixel = 0;
  for (let deslocamento = 8; deslocamento < png.length; ) {
    const tamanho = png.readUInt32BE(deslocamento);
    const tipo = png.toString('ascii', deslocamento + 4, deslocamento + 8);
    if (tipo === 'IHDR') {
      const [profundidade, cor, , , entrelacado] = png.subarray(deslocamento + 16, deslocamento + 21);
      const valido = profundidade === 8 && entrelacado === 0 && (cor === 2 || cor === 6);
      if (!valido) throw new Error(`PNG esperado de 8 bits, RGB(A) e sem entrelaçamento (veio ${profundidade} bits, cor ${cor}, entrelaçado ${entrelacado}).`);
      bytesPorPixel = cor === 2 ? 3 : 4;
    }
    if (tipo === 'IDAT') idat.push(png.subarray(deslocamento + 8, deslocamento + 8 + tamanho));
    deslocamento += 12 + tamanho;
  }
  const [r, g, b] = inflateSync(Buffer.concat(idat)).subarray(1, 1 + bytesPorPixel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('a vitrine do tour em tema claro', () => {
  it('tem os quatro capítulos do roteiro, na ordem, e todo quadro pertence a um deles', () => {
    expect(VITRINE.nome).toBe('vitrine');
    expect(VITRINE.fundo).toBe('claro');
    expect(capitulos()).toEqual(['Orquestrador', 'Acessar os fluxos', 'Ajustar um requisito', 'Conclusão do projeto']);
    for (const slide of VITRINE.slides) expect(slide.capitulo, slide.tipo).toBeTruthy();
  });

  it('o capítulo do Orquestrador vem da tela de projeto e mostra também a matriz de impacto', () => {
    const telas = VITRINE.slides.filter((s) => s.capitulo === 'Orquestrador').map((s) => s.tela?.arquivo);
    expect(telas).toEqual(['tela-projeto-claro.png', 'tela-matriz-claro.png']);
  });

  it('cada capítulo abre por uma captura em tema claro que existe em public/capturas, com os destaques dentro dela', () => {
    for (const slide of VITRINE.slides) {
      if (slide.tipo !== 'tela') continue;
      const { arquivo: nome, largura, altura } = slide.tela!;
      expect(nome).toMatch(/-claro\.png$/);
      const caminho = arquivo(`/capturas/${nome}`);
      expect(existsSync(caminho), caminho).toBe(true);
      // O tema claro conferido no pixel: uma captura escura (a da home dá ~28) não passaria.
      expect(luminanciaDoPrimeiroPixel(readFileSync(caminho)), nome).toBeGreaterThan(200);
      const passos = slide.passos!;
      expect(passos.length).toBeGreaterThan(0);
      for (const { em, destaque } of passos) {
        const [x, y, larguraDoDestaque, alturaDoDestaque] = destaque;
        expect(em, `${nome}: instante do passo`).toBeGreaterThanOrEqual(0);
        expect(em, `${nome}: instante do passo`).toBeLessThan(slide.duracao);
        const dentro = x >= 0 && y >= 0 && larguraDoDestaque > 0 && alturaDoDestaque > 0 && x + larguraDoDestaque <= largura && y + alturaDoDestaque <= altura;
        expect(dentro, `${nome}: destaque ${destaque} fora de ${largura}×${altura}`).toBe(true);
      }
    }
  });

  it('termina no quadro composto da conclusão, com o título e os itens, e dura 44 s', () => {
    const ultimo = VITRINE.slides.at(-1)!;
    expect(ultimo.tipo).toBe('cartao');
    expect(ultimo.capitulo).toBe('Conclusão do projeto');
    expect(ultimo.titulo).toBe('Projeto concluído');
    expect(ultimo.itens).toEqual([
      'Entrega avaliada com a nota mínima de cada avaliador',
      'Itens integrados no branch do projeto',
      'A Pull Request do projeto aguarda a sua revisão',
    ]);
    expect(VITRINE.slides.reduce((soma, slide) => soma + slide.duracao, 0)).toBe(44);
  });

  it('não tem legenda por cima do vídeo, como as mídias da home (US #467)', () => {
    for (const slide of VITRINE.slides) {
      expect(slide.legenda).toBeUndefined();
      for (const passo of slide.passos ?? []) expect(passo.legenda).toBeUndefined();
    }
  });

  it('o documento do gravador empilha os quadros no palco claro, com as capturas e sem legenda', () => {
    const { total, documento } = html(VITRINE);

    expect(total).toBe(44);
    expect(documento.match(/<section class="slide slide-claro s\d+-slide">/g)).toHaveLength(VITRINE.slides.length);
    expect(documento).not.toContain('class="legenda');
    expect(documento).toContain('<h1>Projeto concluído</h1>');
    for (const slide of VITRINE.slides) {
      if (slide.tipo !== 'tela') continue;
      const png = readFileSync(arquivo(`/capturas/${slide.tela!.arquivo}`)).toString('base64');
      expect(documento, slide.tela!.arquivo).toContain(`data:image/png;base64,${png}`);
    }
  });

  it('nenhuma animação repete um instante: com o quadro inicial sem fade, ele esvaía ao longo do quadro inteiro', () => {
    // As mídias da home usam a mesma janela(): a correção não pode ter mudado o documento delas.
    for (const midia of [...MIDIAS, VITRINE]) {
      const { documento } = html(midia);
      const blocos = [...documento.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)];

      expect(blocos.length, midia.nome).toBeGreaterThan(5);
      for (const [, nome, corpo] of blocos) {
        const instantes = [...corpo.matchAll(/([\d.]+)% \{/g)].map((m) => Number(m[1]));
        expect(instantes.length, nome).toBeGreaterThan(1);
        for (const [i, instante] of instantes.entries()) {
          if (i > 0) expect(instante, `${midia.nome} ${nome}: ${instantes.join('%, ')}%`).toBeGreaterThan(instantes[i - 1]);
        }
      }
    }
  });

  it('a mídia gerada está em public/midia, dentro do orçamento do repositório (1,5 MB por arquivo, 25 MB na pasta)', () => {
    const tamanhos = ['mp4', 'webm', 'jpg'].map((extensao) => {
      const caminho = arquivo(`/midia/${VITRINE.nome}.${extensao}`);
      expect(existsSync(caminho), `gerada por npm run midia -- ${VITRINE.nome}: ${caminho}`).toBe(true);
      return statSync(caminho).size;
    });
    for (const tamanho of tamanhos) expect(tamanho).toBeLessThanOrEqual(ORCAMENTO.porArquivo);
    const total = readdirSync(arquivo('/midia')).reduce((soma, nome) => soma + statSync(arquivo(`/midia/${nome}`)).size, 0);
    expect(total).toBeLessThanOrEqual(ORCAMENTO.total);
  });
});
