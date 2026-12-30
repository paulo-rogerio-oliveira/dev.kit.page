namespace DevKitPage.Contracts.V1;

/// <summary>
/// O formulário do NOVO PROJETO pelo site (remote-control-v3, item 4): o JSON que vai no <c>texto</c> do comando
/// <see cref="ConversaV1.ComandoProjeto"/>. O dev.kit o executa pelo mesmo caminho do <c>devcli projeto --criar</c> e responde
/// <c>concluido</c> (com o slug) ou <c>recusado</c> (com o motivo). O projeto nasce em rascunho, com a autonomia e o paralelismo
/// padrão: o plano, a aprovação e o disparo continuam no dev.kit — o site não aprova nem dispara.
/// </summary>
/// <param name="Nome">O nome do projeto; o slug sai dele, como no <c>devcli</c>.</param>
/// <param name="Repositorios">
/// Os repositórios, pelo NOME do catálogo da máquina (<see cref="RepositorioNoCatalogoV1.Nome"/>, o host e o caminho): o dev.kit
/// só aceita os que conhece e recusa o resto.
/// </param>
/// <param name="Definicao">O que o dev quer (texto livre, opcional).</param>
/// <param name="Nivel">O compartilhamento no dev.kit.page: um de <see cref="CriacaoRemotaV1.Niveis"/>; vazio é o padrão do <c>devcli</c>.</param>
/// <param name="Produtos">
/// (campo novo, new-direction item 10) Os produtos do projeto, pelo nome do catálogo da máquina (<see cref="ProdutoNoCatalogoV1.Nome"/>):
/// as Rules desses produtos entram na execução dos itens. Ausente ou vazio é o projeto sem produto (só as Rules gerais).
/// </param>
/// <param name="Modelo">
/// (campo novo, funcionamento-workflow item 3) O modelo do projeto inteiro, <c>cli</c> ou <c>cli:modelo</c>, um dos
/// <see cref="CatalogoRemotoV1.Agentes"/> da máquina. Ausente é o pedido do site antigo, ou o da máquina que não enviou modelos: o
/// projeto nasce sem a escolha. O site só o manda à API que anuncia <see cref="CriacaoRemotaV1.RecursoModelo"/> em
/// <c>GET /api/projetos/recursos</c>; quem confere se a máquina o tem é o dev.kit.
/// </param>
/// <param name="RepositoriosNovos">
/// (campo novo, repo-e-matriz item 3) Os repositórios que o dev.kit da máquina CRIA no GitHub, pelo gh dela, ao confirmar o projeto
/// (o "+ Criar repositório" do Board) e que entram nele como os do catálogo. Ausente é o pedido do site antigo. O site só o manda à
/// API que anuncia <see cref="CriacaoRemotaV1.RecursoRepositorioNovo"/> e à máquina que o anuncia no catálogo
/// (<see cref="CatalogoRemotoV1.Recursos"/>); a falha de um não cria o projeto, e a recusa volta com o motivo.
/// </param>
public sealed record NovoProjetoRemotoV1(
    string Nome, IReadOnlyList<string> Repositorios, string? Definicao = null, string? Nivel = null, IReadOnlyList<string>? Produtos = null,
    string? Modelo = null, IReadOnlyList<RepositorioNovoRemotoV1>? RepositoriosNovos = null);

/// <summary>
/// (repo-e-matriz, item 3) Um repositório NOVO do Novo projeto pelo site: o mesmo <c>RepositorioNovoRemotoV1</c> que o dev.kit lê
/// (dono, nome e visibilidade, nas regras do GitHub que ele confere de novo antes de criar).
/// </summary>
/// <param name="Dono">O usuário ou a organização do GitHub (letras, dígitos e hífen, até 39).</param>
/// <param name="Nome">O nome do repositório (letras, dígitos, ponto, hífen e sublinhado, até 100, sem <c>.git</c>).</param>
/// <param name="Publico">Público; o padrão é privado.</param>
/// <param name="SemReadme">Nasce vazio; o padrão é com README e o <c>develop</c> como branch padrão.</param>
/// <param name="Descricao">A descrição no catálogo de repositórios da empresa; vazia não grava.</param>
public sealed record RepositorioNovoRemotoV1(string Dono, string Nome, bool Publico = false, bool SemReadme = false, string? Descricao = null);

/// <summary>
/// O formulário do NOVO PROJETO DE DESIGN pelo site: o JSON do <c>texto</c> do comando <see cref="ConversaV1.ComandoDesign"/>. O
/// dev.kit abre (ou cria) o projeto do repositório pelo mesmo caminho do <c>devcli design --repo</c>; nenhuma versão é gravada
/// nem enviada, então o teto de versões do usuário (<see cref="UsoDoDesignV1"/>) não muda com ele.
/// </summary>
/// <param name="Repositorio">O repositório, pelo nome do catálogo da máquina; o dev.kit recusa o que não conhece.</param>
public sealed record NovoDesignRemotoV1(string Repositorio);

/// <summary>Os tetos dos formulários de criação pelo site.</summary>
public static class CriacaoRemotaV1
{
    /// <summary>
    /// A API confere e leva à fila o <see cref="NovoProjetoRemotoV1.Modelo"/>. O dev.kit lê o sinal no heartbeat; o site, em
    /// <c>GET /api/projetos/recursos</c>.
    /// </summary>
    public const string RecursoModelo = "modelo-no-novo-projeto-v1";

    /// <summary>
    /// (repo-e-matriz, item 3) A API confere e leva à fila o <see cref="NovoProjetoRemotoV1.RepositoriosNovos"/>; o site o lê em
    /// <c>GET /api/projetos/recursos</c>. A máquina que cria anuncia o MESMO nome em <see cref="CatalogoRemotoV1.Recursos"/>.
    /// </summary>
    public const string RecursoRepositorioNovo = "repositorio-novo-no-projeto-v1";

    /// <summary>O maior texto da descrição de um repositório novo (a do catálogo de repositórios da empresa).</summary>
    public const int TamanhoMaximoDaDescricaoDoRepositorio = 500;

    /// <summary>Quantos repositórios um projeto criado pelo site leva.</summary>
    public const int MaximoDeRepositorios = 20;

    /// <summary>(new-direction, item 10) Quantos produtos um projeto criado pelo site leva.</summary>
    public const int MaximoDeProdutos = 20;

    /// <summary>O maior texto da definição (o JSON inteiro cabe no texto do comando, <see cref="ConversaV1.TamanhoMaximoDoTexto"/>).</summary>
    public const int TamanhoMaximoDaDefinicao = 3000;

    public const string NivelUsuario = "usuario";
    public const string NivelTime = "time";
    public const string NivelEmpresa = "empresa";

    /// <summary>Os níveis de compartilhamento do projeto, os mesmos do <c>devcli projeto --nivel</c>.</summary>
    public static IReadOnlyList<string> Niveis { get; } = [NivelUsuario, NivelTime, NivelEmpresa];
}
