import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import type { MeuRelato, RelatoNovo } from '../api/tipos';
import { TAMANHO_MAXIMO_DA_CAPTURA } from '../captura';
import { renderizar } from '../testes/renderizar';
import { API, CAPTURA_PNG, conta, contaIndividual, escritas, servidor, tokenDoDev, tokenDoDevBasico, tokenDoGestor, tokenValido } from '../testes/servidor';

const RESPONDIDO: MeuRelato = {
  id: 7, categoria: 'duvida', estado: 'resolvido', texto: 'Posso usar o mesmo login em duas máquinas?', criadoEm: '2026-12-28T13:12:00Z', atualizadoEm: '2026-12-28T17:30:00Z',
  resposta: 'Pode. Entre com o mesmo login na outra máquina.', respondidoEm: '2026-12-28T17:30:00Z', chaveDoCliente: null,
};
const ANTIGO: MeuRelato = { ...RESPONDIDO, id: 5, categoria: 'defeito', estado: 'novo', texto: 'A busca não encontra tópicos com acento.', criadoEm: '2026-12-26T12:41:00Z', resposta: '', respondidoEm: null };

const bytesDoPng = Uint8Array.from(atob(CAPTURA_PNG), (c) => c.charCodeAt(0));
const png = (nome = 'tela.png') => new File([bytesDoPng], nome, { type: 'image/png' });

/** A API dos relatos da pessoa: guarda o que chega e o devolve na lista, do mais novo para o mais antigo. */
function servirRelatos(iniciais: MeuRelato[] = []) {
  const meus = [...iniciais];
  servidor.use(
    http.get(`${API}/api/relatos/meus`, () => HttpResponse.json(meus)),
    http.post(`${API}/api/relatos`, async ({ request }) => {
      const corpo = (await request.json()) as RelatoNovo;
      escritas.push({ metodo: 'POST', caminho: '/api/relatos', corpo });
      const novo: MeuRelato = { ...ANTIGO, id: 100 + meus.length, categoria: corpo.categoria, texto: corpo.texto, criadoEm: '2026-12-30T12:00:00Z', chaveDoCliente: corpo.chaveDoCliente ?? null };
      meus.unshift(novo);
      return HttpResponse.json({ id: novo.id, estado: 'novo', recebidoEm: novo.criadoEm }, { status: 201 });
    }),
  );
  return meus;
}

const formulario = () => within(screen.getByRole('form', { name: 'Fale com o dev.kit' }));
const meusRelatos = () => within(screen.getByRole('region', { name: 'Meus relatos' }));
const enviar = () => userEvent.click(formulario().getByRole('button', { name: 'Enviar relato' }));
const enviados = () => escritas.map((e) => e.corpo as RelatoNovo);

