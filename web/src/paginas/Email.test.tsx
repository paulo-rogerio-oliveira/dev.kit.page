import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { EstadoDoEmail } from '../api/tipos';
import { formatar } from '../formatar';
import { renderizar } from '../testes/renderizar';
import { API, envioDeEmail, escritas, estadoDoEmail, servidor, tokenValido } from '../testes/servidor';

const cartao = (nome: string) => within(screen.getByRole('region', { name: nome }));
const responder = (estado: EstadoDoEmail) => servidor.use(http.get(`${API}/api/admin/email`, () => HttpResponse.json(estado)));

describe('Admin > E-mail (assinaturas-e-leads, item 8)', { timeout: 30_000 }, () => {
  it('fica no menu Administração e mostra a configuração, o último teste, as falhas e os envios', async () => {
    renderizar('/email', tokenValido());

    expect(within(screen.getByRole('group', { name: 'Administração' })).getByRole('link', { name: 'E-mail' })).toHaveAttribute('aria-current', 'page');
    expect(await cartao('Configuração').findByText('Pronta para enviar')).toHaveClass('insignia-sucesso');
    expect(cartao('Configuração').getAllByText('configurado')).toHaveLength(3);
    expect(cartao('Configuração').getByText('configurados')).toBeInTheDocument();
    expect(cartao('Teste de envio').getByText(`Último teste: entregue ao servidor em ${formatar.momento('2026-12-22T13:58:00Z').replace(' ', ' às ')}.`)).toBeInTheDocument();
    const envios = cartao('Últimos envios');
    expect(envios.getByText('1 falha precisa de atenção. Reenviar gera um link novo.')).toBeInTheDocument();
    expect(envios.getByText('Compra aprovada')).toBeInTheDocument();
    const falha = envios.getByText('diego@example.com').closest('tr')!;
    expect(within(falha).getByText('Falhou')).toHaveClass('insignia-marca');
    expect(within(falha).getByText('Caixa de entrada inexistente')).toBeInTheDocument();
    // A que a API ainda vai repetir sozinha não pede o reenvio.
    const repetida = envios.getByText('bruno@example.com').closest('tr')!;
    expect(within(repetida).getByText(/^Nova tentativa/)).toHaveClass('insignia-aviso');
    expect(envios.getAllByRole('button', { name: /^Reenviar/ })).toHaveLength(1);
  });

  it('sem a configuração diz o que falta, e NUNCA mostra um valor, nem se a resposta o trouxesse', async () => {
    const estado = estadoDoEmail({ ultimoTeste: null, falhasSemNovaTentativa: 0, envios: { itens: [], total: 0, numeroDaPagina: 1, tamanho: 20 } });
    responder({ ...estado, configuracao: { pronta: false, servidor: false, credenciais: false, remetente: true, site: true,
      faltas: ['Email:Host não configurado: nenhum e-mail sai.'], senha: 'SEGREDO_DE_TESTE' } as EstadoDoEmail['configuracao'] });
    renderizar('/email', tokenValido());

    expect(await cartao('Configuração').findByText('Não envia')).toBeInTheDocument();
    expect(cartao('Configuração').getByText('não configurado')).toHaveClass('insignia-aviso');
    expect(cartao('Configuração').getByText('Email:Host não configurado: nenhum e-mail sai.')).toBeInTheDocument();
    expect(cartao('Teste de envio').getByText('Nenhum teste enviado ainda.')).toBeInTheDocument();
    expect(cartao('Últimos envios').getByText('Nenhum e-mail enviado ainda.')).toBeInTheDocument();
    expect(cartao('Últimos envios').getByText('Nenhuma falha precisa de atenção.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('SEGREDO_DE_TESTE');
  });

  it('o usuário sem senha e o remetente padrão aparecem como falta, no lugar que já existe', async () => {
    const faltas = [
      'Email:Senha não configurada (a app setting Email__Senha): há um usuário sem a senha dele.',
      'Email:Remetente não configurado (a app setting Email__Remetente): informe um endereço que o servidor SMTP aceite.',
    ];
    responder(estadoDoEmail({ configuracao: { pronta: false, servidor: true, credenciais: false, remetente: false, site: true, faltas } }));
    renderizar('/email', tokenValido());

    expect(await cartao('Configuração').findByText('Não envia')).toBeInTheDocument();
    const lista = within(cartao('Configuração').getByRole('list', { name: 'O que falta para enviar' }));
    expect(lista.getAllByRole('listitem').map((item) => item.textContent)).toEqual(faltas);
    expect(cartao('Configuração').getByText('não configurados')).toHaveClass('insignia-aviso');
    expect(cartao('Configuração').getByText('não configurado')).toHaveClass('insignia-aviso');
  });

  it('o e-mail de teste que falha mostra o motivo', async () => {
    const motivo = 'O servidor SMTP recusou o usuário ou a senha, ou exige conexão segura (535).';
    const teste = envioDeEmail({ id: 10, tipo: 'teste', para: 'admin@example.com', situacao: 'falhou', erro: motivo, enviadoEm: null });
    let ultimoTeste: EstadoDoEmail['ultimoTeste'] = null;
    servidor.use(
      http.get(`${API}/api/admin/email`, () => HttpResponse.json(estadoDoEmail({ ultimoTeste }))),
      http.post(`${API}/api/admin/email/teste`, async ({ request }) => {
        escritas.push({ metodo: 'POST', caminho: '/api/admin/email/teste', corpo: await request.json() });
        ultimoTeste = teste;
        return HttpResponse.json(teste);
      }),
    );
    renderizar('/email', tokenValido());
    await cartao('Configuração').findByText('Pronta para enviar');
    await userEvent.click(cartao('Teste de envio').getByRole('button', { name: 'Enviar e-mail de teste' }));

    const alerta = await cartao('Teste de envio').findByRole('alert');
    expect(alerta).toHaveTextContent('Último teste: falhou');
    expect(alerta).toHaveTextContent(motivo);
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/admin/email/teste', corpo: {} }]);
  });

  it('o admin sem e-mail cadastrado informa para onde mandar o teste', async () => {
    servidor.use(http.post(`${API}/api/admin/email/teste`, async ({ request }) => {
      const corpo = await request.json() as { para?: string };
      escritas.push({ metodo: 'POST', caminho: '/api/admin/email/teste', corpo });
      return corpo.para ? HttpResponse.json(envioDeEmail({ tipo: 'teste', para: corpo.para }))
        : HttpResponse.json({ detail: 'O seu usuário não tem e-mail: informe um endereço válido para receber o teste.' }, { status: 400 });
    }));
    renderizar('/email', tokenValido());
    await cartao('Configuração').findByText('Pronta para enviar');
    const teste = cartao('Teste de envio');
    expect(teste.queryByRole('textbox')).not.toBeInTheDocument();
    await userEvent.click(teste.getByRole('button', { name: 'Enviar e-mail de teste' }));
    await userEvent.type(await teste.findByRole('textbox', { name: 'E-mail para receber o teste' }), 'admin@example.com');
    await userEvent.click(teste.getByRole('button', { name: 'Enviar e-mail de teste' }));
    await waitFor(() => expect(escritas.map((e) => e.corpo)).toEqual([{}, { para: 'admin@example.com' }]));
    await waitFor(() => expect(teste.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('reenvia a falha e atualiza a lista; a recusa por um envio mais novo aparece', async () => {
    let recusar = false;
    let lidas = 0;
    servidor.use(
      http.get(`${API}/api/admin/email`, () => { lidas += 1; return HttpResponse.json(estadoDoEmail()); }),
      http.post(`${API}/api/admin/email/envios/:id/reenviar`, ({ params }) => {
        escritas.push({ metodo: 'POST', caminho: `/reenviar/${params.id}`, corpo: null });
        return recusar ? HttpResponse.json({ detail: 'Há um envio mais novo do mesmo tipo para este usuário: reenvie o mais novo.' }, { status: 409 })
          : HttpResponse.json(envioDeEmail({ id: 2, para: 'diego@example.com', tipo: 'cadastro', tentativas: 6 }));
      }),
    );
    renderizar('/email', tokenValido());
    const envios = cartao('Últimos envios');
    const nome = 'Reenviar link do teste para diego@example.com';
    await userEvent.click(await envios.findByRole('button', { name: nome }));
    expect(await envios.findByRole('status')).toHaveTextContent('E-mail reenviado para diego@example.com.');
    await waitFor(() => expect(lidas).toBe(2));

    recusar = true;
    await userEvent.click(envios.getByRole('button', { name: nome }));
    expect(await envios.findByRole('alert')).toHaveTextContent('Há um envio mais novo');
    expect(envios.queryByRole('status')).not.toBeInTheDocument();
    expect(escritas).toHaveLength(2);
  });

  it('todo tipo de envio do contrato aparece pelo nome, nunca pelo código', async () => {
    // TiposDeEmailV1 (api/src/DevKitPage.Contracts/V1/EmailV1.cs).
    const tipos = ['adesao', 'cadastro', 'link', 'compra', 'compra-suporte', 'renovacao-antes', 'renovacao-vencimento', 'renovacao-fim',
      'cartao-recusado', 'cancelamento', 'forma-trocada', 'teste'];
    responder(estadoDoEmail({
      envios: { itens: tipos.map((tipo, i) => envioDeEmail({ id: i + 1, tipo })), total: tipos.length, numeroDaPagina: 1, tamanho: 20 },
    }));
    renderizar('/email', tokenValido());
    const envios = cartao('Últimos envios');
    expect(await envios.findByText('Forma de pagamento trocada')).toBeInTheDocument();
    for (const tipo of tipos)
      expect(envios.queryByText(tipo)).not.toBeInTheDocument();
  });

  it('filtra por situação e pagina quando há muitos envios', async () => {
    const pedidas: Record<string, string>[] = [];
    servidor.use(http.get(`${API}/api/admin/email`, ({ request }) => {
      const consulta = Object.fromEntries(new URL(request.url).searchParams);
      pedidas.push(consulta);
      return HttpResponse.json(estadoDoEmail({ envios: { itens: [envioDeEmail()], total: 45, numeroDaPagina: Number(consulta.pagina), tamanho: 20 } }));
    }));
    renderizar('/email', tokenValido());
    const envios = cartao('Últimos envios');
    expect(await envios.findByText('Página 1 de 3 · 45 envios')).toBeInTheDocument();
    await userEvent.click(envios.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(pedidas.at(-1)).toEqual({ pagina: '2', tamanho: '20' }));
    await userEvent.selectOptions(envios.getByRole('combobox', { name: 'Filtrar por situação' }), 'falhou');
    await waitFor(() => expect(pedidas.at(-1)).toEqual({ situacao: 'falhou', pagina: '1', tamanho: '20' }));
  });

  it('carregando e erro, com o tentar de novo, sem dizer que não há falhas antes de ler os envios', async () => {
    let falhar = true;
    servidor.use(http.get(`${API}/api/admin/email`, () => (falhar ? HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 500 }) : HttpResponse.json(estadoDoEmail()))));
    renderizar('/email', tokenValido());
    expect(cartao('Últimos envios').getByRole('status')).toHaveTextContent('Carregando os envios…');
    expect(cartao('Últimos envios').queryByText(/de atenção/)).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('O banco não respondeu.');
    expect(cartao('Últimos envios').queryByText(/de atenção/)).not.toBeInTheDocument();
    expect(cartao('Configuração').getByText('Não foi possível ler a configuração.')).toBeInTheDocument();
    expect(cartao('Últimos envios').getByText('Não foi possível ler os envios.')).toBeInTheDocument();
    expect(cartao('Teste de envio').getByRole('button', { name: 'Enviar e-mail de teste' })).toBeDisabled();
    falhar = false;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await cartao('Últimos envios').findByText('diego@example.com')).toBeInTheDocument();
    expect(cartao('Últimos envios').getByText(/^1 falha precisa de atenção/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
