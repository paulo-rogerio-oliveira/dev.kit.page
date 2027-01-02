import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, useRef, type ReactNode } from 'react';
import { entraNoPainel, papelDa, useSessao } from './sessao';
import { Landing } from './paginas/Landing';
import { Login } from './paginas/Login';
import { TrocarSenha } from './paginas/TrocarSenha';
import { Dashboard } from './paginas/Dashboard';
import { Empresas } from './paginas/Empresas';
import { Usuarios } from './paginas/Usuarios';
import { Catalogo } from './paginas/Catalogo';
import { Aderir } from './paginas/Aderir';
import { DefinirSenha } from './paginas/DefinirSenha';
import { Conta } from './paginas/Conta';
import { Comprar } from './paginas/Comprar';
import { CompraConcluida } from './paginas/CompraConcluida';
import { Baixar } from './paginas/Baixar';
import { Renovar } from './paginas/Renovar';
import { Termos } from './paginas/Termos';
import { Sobre } from './paginas/Sobre';
import { EmpresaUsuarios } from './paginas/EmpresaUsuarios';
import { EmpresaCatalogo } from './paginas/EmpresaCatalogo';
import { EmpresaConhecimento } from './paginas/EmpresaConhecimento';
import { Relatos } from './paginas/Relatos';
import { Design, VersaoDoDesign } from './paginas/Design';
import { Projetos } from './paginas/Projetos';
import { Produtos } from './paginas/Produtos';
import { Board } from './paginas/Board';
import { Planos } from './paginas/Planos';
import { PagamentosAdmin } from './paginas/PagamentosAdmin';
import { Leads } from './paginas/Leads';
import { Email } from './paginas/Email';
import { Novidades } from './paginas/Novidades';
import { NovidadesAdmin } from './paginas/NovidadesAdmin';
import { PRODUTOS_NO_PRO, RecursoDoPro } from './componentes/Plano';
import { Documentacao } from './paginas/Documentacao';
import { inicioDaSessao, podeAbrir, ROTA_DA_DOCUMENTACAO, ROTA_DAS_NOVIDADES, ROTA_DO_REMOTE_CONTROL, ROTA_DO_SOBRE, ROTA_DOS_TERMOS } from './navegacao';

/**
 * A rota protegida: sem sessão (ou com ela vencida) volta ao login; com a troca de senha
 * pendente, só a troca é acessível — a mesma regra que a API aplica (403). Quem não pode abrir a rota volta ao
 * INÍCIO DO PERFIL (inicioDaSessao): o usuário (papel dev) à Minha conta (projeto sync); o gestor e o admin ao Uso (/dashboard).
 * `soAdmin` (US #381) é do admin; `doPainel` (US #405) é do painel, onde o dev não entra; `soGestor` (US #425) é a
 * administração da empresa; `daEmpresa` (US #491) é de quem é DA empresa — o gestor e o dev —, e não do admin.
 */
export function RotaProtegida({ children, permiteTrocaPendente = false, soAdmin = false, doPainel = false, soGestor = false, daEmpresa = false }: {
  children: ReactNode;
  permiteTrocaPendente?: boolean;
  soAdmin?: boolean;
  doPainel?: boolean;
  soGestor?: boolean;
  daEmpresa?: boolean;
}) {
  const { sessao } = useSessao();
  const local = useLocation();

  if (!sessao) return <Navigate to="/login" replace state={{ de: local.pathname + local.search + local.hash }} />;
  if (sessao.deveTrocarSenha && !permiteTrocaPendente) return <Navigate to="/trocar-senha" replace state={{ de: local.pathname + local.search + local.hash }} />;
  if (!permiteTrocaPendente && !podeAbrir(sessao, local.pathname)) return <Navigate to={inicioDaSessao(sessao)} replace state={{ acessoNegado: true }} />;
  // As salvaguardas por papel também levam ao início do perfil (o dev ia à conta antes da navegação por perfil).
  const inicio = inicioDaSessao(sessao);
  if ((doPainel || soAdmin || soGestor) && !entraNoPainel(sessao)) return <Navigate to={inicio} replace />;
  if (soAdmin && papelDa(sessao) !== 'admin') return <Navigate to={inicio} replace />;
  if (soGestor && papelDa(sessao) !== 'gestor') return <Navigate to={inicio} replace />;
  if (daEmpresa && papelDa(sessao) === 'admin') return <Navigate to={inicio} replace />;
  return <>{children}</>;
}

