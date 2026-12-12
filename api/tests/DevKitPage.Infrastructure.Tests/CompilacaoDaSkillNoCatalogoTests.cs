using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.Extensions.DependencyInjection;

namespace DevKitPage.Infrastructure.Tests;

/// <summary>
/// (US #878, projeto skill-compilacao, item 1) A marcação de compilação da skill na gravação do item do catálogo, na base de
/// verdade: o editor do Board anterior à marcação recompõe o JSON sem o campo, e salvar por ele NÃO apaga a marcação do item
/// — só o <c>false</c> declarado desmarca. A gravação que deixaria a marcação numa skill sem "somente comando" é recusada, e
/// o item fica como estava.
/// </summary>
public sealed class CompilacaoDaSkillNoCatalogoTests : IAsyncLifetime
{
    private const string Slug = "ferramentas-uau";
    private readonly BaseDeTeste _base = new();

    public Task InitializeAsync() => _base.InicializarAsync();

    public async Task DisposeAsync() => await _base.DisposeAsync();

    private Task<T> Gestao<T>(Func<IGestaoDeCatalogos, Task<T>> acao) => _base.ComAsync(sp => acao(sp.GetRequiredService<IGestaoDeCatalogos>()));

    /// <summary>A skill como o editor a manda: com a marcação declarada (o editor novo) ou sem o campo (o anterior).</summary>
    private static string Skill(string conteudo, bool? compilacao, bool somenteComando = true)
    {
        var comando = somenteComando ? "true" : "false";
        var marcacao = compilacao switch
        {
            true => ", \"isCompilation\": true",
            false => ", \"isCompilation\": false",
            null => string.Empty,
        };
        return "{ \"name\": \"compilar-uau\", \"description\": \"Compila o UAU.\", \"content\": \"" + conteudo + "\", \"arguments\": [], "
               + "\"repositories\": [\"gbl-2000\"], \"isCommand\": " + comando + ", \"isBackground\": false, \"isPinned\": false" + marcacao + " }";
    }

    private async Task<ResultadoDaGestao<ItemEditavelV1>> SalvarAsync(string conteudo, long? id = null)
    {
        var (conferido, erro) = RegrasDosCatalogos.Conferir(new ItemEditadoV1(TiposDeItem.Skill, conteudo));
        Assert.True(conferido is not null, erro);
        return await Gestao(g => g.SalvarItemAsync(Slug, id, conferido, null, "admin", default));
    }

    private async Task<SkillDoCatalogo> GravadaAsync(long id)
        => FormatosDoCatalogo.LerSkill((await Gestao(g => g.ItemAsync(Slug, id, default))).Valor!.Conteudo!);

    [Fact]
    public async Task O_editor_antigo_nao_apaga_a_marcacao_e_o_false_declarado_desmarca()
    {
        await Gestao(g => g.CriarAsync(new CatalogoNovoV1(Slug, "Ferramentas UAU", null), default));
        var criado = (await SalvarAsync(Skill("uau.exe -todos", compilacao: true))).Valor!;
        Assert.True((await GravadaAsync(criado.Id)).MarcadaParaCompilacao);

        var peloEditorAntigo = (await SalvarAsync(Skill("uau.exe -modulos", compilacao: null), criado.Id)).Valor!;
        var preservada = await GravadaAsync(criado.Id);
        Assert.True(preservada.MarcadaParaCompilacao);
        Assert.Equal("uau.exe -modulos", preservada.Content);
        Assert.Equal(FormatosDoCatalogo.HashDaSkill(preservada), peloEditorAntigo.Hash);

        await SalvarAsync(Skill("uau.exe -modulos", compilacao: false), criado.Id);
        Assert.False((await GravadaAsync(criado.Id)).MarcadaParaCompilacao);

        // Desmarcada, o editor antigo também não a marca de volta.
        await SalvarAsync(Skill("uau.exe -modulos", compilacao: null), criado.Id);
        Assert.False((await GravadaAsync(criado.Id)).MarcadaParaCompilacao);
    }

    [Fact]
    public async Task O_editor_antigo_que_tira_o_somente_comando_da_marcada_e_recusado_sem_mudar_o_item()
    {
        await Gestao(g => g.CriarAsync(new CatalogoNovoV1(Slug, "Ferramentas UAU", null), default));
        var criado = (await SalvarAsync(Skill("uau.exe -todos", compilacao: true))).Valor!;

        var recusado = await SalvarAsync(Skill("Compile o UAU.", compilacao: null, somenteComando: false), criado.Id);

        Assert.Equal(FalhaNaGestao.Recusada, recusado.Falha);
        Assert.Contains("somente comando", recusado.Mensagem, StringComparison.Ordinal);
        var intacta = await GravadaAsync(criado.Id);
        Assert.True(intacta.MarcadaParaCompilacao);
        Assert.True(intacta.IsCommand);
        Assert.Equal("uau.exe -todos", intacta.Content);
    }
}
