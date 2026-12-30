/** O teto da captura de um relato, em bytes (RelatosV1.TamanhoMaximoDaCaptura): 2 MB. */
export const TAMANHO_MAXIMO_DA_CAPTURA = 2 * 1024 * 1024;

/** A captura escolhida: o nome do arquivo e a imagem em base64, como o POST /api/relatos a recebe. */
export interface Captura {
  nome: string;
  base64: string;
}

/** O começo do base64 de um PNG (a assinatura de 8 bytes) e de um JPEG (FF D8 FF): o que a API confere, e não a extensão. */
const ASSINATURAS = ['iVBORw0KGgo', '/9j/'];

function emBase64(arquivo: File): Promise<string> {
  return new Promise((pronto, falhou) => {
    const leitor = new FileReader();
    leitor.onload = () => pronto(String(leitor.result).split(',')[1] ?? '');
    leitor.onerror = () => falhou(new Error(`Não foi possível ler ${arquivo.name}. Escolha o arquivo de novo.`));
    leitor.readAsDataURL(arquivo);
  });
}

/** Lê a captura de um relato e recusa, com o motivo, o que a API recusaria: acima de 2 MB ou fora de PNG e JPEG. */
export async function lerCaptura(arquivo: File): Promise<Captura> {
  if (arquivo.size > TAMANHO_MAXIMO_DA_CAPTURA) throw new Error(`${arquivo.name} passa de 2 MB. Escolha uma imagem menor.`);
  const base64 = await emBase64(arquivo);
  if (!ASSINATURAS.some((inicio) => base64.startsWith(inicio))) throw new Error(`${arquivo.name} não é uma imagem PNG ou JPEG.`);
  return { nome: arquivo.name, base64 };
}
