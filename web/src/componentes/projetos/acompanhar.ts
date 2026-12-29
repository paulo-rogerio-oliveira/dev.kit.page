/**
 * (repo-e-matriz · item 9, componente acompanhar-projeto) O ↗ Acompanhar do projeto no site: o Executando do Remote control
 * (o Board do site) filtrado pelo projeto, o mesmo recorte do desktop (a tela Fluxos com Projetos em execução no projeto) e do
 * devcli (`processos --projeto`). O filtro vale também para o projeto sem execução aberta, com o vazio próprio. O parâmetro
 * vive na URL: o card do Board o grava ali, e Projetos e a aba Ondas chegam por ele.
 */
import { ROTA_DO_REMOTE_CONTROL } from '../../navegacao';

export const parametroDoAcompanhar = 'acompanhar';

export function destinoDoAcompanhar(slug: string) {
  return `${ROTA_DO_REMOTE_CONTROL}?aba=board&${parametroDoAcompanhar}=${encodeURIComponent(slug)}`;
}
