import {
  acessoAte, cepValido, comoRenova, diaPorExtenso, documentoValido, limparDocumento, mascararCep, mascararDocumento, mascararTelefone, quandoExpira, telefoneValido,
} from './pagamentos';

// (pagamento-asaas, item 2) As regras do checkout no site: as mesmas da API (RegrasDosPagamentos), para o comprador corrigir antes.
describe('Regras do checkout (pagamento-asaas)', () => {
  it('aceita o CPF e o CNPJ pelos dígitos verificadores, com ou sem pontuação, inclusive o CNPJ alfanumérico', () => {
    expect(documentoValido('529.982.247-25')).toBe(true);
    expect(documentoValido('52998224725')).toBe(true);
    expect(documentoValido('11.222.333/0001-81')).toBe(true);
    expect(documentoValido('12.ABC.345/01DE-35')).toBe(true);
    expect(documentoValido('12.abc.345/01de-35')).toBe(true);
  });

  it('NEGATIVO: recusa dígito errado, dígitos todos iguais, tamanho errado e letra no CPF', () => {
    expect(documentoValido('529.982.247-24')).toBe(false);
    expect(documentoValido('111.111.111-11')).toBe(false);
    expect(documentoValido('00.000.000/0000-00')).toBe(false);
    expect(documentoValido('11.222.333/0001-82')).toBe(false);
    expect(documentoValido('12.ABC.345/01DE-36')).toBe(false);
    expect(documentoValido('5299822472')).toBe(false);
    expect(documentoValido('')).toBe(false);
    expect(documentoValido('5299822472A')).toBe(false);
  });

  it('mascara o CPF e, a partir da 12ª posição (ou com letra), o CNPJ', () => {
    expect(mascararDocumento('529')).toBe('529');
    expect(mascararDocumento('5299')).toBe('529.9');
    expect(mascararDocumento('52998224725')).toBe('529.982.247-25');
    expect(mascararDocumento('11222333000181')).toBe('11.222.333/0001-81');
    expect(mascararDocumento('12abc34501de35')).toBe('12.ABC.345/01DE-35');
    // Colado com pontuação e sobras: só as 14 primeiras posições.
    expect(mascararDocumento('11.222.333/0001-81999')).toBe('11.222.333/0001-81');
    expect(limparDocumento('529.982.247-25')).toBe('52998224725');
  });

  it('mascara o telefone com 10 ou 11 dígitos, e ele é opcional', () => {
    expect(mascararTelefone('11987654321')).toBe('(11) 98765-4321');
    expect(mascararTelefone('1134567890')).toBe('(11) 3456-7890');
    expect(mascararTelefone('11')).toBe('(11');
    expect(mascararTelefone('')).toBe('');
    expect(telefoneValido('')).toBe(true);
    expect(telefoneValido('(11) 98765-4321')).toBe(true);
    expect(telefoneValido('(11) 3456-789')).toBe(false);
  });

  it('mostra a expiração do Pix no horário de Brasília e o vencimento do boleto', () => {
    expect(quandoExpira('2026-12-21T23:59:59-03:00')).toBe('21/12/2026 às 23:59');
    expect(quandoExpira(null)).toBeNull();
    expect(quandoExpira('não é data')).toBeNull();
    expect(diaPorExtenso('2026-12-21')).toBe('21/12/2026');
    expect(diaPorExtenso(null)).toBeNull();
  });
});

describe('O que a compra diz antes de pagar (assinaturas-e-leads, item 6)', () => {
  it.each([
    ['mensal', '2026-12-23T12:00:00Z', '23/01/2027'],
    ['anual', '2026-12-23T12:00:00Z', '23/12/2027'],
    // Como o AddMonths da API: o dia que não existe no mês de destino vira o último dele.
    ['mensal', '2027-01-31T12:00:00Z', '28/02/2027'],
    ['anual', '2028-02-29T12:00:00Z', '28/02/2029'],
    // O dia é o UTC, o mesmo com que a API grava o fim do período.
    ['mensal', '2026-12-24T01:00:00Z', '24/01/2027'],
  ] as const)('o acesso %s pago em %s vai até %s', (periodicidade, inicio, fim) => {
    expect(acessoAte(periodicidade, new Date(inicio))).toBe(fim);
  });

  it('no Pix nada é debitado sozinho; no cartão a cobrança se repete (o texto da proposta comprar v3)', () => {
    expect(comoRenova('pix', 'anual')).toBe('Cinco dias antes, enviamos o Pix do próximo ano por e-mail. Nada é debitado sozinho.');
    expect(comoRenova('cartao', 'mensal')).toBe('A renovação é automática no mesmo cartão; cancele quando quiser.');
  });

  it.each([
    ['', ''],
    ['0131', '0131'],
    ['01310', '01310'],
    ['013101', '01310-1'],
    ['01310100', '01310-100'],
    ['01310-100', '01310-100'],
    ['013101009999', '01310-100'],
    ['ab01310x100', '01310-100'],
  ])('(bugs-v9) a máscara do CEP: %s → %s', (texto, mascarado) => {
    expect(mascararCep(texto)).toBe(mascarado);
  });

  it('(bugs-v9) o CEP tem 8 dígitos', () => {
    expect(cepValido('01310-100')).toBe(true);
    expect(cepValido('01310100')).toBe(true);
    expect(cepValido('01310-10')).toBe(false);
    expect(cepValido('')).toBe(false);
  });
});
