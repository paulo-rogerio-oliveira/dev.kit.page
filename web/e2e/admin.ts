import { expect, type APIRequestContext } from '@playwright/test';
import { API, NOVA_SENHA, SENHA_INICIAL } from './ambiente';

/**
 * O admin com a senha definitiva. Os cenários dividem a mesma base: se outro cenário já trocou a
 * senha, ela entra; se este roda sozinho, a troca obrigatória é feita aqui pela API.
 */
export async function garantirSenhaDefinitiva(request: APIRequestContext) {
  if ((await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).ok()) return;
  const inicial = await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: SENHA_INICIAL } });
  expect(inicial.ok()).toBeTruthy();
  const { token } = (await inicial.json()) as { token: string };
  const troca = await request.post(`${API}/api/auth/trocar-senha`, {
    data: { senhaAtual: SENHA_INICIAL, novaSenha: NOVA_SENHA }, headers: { Authorization: `Bearer ${token}` },
  });
  expect(troca.ok()).toBeTruthy();
}

/**
 * (projeto sync) O plano do usuário, trocado pelo admin como na aba Planos (PUT /api/usuarios/{id}/plano). Todo usuário
 * nasce no Básico; os cenários do Remote control, dos Projetos e do Design passam o usuário ao Pro ANTES do login dele,
 * para a sessão do site já trazer o plano. Pelo login (procura em GET /api/planos) ou pelo id.
 */
export async function definirPlano(request: APIRequestContext, usuario: string | number, plano: 'basico' | 'pro' = 'pro') {
  await garantirSenhaDefinitiva(request);
  const { token } = (await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json()) as { token: string };
  const headers = { Authorization: `Bearer ${token}` };
  let id = usuario;
  if (typeof usuario === 'string') {
    const lista = (await (await request.get(`${API}/api/planos`, { headers })).json()) as { id: number; login: string }[];
    const achado = lista.find((u) => u.login === usuario);
    expect(achado, `usuário ${usuario} na aba Planos`).toBeTruthy();
    id = achado!.id;
  }
  const troca = await request.put(`${API}/api/usuarios/${id}/plano`, { headers, data: { plano } });
  expect(troca.ok(), await troca.text()).toBeTruthy();
}
