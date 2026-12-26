import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderizar } from '../testes/renderizar';
import { vi } from 'vitest';
import {
  API, conta, contaAssinante, contaIndividual, escritas, filaPronta, permissaoLiberada, provisao, servidor, tokenDoDev, tokenDoDevBasico, tokenValido,
} from '../testes/servidor';
import { CHAVE_DA_SESSAO } from '../sessao';
import { INTERVALO_DE_ACOMPANHAMENTO_MS } from '../componentes/FilaDoControleRemoto';

afterEach(() => vi.restoreAllMocks());

describe('Adesão por código e e-mail (US #425)', () => {
  it('manda o código e o e-mail e mostra a mensagem — o link vai por e-mail', async () => {
    renderizar('/aderir?codigo=DK-7QH4-M2XA');

    expect(screen.getByLabelText('Código de adesão')).toHaveValue('DK-7QH4-M2XA');
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@empresa.com');
    await userEvent.type(screen.getByLabelText('Nome'), 'Ana');
    await userEvent.click(screen.getByRole('button', { name: 'Aderir' }));

    expect(await screen.findByRole('status')).toHaveTextContent('enviamos para ana@empresa.com o link para definir a senha');
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/conta/adesao', corpo: { codigo: 'DK-7QH4-M2XA', email: 'ana@empresa.com', nome: 'Ana' } }]);
  });

  it('mostra a recusa da API (e-mail de outra empresa)', async () => {
    renderizar('/aderir?codigo=DK-7QH4-M2XA');

    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@outra.com');
    await userEvent.click(screen.getByRole('button', { name: 'Aderir' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('já está cadastrado em outra empresa');
  });
});

describe('Definir a senha pelo link (US #425)', () => {
  it('define a senha com o token do link e leva ao login', async () => {
    renderizar('/definir-senha?token=abc123');

    await userEvent.type(screen.getByLabelText(/Nova senha/), 'senhaNova2026');
    await userEvent.type(screen.getByLabelText('Confirme a nova senha'), 'senhaNova2026');
    await userEvent.click(screen.getByRole('button', { name: 'Definir senha' }));

    expect(await screen.findByRole('heading', { name: 'Senha definida' })).toBeInTheDocument();
    expect(escritas[0].corpo).toEqual({ token: 'abc123', novaSenha: 'senhaNova2026' });
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
  });

  it('o link já usado mostra a recusa, e a confirmação diferente nem chega à API', async () => {
    renderizar('/definir-senha?token=usado');

    await userEvent.type(screen.getByLabelText(/Nova senha/), 'senhaNova2026');
    await userEvent.type(screen.getByLabelText('Confirme a nova senha'), 'outraSenha2026');
    await userEvent.click(screen.getByRole('button', { name: 'Definir senha' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A confirmação não confere');
    expect(escritas).toEqual([]);

    await userEvent.clear(screen.getByLabelText('Confirme a nova senha'));
    await userEvent.type(screen.getByLabelText('Confirme a nova senha'), 'senhaNova2026');
    await userEvent.click(screen.getByRole('button', { name: 'Definir senha' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este link já foi usado');
  });

  it('sem token, pede um link novo pelo e-mail', async () => {
    renderizar('/definir-senha');

    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@empresa.com');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar o link' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Se o e-mail tiver uma conta');
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/conta/link', corpo: { email: 'ana@empresa.com' } }]);
  });
});

describe('Conta (US #425)', () => {
  it('o dev entra pelo formulário, sem retorno, direto no início do perfil: a Minha conta (projeto sync)', async () => {
    renderizar('/login');

    await userEvent.type(screen.getByLabelText('Login'), 'ana.dev');
    await userEvent.type(screen.getByLabelText('Senha'), 'certa');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Sua conta' })).toBeInTheDocument();
    expect(screen.getByText('início do usuário')).toBeInTheDocument();
    const menu = within(screen.getByRole('navigation', { name: 'Navegação principal' }));
    expect(menu.getByRole('link', { name: 'Minha conta' })).toHaveAttribute('aria-current', 'page');
  });

  it('mostra quem está logado, a empresa e a política de login', async () => {
    renderizar('/conta', tokenDoDev());

    const dados = (await screen.findByText('Ana Souza')).closest('dl')!;
    expect(dados).toHaveTextContent('Empresa A');
    expect(dados).toHaveTextContent('Licença do dev.kitAtiva');
    expect(dados).toHaveTextContent('PlanoPro');
    expect(dados).toHaveTextContent('Obrigatório');
    expect(screen.queryByRole('link', { name: 'Gerenciar assinatura' })).not.toBeInTheDocument();
  });

  it('na assinatura individual, mostra o Gerenciar assinatura (o portal do gateway)', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json(contaIndividual)));

    renderizar('/conta', tokenDoDev());

    const assinatura = await screen.findByRole('region', { name: 'Assinatura' });
    expect(within(assinatura).getByRole('link', { name: 'Gerenciar assinatura' })).toHaveAttribute('href', 'https://gateway.test/portal');
  });

  it('sem sessão, vai ao login; com o token vencido (401), também', async () => {
    renderizar('/conta');
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('Meu contexto (US #550): lista o do usuário e grava um tema novo no nível usuário', async () => {
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Meu contexto' });
    expect(await within(secao).findByText('Respostas curtas, com o porquê.')).toBeInTheDocument();
    expect(within(secao).getByText('A empresa já define: stack.')).toBeInTheDocument();

    const formulario = within(secao).getByRole('form', { name: 'Gravar no seu contexto' });
    await userEvent.type(within(formulario).getByLabelText('Tema'), 'revisao');
    await userEvent.type(within(formulario).getByLabelText('Texto'), 'Sempre com testes.');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Gravar' }));

    expect(await within(secao).findByText('Tema revisao gravado no seu contexto.')).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'PUT', caminho: '/api/empresa/convencoes', corpo: { nivel: 'usuario', chave: 'contexto.revisao', valor: 'Sempre com testes.', time: '' } }]);
  });

  it('Meu contexto (US #663): a sugestão do agente fica à parte da regra, e promover a torna regra', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Meu contexto' });
    const regras = await within(secao).findByRole('list', { name: 'Seu contexto' });
    expect(within(regras).queryByText('Prefere diffs pequenos.')).not.toBeInTheDocument();
    const sugestoes = within(secao).getByRole('list', { name: 'Seu contexto — sugestões do agente' });
    expect(within(sugestoes).getByText('Prefere diffs pequenos.')).toBeInTheDocument();
    expect(within(sugestoes).getByText(/agente de Ana Souza/)).toBeInTheDocument();
    // A sugestão da empresa não entra no "A empresa já define" (lá só as regras).
    expect(within(secao).getByText('A empresa já define: stack.')).toBeInTheDocument();

    await userEvent.click(within(sugestoes).getByRole('button', { name: 'Promover a regra a sugestão revisao' }));

    expect(await within(secao).findByText('Sugestão revisao promovida a regra do seu contexto.')).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/empresa/contexto/103/promover', corpo: { versaoEsperada: 1 } }]);
  });

  it('Meu contexto (US #550): sem empresa, avisa e não mostra o editor', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json({ ...contaIndividual, empresa: null })));

    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Meu contexto' });
    expect(within(secao).getByText(/não é de uma empresa/)).toBeInTheDocument();
    expect(within(secao).queryByRole('form')).not.toBeInTheDocument();
  });

  it('o 401 da API encerra a sessão', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => new HttpResponse(null, { status: 401 })));

    renderizar('/conta', tokenDoDev());

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument());
    expect(screen.getByText('Sua sessão expirou. Entre de novo.')).toBeInTheDocument();
  });
});

