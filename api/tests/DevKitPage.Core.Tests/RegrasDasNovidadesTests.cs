using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Core.Tests;

/// <summary>As regras das novidades (termos, item 4): o número da versão, a validação do envio, o que a publicação ensina e a situação.</summary>
public sealed class RegrasDasNovidadesTests
{
    private static readonly DateTime Agora = new(2027, 1, 10, 12, 0, 0, DateTimeKind.Utc);

    private static readonly EnvioDaNovidadeV1 Valido = new("9", "Mais perto de quem usa", "janeiro de 2027", [new(NovidadesV1.Novo, "Relatos na sua conta")]);

    private static NumeroDaVersao N(string versao) => NumeroDaVersao.Ler(versao)!.Value;

    private static VersaoPublicada Saiu(string versao, int dia = 5) => new(N(versao), new DateTimeOffset(2027, 1, dia, 9, 0, 0, TimeSpan.Zero));

    [Theory]
    [InlineData("9", "9")]
    [InlineData(" 9.1 ", "9.1")]
    [InlineData("9.0", "9")]
    [InlineData("9.10", "9.10")]
    [InlineData("99999.99999", "99999.99999")]
    public void A_versao_e_o_numero_normalizado(string escrita, string esperada)
    {
        Assert.Equal(esperada, N(escrita).ToString());
        Assert.True(esperada.Length <= NovidadesV1.TamanhoMaximoDaVersao);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("0")]
    [InlineData("v9")]
    [InlineData("9.")]
    [InlineData("9.01")]
    [InlineData("09")]
    [InlineData("9.1.2")]
    [InlineData("9,1")]
    [InlineData("-9")]
    [InlineData("nove")]
    [InlineData("100000")]
    public void O_que_nao_e_versao_e_recusado(string? escrita)
    {
        Assert.Null(NumeroDaVersao.Ler(escrita));
        Assert.StartsWith("versao:", RegrasDasNovidades.Validar(Valido with { Versao = escrita }, nova: true), StringComparison.Ordinal);
    }

    [Fact]
    public void A_ordem_e_a_do_numero_e_nao_a_do_texto()
        => Assert.Equal(["10", "9.10", "9.9", "9.1", "9"], new[] { "9.9", "9", "10", "9.10", "9.1" }.OrderByDescending(N));

