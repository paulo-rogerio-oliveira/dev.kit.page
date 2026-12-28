namespace DevKitPage.Contracts.V1;

/// <summary>
/// O pedido de demonstração que o visitante envia pelo formulário da landing (rota pública). Só o
/// que ele mesmo informou — nada de IP ou navegador é gravado; a origem da visita vai só para o lead.
/// </summary>
/// <param name="Nome">Obrigatório.</param>
/// <param name="Email">Obrigatório: é por ele que o contato acontece.</param>
/// <param name="Empresa">Opcional.</param>
/// <param name="Mensagem">Opcional: o que o visitante quer ver na demonstração.</param>
/// <param name="Consentimento">O aceite (LGPD) do uso dos dados para o contato — sem ele o pedido é recusado.</param>
/// <param name="Origem">(campo novo, assinaturas-e-leads) De onde a visita veio; opcional.</param>
public sealed record PedidoDeDemonstracaoV1(string? Nome, string? Email, string? Empresa, string? Mensagem, bool Consentimento, OrigemDaVisitaV1? Origem = null);

/// <summary>A resposta do pedido gravado (201).</summary>
public sealed record PedidoDeDemonstracaoCriadoV1(long Id, DateTimeOffset RecebidoEm);

/// <summary>Um pedido de demonstração na lista do dashboard (rota autenticada).</summary>
/// <param name="LeadId">(campo novo, assinaturas-e-leads) O lead da mesma pessoa, pelo e-mail; nulo quando ele foi excluído ou não foi registrado.</param>
public sealed record DemonstracaoResumo(
    long Id, string Nome, string Email, string Empresa, string Mensagem, DateTimeOffset RecebidoEm, DateTimeOffset ConsentimentoEm, long? LeadId = null);
