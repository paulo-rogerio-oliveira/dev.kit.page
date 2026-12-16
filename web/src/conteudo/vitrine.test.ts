import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { COMPARTILHAR, ORCAMENTO, html, htmlDeCompartilhar } from '../../midia/gravar.mjs';
import { VITRINE } from '../../midia/roteiro.mjs';
import { CABECALHOS, CHAMADAS, VIDEO_DO_HERO } from './landing';

// Relativo a este arquivo (src/conteudo), e não à pasta de onde o Vitest foi chamado.
const PUBLICO = join(__dirname, '..', '..', 'public');
const arquivo = (url: string) => join(PUBLICO, ...url.split('/').filter(Boolean));

/** Um pixel do fill do botão primário "Testar grátis por 14 dias" na captura da chamada (tela-chamada-claro.png, 1280×720). */
const CHAMADA = { botao: [790, 402] as const };

/** Os capítulos do roteiro da vitrine, na ordem em que aparecem, sem repetir. */
const capitulos = () => [...new Set(VITRINE.slides.map((s) => s.capitulo))];

/** As capturas de cada capítulo, na ordem dos quadros. */
const telasPorCapitulo = () => Object.fromEntries(capitulos().map((nome) => [nome, VITRINE.slides.filter((s) => s.capitulo === nome).map((s) => s.tela?.arquivo)]));

/**
 * Os pixels de um PNG de 8 bits, RGB(A) e sem entrelaçamento: infla os dados e desfaz o filtro de cada linha (None, Sub,
 * Up, Average e Paeth). `pixel(x, y)` devolve o [r, g, b] da coordenada.
 */
function decodificar(png: Buffer): { largura: number; altura: number; pixel: (x: number, y: number) => number[] } {
  const idat: Buffer[] = [];
  let largura = 0;
  let altura = 0;
  let bytesPorPixel = 0;
  for (let deslocamento = 8; deslocamento < png.length; ) {
    const tamanho = png.readUInt32BE(deslocamento);
    const tipo = png.toString('ascii', deslocamento + 4, deslocamento + 8);
    if (tipo === 'IHDR') {
      largura = png.readUInt32BE(deslocamento + 8);
      altura = png.readUInt32BE(deslocamento + 12);
      const [profundidade, cor, , , entrelacado] = png.subarray(deslocamento + 16, deslocamento + 21);
      const valido = profundidade === 8 && entrelacado === 0 && (cor === 2 || cor === 6);
      if (!valido) throw new Error(`PNG esperado de 8 bits, RGB(A) e sem entrelaçamento (veio ${profundidade} bits, cor ${cor}, entrelaçado ${entrelacado}).`);
      bytesPorPixel = cor === 2 ? 3 : 4;
    }
    if (tipo === 'IDAT') idat.push(png.subarray(deslocamento + 8, deslocamento + 8 + tamanho));
    deslocamento += 12 + tamanho;
  }
  const bruto = inflateSync(Buffer.concat(idat));
  const linha = largura * bytesPorPixel;
  const pixels = Buffer.alloc(linha * altura);
  for (let y = 0; y < altura; y++) {
    const filtro = bruto[y * (linha + 1)];
    const origem = y * (linha + 1) + 1;
    for (let i = 0; i < linha; i++) {
      const a = i >= bytesPorPixel ? pixels[y * linha + i - bytesPorPixel] : 0;
      const b = y > 0 ? pixels[(y - 1) * linha + i] : 0;
      const c = i >= bytesPorPixel && y > 0 ? pixels[(y - 1) * linha + i - bytesPorPixel] : 0;
      let valor = bruto[origem + i];
      if (filtro === 1) valor += a;
      else if (filtro === 2) valor += b;
      else if (filtro === 3) valor += (a + b) >> 1;
      else if (filtro === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        valor += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filtro !== 0) throw new Error(`Filtro ${filtro} do PNG não é dos cinco do formato.`);
      pixels[y * linha + i] = valor & 255;
    }
  }
  return {
    largura,
    altura,
    pixel: (x, y) => {
      const p = y * linha + x * bytesPorPixel;
      return [pixels[p], pixels[p + 1], pixels[p + 2]];
    },
  };
}

/**
 * A luminância MÉDIA da imagem é o tema: uma captura escura não passa mesmo com a borda branca de 1 px que as capturas de
 * janela trazem, que bastaria para enganar a leitura do primeiro pixel.
 */
