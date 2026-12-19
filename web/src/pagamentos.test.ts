import { diaDoVencimento, documentoValido, limparDocumento, mascararDocumento, mascararTelefone, quandoExpira, telefoneValido } from './pagamentos';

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
    expect(diaDoVencimento('2026-12-21')).toBe('21/12/2026');
    expect(diaDoVencimento(null)).toBeNull();
  });
});