/**
 * (projeto sync) O Board do site virou o Remote control: o /board antigo (links, notificações e o app instalado) leva a
 * /remote-control com a mesma query e o mesmo hash (a notificação, a aba, a máquina).
 */
function BoardAntigo() {
  const local = useLocation();
  return <Navigate to={`${ROTA_DO_REMOTE_CONTROL}${local.search}${local.hash}`} replace />;
}

/**
 * O catálogo: a vitrine é pública (a landing leva a ela), mas não é do usuário logado (projeto sync): o papel dev volta ao
 * início com o aviso de acesso negado, como numa rota protegida. O gestor e o admin continuam.
 */
function CatalogoDoSite() {
  const { sessao } = useSessao();
  const local = useLocation();
  if (sessao && !sessao.deveTrocarSenha && !podeAbrir(sessao, local.pathname)) return <Navigate to={inicioDaSessao(sessao)} replace state={{ acessoNegado: true }} />;
  return <Catalogo />;
}

function FocoDaRota() {
  const local = useLocation();
  const consulta = new URLSearchParams(local.search);
  const projeto = local.pathname === '/projetos' ? consulta.get('projeto') || consulta.get('slug') || '' : '';
  const nivel = consulta.get('nivel') ?? '';
  const situacao = consulta.get('situacao') ?? '';
  const anterior = useRef({ caminho: local.pathname, projeto, nivel, situacao });
  useEffect(() => {
    const main = document.querySelector<HTMLElement>('main');
    if (main) { main.id = 'conteudo-principal'; main.tabIndex = -1; }
    const antes = anterior.current;
    anterior.current = { caminho: local.pathname, projeto, nivel, situacao };
    const mudouPagina = antes.caminho !== local.pathname;
    // Filtrar também pode fechar o detalhe: nesse caso o foco permanece no próprio filtro.
    const mudouProjeto = antes.projeto !== projeto && antes.nivel === nivel && antes.situacao === situacao;
    if (!mudouPagina && !mudouProjeto) return;
    const focar = () => {
      const alvo = projeto ? document.querySelector<HTMLElement>('main [data-foco-navegacao="projeto"]')
        : main?.querySelector<HTMLElement>('h1') ?? main;
      if (!alvo) return false;
      alvo.tabIndex = -1; alvo.focus({ preventScroll: true }); return true;
    };
    if (focar()) return;
    // O retorno de outra página pode precisar aguardar os dados do projeto.
    const observador = new MutationObserver(() => { if (focar()) observador.disconnect(); });
    observador.observe(document.body, { childList: true, subtree: true });
    return () => observador.disconnect();
  }, [local.pathname, projeto, nivel, situacao]);
  return null;
}

