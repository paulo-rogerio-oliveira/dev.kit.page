using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api.Tests;

/// <summary>
/// (US #878, projeto skill-compilacao, item 1) A marcação de compilação da skill pelos CONSUMIDORES do transporte, de ponta a
/// ponta pela API: as rotas do item (POST, PUT e GET), a publicação e o pacote baixado (o manifesto do
/// <c>GeradorDoManifesto</c> e o zip do <c>Empacotar</c>), o descarte do rascunho (a restauração da versão publicada) e a
/// importação de um catálogo (o <c>ItensDosArquivos</c>, que confere o hash de cada arquivo contra o manifesto). A skill
/// marcada atravessa tudo sem perder o campo, o hash acompanha a marcação, e o editor antigo — que manda o JSON sem o campo
/// — não apaga nada.
/// </summary>
public sealed class CompilacaoDaSkillNaApiTests : IDisposable
{
    private const string Slug = "ferramentas-uau";

    /// <summary>O hash da skill da fixture de paridade — o mesmo número fixado no git.kit (<c>CompilacaoDaSkillTests</c>).</summary>
    private const string HashDoGitKit = "45e9c127a486add79b20cfe0b4fbe265fdb38f277d63f9943ed0622cc6a7dfeb";

    private readonly ApiDeTeste _api = new();

    public void Dispose() => _api.Dispose();

