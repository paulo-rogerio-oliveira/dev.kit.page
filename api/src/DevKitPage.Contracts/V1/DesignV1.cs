namespace DevKitPage.Contracts.V1;

/// <summary>
/// Um PROJETO DE DESIGN (US #669): as telas de UM repositório (a URL normalizada, <see cref="DesignV1.ChaveDoRepositorio"/>)
/// num nível de compartilhamento — <c>empresa</c>, <c>time</c> ou <c>usuario</c>, a mesma regra do contexto. O branch NÃO
/// separa projetos: é atributo de cada versão.
/// </summary>
/// <param name="Id">O número do projeto — o primeiro segmento do link estável.</param>
/// <param name="Repositorio">O caminho do repositório como veio na primeira versão.</param>
/// <param name="Chave">O caminho normalizado (a unicidade no nível).</param>
/// <param name="Nivel">Um de <see cref="NiveisDeConvencao"/>.</param>
/// <param name="Time">O time do nível <c>time</c>; vazio nos outros.</param>
/// <param name="Dono">O DONO do projeto — quem o criou (o nome, ou o login); vazio no projeto anterior ao acesso que ficou sem versão.</param>
/// <param name="AtualizadoEm">A última versão enviada ou apagada — o <c>?desde=</c> da sincronização compara com ela.</param>
/// <param name="Papel">O papel de quem consulta: <c>dono</c>, <c>editor</c> ou <c>leitor</c> (<see cref="DesignV1.PapelDono"/>).</param>
public sealed record ProjetoDeDesignV1(
    long Id, string Repositorio, string Chave, string Nivel, string Time, string Dono, DateTimeOffset AtualizadoEm,
    IReadOnlyList<TelaDeDesignV1> Telas, string Papel = "");

/// <summary>Um usuário no acesso a um projeto de design: o id, o login e o nome (vazio no usuário sem nome).</summary>
public sealed record UsuarioDoDesignV1(int Id, string Login, string Nome);

/// <summary>Um acesso concedido pelo dono: o usuário, o papel (<c>leitor</c> ou <c>editor</c>) e quando.</summary>
public sealed record AcessoAoDesignV1(UsuarioDoDesignV1 Usuario, string Papel, DateTimeOffset ConcedidoEm);

/// <summary>
/// Os ACESSOS de um projeto de design: o dono, quem mais tem acesso e com que papel, o papel de quem consulta e — só para
/// o dono — os usuários da empresa a quem ele ainda pode dar acesso (o seletor do Dar acesso).
/// </summary>
public sealed record AcessosDoDesignV1(
    long Projeto, string Repositorio, UsuarioDoDesignV1? Dono, string Papel, IReadOnlyList<AcessoAoDesignV1> Acessos,
    IReadOnlyList<UsuarioDoDesignV1> Candidatos);

/// <summary>Uma tela do projeto: o identificador (o do dev.kit), o nome, o estado e as versões em ordem.</summary>
public sealed record TelaDeDesignV1(string Id, string Nome, string Estado, IReadOnlyList<VersaoDeDesignV1> Versoes);

/// <summary>
/// Uma VERSÃO imutável de uma tela: captura (a tela real) ou proposta (imagem, nada implementado). A imagem é baixada
/// pelo <see cref="Link"/> estável — o mesmo que a PR da semana cita.
/// </summary>
/// <param name="Base">A versão de origem da proposta (ou da recaptura); nula na primeira captura.</param>
/// <param name="Origem"><c>web</c>, <c>desktop</c> ou <c>proposta</c>.</param>
/// <param name="Alvo">A URL, o executável ou o HTML de onde a versão saiu.</param>
/// <param name="Branch">O branch de onde a versão saiu (atributo, e não projeto).</param>
/// <param name="Commit">O commit (curto) do branch quando a versão foi gravada.</param>
/// <param name="Autor">Quem enviou (o nome, ou o login).</param>
/// <param name="AutorTipo"><c>usuario</c> (o dev, pela tela) ou <c>agente</c> (pelo devcli).</param>
/// <param name="Runner">O agente que produziu a versão (claude, kiro…); vazio quando foi o dev.</param>
/// <param name="CriadaEm">Quando a versão foi gravada no dev.kit (preservada na migração).</param>
/// <param name="Sha256">O hash do PNG — a idempotência do reenvio.</param>
/// <param name="Link">O caminho da imagem na API (<see cref="DesignV1.Link"/>).</param>
/// <param name="PodeApagar">Quem consulta pode apagar a versão (o autor ou o gestor).</param>
public sealed record VersaoDeDesignV1(
    int Numero, string Tipo, int? Base, string Tema, int Largura, int Altura, string Origem, string Alvo,
    string Branch, string Commit, string Descricao, string Autor, string AutorTipo, string Runner,
    DateTimeOffset CriadaEm, string Sha256, long Bytes, string Link, bool PodeApagar);