    [Fact]
    public void O_envio_valido_passa_na_criacao_sem_revisao_e_na_alteracao_com_ela()
    {
        Assert.Empty(RegrasDasNovidades.Validar(Valido, nova: true));
        Assert.Empty(RegrasDasNovidades.Validar(Valido with { Revisao = 1 }, nova: false));
        Assert.StartsWith("revisao:", RegrasDasNovidades.Validar(Valido with { Revisao = 1 }, nova: true), StringComparison.Ordinal);
        Assert.StartsWith("revisao:", RegrasDasNovidades.Validar(Valido, nova: false), StringComparison.Ordinal);
        Assert.NotEmpty(RegrasDasNovidades.Validar(null, nova: true));
        // O rascunho pode nascer sem itens; o que vai para o site, não.
        Assert.Empty(RegrasDasNovidades.Validar(Valido with { Itens = null }, nova: true));
        Assert.StartsWith("itens:", RegrasDasNovidades.Validar(Valido with { Itens = [], NoSite = true }, nova: true), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("<b>Forte</b>")]
    [InlineData("<script>alert(1)</script>")]
    [InlineData("fecha </p>")]
    [InlineData("sem fim <img src=x")]
    [InlineData("<!-- nota -->")]
    [InlineData("duas\nlinhas")]
    public void O_texto_com_html_ou_quebra_de_linha_e_recusado_em_todo_campo(string texto)
    {
        Assert.StartsWith("titulo:", RegrasDasNovidades.Validar(Valido with { Titulo = texto }, nova: true), StringComparison.Ordinal);
        Assert.StartsWith("previsao:", RegrasDasNovidades.Validar(Valido with { Previsao = texto }, nova: true), StringComparison.Ordinal);
        Assert.StartsWith("itens[2]:", RegrasDasNovidades.Validar(Valido with { Itens = [new(NovidadesV1.Novo, "Bom"), new(NovidadesV1.Correcao, texto)] }, nova: true), StringComparison.Ordinal);
    }

    [Fact]
    public void O_sinal_de_menor_num_texto_comum_continua_valendo()
        => Assert.Empty(RegrasDasNovidades.Validar(Valido with { Titulo = "Abre em < 2 s & sem travar > 1 vez" }, nova: true));

    [Fact]
    public void Os_limites_e_os_tipos_sao_conferidos()
    {
        string Validar(EnvioDaNovidadeV1 envio) => RegrasDasNovidades.Validar(envio, nova: true);
        Assert.StartsWith("titulo:", Validar(Valido with { Titulo = " " }), StringComparison.Ordinal);
        Assert.StartsWith("titulo:", Validar(Valido with { Titulo = new string('a', NovidadesV1.TamanhoMaximoDoTitulo + 1) }), StringComparison.Ordinal);
        Assert.StartsWith("previsao:", Validar(Valido with { Previsao = new string('a', NovidadesV1.TamanhoMaximoDaPrevisao + 1) }), StringComparison.Ordinal);
        Assert.StartsWith("itens[1]:", Validar(Valido with { Itens = [new("bug", "x")] }), StringComparison.Ordinal);
        Assert.StartsWith("itens[1]:", Validar(Valido with { Itens = [null] }), StringComparison.Ordinal);
        Assert.StartsWith("itens[1]:", Validar(Valido with { Itens = [new(NovidadesV1.Novo, " ")] }), StringComparison.Ordinal);
        Assert.StartsWith("itens[1]:", Validar(Valido with { Itens = [new(NovidadesV1.Novo, new string('a', NovidadesV1.TamanhoMaximoDoItem + 1))] }), StringComparison.Ordinal);
        Assert.StartsWith("itens:", Validar(Valido with { Itens = Enumerable.Repeat<ItemDaNovidadeV1?>(new(NovidadesV1.Novo, "x"), NovidadesV1.MaximoDeItens + 1).ToArray() }), StringComparison.Ordinal);
    }

    [Fact]
    public void As_publicadas_separam_a_9_da_9_1_e_guardam_a_primeira_data()
    {
        static RegrasDeVersao.Candidata R(string tag, int dia, bool previa = false, bool rascunho = false)
            => new(tag, previa, rascunho, new DateTimeOffset(2027, 1, dia, 0, 0, 0, TimeSpan.Zero));

        var publicadas = RegrasDeVersao.Publicadas([R("v9", 1), R("v9.1.2", 8), R("v9.1", 4), R("v9.10", 9), R("v9.9", 9), R("v11", 9, previa: true),
            R("v12", 9, rascunho: true), R("catalogo-v28", 9), R("nightly", 9)]);

        Assert.Equal(["9.10", "9.9", "9.1", "9"], publicadas.Select(p => p.Numero.ToString()));
        Assert.Equal(4, publicadas.Single(p => p.Numero == N("9.1")).PublicadaEm!.Value.Day);
        // A leitura das versões do app não mudou: a v9 e a v9.1 seguem sendo a mesma versão inteira.
        Assert.Equal((9, 9), (RegrasDeVersao.Versao("v9"), RegrasDeVersao.Versao("v9.1.2")));
        Assert.Null(RegrasDeVersao.Versao("v9.1.2.3.4"));
    }

    [Fact]
    public void Ver_publicada_grava_a_data_uma_vez_e_o_que_some_da_lista_nao_volta_atras()
    {
        var nove = new Novidade { Versao = "9" };
        Assert.False(RegrasDasNovidades.Aprender(nove, [Saiu("8")], Agora));
        Assert.True(RegrasDasNovidades.Aprender(nove, [Saiu("9"), Saiu("8")], Agora));
        Assert.Equal((5, false), (nove.SaiuEmUtc!.Value.Day, nove.Superada));

        Assert.False(RegrasDasNovidades.Aprender(nove, [Saiu("9", dia: 20)], Agora));
        Assert.False(RegrasDasNovidades.Aprender(nove, [], Agora));
        Assert.Equal(5, nove.SaiuEmUtc!.Value.Day);

        // A mais nova supera a anterior mesmo sem novidade escrita, e retirá-la depois não devolve o posto.
        Assert.True(RegrasDasNovidades.Aprender(nove, [Saiu("9.1"), Saiu("9")], Agora));
        Assert.True(nove.Superada);
        Assert.False(RegrasDasNovidades.Aprender(nove, [Saiu("9")], Agora));
        Assert.True(nove.Superada);

        // A que não saiu continua para sair, também com outra mais nova na rua.
        var pulada = new Novidade { Versao = "8.5" };
        Assert.False(RegrasDasNovidades.Aprender(pulada, [Saiu("9")], Agora));
        // Sem a data do GitHub, vale a hora em que foi vista.
        var semData = new Novidade { Versao = "9" };
        Assert.True(RegrasDasNovidades.Aprender(semData, [new VersaoPublicada(N("9"), null)], Agora));
        Assert.Equal(Agora, semData.SaiuEmUtc);
    }

    [Fact]
    public void So_a_mais_nova_que_saiu_fica_em_producao()
    {
        Novidade Uma(string versao, bool saiu = true, bool superada = false) => new() { Versao = versao, SaiuEmUtc = saiu ? Agora : null, Superada = superada };

        Assert.Equal([("9.10", NovidadesV1.VaiSair), ("9.9", NovidadesV1.EmProducao), ("9.1", NovidadesV1.JaSaiu), ("9", NovidadesV1.JaSaiu)],
            RegrasDasNovidades.ComSituacao([Uma("9"), Uma("9.10", saiu: false), Uma("9.1"), Uma("9.9")]).Select(n => (n.Novidade.Versao, n.Situacao)));
        // Superada por uma versão sem novidade: nenhuma das escritas está em produção.
        Assert.All(RegrasDasNovidades.ComSituacao([Uma("8", superada: true), Uma("7", superada: true)]), n => Assert.Equal(NovidadesV1.JaSaiu, n.Situacao));
        Assert.Empty(RegrasDasNovidades.ComSituacao([]));
    }
}
