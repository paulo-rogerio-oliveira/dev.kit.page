namespace DevKitPage.Contracts.V1;

/// <summary>Projeção do contexto da US556 sobre os dados e permissões atuais de US550/663.</summary>
public sealed record ContextoV1(long Id, string Nivel, string Chave, string Valor, string Equipe, string Usuario,
    string Origem, string Autor, DateTimeOffset AtualizadoEm, int Versao);

public sealed record GravacaoDeContextoV1(string? Nivel, string? Chave, string? Valor, string? Equipe = "",
    string? Origem = "", int? VersaoEsperada = null, int? UsuarioId = null);

/// <summary>A equipe declarada é lida sem aprovação de participação, conforme US550.</summary>
public sealed record ContextoCompostoV1(IReadOnlyList<ContextoV1> Itens, string Equipe, string Participacao);

/// <summary>Metadado de leitura do contrato anterior; não estabelece política de participação.</summary>
public sealed record ParticipanteDeEquipeV1(int UsuarioId, string Usuario, string Equipe, string Situacao, DateTimeOffset AtualizadoEm);

/// <summary>Visão pelos mesmos acessos da auditoria atual; não cria pedidos ou participações.</summary>
public sealed record VisaoDoContextoV1(string Papel, IReadOnlyList<ContextoV1> Itens, IReadOnlyList<string> Equipes,
    IReadOnlyList<string> EquipesPendentes, IReadOnlyList<ParticipanteDeEquipeV1> Participantes, bool EditaEmpresa);

public sealed record ConflitoDeContextoV1(string Mensagem, ContextoV1? Atual);