/// <summary>A resposta do envio: o projeto, a tela e a versão gravada — <see cref="Nova"/> falso é o reenvio do mesmo PNG.</summary>
public sealed record VersaoEnviadaV1(long Projeto, string Repositorio, string Tela, VersaoDeDesignV1 Versao, bool Nova);

/// <summary>O uso do teto por quem consulta: as versões e os bytes que ELE enviou, e o teto de cada usuário do Pro.</summary>
/// <param name="Plano">O plano da empresa dele, ou <c>individual</c> sem empresa (o dev.kit instalado o lê); não muda o teto.</param>
public sealed record UsoDoDesignV1(int Versoes, int TetoDeVersoes, long Bytes, long TetoDeBytes, string Plano);

/// <summary>
/// (projeto visual · item 5) O pedido de <c>POST /api/design/propostas</c>: as referências fixadas num plano (a mesma
/// <see cref="ReferenciaDePropostaV1"/> do item do projeto — a identidade do projeto de design no cache do dev.kit,
/// <see cref="DesignV1.IdentidadeDoCache"/>, a tela, o número e o SHA-256), até <see cref="DesignV1.MaximoDeReferencias"/>.
/// A resposta são só os projetos, as telas e as versões que elas pedem.
/// </summary>
public sealed record PedidoDePropostasV1(IReadOnlyList<ReferenciaDePropostaV1>? Referencias);

/// <summary>Os nomes e os tetos do contrato v1 do design (o dev.kit os confere antes de enfileirar).</summary>
public static class DesignV1
{
    /// <summary>O PNG de uma versão, em bytes: 16 MB.</summary>
    public const int TamanhoMaximoDaImagem = 16 * 1024 * 1024;

    public const int TamanhoMaximoDoId = 96;
    public const int TamanhoMaximoDoNome = 200;
    public const int TamanhoMaximoDoEstado = 60;
    public const int TamanhoMaximoDoAlvo = 1000;
    public const int TamanhoMaximoDoBranch = 250;
    public const int TamanhoMaximoDoCommit = 64;
    public const int TamanhoMaximoDaDescricao = 2000;
    public const int TamanhoMaximoDoRunner = 60;
    public const int TamanhoMaximoDoRepositorio = 400;

    /// <summary>As referências de uma consulta de propostas: o plano aceita 50 por item, e o projeto tem poucos itens.</summary>
    public const int MaximoDeReferencias = 500;

    public const string Captura = "captura";
    public const string Proposta = "proposta";
    public const string AutorUsuario = "usuario";
    public const string AutorAgente = "agente";

    public static IReadOnlyList<string> Tipos { get; } = [Captura, Proposta];
    public static IReadOnlyList<string> Temas { get; } = ["light", "dark"];
    public static IReadOnlyList<string> Origens { get; } = ["web", "desktop", Proposta];
    public static IReadOnlyList<string> Autores { get; } = [AutorUsuario, AutorAgente];

    /// <summary>Quem criou o projeto: concede e remove acesso, e envia.</summary>
    public const string PapelDono = AcessoV1.PapelDono;

