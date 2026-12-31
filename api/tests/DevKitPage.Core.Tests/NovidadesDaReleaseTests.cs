using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>
/// As NOVIDADES completas da release (<see cref="RegrasDeVersao.Novidades"/>): o que o setup do dev.kit mostra no modo
/// Atualizar, igual à janela Novidades do app — e não os destaques curtos da página de download. Os corpos são os REAIS das
/// releases v9 e v8 do git.kit, versionados em <c>Fixtures/releases</c>.
/// </summary>
public sealed class NovidadesDaReleaseTests
{
    private static string Corpo(string versao) => File.ReadAllText(Path.Combine(Fixtures.Pasta("releases"), $"{versao}.md"));

    private static readonly string[] TitulosDaV9 =
    [
        "Finalização única do projeto", "Projeto com configuração mínima", "Pull Requests e encerramento à vista",
        "Criar repositório no GitHub", "Desenho da matriz de impacto", "Sincronização entre máquinas",
        "Telas enxutas no desktop e no site", "Chat e Orquestrador", "Fluxos básicos renovados", "Rules de produto",
        "Design com telas legadas", "Execução e limites da máquina", "Catálogo igual ao publicado", "Mais estável e mais rápido",
    ];

    [Fact]
    public void O_corpo_real_da_v9_da_14_novidades_com_titulo_e_texto_inteiros()
    {
        var corpo = Corpo("v9");

        var novidades = RegrasDeVersao.Novidades(corpo);

        Assert.Equal(14, novidades.Count);
        Assert.Equal(TitulosDaV9, novidades.Select(n => n.Titulo));
        // Cada item volta INTEIRO: título e texto recompõem a linha do corpo (- **Título**: texto), sem "…".
        var linhas = corpo.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n', StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal(linhas, novidades.Select(n => $"- **{n.Titulo}**: {n.Texto}"));
        Assert.All(novidades, n => Assert.DoesNotContain("…", n.Texto, StringComparison.Ordinal));
        Assert.Contains(novidades, n => n.Texto.Length > RegrasDeVersao.TamanhoMaximoDoDestaque); // os destaques cortariam
        Assert.Equal(
            "a aba Pull Requests do projeto mostra a situação, os jobs e o merge de cada repositório; o cartão do projeto traz encerramento, PR e prioridade, e o projeto priorizado passa à frente na fila. Excluir projeto substitui o Cancelar e apaga só nesta máquina, avisando o trabalho não enviado.",
            novidades[2].Texto);
    }

    [Fact]
    public void Os_destaques_da_v9_continuam_com_5_itens_curtos_sem_markdown()
    {
        var destaques = RegrasDeVersao.Destaques(Corpo("v9"));

        Assert.Equal(RegrasDeVersao.MaximoDeDestaques, destaques.Count);
        Assert.StartsWith("Finalização única do projeto: os itens integram", destaques[0], StringComparison.Ordinal);
        Assert.All(destaques, d => Assert.True(d.Length <= RegrasDeVersao.TamanhoMaximoDoDestaque + 1, d));
        Assert.EndsWith("…", destaques[2], StringComparison.Ordinal); // o item das Pull Requests passa de 200
        Assert.All(destaques, d => Assert.DoesNotContain("**", d, StringComparison.Ordinal));
    }

    [Fact]
    public void Um_corpo_sem_itens_de_lista_como_o_da_v8_da_a_lista_vazia()
    {
        Assert.Empty(RegrasDeVersao.Novidades(Corpo("v8")));
        Assert.Empty(RegrasDeVersao.Destaques(Corpo("v8")));
        Assert.Empty(RegrasDeVersao.Novidades(null));
        Assert.Empty(RegrasDeVersao.Novidades(string.Empty));
    }

    [Fact]
    public void Sem_html_imagem_nem_link_cru_e_o_titulo_so_quando_o_item_comeca_em_negrito()
    {
        const string corpo = "## Novidades\r\nTexto de abertura.\r\n"
            + "- **Título:** com o separador dentro do negrito\r\n"
            + "* __Sublinhado__ — com travessão e um [link](https://exemplo/x) e `código`\r\n"
            + "+ Sem título, com <b>HTML</b> e ![imagem](a.png) no meio\r\n"
            + "- [x] **Caixa marcada**: vale também\r\n"
            + "- **Só o título**\r\n"
            + "- **Colado**:sem espaço depois dos dois-pontos\r\n"
            + "- **Hífen**-palavra fica no texto\r\n"
            + "- ![só imagem](b.png)\r\n"
            + "-sem espaço não é item";

        var novidades = RegrasDeVersao.Novidades(corpo);

        Assert.Equal(
            new[]
            {
                new NovidadeV1("Título", "com o separador dentro do negrito"),
                new NovidadeV1("Sublinhado", "com travessão e um link e código"),
                new NovidadeV1(string.Empty, "Sem título, com HTML e no meio"),
                new NovidadeV1("Caixa marcada", "vale também"),
                new NovidadeV1("Só o título", string.Empty),
                new NovidadeV1("Colado", "sem espaço depois dos dois-pontos"),
                new NovidadeV1("Hífen", "-palavra fica no texto"),
            },
            novidades);
        Assert.All(novidades, n =>
        {
            Assert.DoesNotContain("](", n.Titulo + n.Texto, StringComparison.Ordinal);
            Assert.DoesNotContain("<", n.Titulo + n.Texto, StringComparison.Ordinal);
            Assert.DoesNotContain("http", n.Titulo + n.Texto, StringComparison.Ordinal);
        });
    }

    [Fact]
    public void O_teto_de_seguranca_e_alto_50_itens_e_2000_caracteres()
    {
        var muitos = string.Join("\n", Enumerable.Range(1, 60).Select(i => $"- **Item {i}**: texto {i}"));
        var longo = $"- **Longo**: {new string('a', 3000)}";

        var cortados = RegrasDeVersao.Novidades(muitos);
        var item = Assert.Single(RegrasDeVersao.Novidades(longo));

        Assert.Equal(RegrasDeVersao.MaximoDeNovidades, cortados.Count);
        Assert.Equal("Item 50", cortados[^1].Titulo);
        Assert.Equal(RegrasDeVersao.TamanhoMaximoDaNovidade + 1, item.Texto.Length);
        Assert.EndsWith("…", item.Texto, StringComparison.Ordinal);
        Assert.Equal(RegrasDeVersao.TamanhoMaximoDaNovidade, RegrasDeVersao.Novidades($"- {new string('b', 2000)}")[0].Texto.Length);
    }
}