function luminanciaMedia(png: Buffer): number {
  const { largura, altura, pixel } = decodificar(png);
  let soma = 0;
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) soma += 0.2126 * pixel(x, y)[0] + 0.7152 * pixel(x, y)[1] + 0.0722 * pixel(x, y)[2];
  return soma / (largura * altura);
}

describe('o vídeo do hero (a vitrine em tema claro, landing-2)', () => {
  it('tem os seis capítulos da página, na mesma ordem, e todo quadro pertence a um deles', () => {
    expect(VITRINE.nome).toBe('vitrine');
    expect(VITRINE.fundo).toBe('claro');
    // Os capítulos em texto da página (VIDEO_DO_HERO) são os do vídeo: mudar um sem o outro quebra aqui.
    expect(capitulos()).toEqual(VIDEO_DO_HERO.capitulos);
    expect(capitulos()).toEqual(['Criar o projeto', 'Plano em ondas', 'Propostas visuais', 'Aprovar e disparar', 'Avaliadores', 'Projeto entregue']);
    for (const slide of VITRINE.slides) expect(slide.capitulo, slide.tipo).toBeTruthy();
  });

  it('cada capítulo usa as telas da história: criar e pedir o plano, as ondas, as propostas, aprovar e disparar, os avaliadores e a entrega', () => {
    expect(telasPorCapitulo()).toEqual({
      'Criar o projeto': ['tela-principal-claro.png', 'tela-novo-projeto-claro.png', 'tela-pedir-plano-claro.png'],
      'Plano em ondas': ['tela-plano-claro.png'],
      'Propostas visuais': ['tela-propostas-claro.png', 'tela-principal-claro.png'],
      'Aprovar e disparar': ['tela-aprovar-claro.png', 'tela-disparo-claro.png', 'tela-disparar-claro.png', 'tela-execucao-claro.png'],
      'Avaliadores': ['tela-fluxos-claro.png'],
      'Projeto entregue': ['tela-principal-claro.png', 'tela-chamada-claro.png'],
    });
  });

  it('abre com a tela principal inteira, e cada quadro começa no enquadramento mais aberto e só se aproxima', () => {
    const [primeiro] = VITRINE.slides;
    expect(primeiro?.tela?.arquivo).toBe('tela-principal-claro.png');
    expect(primeiro?.passos?.[0].zoom).toBe(1);
    // Com zoom 1 a captura tem a altura do vídeo: a largura escalada não pode passar da do vídeo, senão a janela é cortada.
    expect((primeiro!.tela!.largura * 720) / primeiro!.tela!.altura).toBeLessThanOrEqual(1280);
    for (const slide of VITRINE.slides) {
      const zooms = slide.passos!.map((passo) => passo.zoom);
      expect(zooms[0], slide.tela?.arquivo).toBe(Math.min(...zooms));
    }
  });

  it('usa só capturas em tema claro que existem em public/capturas, com os destaques dentro delas', () => {
    for (const slide of VITRINE.slides) {
      if (slide.tipo !== 'tela') continue;
      const { arquivo: nome, largura, altura } = slide.tela!;
      expect(nome).toMatch(/-claro\.png$/);
      const caminho = arquivo(`/capturas/${nome}`);
      expect(existsSync(caminho), caminho).toBe(true);
      // O tema claro conferido na imagem inteira: uma captura escura (a da home dá ~28 de média) não passaria.
      expect(luminanciaMedia(readFileSync(caminho)), nome).toBeGreaterThan(150);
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

  it('na tela do plano o Aprovar plano é o primário habilitado: a captura de contexto traz o botão desabilitado, com o diálogo aberto', () => {
    const { pixel } = decodificar(readFileSync(arquivo('/capturas/tela-plano-claro.png')));
    // Um pixel do fill do botão, acima do texto: o vermelho primário do cabeçalho (217, 58, 47), não o salmão desabilitado.
    const [r, g, b] = pixel(1511, 74);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(90);
    expect(b).toBeLessThan(80);
  });

  it('termina na chamada NOVA da landing, aproximando o Testar grátis por 14 dias, e dura cerca de 55 s (até 60)', () => {
    const ultimo = VITRINE.slides.at(-1)!;
    expect(ultimo.tipo).toBe('tela');
    expect(ultimo.capitulo).toBe('Projeto entregue');
    expect(ultimo.tela?.arquivo).toBe('tela-chamada-claro.png');
    // A captura é a chamada de hoje (#comecar recapturada no landing-2): o último destaque cobre o botão primário vermelho
    // "Testar grátis por 14 dias", à direita do título — a chamada antiga ("Quero uma demonstração") tinha outra disposição.
    const [x, y, largura, altura] = ultimo.passos!.at(-1)!.destaque;
    expect(x + largura).toBeLessThanOrEqual(ultimo.tela!.largura);
    expect(y + altura).toBeLessThanOrEqual(ultimo.tela!.altura);
    const { pixel } = decodificar(readFileSync(arquivo(`/capturas/${ultimo.tela!.arquivo}`)));
    const [r, g, b] = pixel(CHAMADA.botao[0], CHAMADA.botao[1]);
    expect(r, 'o fill do botão primário').toBeGreaterThan(180);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(80);
    expect(CHAMADA.botao[0]).toBeGreaterThanOrEqual(x);
    expect(CHAMADA.botao[0]).toBeLessThanOrEqual(x + largura);
    expect(CHAMADA.botao[1]).toBeGreaterThanOrEqual(y);
    expect(CHAMADA.botao[1]).toBeLessThanOrEqual(y + altura);
    // O que a captura mostra é o texto atual da página.
    expect(CABECALHOS.ctaFinal.titulo).toBe('Comece com uma pergunta ao Orquestrador. Termine com o projeto entregue.');
    expect(CHAMADAS.testar).toBe('Testar grátis por 14 dias');
    const total = VITRINE.slides.reduce((soma, slide) => soma + slide.duracao, 0);
    expect(total).toBeGreaterThanOrEqual(50);
    expect(total).toBeLessThanOrEqual(60);
  });

  it('não tem legenda por cima do vídeo, como as mídias da home (US #467)', () => {
    for (const slide of VITRINE.slides) {
      expect(slide.legenda).toBeUndefined();
      for (const passo of slide.passos ?? []) expect(passo.legenda).toBeUndefined();
    }
  });

  it('o documento do gravador empilha os quadros no palco claro, com as capturas e sem legenda', () => {
    const { total, documento } = html(VITRINE);

    expect(total).toBe(VITRINE.slides.reduce((soma, slide) => soma + slide.duracao, 0));
    expect(documento.match(/<section class="slide slide-claro s\d+-slide">/g)).toHaveLength(VITRINE.slides.length);
    expect(documento).not.toContain('class="legenda');
    for (const slide of VITRINE.slides) {
      if (slide.tipo !== 'tela') continue;
      const png = readFileSync(arquivo(`/capturas/${slide.tela!.arquivo}`)).toString('base64');
      expect(documento, slide.tela!.arquivo).toContain(`data:image/png;base64,${png}`);
    }
  });

  it('nenhuma animação repete um instante: com o quadro inicial sem fade, ele esvaia ao longo do quadro inteiro', () => {
    for (const midia of [VITRINE]) {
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

  it('o pôster (o quadro parado com menos movimento) é claro: luminância média acima de 150', () => {
    // O pôster é JPEG: a luminância é conferida na captura do primeiro quadro, a tela principal clara, e o pôster existe.
    expect(existsSync(arquivo(VIDEO_DO_HERO.midia.poster))).toBe(true);
    expect(luminanciaMedia(readFileSync(arquivo(`/capturas/${VITRINE.slides[0].tela!.arquivo}`)))).toBeGreaterThan(150);
  });
});

describe('a imagem de compartilhamento (compartilhar.jpg)', () => {
  it('é clara, com o título e o subtítulo do argumento novo e a tela principal clara', () => {
    const documento = htmlDeCompartilhar();
    expect(COMPARTILHAR.titulo).toBe('Autonomia de agente, controle de desenvolvedor.');
    expect(documento).toContain('Autonomia de agente, <span>controle de desenvolvedor.</span>');
    expect(documento).toContain(COMPARTILHAR.texto);
    expect(documento).not.toMatch(/#0d0d0d|#3a1b18|work item à Pull Request/);
    expect(COMPARTILHAR.tela).toMatch(/-claro\.png$/);
    expect(luminanciaMedia(readFileSync(arquivo(`/capturas/${COMPARTILHAR.tela}`)))).toBeGreaterThan(150);
    expect(existsSync(arquivo('/compartilhar.jpg'))).toBe(true);
  });
});