describe('Cartão Plano da Minha conta (projeto sync, item 2)', () => {
  it('no Básico: o dev.kit na máquina incluído, Projetos, Design e Remote control só no Pro, o preço do Pro da API e falar com o admin', async () => {
    renderizar('/conta', tokenDoDevBasico());

    const plano = await screen.findByRole('region', { name: /^Básico/ });
    expect(within(plano).getByText('seu plano')).toBeInTheDocument();
    const itens = within(plano).getAllByRole('listitem');
    expect(itens.map((i) => i.querySelector('strong')!.textContent)).toEqual(['dev.kit na sua máquina', 'Projetos sincronizados', 'Design sincronizado', 'Remote control']);
    expect(itens[0]).toHaveTextContent('Incluído.');
    for (const item of itens.slice(1)) expect(item).toHaveTextContent('Só no plano Pro');
    expect(await within(plano).findByText('Pro a partir de R$ 79/mês. Para passar ao Pro, fale com o administrador do dev.kit.')).toBeInTheDocument();
  });

  it('no Pro: os quatro incluídos, sem a chamada de preço', async () => {
    renderizar('/conta', tokenDoDev());

    const plano = await screen.findByRole('region', { name: /^Pro/ });
    for (const item of within(plano).getAllByRole('listitem')) expect(item).toHaveTextContent('Incluído.');
    expect(within(plano).getByText('Para mudar de plano, fale com o administrador do dev.kit.')).toBeInTheDocument();
    expect(plano).not.toHaveTextContent(/R\$/);
  });

  it('NEGATIVO: sem resposta da API de preços, a chamada fica sem o valor (nenhum preço inventado)', async () => {
    servidor.use(http.get(`${API}/api/planos/precos`, () => HttpResponse.error()));
    renderizar('/conta', tokenDoDevBasico());

    const plano = await screen.findByRole('region', { name: /^Básico/ });
    expect(await within(plano).findByText('Para passar ao Pro, fale com o administrador do dev.kit.')).toBeInTheDocument();
    expect(plano).not.toHaveTextContent(/R\$/);
  });

  it('o admin não tem cartão Plano: acessa tudo', async () => {
    renderizar('/conta', tokenValido());
    await screen.findByRole('heading', { name: 'Sua conta' });
    expect(screen.queryByRole('region', { name: /^(Básico|Pro)/ })).not.toBeInTheDocument();
  });

  it('o plano trocado pelo admin depois do login vale na sessão ao abrir a conta: o menu perde a marca PRO', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json({ ...conta, plano: 'pro', recursos: ['controle-remoto', 'projetos', 'design'] })));
    renderizar('/conta', tokenDoDevBasico());

    const menu = within(screen.getByRole('navigation', { name: 'Navegação principal' }));
    expect(menu.getByRole('link', { name: 'Projetos (plano Pro)' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: /^Pro/ })).toBeInTheDocument();
    await waitFor(() => expect(menu.getByRole('link', { name: 'Projetos' })).toBeInTheDocument());
    expect(JSON.parse(sessionStorage.getItem(CHAVE_DA_SESSAO)!)).toMatchObject({ plano: 'pro' });
  });
});

