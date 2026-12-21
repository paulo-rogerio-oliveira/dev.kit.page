import { expect, type APIRequestContext } from '@playwright/test';
import type { DocumentoMatrix, ResultadoDoDesenhoMatrix, ResultadoMatrix } from '../src/api/matrix';
import { cenarioDoDesenho } from '../src/componentes/matrix/fixtures';
import { definirPlano, garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/** Os cabeçalhos do cliente atual: avaliação, matrix-v2 e o cadastro com o desenho (matrix-desenho-v1). */
export const CABECALHOS_DO_DESENHO = { 'X-DevKit-Matrix-Avaliacao': '1', 'X-DevKit-Matrix-Obrigacoes': '1', 'X-DevKit-Matrix-Desenho': '1' };

async function conta(request: APIRequestContext, admin: string, empresa: number, prefixo: string, nome: string) {
  const criada = await request.post(`${API}/api/usuarios`, { headers: { Authorization: `Bearer ${admin}` },
    data: { login: `${prefixo}-${Date.now()}`, nome, papel: 'dev', empresaId: empresa } });
  expect(criada.ok(), await criada.text()).toBeTruthy();
  const { usuario, senhaTemporaria } = await criada.json();
  await definirPlano(request, usuario.id); // (projeto sync) o projeto e o Remote control são do Pro
  const inicial = await (await request.post(`${API}/api/auth/login`, { data: { login: usuario.login, senha: senhaTemporaria } })).json();
  const troca = await request.post(`${API}/api/auth/trocar-senha`, { headers: { Authorization: `Bearer ${inicial.token}` }, data: { senhaAtual: senhaTemporaria, novaSenha: NOVA_SENHA } });
  expect(troca.ok()).toBeTruthy();
  return troca.json();
}

/**
 * O cenário das propostas do desenho na API real, com dados fictícios na base descartável do runner: o projeto "Chat com work item
 * como recurso", o mapa da aplicação dev.kit com o cadastro dos componentes, a matriz chat-recursos (rótulos, uma layer sem decisão,
 * layers não aplicáveis) e as posições do desenho. Reutilizável na recaptura.
 */
export async function prepararDesenho(request: APIRequestContext) {
  await garantirSenhaDefinitiva(request);
  const admin = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const criadaEmpresa = await request.post(`${API}/api/empresas`, { headers: { Authorization: `Bearer ${admin.token}` },
    data: { nome: `Equipe fictícia do desenho ${Date.now()}`, plano: 'Empresarial', assentos: 5 } });
  expect(criadaEmpresa.ok(), await criadaEmpresa.text()).toBeTruthy();
  const empresa = await criadaEmpresa.json();
  const sessao = await conta(request, admin.token, empresa.id, 'demonstracao-matrix', 'Demonstração');
  const leitor = await conta(request, admin.token, empresa.id, 'leitor-desenho', 'Leitor de demonstração');
  const headers = { Authorization: `Bearer ${sessao.token}`, ...CABECALHOS_DO_DESENHO };
  const c = cenarioDoDesenho(sessao.login);
  const envio = { slug: 'chat-recursos', nome: 'Chat com work item como recurso', nivel: 'usuario', time: '', repositorios: c.repositorios,
    branch: 'feature/dev/projeto-chat-recursos', semanaConvertida: false, definicao: 'O chat da task recebe o work item como recurso (cenário de demonstração).',
    anexos: [], autonomia: true, paralelismo: 2, destinoDaPr: 'develop', situacao: 'aprovado', versao: null,
    itens: [1, 2].map(numero => ({ numero, titulo: numero === 1 ? 'Host e API: o anexo do work item' : 'Board e devcli: a fila da task', descricao: '', fluxo: 'Tela',
      repositorios: c.repositorios, componentes: [], dependencias: numero === 2 ? [1] : [], onda: numero, workItemId: 0, situacao: 'planejado',
      branch: `feature/dev/projeto-chat-recursos-item-${numero}` })) };
  const criado = await request.put(`${API}/api/projetos`, { headers, data: envio });
  expect(criado.status(), await criado.text()).toBe(201);
  const projeto = await criado.json();
  const concessao = await request.post(`${API}/api/projetos/${projeto.id}/acessos`, { headers, data: { usuario: leitor.login, papel: 'leitor' } });
  expect(concessao.ok(), await concessao.text()).toBeTruthy();

  async function gravar(documento: DocumentoMatrix, versaoEsperada: number): Promise<ResultadoMatrix> {
    const r = await request.put(`${API}/api/matrix/${documento.aplicacao}/${documento.tipo}/${documento.id}?aplicar=true`, { headers, data: { versaoEsperada, documento } });
    expect(r.ok(), await r.text()).toBeTruthy(); return r.json();
  }
  const mapa = await gravar(c.mapa, 0);
  const matriz = await gravar(c.matriz(mapa.revisao.versao), 0);
  const desenho = await request.put(`${API}/api/matrix/devkit/matriz/chat-recursos/desenho?aplicar=true`, { headers, data: { versaoEsperada: 0, desenho: c.desenho } });
  expect(desenho.ok(), await desenho.text()).toBeTruthy();
  return { sessao, leitor, headers, projeto, cenario: c, mapa: mapa.revisao, matriz: matriz.revisao, desenho: (await desenho.json() as ResultadoDoDesenhoMatrix).revisao };
}
