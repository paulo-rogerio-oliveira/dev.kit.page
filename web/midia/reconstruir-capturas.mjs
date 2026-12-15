// Reconstrói três capturas da VITRINE a partir das capturas de design do git.kit (dados de demonstração): a tela do
// plano aguardando aprovação sem o véu do diálogo, e cada diálogo composto sobre o seu contexto escurecido. No projeto de
// design essas telas só existem assim — a captura de contexto traz o véu do modal mas não o modal, e o modal vem num
// recorte separado.
//
//   node midia/reconstruir-capturas.mjs <pasta telas do design> [pasta de saída = public/capturas]
//
// Usa o Chromium do Playwright do web/ para decodificar e compor os PNGs.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const [pastaDoDesign, pastaDeSaida = resolve(AQUI, '..', 'public', 'capturas')] = process.argv.slice(2);
if (!pastaDoDesign) {
  console.error('uso: node midia/reconstruir-capturas.mjs <pasta telas do design> [pasta de saída]');
  process.exit(2);
}

const captura = (pasta, versao) => `data:image/png;base64,${readFileSync(join(pastaDoDesign, pasta, `${versao}-captura.png`)).toString('base64')}`;
const fontes = {
  aprovacao: captura('boards-estados-plano-aprovar-contexto-light', 'v006'),
  aprovado: captura('boards-estados-plano-light', 'v011'),
  disparo: captura('boards-estados-plano-disparar-contexto-light', 'v006'),
  modalAprovar: captura('boards-estados-plano-aprovar-light', 'v009'),
  modalDisparar: captura('boards-estados-plano-disparar-light', 'v007'),
};

// A área cliente da janela (fora da barra de título e das bordas, que o sistema velou de outro jeito) e o botão primário
// do cabeçalho, que aparece DESABILITADO na captura de contexto porque o diálogo estava aberto.
const CLIENTE = [8, 33, 1920, 1007];
const APROVAR_PLANO = [1451, 68, 120, 36];
// O vermelho primário dos botões habilitados do cabeçalho (o "Disparar projeto" da mesma tela, no design).
const PRIMARIO = [217, 58, 47];
// A moldura preta de 8 px que o recorte do diálogo traz dos dois lados e embaixo.
const MOLDURA = 8;

const { chromium } = await import('@playwright/test');
const navegador = await chromium.launch();
try {
  const pagina = await navegador.newPage();
  const saida = await pagina.evaluate(async ({ fontes, CLIENTE, APROVAR_PLANO, PRIMARIO, MOLDURA }) => {
    const carregar = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [aprovacao, aprovado, disparo, modalAprovar, modalDisparar] = await Promise.all(Object.values(fontes).map(carregar));
    const { width, height } = aprovacao;
    const tela = () => { const c = document.createElement('canvas'); c.width = width; c.height = height; return [c, c.getContext('2d')]; };
    const luminancia = (d, p) => 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2];

    const [cPlano, gPlano] = tela();
    gPlano.drawImage(aprovacao, 0, 0);
    const escuro = gPlano.getImageData(0, 0, width, height);
    const [cClaro, gClaro] = tela();
    gClaro.drawImage(aprovado, 0, 0);
    const claro = gClaro.getImageData(0, 0, width, height);

    // O véu é uniforme: claro = k * escuro + m por canal, ajustado nas faixas iguais das duas telas (abas e contagens).
    const faixas = [[20, 140, 560, 36], [48, 196, 760, 84]];
    const soma = [0, 1, 2].map(() => ({ n: 0, xe: 0, ye: 0, xe2: 0, xeye: 0 }));
    for (const [x0, y0, w, h] of faixas) {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          const p = (y * width + x) * 4;
          for (let c = 0; c < 3; c++) {
            const s = soma[c];
            const e = escuro.data[p + c];
            const l = claro.data[p + c];
            s.n++; s.xe += e; s.ye += l; s.xe2 += e * e; s.xeye += e * l;
          }
        }
      }
    }
    const ajuste = soma.map((s) => {
      const k = (s.n * s.xeye - s.xe * s.ye) / (s.n * s.xe2 - s.xe * s.xe);
      return [k, (s.ye - k * s.xe) / s.n];
    });
    for (let p = 0; p < escuro.data.length; p += 4) {
      for (let c = 0; c < 3; c++) {
        escuro.data[p + c] = Math.max(0, Math.min(255, Math.round(ajuste[c][0] * escuro.data[p + c] + ajuste[c][1])));
      }
    }

    // O botão habilitado: o fill desabilitado (o tom mais escuro do retângulo) vira o primário e o texto e o ícone (mais
    // claros que o fill) viram branco, na proporção da luminância; o resto do retângulo (a janela) fica como está.
    const d = escuro.data;
    const [bx, by, bw, bh] = APROVAR_PLANO;
    const noBotao = (p) => d[p] - d[p + 1] > 12;
    let fundo = 255;
    let texto = 0;
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        const p = (y * width + x) * 4;
        if (!noBotao(p)) continue;
        fundo = Math.min(fundo, luminancia(d, p));
        texto = Math.max(texto, luminancia(d, p));
      }
    }
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        const p = (y * width + x) * 4;
        if (!noBotao(p)) continue;
        const t = Math.max(0, Math.min(1, (luminancia(d, p) - fundo) / (texto - fundo)));
        for (let c = 0; c < 3; c++) d[p + c] = Math.round(PRIMARIO[c] + (255 - PRIMARIO[c]) * t);
      }
    }
    gPlano.putImageData(escuro, 0, 0);
    // A moldura da janela (barra de título e bordas) tem outro véu, do sistema: vem da captura clara já existente.
    const [cBase, gBase] = tela();
    gBase.drawImage(aprovado, 0, 0);
    gBase.drawImage(cPlano, ...CLIENTE, ...CLIENTE);

    const compor = (fundo, modal) => {
      const [c, g] = tela();
      g.drawImage(fundo, 0, 0);
      const w = modal.width - 2 * MOLDURA;
      const h = modal.height - MOLDURA;
      g.drawImage(modal, MOLDURA, 0, w, h, Math.round((width - w) / 2), Math.round((height - h) / 2), w, h);
      return c.toDataURL('image/png');
    };
    return {
      ajuste,
      plano: cBase.toDataURL('image/png'),
      aprovar: compor(aprovacao, modalAprovar),
      disparar: compor(disparo, modalDisparar),
    };
  }, { fontes, CLIENTE, APROVAR_PLANO, PRIMARIO, MOLDURA });

  for (const [nome, dados] of Object.entries(saida)) {
    if (nome === 'ajuste') continue;
    writeFileSync(join(pastaDeSaida, `tela-${nome}-claro.png`), Buffer.from(dados.split(',')[1], 'base64'));
  }
  console.log(JSON.stringify(saida.ajuste));
} finally {
  await navegador.close();
}