describe('Fila do controle remoto na conta (controle remoto v2, item 4; só a situação desde o remote-control-v3, item 5)', () => {
  it('sem a provisão liberada, a seção não existe', async () => {
    renderizar('/conta', tokenDoDev());

    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Fila do controle remoto' })).not.toBeInTheDocument());
  });

  it('liberada e sem fila, diz que ela não foi pedida — o usuário não pede a fila', async () => {
    provisao.permissao = permissaoLiberada;
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Fila do controle remoto' });
    expect(await within(secao).findByText(/Ela ainda não foi pedida para esta conta: fale com o administrador do dev.kit/)).toBeInTheDocument();
    expect(within(secao).queryByRole('form')).not.toBeInTheDocument();
    expect(within(secao).queryByLabelText('Região')).not.toBeInTheDocument();
    expect(within(secao).queryByRole('button', { name: 'Criar a fila' })).not.toBeInTheDocument();
    expect(escritas).toEqual([]);
  });

  it('a fila pronta mostra a situação, os nomes e o histórico da auditoria — sem Remover', async () => {
    provisao.permissao = permissaoLiberada;
    provisao.recursos = [filaPronta()];
    renderizar('/conta', tokenDoDev());

    const fila = await screen.findByRole('article', { name: 'Fila comandos na conta dkq2x7k4m9pa' });
    const secao = screen.getByRole('region', { name: 'Fila do controle remoto' });
    expect(within(secao).getByText('Pronta')).toBeInTheDocument();
    expect(within(secao).getByRole('status')).toHaveTextContent('O seu plano Pro inclui a fila de comandos do dev.kit. Ela está pronta para o Remote control.');
    expect(within(fila).getByText('rg-devkit-u2')).toBeInTheDocument();
    expect(within(fila).queryByRole('button', { name: 'Repetir' })).not.toBeInTheDocument();
    expect(within(fila).queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();

    await userEvent.click(within(fila).getByRole('button', { name: 'Histórico' }));
    const historico = await within(fila).findByRole('list', { name: 'Histórico' });
    expect(within(historico).getByText(/Pedido · ana.dev · brazilsouth/)).toBeInTheDocument();
    expect(within(historico).getByText(/Falhou \(transitória\) · O Azure limitou os pedidos/)).toBeInTheDocument();
    expect(within(historico).getByText(/Pronta · grupo, conta e fila comandos prontos/)).toBeInTheDocument();
    expect(escritas).toEqual([]);
  });

  it('o que falhou mostra o erro e se repete', async () => {
    provisao.permissao = permissaoLiberada;
    provisao.recursos = [{ ...filaPronta(), estado: 'falhou', prontoEm: null, endpoint: '', erro: 'A identidade do worker não tem permissão para a conta de armazenamento (AuthorizationFailed).' }];
    renderizar('/conta', tokenDoDev());

    const fila = await screen.findByRole('article', { name: 'Fila comandos na conta dkq2x7k4m9pa' });
    expect(screen.getByText('Falhou')).toBeInTheDocument();
    expect(screen.getByText(/A criação dela falhou\. Repita o pedido ou fale com o suporte/)).toBeInTheDocument();
    expect(within(fila).getByRole('alert')).toHaveTextContent('AuthorizationFailed');
    expect(within(fila).queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();
    await userEvent.click(within(fila).getByRole('button', { name: 'Repetir' }));

    expect(await screen.findByText(/Pedido devolvido ao worker/)).toBeInTheDocument();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/provisao/recursos/11/repetir', corpo: null }]);
  });

  it('acompanha o worker: a fila pedida pela liberação vira pronta na releitura', async () => {
    // Só o relógio do acompanhamento é capturado (o teste o dispara à mão); os outros, como o do waitFor, seguem de verdade.
    const relogios: (() => void)[] = [];
    const original = window.setInterval.bind(window);
    const intervalo = vi.spyOn(window, 'setInterval').mockImplementation(((acao: () => void, ms?: number, ...resto: unknown[]) => {
      if (ms !== INTERVALO_DE_ACOMPANHAMENTO_MS) return original(acao, ms, ...resto);
      relogios.push(acao);
      return 0;
    }) as typeof window.setInterval);
    provisao.permissao = permissaoLiberada;
    provisao.recursos = [{ ...filaPronta(), estado: 'pedido', prontoEm: null, tentativas: 0 }];
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Fila do controle remoto' });
    expect(await within(secao).findByText('Pedida')).toBeInTheDocument();
    expect(within(secao).queryByRole('article')).not.toBeInTheDocument();
    await waitFor(() => expect(relogios.length).toBeGreaterThan(0));

    provisao.recursos = [{ ...filaPronta(), estado: 'em-provisao', prontoEm: null, tentativas: 1 }];
    relogios.at(-1)!();
    expect(await within(secao).findByText('Em provisão')).toBeInTheDocument();

    provisao.recursos = [filaPronta()];
    relogios.at(-1)!();
    expect(await within(secao).findByText('Pronta')).toBeInTheDocument();
    expect(within(secao).getByRole('article', { name: 'Fila comandos na conta dkq2x7k4m9pa' })).toBeInTheDocument();
    intervalo.mockRestore();
  });

  it('quem comprou o Pro: a fila foi pedida com a compra, e nada diz que só o administrador a cria', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json(contaAssinante())));
    provisao.permissao = { ...permissaoLiberada, origem: 'plano' };
    provisao.recursos = [{ ...filaPronta(), estado: 'em-provisao', prontoEm: null, tentativas: 1 }];
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Fila do controle remoto' });
    expect(await within(secao).findByText('O seu plano Pro inclui a fila de comandos do dev.kit. Ela foi pedida com a compra e fica pronta em alguns minutos.')).toBeInTheDocument();
    expect(within(secao).getByText('Em provisão')).toBeInTheDocument();
    expect(secao).not.toHaveTextContent(/administrador/);
  });

  it('quem comprou o Pro e a fila ainda não apareceu: espera o pedido da compra, sem mandar falar com o administrador', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json(contaAssinante())));
    provisao.permissao = { ...permissaoLiberada, origem: 'plano' };
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Fila do controle remoto' });
    expect(await within(secao).findByText(/O pedido sai com a compra e aparece aqui em alguns minutos/)).toBeInTheDocument();
    expect(secao).not.toHaveTextContent(/administrador/);
  });

  it('NEGATIVO: no Básico a seção não aparece, nem com a provisão liberada e a fila antiga', async () => {
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json({ ...conta, plano: 'basico', recursos: [] })));
    provisao.permissao = permissaoLiberada;
    provisao.recursos = [filaPronta()];
    renderizar('/conta', tokenDoDevBasico());

    expect(await screen.findByRole('region', { name: 'Meu contexto' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Fila do controle remoto' })).not.toBeInTheDocument());
  });
});