    /// <summary>Vê, baixa e envia versões.</summary>
    public const string PapelEditor = AcessoV1.PapelEditor;

    /// <summary>Vê e baixa as versões; não envia.</summary>
    public const string PapelLeitor = AcessoV1.PapelLeitor;

    /// <summary>Os papéis que o dono concede (o dono não se concede: ele se transfere).</summary>
    public static IReadOnlyList<string> PapeisDeAcesso => AcessoV1.PapeisConcedidos;

    /// <summary>
    /// O caminho estável da imagem de uma versão na API. A página do site que a mostra é o mesmo caminho sem o
    /// <c>/api</c> (<c>/design/{projeto}/{tela}/v{numero}</c>) — é ela que a PR da semana cita.
    /// </summary>
    public static string Link(long projeto, string tela, int numero) => $"/api/design/{projeto}/{tela}/v{numero}";

    /// <summary>A página estável da versão no site (o link da PR).</summary>
    public static string Pagina(long projeto, string tela, int numero) => $"/design/{projeto}/{tela}/v{numero}";

    /// <summary>
    /// O caminho do repositório normalizado — a MESMA regra do dev.kit, para os dois lados chegarem à mesma chave:
    /// sem espaço nas pontas, sem esquema (<c>https://</c>, <c>ssh://</c>), sem usuário (<c>git@</c>), com o
    /// <c>host:caminho</c> do ssh virando <c>host/caminho</c>, sem barra nem <c>.git</c> no fim e em minúsculas.
    /// <c>https://github.com/Acme/Portal.git</c>, <c>git@github.com:acme/portal</c> e
    /// <c>ssh://git@github.com/acme/portal/</c> são <c>github.com/acme/portal</c>. Uma pasta local fica com barras normais.
    /// </summary>
    public static string ChaveDoRepositorio(string? repositorio)
    {
        var chave = (repositorio ?? string.Empty).Trim().Replace('\\', '/');
        var esquema = chave.IndexOf("://", StringComparison.Ordinal);
        var tinhaEsquema = esquema > 0;
        if (tinhaEsquema)
            chave = chave[(esquema + 3)..];
        var arroba = chave.IndexOf('@');
        var barra = chave.IndexOf('/');
        if (arroba > 0 && (barra < 0 || arroba < barra))
            chave = chave[(arroba + 1)..];
        // O scp-like do ssh (host:org/repo): o primeiro ':' antes da primeira barra separa o host do caminho. Não vale
        // para a letra de drive de uma pasta (C:/...), nem para a porta de uma URL (host:22/...).
        var doisPontos = chave.IndexOf(':');
        barra = chave.IndexOf('/');
        if (!tinhaEsquema && doisPontos > 1 && (barra < 0 || doisPontos < barra))
            chave = chave[..doisPontos] + "/" + chave[(doisPontos + 1)..].TrimStart('/');
        chave = chave.TrimEnd('/');
        if (chave.EndsWith(".git", StringComparison.OrdinalIgnoreCase))
            chave = chave[..^4];
        return chave.TrimEnd('/').ToLowerInvariant();
    }

    /// <summary>
    /// (projeto visual · item 5) A identidade do projeto de design no CACHE do dev.kit — o nome da pasta dele, que as
    /// propostas fixadas nos planos guardam: a <paramref name="chave"/> (<see cref="ChaveDoRepositorio"/>) com o que não é
    /// letra, número, hífen ou sublinhado trocado por hífen (sem os das pontas, até 48), um hífen e os 16 primeiros
    /// hexadecimais do SHA-256 dela. A mesma regra do <c>DesignStore</c> do dev.kit e do Board.
    /// </summary>
    public static string IdentidadeDoCache(string chave)
    {
        var nome = new string(chave.Select(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' ? c : '-').ToArray()).Trim('-');
        if (nome.Length == 0)
            nome = "projeto";
        var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(chave));
        return $"{nome[..Math.Min(nome.Length, 48)]}-{Convert.ToHexString(hash)[..16].ToLowerInvariant()}";
    }
}
