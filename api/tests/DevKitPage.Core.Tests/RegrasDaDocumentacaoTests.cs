using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras da documentação por tópico (projeto new-direction, item 6): o índice v1, o id da rota e o grupo.</summary>
public sealed class RegrasDaDocumentacaoTests
{
    private static string Indice(string topico, int versao = 1) => $$"""{ "versao": {{versao}}, "topicos": [ {{topico}} ] }""";

    private const string Recurso = """{ "id": "horas", "titulo": "Horas", "descricao": "Lançamento das horas.", "categoria": "recurso", "caminho": "recursos/horas.md" }""";

    [Fact]
    public void Le_o_indice_valido_com_recurso_e_fluxo()
    {
        var indice = RegrasDaDocumentacao.LerIndice(Indice(Recurso + ","
            + """{ "id": "fluxo-dev", "titulo": "Tarefa conduzida", "descricao": "Você conduz a task.", "categoria": "fluxo", "caminho": "fluxos/dev.md", "identidade": "basico:dev" }"""));

        Assert.Equal(["horas", "fluxo-dev"], indice.Topicos.Select(t => t.Id));
        Assert.Equal("basico:dev", indice.Topicos[1].Identidade);
    }

    [Theory]
    [InlineData("""{ "id": "Horas", "titulo": "Horas", "descricao": "Lançamento.", "categoria": "recurso", "caminho": "recursos/horas.md" }""")]
    [InlineData("""{ "id": "horas", "titulo": "", "descricao": "Lançamento.", "categoria": "recurso", "caminho": "recursos/horas.md" }""")]
    [InlineData("""{ "id": "horas", "titulo": "Horas", "descricao": "Lançamento.", "categoria": "guia", "caminho": "recursos/horas.md" }""")]
    [InlineData("""{ "id": "horas", "titulo": "Horas", "descricao": "Lançamento.", "categoria": "recurso", "caminho": "../segredo.md" }""")]
    [InlineData("""{ "id": "horas", "titulo": "Horas", "descricao": "Lançamento.", "categoria": "recurso", "caminho": "fluxos/horas.md" }""")]
    [InlineData("""{ "id": "horas", "titulo": "Horas", "descricao": "Lançamento.", "categoria": "recurso", "caminho": "recursos/horas.md", "identidade": "basico:horas" }""")]
    [InlineData("""{ "id": "fluxo-dev", "titulo": "Tarefa conduzida", "descricao": "Você conduz.", "categoria": "fluxo", "caminho": "fluxos/dev.md" }""")]
    public void Recusa_o_topico_fora_do_esquema(string topico)
        => Assert.Throws<InvalidDataException>(() => RegrasDaDocumentacao.LerIndice(Indice(topico)));

    [Fact]
    public void Recusa_outra_versao_id_repetido_e_indice_vazio()
    {
        Assert.Throws<InvalidDataException>(() => RegrasDaDocumentacao.LerIndice(Indice(Recurso, versao: 2)));
        Assert.Throws<InvalidDataException>(() => RegrasDaDocumentacao.LerIndice(Indice(Recurso + "," + Recurso)));
        Assert.Throws<InvalidDataException>(() => RegrasDaDocumentacao.LerIndice("""{ "versao": 1, "topicos": [] }"""));
    }

    [Theory]
    [InlineData("fluxo-dev", true)]
    [InlineData("horas", true)]
    [InlineData("", false)]
    [InlineData("Fluxo-Dev", false)]
    [InlineData("../indice", false)]
    [InlineData("fluxos/dev.md", false)]
    [InlineData("a--b", false)]
    public void O_id_da_rota_so_no_formato_do_indice(string id, bool valido)
        => Assert.Equal(valido, RegrasDaDocumentacao.IdValido(id));

    [Fact]
    public void O_id_maior_que_64_e_recusado()
        => Assert.False(RegrasDaDocumentacao.IdValido(new string('a', 65)));

    [Theory]
    [InlineData("recurso", "Lançamento das horas.", DocumentacaoV1.GrupoRecursos)]
    [InlineData("fluxo", "Você conduz a task.", DocumentacaoV1.GrupoFluxos)]
    [InlineData("fluxo", "Só em projeto: implementa e integra.", DocumentacaoV1.GrupoFluxosDeProjeto)]
    public void O_grupo_de_apresentacao(string categoria, string descricao, string grupo)
        => Assert.Equal(grupo, RegrasDaDocumentacao.Grupo(categoria, descricao));
}
