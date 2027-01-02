import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LINK_DA_PRIVACIDADE, LINKS_DO_RODAPE, SOBRE, TERMOS } from './institucional';

const API = join(__dirname, '..', '..', '..', 'api', 'src');
const daApi = (...caminho: string[]) => readFileSync(join(API, ...caminho), 'utf8');
const secao = (id: string) => TERMOS.secoes.find((s) => s.id === id)!;
const item = (id: string, nome: string) => secao(id).itens!.find((i) => i.nome === nome)!.texto;

describe('conteúdo institucional (termos, item 3)', () => {
  it('os termos têm as nove seções da proposta, na ordem, com âncoras únicas e a Privacidade no link que o cadastro usa', () => {
    expect(TERMOS.secoes.map((s) => s.titulo)).toEqual([
      'O serviço', 'Conta e teste grátis', 'Planos e pagamento', 'Agentes de IA', 'Seu código e seus dados', 'Privacidade', 'Uso aceitável',
      'Mudanças nos termos', 'Contato',
    ]);
    expect(new Set(TERMOS.secoes.map((s) => s.id)).size).toBe(TERMOS.secoes.length);
    expect(LINK_DA_PRIVACIDADE).toBe(`/termos#${secao('privacidade').id}`);
    expect(TERMOS.versao).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  // O texto promete prazos que a API cumpre no expurgo diário: mudou o padrão lá, o termo tem de mudar junto.
  it('os prazos dos termos são os que a API aplica', () => {
    const configuracao = JSON.parse(daApi('DevKitPage.Api', 'appsettings.json')) as Record<string, { RetencaoDias?: number; RetencaoDaConversaDias?: number }>;
    const opcoes = daApi('DevKitPage.Core', 'Opcoes.cs');
    const conversa = configuracao.Remoto?.RetencaoDaConversaDias ?? Number(opcoes.match(/RetencaoDaConversaDias \{ get; set; \} = (\d+)/)![1]);
    const teste = Number(daApi('DevKitPage.Core', 'Licencas.cs').match(/DiasDoTeste = (\d+)/)![1]);

    expect(item('privacidade', 'Prazos:')).toBe(
      `os registros detalhados de uso saem em ${configuracao.Telemetria.RetencaoDias} dias, e as conversas do Remote control, em ${conversa}. O contato sem atividade sai em ${configuracao.Leads.RetencaoDias} dias.`);
    expect(secao('conta-e-teste').paragrafos![0]).toEqual([expect.stringContaining(`O teste dura ${teste} dias`)]);
  });

  it('a Privacidade cita os dados que a compra pede, e a API não guarda o endereço', () => {
    for (const dado of ['CPF ou CNPJ', 'telefone', 'CEP', 'número do endereço']) expect(item('privacidade', 'Compra:')).toContain(dado);
    const compra = daApi('DevKitPage.Core', 'PagamentosDoAsaas.cs').match(/class CompraDePagamento\s*\{[\s\S]*?\n\}/)![0];
    expect(compra).toContain('string Documento');
    expect(compra).not.toMatch(/\b(Cep|NumeroDoEndereco|Endereco)\b/);
  });

  it('NEGATIVO: nenhum dado de empresa ou contato inventado — sem razão social, número de CNPJ, endereço nem e-mail', () => {
    const tudo = JSON.stringify([TERMOS, SOBRE]);
    expect(tudo).not.toMatch(/raz[ãa]o social|ltda|\d{2}\.\d{3}\.\d{3}|[\w.]+@[\w.]+|foro d/i);
  });

  it('a experiência é só o cargo atual e o resumo da proposta sobre-nos v005, sem tempo de empresa', () => {
    expect(SOBRE.experiencia).toEqual({
      titulo: 'Experiência',
      cargo: 'Senior Software Architect · Senior Sistemas',
      resumo: 'Mais de 12 anos em software, do sistema legado à arquitetura em nuvem: frameworks internos, APIs, integração com RabbitMQ e Azure Functions.',
    });
  });

  it('o rodapé público leva ao Início, às Novidades, ao Sobre nós e aos Termos de uso', () => {
    expect(LINKS_DO_RODAPE).toEqual([
      { rotulo: 'Início', destino: '/' }, { rotulo: 'Novidades', destino: '/novidades' }, { rotulo: 'Sobre nós', destino: '/sobre' }, { rotulo: 'Termos de uso', destino: '/termos' },
    ]);
  });
});