describe('Sites e APIs no Azure fora do site (remote-control-v3, item 5)', () => {
  it('mesmo com os aplicativos na permissão e na lista, a conta não oferece criar nem mostra a seção', async () => {
    // A API ainda publica os aplicativos (as rotas e o worker ficam): o site só não dá mais acesso a eles.
    provisao.permissao = {
      ...permissaoLiberada,
      aplicativos: [{ tipo: 'app-service', maximo: 2, regioes: ['brazilsouth'], regiaoPadrao: 'brazilsouth', planos: [{ id: 'F1', rotulo: 'F1 · Linux gratuito', custoMensal: 0 }] }],
      limiteDeCusto: 150, alertaDeCustoPercentual: 80,
    };
    provisao.recursos = [filaPronta(), { ...filaPronta(), id: 21, tipo: 'app-service', nome: 'app-u2-api-pedidos-7f3k', fila: '', rotulo: 'api-pedidos', plano: 'F1' }];
    renderizar('/conta', tokenDoDev());

    const secao = await screen.findByRole('region', { name: 'Fila do controle remoto' });
    expect(await within(secao).findAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Sites e APIs no Azure' })).not.toBeInTheDocument();
    expect(screen.queryByText(/api-pedidos/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Criar' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tipo')).not.toBeInTheDocument();
  });
});
