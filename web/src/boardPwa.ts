/** O escopo do worker do Remote control (projeto sync: o Board do site renomeado; o arquivo do worker continua o mesmo). */
export const ESCOPO_DO_PWA = '/remote-control';
/** O escopo de antes do Remote control: o worker instalado nele (e a assinatura do push) continua valendo. */
export const ESCOPO_ANTIGO_DO_PWA = '/board';

/** Manifesto e worker pertencem ao Remote control; outras páginas mantêm seu comportamento. */
export function prepararBoardPwa() {
  if (window.location.pathname !== ESCOPO_DO_PWA) return;
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifesto = document.createElement('link');
    manifesto.rel = 'manifest';
    manifesto.href = '/board.webmanifest';
    document.head.appendChild(manifesto);
  }
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/board-sw.js', { scope: ESCOPO_DO_PWA }).catch(() => {
      // A leitura online continua disponível quando o navegador recusa a instalação.
    });
  }
}
