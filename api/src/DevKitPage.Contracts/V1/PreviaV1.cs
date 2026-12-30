namespace DevKitPage.Contracts.V1;

/// <summary>
/// O estado da prévia (projeto previa-completa, item 1) — a rota anônima <c>GET /api/previa</c>. Com o modo demonstração
/// ligado, as contas de demonstração vão junto (o login as mostra, com um botão por conta); desligado, a lista vem vazia e
/// nenhuma conta, senha ou rota sai da API. Ver docs/previa-local.md.
/// </summary>
public sealed record PreviaV1(bool Demonstracao, IReadOnlyList<ContaDeDemonstracaoV1> Contas);

/// <summary>
/// Uma conta da semente de demonstração: o login e a senha FIXOS (não são segredo — o modo só sobe na máquina do dev, fora
/// de Production, com o banco temporário), o perfil que o site mostra, o papel da API e a rota em que a sessão começa.
/// </summary>
public sealed record ContaDeDemonstracaoV1(string Login, string Senha, string Perfil, string Papel, string RotaInicial, string Descricao);
