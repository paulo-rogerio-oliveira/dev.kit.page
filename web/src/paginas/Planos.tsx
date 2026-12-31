import { useCallback, useEffect, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { FormaDeCompra, PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano, UsuarioDoPlano, VendaDoSite } from '../api/tipos';
import { Avatar } from '../componentes/Avatar';
import { Pagina } from '../componentes/Pagina';
import { SeloPlano } from '../componentes/Plano';
import { Selo } from '../componentes/Selo';
import { Topo } from '../componentes/Topo';
import { formatar } from '../formatar';
import { NOME_DO_PLANO, precoCompleto, precoDe, proEsperaDecisao } from '../planos';
import { useSessao } from '../sessao';
import { NOME_DO_PAPEL } from './Usuarios';
import './Planos.css';

const PLANOS: PlanoDoUsuario[] = ['basico', 'pro'];
const DESCRICAO: Record<PlanoDoUsuario, string> = {
  basico: 'O dev.kit na máquina do usuário, sem sincronização nem site.',
  pro: 'Projetos e Design sincronizados no site e o Remote control.',
};

type Rascunho = Record<PlanoDoUsuario, Record<PeriodicidadeDoPlano, string>>;

/** O valor digitado em reais ("79", "79,90", "R$ 1.234,56"); nulo quando não é um número. */
export function lerPreco(texto: string): number | null {
  const limpo = texto.replace(/R\$/i, '').replace(/\s/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(limpo) ? limpo.replace(/\./g, '') : limpo;
  const valor = Number(normalizado);
  return Number.isFinite(valor) ? valor : null;
}

function rascunhoDos(precos: PrecoDoPlano[]): Rascunho {
  const campo = (plano: PlanoDoUsuario, periodicidade: PeriodicidadeDoPlano) => {
    const valor = precoDe(precos, plano, periodicidade);
    return valor === null ? '' : precoCompleto(valor);
  };
  return {
    basico: { mensal: campo('basico', 'mensal'), anual: campo('basico', 'anual') },
    pro: { mensal: campo('pro', 'mensal'), anual: campo('pro', 'anual') },
  };
}

/** "3 usuários · 1 no Básico, 1 no Pro, 1 admin". */
function resumo(usuarios: UsuarioDoPlano[]) {
  const admins = usuarios.filter((u) => u.papel === 'admin').length;
  const doPlano = (plano: PlanoDoUsuario) => usuarios.filter((u) => u.papel !== 'admin' && u.plano === plano).length;
  return `${usuarios.length} ${usuarios.length === 1 ? 'usuário' : 'usuários'} · ${doPlano('basico')} no Básico, ${doPlano('pro')} no Pro, ${admins} ${admins === 1 ? 'admin' : 'admins'}`;
}

/** Quem alterou o plano e quando; quem nunca trocou está no padrão desde a criação; o admin não tem plano. */
function alterado(u: UsuarioDoPlano) {
  if (u.papel === 'admin') return '—';
  if (!u.alteradoEm) return 'padrão · na criação';
  return `${formatar.dataHora(u.alteradoEm)}${u.alteradoPor ? ` · ${u.alteradoPor}` : ''}`;
}

const NOME_DA_FORMA_A_VENDA: Record<FormaDeCompra, string> = { pix: 'Pix', cartao: 'Cartão de crédito' };

/** "Básico, Pix e Cartão de crédito": a lista com o "e" no fim. */
function emLista(nomes: string[]) {
  return nomes.length <= 1 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

/** Uma chave da Venda no site: o nome, e embaixo "fora da venda" (desligada) ou "fora da configuração" (fora do teto). */
function ChaveDaVenda({ chave, nome, ligada, permitida, desabilitada, alternar }: {
  chave: string; nome: string; ligada: boolean; permitida: boolean; desabilitada: boolean; alternar: () => void;
}) {
  const nota = !permitida ? 'fora da configuração' : !ligada ? 'fora da venda' : null;
  return (
    <span className="venda-chave">
      <button type="button" role="switch" className="interruptor" aria-checked={ligada && permitida} aria-label={nome}
        aria-describedby={nota ? `nota-venda-${chave}` : undefined} disabled={desabilitada || !permitida} onClick={alternar}>
        <span className="interruptor-botao" aria-hidden="true" />
      </button>
      <span className="venda-chave-nome">
        <strong>{nome}</strong>
        {nota && <small id={`nota-venda-${chave}`}>{nota}</small>}
      </span>
    </span>
  );
}

/**
 * (bugs-v9, item 3; proposta admin-planos v005) O cartão Venda no site: as chaves Básico e Pro (os planos) e Pix e Cartão de
 * crédito (o pagamento), com o Gravar. A chave desligada mostra "fora da venda"; a forma fora de Pagamentos:Asaas:Formas fica
 * desligada e travada ("fora da configuração"). Ao menos um plano e uma forma ficam à venda — a API confere de novo.
 */
function VendaNoSite({ token, tratar, avisar, setErro }: {
  token: string; tratar: (falha: unknown) => void; avisar: (texto: string) => void; setErro: (texto: string) => void;
}) {
  const [venda, setVenda] = useState<VendaDoSite | null>(null);
  const [planos, setPlanos] = useState<PlanoDoUsuario[]>([]);
  const [formas, setFormas] = useState<FormaDeCompra[]>([]);
  const [gravando, setGravando] = useState(false);

  const aplicar = useCallback((lida: VendaDoSite) => {
    setVenda(lida);
    setPlanos(lida.planos.filter((p) => p.ligado).map((p) => p.id));
    setFormas(lida.formas.filter((f) => f.ligado && f.permitido).map((f) => f.id));
  }, []);

  useEffect(() => { api.vendaDoSite(token).then(aplicar).catch(tratar); }, [token, aplicar, tratar]);

  const alternar = <T extends string>(lista: T[], item: T) => (lista.includes(item) ? lista.filter((i) => i !== item) : [...lista, item]);
  const salvosPlanos = venda?.planos.filter((p) => p.ligado).map((p) => p.id) ?? [];
  const salvasFormas = venda?.formas.filter((f) => f.ligado && f.permitido).map((f) => f.id) ?? [];
  const igual = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const mudou = venda !== null && (!igual(planos, salvosPlanos) || !igual(formas, salvasFormas));

  async function gravar() {
    setErro('');
    if (planos.length === 0) { setErro('Deixe ao menos um plano à venda: sem nenhum, o site não teria o que vender.'); return; }
    if (formas.length === 0) { setErro('Deixe ao menos uma forma de pagamento à venda: sem nenhuma, ninguém conseguiria pagar.'); return; }
    setGravando(true);
    try {
      const lida = await api.gravarVendaDoSite(token, {
        planos: venda!.planos.map((p) => p.id).filter((p) => planos.includes(p)),
        formas: venda!.formas.map((f) => f.id).filter((f) => formas.includes(f)),
      });
      aplicar(lida);
      const ligados = [...lida.planos.filter((p) => p.ligado).map((p) => NOME_DO_PLANO[p.id]),
        ...lida.formas.filter((f) => f.ligado && f.permitido).map((f) => NOME_DA_FORMA_A_VENDA[f.id])];
      const fora = [...lida.planos.filter((p) => !p.ligado).map((p) => NOME_DO_PLANO[p.id]),
        ...lida.formas.filter((f) => f.permitido && !f.ligado).map((f) => NOME_DA_FORMA_A_VENDA[f.id])];
      avisar(`Venda no site gravada: ${emLista(ligados)} à venda${fora.length ? `; ${emLista(fora)} fora da venda` : ''}.`);
    } catch (falha) {
      tratar(falha);
    } finally {
      setGravando(false);
    }
  }

  return (
    <section className="cartao venda-no-site" aria-labelledby="titulo-venda">
      <header className="venda-no-site-topo">
        <div>
          <h2 id="titulo-venda">Venda no site</h2>
          <p className="venda-no-site-nota">Desligado some da landing e do /comprar, e a compra nova é recusada; quem já assina continua renovando.</p>
        </div>
        <button type="button" className={`botao ${mudou ? 'botao-primario' : 'botao-escuro'}`} disabled={!venda || gravando}
          aria-label="Gravar a venda no site" onClick={() => void gravar()}>Gravar</button>
      </header>
      {venda ? (
        <div className="venda-no-site-chaves">
          <div className="venda-grupo" role="group" aria-labelledby="grupo-venda-planos">
            <span id="grupo-venda-planos" className="venda-grupo-rotulo">Planos</span>
            {venda.planos.map((p) => (
              <ChaveDaVenda key={p.id} chave={p.id} nome={NOME_DO_PLANO[p.id]} ligada={planos.includes(p.id)} permitida={p.permitido} desabilitada={gravando}
                alternar={() => setPlanos((atual) => alternar(atual, p.id))} />
            ))}
          </div>
          <div className="venda-grupo" role="group" aria-labelledby="grupo-venda-formas">
            <span id="grupo-venda-formas" className="venda-grupo-rotulo">Pagamento</span>
            {venda.formas.map((f) => (
              <ChaveDaVenda key={f.id} chave={f.id} nome={NOME_DA_FORMA_A_VENDA[f.id]} ligada={formas.includes(f.id)} permitida={f.permitido} desabilitada={gravando}
                alternar={() => setFormas((atual) => alternar(atual, f.id))} />
            ))}
          </div>
        </div>
      ) : <p className="carregando">Carregando…</p>}
    </section>
  );
}

/**
 * (projeto sync, item 2) A aba Planos do admin (/planos, proposta admin-planos v003): os cartões Básico, Pro e Admin com a
 * contagem e os preços mensal e anual editáveis (Gravar por plano, valor positivo), a tabela dos usuários com o seletor
 * Básico | Pro e quem alterou e quando, e o aviso depois de gravar. A linha do admin fica fixa: o admin acessa tudo.
 * (assinaturas-e-leads, item 12) Clicar no Pro de quem o comprou pede confirmação e o deixa sem prazo. O mesmo clique confirma o Pro
 * comprado antes de o fim do período ser gravado, que espera a decisão do admin em Pagamentos (item 8).
 * (bugs-v9, item 3; proposta admin-planos v005) Entre os cartões e o aviso, o cartão Venda no site (<VendaNoSite>).
 */
export function Planos() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [usuarios, setUsuarios] = useState<UsuarioDoPlano[] | null>(null);
  const [precos, setPrecos] = useState<PrecoDoPlano[]>([]);
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoDos([]));
  const [erro, setErro] = useState('');
  const [avisos, setAvisos] = useState<string[]>([]);
  const [gravando, setGravando] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<PlanoDoUsuario | null>(null);

  const tratar = useCallback((falha: unknown) => {
    if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    else setErro(mensagemDaFalha(falha));
  }, [sair]);
  /** O aviso depois de gravar: os dois últimos, como na proposta (os preços e a troca de plano lado a lado). */
  const avisar = (texto: string) => setAvisos((atuais) => [...atuais, texto].slice(-2));

  useEffect(() => {
    // Como na proposta: os usuários com plano primeiro, o admin (linha fixa) por último; a ordem da API dentro de cada grupo.
    api.usuariosDosPlanos(token).then((lista) => setUsuarios([...lista.filter((u) => u.papel !== 'admin'), ...lista.filter((u) => u.papel === 'admin')])).catch(tratar);
    api.precosDosPlanos(token).then((lista) => { setPrecos(lista); setRascunho(rascunhoDos(lista)); }).catch(tratar);
  }, [token, tratar]);

  const mudou = (plano: PlanoDoUsuario) => (['mensal', 'anual'] as const).some((p) => {
    const salvo = precoDe(precos, plano, p);
    return lerPreco(rascunho[plano][p]) !== salvo;
  });

  async function gravarPrecos(plano: PlanoDoUsuario) {
    setErro('');
    const mensal = lerPreco(rascunho[plano].mensal);
    const anual = lerPreco(rascunho[plano].anual);
    if (mensal === null || anual === null || mensal <= 0 || anual <= 0) {
      setErro(`O preço do ${NOME_DO_PLANO[plano]} é um valor positivo em reais, no mensal e no anual.`);
      return;
    }
    setGravando(plano);
    try {
      const gravados = await api.alterarPrecos(token, [
        { plano, periodicidade: 'mensal', valor: mensal },
        { plano, periodicidade: 'anual', valor: anual },
      ]);
      setPrecos(gravados);
      setRascunho((atual) => ({ ...atual, [plano]: rascunhoDos(gravados)[plano] }));
      setDestaque(plano);
      avisar(`Preços do ${NOME_DO_PLANO[plano]} gravados: ${precoCompleto(mensal)} mensal e ${precoCompleto(anual)} anual.`);
    } catch (falha) {
      tratar(falha);
    } finally {
      setGravando(null);
    }
  }

  async function trocarPlano(usuario: UsuarioDoPlano, plano: PlanoDoUsuario) {
    // O Pro que vale agora e foi comprado tem prazo: clicar nele o torna o Pro do admin, que não vence. Nos outros, nada a trocar.
    const proComprado = usuario.plano === 'pro' && plano === 'pro' && Boolean(usuario.proPagoAte);
    const proAConfirmar = plano === 'pro' && proEsperaDecisao(usuario);
    if (usuario.plano === plano && !proComprado && !proAConfirmar) return;
    if (proComprado && !window.confirm(`Dar o Pro sem prazo a ${usuario.login}? O Pro pago vale até ${formatar.data(usuario.proPagoAte)} e passa a não vencer. `
      + 'Voltar ao período pago não é automático. Se houver assinatura, ela continua, e a cobrança também.')) return;
    if (proAConfirmar && !window.confirm(`Manter o Pro de ${usuario.login} sem prazo? O fim do período pago não foi gravado, e o Pro só termina quando você mudar o plano.`)) return;
    setErro('');
    setGravando(`usuario-${usuario.id}`);
    try {
      const novo = await api.alterarPlano(token, usuario.id, plano);
      setUsuarios((atuais) => atuais?.map((u) => (u.id === novo.id ? novo : u)) ?? null);
      avisar(proComprado
        ? `O Pro de ${usuario.login} ficou sem prazo. A assinatura, se houver, continua sendo cobrada.`
        : proAConfirmar
          ? `O Pro de ${usuario.login} foi mantido, sem prazo.`
          : `Plano de ${usuario.login} alterado para ${NOME_DO_PLANO[plano]}.`);
    } catch (falha) {
      tratar(falha);
    } finally {
      setGravando(null);
    }
  }

  const contagem = (plano: PlanoDoUsuario | 'admin') => (usuarios ?? []).filter((u) =>
    plano === 'admin' ? u.papel === 'admin' : u.papel !== 'admin' && u.plano === plano).length;

  return (
    <div className="pagina">
      <Topo secao="planos" />
      <Pagina rotulo="Administração" titulo="Planos" subtitulo={usuarios ? resumo(usuarios) : undefined} emLinha>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="planos-cartoes">
          {PLANOS.map((plano) => (
            <section key={plano} className="cartao plano-cartao" aria-labelledby={`plano-${plano}`}>
              <header className="plano-cartao-topo">
                <h2 id={`plano-${plano}`}><SeloPlano plano={plano} /></h2>
                <strong className="plano-contagem" aria-label={`${contagem(plano)} no ${NOME_DO_PLANO[plano]}`}>{usuarios ? contagem(plano) : '—'}</strong>
              </header>
              <p className="plano-descricao">{DESCRICAO[plano]}</p>
              <form className="plano-precos" onSubmit={(e) => { e.preventDefault(); void gravarPrecos(plano); }}>
                {(['mensal', 'anual'] as const).map((periodicidade) => (
                  <label key={periodicidade}>
                    {periodicidade === 'mensal' ? 'Mensal' : 'Anual'}
                    <input inputMode="decimal" value={rascunho[plano][periodicidade]} placeholder="R$ 0,00"
                      aria-label={`Preço ${periodicidade} do ${NOME_DO_PLANO[plano]}`}
                      onChange={(e) => setRascunho((atual) => ({ ...atual, [plano]: { ...atual[plano], [periodicidade]: e.target.value } }))} />
                  </label>
                ))}
                <button type="submit" disabled={gravando !== null}
                  className={`botao ${mudou(plano) || destaque === plano ? 'botao-primario' : 'botao-fantasma'}`}
                  aria-label={`Gravar os preços do ${NOME_DO_PLANO[plano]}`}>Gravar</button>
              </form>
            </section>
          ))}
          <section className="cartao plano-cartao plano-cartao-admin" aria-labelledby="plano-admin">
            <header className="plano-cartao-topo">
              <h2 id="plano-admin"><SeloPlano plano="admin" /></h2>
              <strong className="plano-contagem" aria-label={`${contagem('admin')} admin`}>{usuarios ? contagem('admin') : '—'}</strong>
            </header>
            <p className="plano-descricao">Acessa todas as rotas; o plano não se aplica. Os preços valem na landing, na compra e na próxima renovação.</p>
          </section>
        </div>

        <VendaNoSite token={token} tratar={tratar} avisar={avisar} setErro={setErro} />

        {avisos.length > 0 && <p className="aviso sucesso planos-aviso" role="status">{avisos.join(' ')}</p>}

        <section className="cartao cartao-de-tabela" aria-label="Planos dos usuários">
          {!usuarios ? (
            !erro && <p className="carregando" role="status">Carregando…</p>
          ) : usuarios.length === 0 ? (
            <p className="vazio">Nenhum usuário cadastrado.</p>
          ) : (
            <div className="tabela-rolavel-simples">
              <table className="tabela tabela-do-cartao tabela-dos-planos">
                <thead><tr><th>Usuário</th><th>Papel</th><th>Empresa</th><th>Plano</th><th>Alterado</th></tr></thead>
                <tbody>
                  {usuarios.map((u) => {
                    const admin = u.papel === 'admin';
                    return (
                      <tr key={u.id}>
                        <td>
                          <span className="com-avatar">
                            <Avatar nome={u.nome || u.login} />
                            <span className="nome-e-login"><strong>{u.nome || u.login}</strong><small>{u.nome ? u.login : 'sem nome cadastrado'}</small></span>
                          </span>
                        </td>
                        <td><Selo>{NOME_DO_PAPEL[u.papel] ?? u.papel}</Selo></td>
                        <td>{u.empresa ?? '—'}</td>
                        <td>
                          <div className={`seletor-de-plano${admin ? ' fixo' : ''}`} role="group" aria-label={`Plano de ${u.login}`}>
                            {PLANOS.map((plano) => (
                              <button key={plano} type="button" className={`seletor-de-plano-opcao opcao-${plano}`}
                                aria-pressed={admin ? plano === 'pro' : u.plano === plano}
                                disabled={admin || gravando !== null}
                                onClick={() => void trocarPlano(u, plano)}>{NOME_DO_PLANO[plano]}</button>
                            ))}
                          </div>
                          {admin && <small className="seletor-de-plano-nota">admin acessa tudo</small>}
                        </td>
                        <td className="plano-alterado">{alterado(u)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </Pagina>
    </div>
  );
}