export function App() {
  return (
    <><FocoDaRota />
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/catalogo" element={<CatalogoDoSite />} />
      <Route path="/aderir" element={<Aderir />} />
      <Route path="/definir-senha" element={<DefinirSenha />} />
      <Route path="/comprar" element={<Comprar />} />
      <Route path="/compra-concluida" element={<CompraConcluida />} />
      {/* (assinaturas-e-leads, item 6) As páginas dos links dos e-mails: o download do teste e a renovação pelo Pix. */}
      <Route path="/baixar" element={<Baixar />} />
      <Route path="/renovar" element={<Renovar />} />
      {/* (termos, item 3) As páginas institucionais: abrem com e sem login. */}
      <Route path={ROTA_DOS_TERMOS} element={<Termos />} />
      <Route path={ROTA_DO_SOBRE} element={<Sobre />} />
      {/* (termos, item 5) As novidades por versão, também públicas. */}
      <Route path={ROTA_DAS_NOVIDADES} element={<Novidades />} />
      <Route path="/trocar-senha" element={<RotaProtegida permiteTrocaPendente><TrocarSenha /></RotaProtegida>} />
      <Route path="/conta" element={<RotaProtegida><Conta /></RotaProtegida>} />
      <Route path="/dashboard" element={<RotaProtegida doPainel><Dashboard /></RotaProtegida>} />
      <Route path="/empresas" element={<RotaProtegida soAdmin><Empresas /></RotaProtegida>} />
      <Route path="/usuarios" element={<RotaProtegida soAdmin><Usuarios /></RotaProtegida>} />
      {/* (projeto sync) A aba Planos: os planos dos usuários e os preços — só do admin. */}
      <Route path="/planos" element={<RotaProtegida soAdmin><Planos /></RotaProtegida>} />
      {/* (pagamento-asaas) A aba Pagamentos: o ambiente do Asaas (sem a chave), as chaves Pix e a simulação no sandbox — só do admin. */}
      <Route path="/pagamentos" element={<RotaProtegida soAdmin><PagamentosAdmin /></RotaProtegida>} />
      {/* (assinaturas-e-leads, item 8) Os leads e a situação do envio de e-mail — só do admin. */}
      <Route path="/leads" element={<RotaProtegida soAdmin><Leads /></RotaProtegida>} />
      <Route path="/email" element={<RotaProtegida soAdmin><Email /></RotaProtegida>} />
      {/* A página das releases do básico (US #425) virou a aba Releases do /catalogo (US #461): o link antigo leva para lá. */}
      <Route path="/catalogo-base" element={<RotaProtegida soAdmin><Navigate to="/catalogo?aba=releases" replace /></RotaProtegida>} />
      {/* (termos, item 4) O cadastro das novidades por versão — só do admin. */}
      <Route path="/novidades/gerenciar" element={<RotaProtegida soAdmin><NovidadesAdmin /></RotaProtegida>} />
      <Route path="/empresa/usuarios" element={<RotaProtegida soGestor><EmpresaUsuarios /></RotaProtegida>} />
      <Route path="/empresa/catalogo" element={<RotaProtegida soGestor><EmpresaCatalogo /></RotaProtegida>} />
      <Route path="/empresa/conhecimento" element={<RotaProtegida daEmpresa><EmpresaConhecimento /></RotaProtegida>} />
      {/* Os relatos dos usuários (US #602): do painel — o admin geral vê todos, o gestor os da empresa dele; o dev vai à conta. */}
      <Route path="/relatos" element={<RotaProtegida doPainel><Relatos /></RotaProtegida>} />
      {/* O design compartilhado (US #669) e o link estável da PR; os Projetos; o Remote control (o Board do site renomeado).
          (projeto sync) Os três são do plano Pro: no Básico, o cartão do recurso Pro, sem chamar a API do recurso. */}
      <Route path="/design" element={<RotaProtegida><RecursoDoPro recurso="design"><Design /></RecursoDoPro></RotaProtegida>} />
      <Route path="/projetos" element={<RotaProtegida><RecursoDoPro recurso="projetos"><Projetos /></RecursoDoPro></RotaProtegida>} />
      {/* (new-sync, item 11) Os produtos do usuário vão com os Projetos no plano. */}
      <Route path="/produtos" element={<RotaProtegida><RecursoDoPro recurso="projetos" pagina={PRODUTOS_NO_PRO}><Produtos /></RecursoDoPro></RotaProtegida>} />
      <Route path={ROTA_DO_REMOTE_CONTROL} element={<RotaProtegida><RecursoDoPro recurso="controle-remoto"><Board /></RecursoDoPro></RotaProtegida>} />
      <Route path="/board" element={<BoardAntigo />} />
      {/* (new-direction, item 6) A documentação por tópico: todo perfil e plano, só com login (GET /api/docs também exige). */}
      <Route path={ROTA_DA_DOCUMENTACAO} element={<RotaProtegida><Documentacao /></RotaProtegida>} />
      <Route path="/design/:projeto/:tela/:versao" element={<RotaProtegida><RecursoDoPro recurso="design"><VersaoDoDesign /></RecursoDoPro></RotaProtegida>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes></>
  );
}
