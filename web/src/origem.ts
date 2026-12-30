import type { OrigemDaVisita } from './api/tipos';

/** A origem fica só nesta aba (fechou a aba, acabou), e só vai à API num envio da própria pessoa: cadastro, demonstração ou compra. */
export const CHAVE_DA_ORIGEM = 'devkitpage.origem';

/** O endereço do site de referência sem o caminho nem a query, que podem ter token ou dado pessoal; vazio no próprio site. */
function siteDeReferencia(referencia: string, siteAtual: string): string {
  try {
    const url = new URL(referencia);
    return /^https?:$/.test(url.protocol) && url.origin !== siteAtual ? url.origin : '';
  } catch {
    return '';
  }
}

/** A origem lida do endereço da chegada. Sem campanha nem referência, o objeto vazio: para a API, é a visita direta. */
export function lerOrigem(busca: string, referencia: string, siteAtual: string): OrigemDaVisita {
  const parametros = new URLSearchParams(busca);
  const origem: OrigemDaVisita = {
    utmSource: parametros.get('utm_source')?.trim(),
    utmMedium: parametros.get('utm_medium')?.trim(),
    utmCampaign: parametros.get('utm_campaign')?.trim(),
    site: siteDeReferencia(referencia, siteAtual),
  };
  return Object.fromEntries(Object.entries(origem).filter(([, valor]) => valor));
}

/**
 * De onde veio a visita (assinaturas-e-leads, item 6). A primeira leitura da aba fica guardada: a navegação pelo site tira a
 * campanha do endereço, e o cadastro costuma acontecer páginas depois. O main.tsx chama na abertura, antes das rotas.
 */
export function origemDaVisita(): OrigemDaVisita {
  try {
    const gravada = sessionStorage.getItem(CHAVE_DA_ORIGEM);
    if (gravada) return JSON.parse(gravada) as OrigemDaVisita;
  } catch { /* Sem o armazenamento (ou com ele estragado), vale o endereço de agora. */ }
  const origem = lerOrigem(window.location.search, document.referrer, window.location.origin);
  try {
    sessionStorage.setItem(CHAVE_DA_ORIGEM, JSON.stringify(origem));
  } catch { /* O navegador recusou gravar: a origem não pode impedir o envio. */ }
  return origem;
}
