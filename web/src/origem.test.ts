import { CHAVE_DA_ORIGEM, lerOrigem, origemDaVisita } from './origem';

const SITE = 'https://dev.kit.page';

describe('A origem da visita (assinaturas-e-leads, item 6)', () => {
  it('lê a campanha e o site de referência, este sem o caminho nem a query', () => {
    expect(lerOrigem('?utm_source=linkedin&utm_medium=social&utm_campaign=lancamento&gclid=1', 'https://www.linkedin.com/feed?token=segredo', SITE))
      .toEqual({ utmSource: 'linkedin', utmMedium: 'social', utmCampaign: 'lancamento', site: 'https://www.linkedin.com' });
  });

  it.each([
    ['sem nada', '', ''],
    ['vinda do próprio site', '', `${SITE}/catalogo`],
    ['com a referência ilegível', '?utm_source=%20', 'não é endereço'],
    ['vinda de um aplicativo', '', 'android-app://com.google.android.gm/'],
  ])('%s, é a visita direta: o objeto vazio', (_caso, busca, referencia) => {
    expect(lerOrigem(busca, referencia, SITE)).toEqual({});
  });

  it('a primeira leitura da aba vale até o fim: navegar pelo site não apaga a campanha', () => {
    window.history.replaceState(null, '', '/?utm_source=newsletter');
    try {
      expect(origemDaVisita()).toEqual({ utmSource: 'newsletter' });
      window.history.replaceState(null, '', '/comprar');
      expect(origemDaVisita()).toEqual({ utmSource: 'newsletter' });
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('com o que está gravado estragado, lê de novo em vez de impedir o envio', () => {
    sessionStorage.setItem(CHAVE_DA_ORIGEM, '{');
    expect(origemDaVisita()).toEqual({});
  });
});
