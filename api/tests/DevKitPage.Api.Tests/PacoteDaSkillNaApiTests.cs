using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (projeto visual, item 1) A marcação de PACOTE da skill pelos consumidores do transporte, de ponta a ponta pela API — como a
/// de compilação (<see cref="CompilacaoDaSkillNaApiTests"/>): as rotas do item (POST, PUT e GET), a lista que diz os
/// repositórios da skill de pacote (o que o editor do Board usa para a resolução), a publicação e o pacote baixado. O editor
/// antigo — que manda o JSON sem o campo — não apaga a marcação, e as combinações inválidas são recusadas sem gravar.
/// </summary>
public sealed class PacoteDaSkillNaApiTests : IDisposable
{
    private const string Slug = "pacotes-da-empresa";

    /// <summary>O hash da fixture de paridade — o mesmo do git.kit (<c>PacoteDaSkillTests</c>).</summary>
    private const string HashDoGitKit = "a11ea5c79c74e18c05c61d2f2028c0bc285f6a3a8dee01db426cf354ebd01e7e";

    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    /// <summary>A skill de pacote como o editor a manda: com a marcação declarada (o editor novo) ou sem o campo (o antigo).</summary>
    private static string Skill(string comando, bool? pacote, bool somenteComando = true, string repositorio = "aplicacao-exemplo")
    {
        var json = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("empacotar-cliente", "Gera o pacote .NET do repositório.", comando, [],
            repositorio.Length == 0 ? [] : [repositorio], somenteComando, false, false));
        return pacote is { } marcada
            ? json.Replace("\"isPinned\": false", $"\"isPinned\": false, \"isPackage\": {(marcada ? "true" : "false")}", StringComparison.Ordinal)
            : json;
    }

    private static ItemEditadoV1 Editado(string conteudo) => new(TiposDeItem.Skill, conteudo);

    private static async Task<SkillDoCatalogo> GravadaAsync(HttpClient admin, long id)
        => FormatosDoCatalogo.LerSkill((await admin.GetFromJsonAsync<ItemEditavelV1>($"/api/catalogos/{Slug}/itens/{id}"))!.Conteudo!);

    private async Task<HttpClient> CatalogoAsync()
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1(Slug, "Pacotes da empresa", null))).EnsureSuccessStatusCode();
        return admin;
    }

    /// <summary>
    /// O CICLO pelas rotas: a skill marcada entra marcada, a lista diz os repositórios dela (e nada para a sem marcação), o editor
    /// antigo salva por cima sem apagar a marcação, a publicação leva o campo ao pacote com o hash da marcada, e o <c>false</c>
    /// declarado desmarca.
    /// </summary>
    [Fact]
    public async Task A_skill_de_pacote_atravessa_rotas_lista_e_publicacao_sem_o_editor_antigo_apagar_a_marcacao()
    {
        var admin = await CatalogoAsync();

        var criado = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("pacote.exe \"{SAIDA_DO_PACOTE}\"", true)));
        Assert.Equal(HttpStatusCode.Created, criado.StatusCode);
        var item = (await criado.Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        var global = (await (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("padrao.exe", true, repositorio: "")
            .Replace("empacotar-cliente", "empacotar-padrao", StringComparison.Ordinal)))).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        var comum = (await (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("outro.exe", null)
            .Replace("empacotar-cliente", "outra-skill", StringComparison.Ordinal)))).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        Assert.True((await GravadaAsync(admin, item.Id)).MarcadaParaPacote);

        var lista = (await admin.GetFromJsonAsync<ItemEditavelV1[]>($"/api/catalogos/{Slug}/itens"))!.ToDictionary(i => i.Id);
        Assert.Equal(new[] { "aplicacao-exemplo" }, lista[item.Id].RepositoriosDoPacote);
        Assert.Empty(lista[global.Id].RepositoriosDoPacote!);
        Assert.Null(lista[comum.Id].RepositoriosDoPacote);
        Assert.Null(lista[item.Id].Conteudo);

        // PUT pelo EDITOR ANTIGO (sem o campo): a marcação fica, e o hash é o da marcada.
        var peloAntigo = await admin.PutAsJsonAsync($"/api/catalogos/{Slug}/itens/{item.Id}", Editado(Skill("pacote.exe \"{SAIDA_DO_PACOTE}\"", null)));
        Assert.Equal(HttpStatusCode.OK, peloAntigo.StatusCode);
        Assert.True((await GravadaAsync(admin, item.Id)).MarcadaParaPacote);
        Assert.Equal(item.Hash, (await peloAntigo.Content.ReadFromJsonAsync<ItemEditavelV1>())!.Hash);

        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/publicar", new PublicarCatalogoV1())).StatusCode);
        using (var zip = new ZipArchive(new MemoryStream(await admin.GetByteArrayAsync($"/api/catalogos/{Slug}/download"))))
        {
            using var leitor = new StreamReader(zip.GetEntry("skills/empacotar-cliente.json")!.Open());
            var arquivo = await leitor.ReadToEndAsync();
            Assert.Contains("\"isPackage\": true", arquivo, StringComparison.Ordinal);
            Assert.Equal(item.Hash, FormatosDoCatalogo.HashDaSkill(FormatosDoCatalogo.LerSkill(arquivo)));
        }

        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/catalogos/{Slug}/itens/{item.Id}",
            Editado(Skill("pacote.exe \"{SAIDA_DO_PACOTE}\"", false)))).StatusCode);
        Assert.False((await GravadaAsync(admin, item.Id)).MarcadaParaPacote);
        Assert.Null((await admin.GetFromJsonAsync<ItemEditavelV1[]>($"/api/catalogos/{Slug}/itens"))!.Single(i => i.Id == item.Id).RepositoriosDoPacote);
    }

    /// <summary>
    /// A ENTRADA HTTP recusa (400, com a mensagem do app) a skill de pacote que não é somente comando e a marcada para as duas;
    /// e o editor que marca a compilação por cima da de pacote (sem conhecer a de pacote) também — nada é gravado.
    /// </summary>
    [Fact]
    public async Task A_entrada_HTTP_recusa_as_combinacoes_invalidas_sem_gravar()
    {
        var admin = await CatalogoAsync();

        var deInstrucoes = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("Empacote.", true, somenteComando: false)));
        var asDuas = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("pacote.exe", true)
            .Replace("\"isPackage\": true", "\"isCompilation\": true, \"isPackage\": true", StringComparison.Ordinal)));
        Assert.Equal(HttpStatusCode.BadRequest, deInstrucoes.StatusCode);
        Assert.Equal(FormatosDoCatalogo.SoSomenteComandoNoPacote("empacotar-cliente"),
            (await deInstrucoes.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, asDuas.StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<ItemEditavelV1[]>($"/api/catalogos/{Slug}/itens"))!);

        var item = (await (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("pacote.exe", true)))).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        var comCompilacao = await admin.PutAsJsonAsync($"/api/catalogos/{Slug}/itens/{item.Id}", Editado(Skill("pacote.exe", null)
            .Replace("\"isPinned\": false", "\"isPinned\": false, \"isCompilation\": true", StringComparison.Ordinal)));

        Assert.Equal(HttpStatusCode.BadRequest, comCompilacao.StatusCode);
        Assert.Equal(FormatosDoCatalogo.ExclusivaComACompilacao("empacotar-cliente"),
            (await comCompilacao.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        var intacta = await GravadaAsync(admin, item.Id);
        Assert.Equal((true, false), (intacta.MarcadaParaPacote, intacta.MarcadaParaCompilacao));
    }

    /// <summary>A IMPORTAÇÃO de um catálogo com a skill de pacote: o manifesto com o hash do git.kit aceita o arquivo marcado.</summary>
    [Fact]
    public async Task A_importacao_leva_a_marcacao_de_pacote_com_o_hash_do_git_kit()
    {
        var admin = await _api.AdminAsync();
        var marcada = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("empacotar-produto", "Gera o pacote do produto pela ferramenta da empresa.",
            "dotnet publish \"{REPO_PACOTE}\\src\\App\\App.csproj\" -c {CONFIGURACAO} -o \"{SAIDA_DO_PACOTE}\"", [], ["produto"], true, false, false,
            IsPackage: true));
        var manifesto = GeradorDoManifesto.Gerar(GeradorDoManifesto.Vazio,
            [GeradorDoManifesto.Ler(TiposDeItem.Skill, "empacotar-produto", "skills/empacotar-produto.json", marcada)], 160).Manifesto;

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/catalogos/importar", new ImportarCatalogoV1(new CatalogoNovoV1("importado", "Importado", null),
            [new("manifesto.json", ManifestoJson.Serializar(manifesto)), new("skills/empacotar-produto.json", marcada)]))).StatusCode);
        var importado = Assert.Single((await admin.GetFromJsonAsync<ItemEditavelV1[]>("/api/catalogos/importado/itens"))!);
        Assert.Equal(HashDoGitKit, importado.Hash);
        Assert.Equal(new[] { "produto" }, importado.RepositoriosDoPacote);
    }
}