    /// <summary>A skill de compilação como o editor a manda: com a marcação declarada (o editor novo) ou sem o campo (o antigo).</summary>
    private static string Skill(string comando, bool? compilacao, bool somenteComando = true)
    {
        var json = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("compilar-uau", "Compila o UAU.", comando, [], ["gbl-2000"],
            somenteComando, false, false));
        return compilacao is { } marcada
            ? json.Replace("\"isPinned\": false", $"\"isPinned\": false, \"isCompilation\": {(marcada ? "true" : "false")}", StringComparison.Ordinal)
            : json;
    }

    private static string Hash(string conteudo) => FormatosDoCatalogo.HashDaSkill(FormatosDoCatalogo.LerSkill(conteudo));

    private static ItemEditadoV1 Editado(string conteudo) => new(TiposDeItem.Skill, conteudo);

    private static async Task<ItemEditavelV1> ItemAsync(HttpClient admin, long id)
        => (await admin.GetFromJsonAsync<ItemEditavelV1>($"/api/catalogos/{Slug}/itens/{id}"))!;

    private static async Task<SkillDoCatalogo> GravadaAsync(HttpClient admin, long id)
        => FormatosDoCatalogo.LerSkill((await ItemAsync(admin, id)).Conteudo!);

    private static async Task<ItemEditavelV1> PutAsync(HttpClient admin, long id, string conteudo)
    {
        var resposta = await admin.PutAsJsonAsync($"/api/catalogos/{Slug}/itens/{id}", Editado(conteudo));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);
        return (await resposta.Content.ReadFromJsonAsync<ItemEditavelV1>())!;
    }

    /// <summary>O pacote da última release, como a máquina o baixa: o item do manifesto e o arquivo da skill no zip.</summary>
    private static async Task<(ItemDoCatalogoV1 Item, string Arquivo)> PacoteAsync(HttpClient admin, string slug = Slug, string nome = "compilar-uau")
    {
        using var zip = new ZipArchive(new MemoryStream(await admin.GetByteArrayAsync($"/api/catalogos/{slug}/download")));
        string Ler(string caminho)
        {
            using var leitor = new StreamReader(zip.GetEntry(caminho)!.Open());
            return leitor.ReadToEnd();
        }

        var item = ManifestoJson.Ler(Ler("manifesto.json")).Itens.Single(i => i.Tipo == TiposDeItem.Skill && i.Nome == nome);
        return (item, Ler(item.Arquivo));
    }

    private async Task<HttpClient> CatalogoAsync()
    {
        var admin = await _api.AdminAsync();
        (await admin.PostAsJsonAsync("/api/catalogos", new CatalogoNovoV1(Slug, "Ferramentas UAU", null))).EnsureSuccessStatusCode();
        return admin;
    }

    /// <summary>
    /// O CICLO INTEIRO pelas rotas: a skill marcada criada, lida, publicada e baixada com o campo e o hash da marcada; o
    /// editor antigo salvando por cima sem mudar nada (o item continua o publicado: nada a publicar); o descarte voltando à
    /// versão publicada MARCADA; a desmarcação declarada publicada como versão 2, com o pacote sem o campo; e o descarte
    /// voltando, agora, à versão publicada DESMARCADA.
    /// </summary>
    [Fact]
    public async Task A_skill_marcada_atravessa_rotas_publicacao_pacote_e_restauracao()
    {
        var admin = await CatalogoAsync();

        // POST e GET: a skill marcada entra marcada, com o hash da marcada.
        var criado = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("uau.exe -todos", true)));
        Assert.Equal(HttpStatusCode.Created, criado.StatusCode);
        var item = (await criado.Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        Assert.Equal(Hash(Skill("uau.exe -todos", true)), item.Hash);
        Assert.NotEqual(Hash(Skill("uau.exe -todos", false)), item.Hash);
        Assert.True((await GravadaAsync(admin, item.Id)).MarcadaParaCompilacao);

        // Publicar e baixar: o arquivo do pacote leva o campo, e o manifesto, o hash do arquivo.
        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/publicar", new PublicarCatalogoV1())).StatusCode);
        var (v1, arquivoV1) = await PacoteAsync(admin);
        Assert.Contains("\"isCompilation\": true", arquivoV1, StringComparison.Ordinal);
        Assert.Equal((1, item.Hash, Hash(arquivoV1)), (v1.Versao, v1.Hash, v1.Hash));

        // PUT pelo EDITOR ANTIGO (sem o campo), com o mesmo comando: a marcação fica, o item segue igual ao publicado.
        var peloAntigo = await PutAsync(admin, item.Id, Skill("uau.exe -todos", null));
        Assert.Equal((SituacoesDoItem.Publicado, v1.Hash), (peloAntigo.Situacao, peloAntigo.Hash));
        Assert.True((await GravadaAsync(admin, item.Id)).MarcadaParaCompilacao);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/publicar", new PublicarCatalogoV1())).StatusCode);

        // O false DECLARADO é um rascunho desmarcado; DESCARTAR volta à versão publicada, marcada.
        var rascunho = await PutAsync(admin, item.Id, Skill("uau.exe -todos", false));
        Assert.Equal(SituacoesDoItem.Alterado, rascunho.Situacao);
        Assert.False((await GravadaAsync(admin, item.Id)).MarcadaParaCompilacao);
        var restaurada = (await (await admin.PostAsync($"/api/catalogos/{Slug}/itens/{item.Id}/descartar", null)).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        Assert.Equal((SituacoesDoItem.Publicado, v1.Hash), (restaurada.Situacao, restaurada.Hash));
        Assert.True((await GravadaAsync(admin, item.Id)).MarcadaParaCompilacao);

        // Desmarcar e publicar: versão 2 do item, o hash da desmarcada e o pacote sem o campo.
        await PutAsync(admin, item.Id, Skill("uau.exe -todos", false));
        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/publicar", new PublicarCatalogoV1())).StatusCode);
        var (v2, arquivoV2) = await PacoteAsync(admin);
        Assert.DoesNotContain(FormatosDoCatalogo.CampoDaCompilacao, arquivoV2, StringComparison.Ordinal);
        Assert.Equal((2, Hash(Skill("uau.exe -todos", false))), (v2.Versao, v2.Hash));
        Assert.Equal(new[] { v1.Hash, v2.Hash }, v2.Hashes);

        // O true declarado é um rascunho marcado; DESCARTAR volta à versão publicada, agora desmarcada.
        Assert.Equal(SituacoesDoItem.Alterado, (await PutAsync(admin, item.Id, Skill("uau.exe -todos", true))).Situacao);
        var desmarcada = (await (await admin.PostAsync($"/api/catalogos/{Slug}/itens/{item.Id}/descartar", null)).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        Assert.Equal((SituacoesDoItem.Publicado, v2.Hash), (desmarcada.Situacao, desmarcada.Hash));
        Assert.False((await GravadaAsync(admin, item.Id)).MarcadaParaCompilacao);
    }

    /// <summary>
    /// A ENTRADA HTTP recusa (400, com a mensagem do app) a skill marcada que não é somente comando, o valor que não é
    /// booleano e o editor antigo que tira o somente comando da marcada — e nada é gravado: a lista continua vazia, e o item
    /// marcado continua como estava.
    /// </summary>
    [Fact]
    public async Task A_entrada_HTTP_recusa_a_combinacao_invalida_sem_gravar()
    {
        var admin = await CatalogoAsync();

        var deInstrucoes = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("Compile o UAU.", true, somenteComando: false)));
        var naoBooleano = await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens",
            Editado(Skill("uau.exe", null).Replace("\"isPinned\": false", "\"isPinned\": false, \"isCompilation\": \"talvez\"", StringComparison.Ordinal)));
        Assert.Equal(HttpStatusCode.BadRequest, deInstrucoes.StatusCode);
        Assert.Equal(FormatosDoCatalogo.SoSomenteComando("compilar-uau"), (await deInstrucoes.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, naoBooleano.StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<ItemEditavelV1[]>($"/api/catalogos/{Slug}/itens"))!);

        var item = (await (await admin.PostAsJsonAsync($"/api/catalogos/{Slug}/itens", Editado(Skill("uau.exe -todos", true)))).Content.ReadFromJsonAsync<ItemEditavelV1>())!;
        var semComando = await admin.PutAsJsonAsync($"/api/catalogos/{Slug}/itens/{item.Id}", Editado(Skill("Compile o UAU.", null, somenteComando: false)));

        Assert.Equal(HttpStatusCode.BadRequest, semComando.StatusCode);
        Assert.Contains("somente comando", (await semComando.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString(), StringComparison.Ordinal);
        var intacta = await GravadaAsync(admin, item.Id);
        Assert.Equal((true, true, "uau.exe -todos"), (intacta.MarcadaParaCompilacao, intacta.IsCommand, intacta.Content));
    }

    /// <summary>
    /// A IMPORTAÇÃO de um catálogo (pasta local) com a skill marcada: o manifesto gerado tem o hash do git.kit (a fixture de
    /// paridade, montada aqui campo a campo), o <c>ItensDosArquivos</c> aceita o arquivo, o item importado e o pacote
    /// publicado levam o campo. O arquivo marcado com o hash da DESMARCADA no manifesto é recusado (o hash acompanha a
    /// marcação), sem criar o catálogo.
    /// </summary>
    [Fact]
    public async Task A_importacao_leva_a_marcacao_com_o_hash_do_git_kit_e_recusa_o_hash_sem_ela()
    {
        var admin = await _api.AdminAsync();
        var marcada = FormatosDoCatalogo.ExportarSkill(new SkillDoCatalogo("compilar-produto", "Compila o produto pela ferramenta da empresa.",
            "\"{COMPILADOR}\" -branch \"{REPO_COMPILACAO}\" -build {BUILD}", [], ["produto"], true, false, false, true));
        var desmarcada = FormatosDoCatalogo.ExportarSkill(FormatosDoCatalogo.LerSkill(marcada) with { IsCompilation = false });
        ImportarCatalogoV1 Pedido(string slug, string noManifesto, string noArquivo)
        {
            var manifesto = GeradorDoManifesto.Gerar(GeradorDoManifesto.Vazio,
                [GeradorDoManifesto.Ler(TiposDeItem.Skill, "compilar-produto", "skills/compilar-produto.json", noManifesto)], 160).Manifesto;
            return new(new CatalogoNovoV1(slug, "Importado", null),
                [new("manifesto.json", ManifestoJson.Serializar(manifesto)), new("skills/compilar-produto.json", noArquivo)]);
        }

        var adulterado = await admin.PostAsJsonAsync("/api/catalogos/importar", Pedido("adulterado", desmarcada, marcada));
        Assert.Equal(HttpStatusCode.BadRequest, adulterado.StatusCode);
        Assert.Contains("hash", (await adulterado.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString(), StringComparison.Ordinal);
        Assert.DoesNotContain((await admin.GetFromJsonAsync<CatalogoV1[]>("/api/catalogos"))!, c => c.Slug == "adulterado");

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/catalogos/importar", Pedido("importado", marcada, marcada))).StatusCode);
        var importado = Assert.Single((await admin.GetFromJsonAsync<ItemEditavelV1[]>("/api/catalogos/importado/itens"))!);
        Assert.Equal(HashDoGitKit, importado.Hash);
        Assert.Equal(HttpStatusCode.Created, (await admin.PostAsJsonAsync("/api/catalogos/importado/publicar", new PublicarCatalogoV1())).StatusCode);
        var (item, arquivo) = await PacoteAsync(admin, "importado", "compilar-produto");
        Assert.Equal(HashDoGitKit, item.Hash);
        Assert.True(FormatosDoCatalogo.LerSkill(arquivo).MarcadaParaCompilacao);
    }
}