describe('As abas da Minha conta (projeto termos, item 2)', () => {
  it('abre na Conta; a aba Relatos tem endereço próprio, e as setas e o Home/End trocam de aba', async () => {
    servirRelatos();
    renderizar('/conta', tokenDoDev());

    expect(screen.getByRole('tab', { name: 'Conta' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Fale com o dev.kit' })).not.toBeInTheDocument();

    screen.getByRole('tab', { name: 'Conta' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Relatos' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Relatos' })).toHaveTextContent('Fale com o dev.kit');
    expect(screen.queryByText('Ana Souza')).not.toBeInTheDocument();

    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Conta' })).toHaveFocus();
    expect(screen.getByText('Ana Souza')).toBeInTheDocument();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Relatos' })).toHaveAttribute('aria-selected', 'true');
  });

  it.each([['Básico', tokenDoDevBasico()], ['Pro', tokenDoDev()], ['gestor', tokenDoGestor()]] as const)('/conta?aba=relatos abre direto nos Relatos: %s', async (_, sessao) => {
    servirRelatos();
    renderizar('/conta?aba=relatos', sessao);

    expect(screen.getByRole('tab', { name: 'Relatos' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/Você ainda não enviou nenhum relato/)).toBeInTheDocument();
  });

  it('NEGATIVO: o admin não vê as abas nem pelo endereço, e os relatos dele não são lidos', async () => {
    const lidos = vi.fn(() => HttpResponse.json([]));
    servidor.use(http.get(`${API}/api/relatos/meus`, lidos));
    renderizar('/conta?aba=relatos', tokenValido());

    expect(await screen.findByText('Ana Souza')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Fale com o dev.kit' })).not.toBeInTheDocument();
    expect(lidos).not.toHaveBeenCalled();
  });

  it('ir à Conta e voltar não perde o rascunho', async () => {
    servirRelatos();
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.type(formulario().getByLabelText('Mensagem'), 'Pela metade');
    await userEvent.click(screen.getByRole('tab', { name: 'Conta' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Relatos' }));
    expect(formulario().getByLabelText('Mensagem')).toHaveValue('Pela metade');
  });
});

describe('Enviar um relato', () => {
  it('manda o assunto, a mensagem e a captura, e o relato aparece na lista sem recarregar', async () => {
    servirRelatos([RESPONDIDO, ANTIGO]);
    renderizar('/conta?aba=relatos', tokenDoDev());
    expect(await meusRelatos().findAllByRole('article')).toHaveLength(2);

    expect(formulario().getByLabelText('Assunto')).toHaveValue('sugestao');
    await userEvent.selectOptions(formulario().getByLabelText('Assunto'), 'Defeito');
    await userEvent.type(formulario().getByLabelText('Mensagem'), '  O botão não responde.  ');
    await userEvent.upload(formulario().getByLabelText('Captura de tela'), png());
    expect(await formulario().findByText('tela.png')).toBeInTheDocument();
    await enviar();

    expect(await formulario().findByRole('status')).toHaveTextContent('Relato enviado.');
    const lista = meusRelatos().getAllByRole('article');
    expect(lista).toHaveLength(3);
    expect(lista[0]).toHaveTextContent('Defeito');
    expect(lista[0]).toHaveTextContent('Novo');
    expect(lista[0]).toHaveTextContent('O botão não responde.');
    expect(enviados()).toEqual([{ categoria: 'defeito', texto: 'O botão não responde.', captura: CAPTURA_PNG, chaveDoCliente: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    expect(formulario().getByLabelText('Mensagem')).toHaveValue('');
    expect(formulario().getByRole('button', { name: 'Anexar captura' })).toBeInTheDocument();
  });

  it('enviado, o relato fica na lista mesmo se a releitura falhar', async () => {
    servirRelatos([ANTIGO]);
    renderizar('/conta?aba=relatos', tokenDoDev());
    expect(await meusRelatos().findAllByRole('article')).toHaveLength(1);
    servidor.use(http.get(`${API}/api/relatos/meus`, () => HttpResponse.error()));

    await userEvent.type(formulario().getByLabelText('Mensagem'), 'Outro relato');
    await enviar();

    expect(await meusRelatos().findByText('Outro relato')).toBeInTheDocument();
    expect(meusRelatos().getAllByRole('article')).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sem mensagem, avisa e leva o foco ao campo, sem chamar a API', async () => {
    servirRelatos();
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.type(formulario().getByLabelText('Mensagem'), '   ');
    await enviar();

    expect(formulario().getByRole('alert')).toHaveTextContent('Escreva a mensagem antes de enviar.');
    expect(formulario().getByLabelText('Mensagem')).toHaveFocus();
    expect(formulario().getByLabelText('Mensagem')).toHaveAttribute('aria-invalid', 'true');
    expect(escritas).toEqual([]);
  });

  it.each([
    ['sem conexão', () => HttpResponse.error(), 'O dev.kit não respondeu: confira a sua conexão.'],
    ['limite por hora', () => HttpResponse.json({ detail: 'Muitos pedidos deste endereço. Tente de novo em um minuto.' }, { status: 429 }), 'Você chegou ao limite de relatos por hora'],
    ['recusa da API', () => HttpResponse.json({ detail: 'O relato passa de 4000 caracteres.' }, { status: 400 }), 'O relato passa de 4000 caracteres.'],
  ] as const)('a falha (%s) diz o motivo e mantém o texto, o assunto e a captura', async (_, resposta, motivo) => {
    servirRelatos();
    servidor.use(http.post(`${API}/api/relatos`, resposta));
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.selectOptions(formulario().getByLabelText('Assunto'), 'Dúvida');
    await userEvent.type(formulario().getByLabelText('Mensagem'), 'Não pode se perder');
    await userEvent.upload(formulario().getByLabelText('Captura de tela'), png());
    await formulario().findByText('tela.png');
    await enviar();

    const erro = await formulario().findByRole('alert');
    expect(erro).toHaveTextContent('O relato não foi enviado.');
    expect(erro).toHaveTextContent(motivo);
    expect(formulario().getByLabelText('Mensagem')).toHaveValue('Não pode se perder');
    expect(formulario().getByLabelText('Assunto')).toHaveValue('duvida');
    expect(formulario().getByText('tela.png')).toBeInTheDocument();
  });

  it('reenviar o mesmo relato repete a chave (não duplica); mudar o texto gera outra', async () => {
    servirRelatos();
    servidor.use(http.post(`${API}/api/relatos`, async ({ request }) => {
      escritas.push({ metodo: 'POST', caminho: '/api/relatos', corpo: await request.json() });
      return HttpResponse.error();
    }));
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.type(formulario().getByLabelText('Mensagem'), 'Oi');
    for (let envio = 1; envio <= 3; envio++) {
      if (envio === 3) await userEvent.type(formulario().getByLabelText('Mensagem'), '!');
      await enviar();
      await waitFor(() => expect(escritas).toHaveLength(envio));
      await formulario().findByRole('alert');
      await formulario().findByRole('button', { name: 'Enviar relato' });
    }

    const [primeira, segunda, terceira] = enviados().map((r) => r.chaveDoCliente);
    expect(segunda).toBe(primeira);
    expect(terceira).not.toBe(primeira);
  });

  it('o 401 encerra a sessão', async () => {
    servirRelatos();
    servidor.use(http.post(`${API}/api/relatos`, () => new HttpResponse(null, { status: 401 })));
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.type(formulario().getByLabelText('Mensagem'), 'Oi');
    await enviar();
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });
});

describe('A captura do relato', () => {
  const grande = (bytes: number) => new File([bytesDoPng, new Uint8Array(bytes - bytesDoPng.length)], 'grande.png', { type: 'image/png' });

  it.each([
    ['de outro tipo', () => new File(['%PDF-1.7'], 'contrato.pdf', { type: 'application/pdf' }), 'contrato.pdf não é uma imagem PNG ou JPEG.'],
    ['com a extensão trocada', () => new File(['GIF89a'], 'falso.png', { type: 'image/png' }), 'falso.png não é uma imagem PNG ou JPEG.'],
    ['vazia', () => new File([], 'vazio.png', { type: 'image/png' }), 'vazio.png não é uma imagem PNG ou JPEG.'],
    ['um byte acima de 2 MB', () => grande(TAMANHO_MAXIMO_DA_CAPTURA + 1), 'grande.png passa de 2 MB.'],
  ] as const)('recusa antes do envio, com o motivo: %s', async (_, arquivo, motivo) => {
    servirRelatos();
    renderizar('/conta?aba=relatos', tokenDoDev());

    fireEvent.change(formulario().getByLabelText('Captura de tela'), { target: { files: [arquivo()] } });

    expect(await formulario().findByRole('alert')).toHaveTextContent(motivo);
    expect(formulario().getByRole('button', { name: 'Anexar captura' })).toBeInTheDocument();
    expect(escritas).toEqual([]);
  });

  it('aceita o JPEG e o PNG de 2 MB exatos; Remover tira a captura e devolve o foco', async () => {
    servirRelatos();
    renderizar('/conta?aba=relatos', tokenDoDev());

    await userEvent.upload(formulario().getByLabelText('Captura de tela'), grande(TAMANHO_MAXIMO_DA_CAPTURA));
    expect(await formulario().findByText('grande.png')).toBeInTheDocument();
    await userEvent.upload(formulario().getByLabelText('Captura de tela'), new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'foto.jpg', { type: 'image/jpeg' }));
    expect(await formulario().findByText('foto.jpg')).toBeInTheDocument();

    await userEvent.click(formulario().getByRole('button', { name: 'Remover foto.jpg' }));
    expect(formulario().getByRole('button', { name: 'Anexar captura' })).toHaveFocus();
    expect(formulario().getByText('Opcional · PNG ou JPEG até 2 MB')).toBeInTheDocument();
  });
});

describe('Meus relatos', () => {
  it('mostra o assunto, o estado e a resposta, na ordem da API', async () => {
    servirRelatos([RESPONDIDO, ANTIGO]);
    renderizar('/conta?aba=relatos', tokenDoDev());

    const [primeiro, segundo] = await meusRelatos().findAllByRole('article');
    expect(primeiro).toHaveTextContent('Dúvida');
    expect(primeiro).toHaveTextContent('Resolvido');
    expect(primeiro).toHaveTextContent('Resposta do dev.kit');
    expect(primeiro).toHaveTextContent('Pode. Entre com o mesmo login na outra máquina.');
    expect(segundo).toHaveTextContent('Defeito');
    expect(segundo).not.toHaveTextContent('Resposta do dev.kit');
  });

  it('a resposta que chega depois aparece quando a pessoa volta à página', async () => {
    const meus = servirRelatos([ANTIGO]);
    renderizar('/conta?aba=relatos', tokenDoDev());
    expect(await meusRelatos().findByText('Novo')).toBeInTheDocument();

    meus[0] = { ...ANTIGO, estado: 'resolvido', resposta: 'Corrigido.', respondidoEm: '2026-12-27T12:00:00Z' };
    fireEvent(document, new Event('visibilitychange'));

    expect(await meusRelatos().findByText('Corrigido.')).toBeInTheDocument();
    expect(meusRelatos().getByText('Resolvido')).toBeInTheDocument();
  });

  it('carregando e lista vazia têm texto próprio', async () => {
    let responder = () => {};
    const espera = new Promise<void>((pronto) => { responder = pronto; });
    servidor.use(http.get(`${API}/api/relatos/meus`, async () => { await espera; return HttpResponse.json([]); }));
    renderizar('/conta?aba=relatos', tokenDoDev());

    expect(meusRelatos().getByRole('status')).toHaveTextContent('Carregando os seus relatos…');
    responder();
    expect(await meusRelatos().findByText(/Você ainda não enviou nenhum relato/)).toBeInTheDocument();
    expect(meusRelatos().queryByRole('status')).not.toBeInTheDocument();
  });

  it('a falha da lista diz o motivo e Tentar de novo a relê', async () => {
    servidor.use(http.get(`${API}/api/relatos/meus`, () => HttpResponse.error(), { once: true }), http.get(`${API}/api/relatos/meus`, () => HttpResponse.json([ANTIGO])));
    renderizar('/conta?aba=relatos', tokenDoDev());

    expect(await meusRelatos().findByRole('alert')).toHaveTextContent('Não foi possível carregar os seus relatos. O dev.kit não respondeu');
    await userEvent.click(meusRelatos().getByRole('button', { name: 'Tentar de novo' }));
    expect(await meusRelatos().findByText(ANTIGO.texto)).toBeInTheDocument();
    expect(meusRelatos().queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('O aviso de que o gestor também vê', () => {
  const AVISO = 'O gestor da sua empresa também vê o que você envia.';

  it('aparece para quem tem empresa', async () => {
    servirRelatos();
    renderizar('/conta?aba=relatos', tokenDoDev());
    expect(await screen.findByText(AVISO)).toBeInTheDocument();
  });

  it.each([['sem empresa', { ...conta, empresa: null }], ['na compra individual, que não tem gestor', contaIndividual]] as const)('NEGATIVO: não aparece %s', async (_, daPessoa) => {
    servirRelatos();
    servidor.use(http.get(`${API}/api/conta`, () => HttpResponse.json(daPessoa)));
    renderizar('/conta?aba=relatos', { ...tokenDoDev(), empresa: daPessoa.empresa });

    await screen.findByText(/Você ainda não enviou nenhum relato/);
    await waitFor(() => expect(screen.queryByText(AVISO)).not.toBeInTheDocument());
  });
});
