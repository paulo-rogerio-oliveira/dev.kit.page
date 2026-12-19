import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useSessao } from '../sessao';
import { comRetorno, destinoDoCaminho, inicioDaSessao, listaDeProjetos, menuDaSessao, nomeDoDestino, perfilDaSessao, retornoSeguro } from '../navegacao';
import { Avatar } from './Avatar';
import './Topo.css';

export function Marca({ secao, para = '/' }: { secao?: string; para?: string }) {
  return <Link to={para} className="marca">
    <span className="marca-icone" aria-hidden="true">dK</span>
    <span>dev<span className="marca-ponto">.</span>kit</span>
    {secao && <small className="marca-secao">{secao}</small>}
  </Link>;
}

/** O login, a empresa e o selo do perfil; nomes longos truncam sem empurrar o Sair. */
function QuemEsta({ login, empresa, papel, rotulo, className }: { login: string; empresa?: string | null; papel: string; rotulo: string; className: string }) {
  const nome = `${login}${empresa ? ` · ${empresa}` : ''}`;
  return <span className={className}>
    <Avatar nome={login} /><span className="usuario-nome" title={nome}>{nome}</span>
    <span className={`perfil-selo perfil-${papel}`}><span aria-hidden="true" className="perfil-ponto" />{rotulo}</span>
  </span>;
}

/**
 * O menu do site logado por perfil (usuário, gestor e admin): o perfil no topo, os destinos agrupados na ordem do
 * perfil, e a trilha e o voltar partindo do início do perfil. No celular, a mesma navegação numa gaveta.
 */
export function Topo({ secao, children }: { secao: string; children?: ReactNode }) {
  const { sessao, sair } = useSessao();
  const local = useLocation();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLElement>(null);
  const destino = destinoDoCaminho(local.pathname);
  const logado = !!sessao && !!destino && !sessao.deveTrocarSenha;
  const consulta = new URLSearchParams(local.search);
  const versao = local.pathname.startsWith('/design/');
  const detalhe = local.pathname === '/projetos' && (consulta.has('projeto') || consulta.has('slug'));
  const retorno = sessao ? retornoSeguro(sessao, consulta.get('retorno'), local.pathname) : null;
  const inicio = sessao ? inicioDaSessao(sessao) : '/';
  const nomeDoInicio = sessao ? nomeDoDestino(sessao, inicio) ?? '' : '';
  const naPaginaDeInicio = local.pathname === inicio;
  const voltar = retorno ?? (detalhe ? listaDeProjetos(consulta) : versao ? '/design' : inicio);
  const nomeDeVolta = (sessao && nomeDoDestino(sessao, voltar.split(/[?#]/)[0])) ?? nomeDoInicio;
  const perfil = sessao ? perfilDaSessao(sessao) : null;

  useEffect(() => {
    setAberto(false);
  }, [local.key]);
  useEffect(() => {
    if (!aberto) return;
    painel.current?.querySelector<HTMLAnchorElement>('a')?.focus();
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setAberto(false); botao.current?.focus(); }
    };
    document.addEventListener('keydown', fechar);
    return () => document.removeEventListener('keydown', fechar);
  }, [aberto]);

  return <>
    <header className={`topo${logado ? ' topo-unificado' : ''}`}>
      <Marca secao={logado ? undefined : secao} para={inicio} />
      {logado && <a className="pular-conteudo" href="#conteudo-principal">Ir para o conteúdo</a>}
      <nav aria-label="Sessão">
        {!logado && children && <div className="topo-menu">{children}</div>}
        {sessao && perfil ? <>
          <QuemEsta className="usuario" login={sessao.login} empresa={sessao.empresa} papel={perfil.papel} rotulo={perfil.rotulo} />
          <button className="botao botao-fantasma sair-da-sessao" type="button" onClick={() => sair()}>Sair</button>
        </> : <Link className="botao botao-fantasma" to="/login">Entrar</Link>}
        {logado && <button ref={botao} className="botao botao-fantasma navegacao-menu-botao" type="button" aria-expanded={aberto}
          aria-controls="navegacao-principal" onClick={() => setAberto(a => !a)}>
          {aberto ? <><span aria-hidden="true">✕</span> Fechar</> : '☰ Menu'}</button>}
      </nav>
    </header>
    {logado && perfil && <>
      <aside className={`navegacao-lateral${aberto ? ' aberta' : ''}`}>
        <QuemEsta className="navegacao-perfil" login={sessao.login} empresa={null} papel={perfil.papel} rotulo={perfil.rotulo} />
        <nav id="navegacao-principal" aria-label="Navegação principal" ref={painel}>
          {menuDaSessao(sessao).map(g => <div key={g.grupo} className={`navegacao-grupo navegacao-grupo-${g.grupo}`} role="group" aria-labelledby={`navegacao-grupo-${g.grupo}`}>
            <span className="navegacao-grupo-titulo" id={`navegacao-grupo-${g.grupo}`}>{g.titulo}</span>
            <div className="navegacao-grupo-links">
              {g.destinos.map(d => <NavLink key={d.caminho}
                to={d.caminho === '/design' && local.pathname !== '/design' && !versao ? comRetorno(d.caminho, local.pathname + local.search + local.hash) : d.caminho}
                onClick={() => { if (aberto) { setAberto(false); requestAnimationFrame(() => document.getElementById('conteudo-principal')?.focus({ preventScroll: true })); } }}
                className={({ isActive }) => isActive ? 'navegacao-link ativo' : 'navegacao-link'}>
                {d.nome}{d.caminho === inicio && <small className="navegacao-link-inicio" aria-hidden="true">início</small>}
              </NavLink>)}
              {g.grupo === 'conta' && <button className="botao botao-fantasma navegacao-sair" type="button" onClick={() => sair()}>Sair</button>}
            </div>
          </div>)}
        </nav>
        <p className="navegacao-frase">Você entra como {perfil.rotulo.toLowerCase()}: o início é o {nomeDoInicio}.</p>
      </aside>
      <div className="navegacao-localizacao">
        <nav aria-label="Localização">
          {naPaginaDeInicio
            ? <><span aria-current="page">{nomeDoInicio}</span><span className="navegacao-inicio-marca">início do {perfil.rotulo.toLowerCase()}</span></>
            : <><Link to={inicio}>{nomeDoInicio}</Link><span aria-hidden="true"> › </span>
              {versao ? <><Link to={retorno?.startsWith('/design?') ? retorno : '/design'}>Design</Link><span aria-hidden="true"> › </span><span aria-current="page">Versão</span></>
                : detalhe ? <><Link to={listaDeProjetos(consulta)}>Projetos</Link><span aria-hidden="true"> › </span><span aria-current="page">Projeto</span></>
                : <span aria-current="page">{nomeDoDestino(sessao, local.pathname)}</span>}</>}
        </nav>
        {!naPaginaDeInicio && <Link className="botao botao-fantasma navegacao-voltar" to={voltar}>← {nomeDeVolta}</Link>}
        {local.state?.acessoNegado && <p className="aviso" role="status">Acesso negado à seção solicitada. Você pode continuar pelas opções do seu menu.</p>}
      </div>
    </>}
  </>;
}
