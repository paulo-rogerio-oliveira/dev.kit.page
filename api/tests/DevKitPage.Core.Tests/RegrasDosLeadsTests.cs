using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras do lead (assinaturas-e-leads, item 5): as etapas, a origem, o que nunca entra nele e o CSV.</summary>
public sealed class RegrasDosLeadsTests
{
    private const string Cpf = "529.982.247-25";
    private const string Cnpj = "11.222.333/0001-81";
    private const string Site = "https://devkit.page";
    private static readonly DateTime Dia = new(2026, 12, 20, 9, 12, 0, DateTimeKind.Utc);

    private static Lead Com(params string[] etapas)
    {
        var lead = new Lead { Email = "ana@x.com" };
        for (var i = 0; i < etapas.Length; i++)
            RegrasDosLeads.Aplicar(lead, new AtoDoLead(lead.Email, etapas[i]), Dia.AddHours(i));
        return lead;
    }

    private static Lead Vindo(OrigemDaVisitaV1? origem)
    {
        var lead = new Lead();
        RegrasDosLeads.Aplicar(lead, new AtoDoLead("ana@x.com", EtapasDoLeadV1.PediuTeste, Origem: origem), Dia, Site);
        return lead;
    }

    private static string[] Feitas(Lead lead) => RegrasDosLeads.Detalhe(lead).Etapas.Where(e => e.Em is not null).Select(e => e.Etapa).ToArray();

    [Fact]
    public void Cada_etapa_preenche_so_a_data_dela_e_vale_a_primeira_vez()
    {
        foreach (var etapa in EtapasDoLeadV1.Todas)
        {
            var lead = Com(etapa);
            Assert.Equal([etapa], Feitas(lead)); // nada é deduzido: quem comprou sem baixar não "baixou"
            Assert.Equal((etapa, Dia), (RegrasDosLeads.Resumo(lead).Etapa, RegrasDosLeads.Resumo(lead).EtapaEm.UtcDateTime));
        }

        var repetida = Com(EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.AbriuLink, EtapasDoLeadV1.AbriuLink, EtapasDoLeadV1.PediuTeste);
        Assert.Equal((Dia, Dia.AddHours(1)), (repetida.PediuTesteEmUtc!.Value, repetida.AbriuLinkEmUtc!.Value));
        Assert.Equal((Dia, Dia.AddHours(3)), (repetida.PrimeiroContatoEmUtc, repetida.UltimaAtividadeEmUtc));
        Assert.False(RegrasDosLeads.Aplicar(new Lead(), new AtoDoLead("ana@x.com", "inventada"), Dia));
    }

    [Fact]
    public void A_falha_do_email_some_quando_um_sai_e_nao_volta()
    {
        var falhou = Com(EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailFalhou, EtapasDoLeadV1.EmailFalhou);
        Assert.Equal((EtapasDoLeadV1.EmailFalhou, Dia.AddHours(2)), (RegrasDosLeads.Resumo(falhou).Etapa, falhou.EmailFalhouEmUtc!.Value));

        var saiu = Com(EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailFalhou, EtapasDoLeadV1.EmailEnviado, EtapasDoLeadV1.EmailFalhou);
        Assert.Equal([EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.EmailEnviado], Feitas(saiu));
    }

    [Fact]
    public void A_compra_depois_do_cancelamento_recomeca_e_a_repetida_nao_muda_a_data()
    {
        var lead = Com(EtapasDoLeadV1.Comprou, EtapasDoLeadV1.Comprou);
        Assert.Equal(Dia, lead.ComprouEmUtc);

        RegrasDosLeads.Aplicar(lead, new AtoDoLead("ana@x.com", EtapasDoLeadV1.Cancelou), Dia.AddDays(5));
        Assert.Equal(EtapasDoLeadV1.Cancelou, RegrasDosLeads.Resumo(lead).Etapa);
        RegrasDosLeads.Aplicar(lead, new AtoDoLead("ana@x.com", EtapasDoLeadV1.Comprou), Dia.AddDays(9));
        Assert.Equal((Dia.AddDays(9), null), (lead.ComprouEmUtc!.Value, lead.CancelouEmUtc));
    }

    [Fact]
    public void So_os_pedidos_da_pessoa_criam_o_lead_e_a_compra_nao_muda_a_situacao()
    {
        Assert.Equal([EtapasDoLeadV1.PediuDemonstracao, EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.IniciouCompra], EtapasDoLeadV1.Todas.Where(RegrasDosLeads.Cria));
        Assert.Equal(SituacoesDoLeadV1.Novo, Com(EtapasDoLeadV1.Comprou).Situacao);
    }

    [Fact]
    public void O_filtro_da_etapa_casa_com_a_etapa_mostrada()
    {
        Lead[] leads = [.. EtapasDoLeadV1.Todas.Select(e => Com(e)), Com(EtapasDoLeadV1.PediuTeste, EtapasDoLeadV1.Baixou), Com(EtapasDoLeadV1.IniciouCompra, EtapasDoLeadV1.PediuTeste)];
        foreach (var etapa in EtapasDoLeadV1.Todas)
        {
            Assert.Equal(leads.Where(l => RegrasDosLeads.Resumo(l).Etapa == etapa), leads.Where(RegrasDosLeads.NaEtapa(etapa).Compile()));
            Assert.Equal(leads.Where(l => Feitas(l).Contains(etapa)), leads.Where(RegrasDosLeads.Chegou(etapa).Compile()));
        }
    }

    [Theory]
    [InlineData(" Google ", "cpc", "lancamento", null, "google", "")]
    [InlineData(null, null, null, "https://www.linkedin.com/feed/?token=abc&cpf=52998224725", "linkedin.com", "linkedin.com")]
    [InlineData("google", null, null, "https://www.google.com/", "google", "google.com")]
    [InlineData(null, null, null, null, OrigensDoLeadV1.Direto, "")]
    [InlineData(null, null, null, "https://devkit.page/comprar", OrigensDoLeadV1.Direto, "")] // a navegação no próprio site
    [InlineData(null, null, null, "javascript:alert(1)", OrigensDoLeadV1.Direto, "")]
    [InlineData("ana@x.com", null, null, null, OrigensDoLeadV1.Direto, "")]
    public void A_origem_e_a_campanha_o_dominio_ou_direto(string? fonte, string? midia, string? campanha, string? site, string origem, string dominio)
    {
        var lead = Vindo(new OrigemDaVisitaV1(fonte, midia, campanha, site));
        Assert.Equal((origem, midia ?? "", campanha ?? "", dominio), (lead.Origem, lead.Midia, lead.Campanha, lead.Site));
    }

    [Fact]
    public void Vale_a_primeira_origem_informada_e_a_ausente_nao_e_direto()
    {
        var lead = Vindo(null);
        Assert.Null(RegrasDosLeads.Resumo(lead).Origem);
        foreach (var fonte in new[] { "google", "linkedin" })
            RegrasDosLeads.Aplicar(lead, new AtoDoLead("ana@x.com", EtapasDoLeadV1.IniciouCompra, "Ana", Origem: new(fonte)), Dia);
        Assert.Equal("google", lead.Origem);
        Assert.Equal(RegrasDosLeads.TamanhoMaximoDaOrigem, Vindo(new(string.Concat(Enumerable.Repeat("abc ", 5000)))).Origem.Length + 1); // o corte cai num espaço
    }

    [Fact]
    public void Documento_e_token_escritos_num_campo_livre_nao_entram()
    {
        var token = ChaveDeMaquina.Gerar().Chave;
        foreach (var segredo in new[] { Cpf, "52998224725", "529 982 247 25", Cnpj, "11222333000181", token, ChaveDeMaquina.Hash(token) })
        {
            var lead = new Lead();
            RegrasDosLeads.Aplicar(lead, new AtoDoLead("ana@x.com", EtapasDoLeadV1.PediuDemonstracao, $"Ana {segredo} ME", $"({segredo})", new(segredo, segredo, segredo)), Dia, Site);
            Assert.Equal(("Ana [removido] ME", "([removido])", "[removido]", "[removido]", "[removido]"), (lead.Nome, lead.Empresa, lead.Origem, lead.Midia, lead.Campanha));
            // O que a carga copiou como estava também não sai pela API.
            var daCarga = RegrasDosLeads.Detalhe(new Lead { Email = "a@x.com", Nome = $"Ana {segredo}", Empresa = segredo, PediuTesteEmUtc = Dia });
            Assert.Equal(("Ana [removido]", "[removido]"), (daCarga.Nome, daCarga.Empresa));
            Assert.Contains("CPF, CNPJ nem token", RegrasDosLeads.Validar(new LeadEditadoV1(Anotacao: $"Pagar com {segredo}")));
        }

        // O que se parece com eles e não é: o telefone, o número da campanha e a campanha longa e legível.
        foreach (var comum in new[] { "(11) 98765-4321", "11987654321", "campanha 20261220", "lancamento-da-versao-nova-do-dev-kit-2026" })
            Assert.Equal(comum, RegrasDosLeads.SemSegredos(comum));
    }

    [Fact]
    public void A_edicao_e_o_filtro_invalidos_dizem_o_motivo()
    {
        Assert.NotEmpty(RegrasDosLeads.Validar((LeadEditadoV1?)null));
        Assert.NotEmpty(RegrasDosLeads.Validar(new LeadEditadoV1()));
        Assert.NotEmpty(RegrasDosLeads.Validar(new LeadEditadoV1("fechado")));
        Assert.NotEmpty(RegrasDosLeads.Validar(new LeadEditadoV1(Anotacao: new string('a', 2001))));
        Assert.Empty(RegrasDosLeads.Validar(new LeadEditadoV1(SituacoesDoLeadV1.Ganho)));
        Assert.Empty(RegrasDosLeads.Validar(new LeadEditadoV1(Anotacao: "")));
        Assert.NotEmpty(RegrasDosLeads.Validar(new FiltroDeLeads(Etapa: "nenhuma")));
        Assert.NotEmpty(RegrasDosLeads.Validar(new FiltroDeLeads(Situacao: "nenhuma")));
        Assert.NotEmpty(RegrasDosLeads.Validar(new FiltroDeLeads(De: new(2026, 12, 2), Ate: new(2026, 12, 1))));
        Assert.Empty(RegrasDosLeads.Validar(new FiltroDeLeads()));
    }

    /// <summary>O mesmo hash que o SQL Server calcula na carga: <c>CONVERT(nvarchar(64), HASHBYTES('SHA2_256', N'ana@x.com'), 2)</c>.</summary>
    [Fact]
    public void O_hash_do_excluido_e_o_do_hashbytes_do_sql_server()
        => Assert.Equal("426237AAD4DA979D02BA636A2C99AE71B6A6742E6E915DF7260326C6634F5E8A", RegrasDosLeads.HashDoEmail(" Ana@X.com "));

    [Fact]
    public void O_csv_neutraliza_formulas_e_escapa_o_separador()
    {
        var lead = Com(EtapasDoLeadV1.PediuTeste);
        (lead.Nome, lead.Empresa, lead.Origem, lead.Midia, lead.Campanha, lead.Anotacao) =
            ("=HYPERLINK(\"http://mau\";\"clique\")", "+55", "@soma", "-1", "=1+1", "linha 1\n=2+2; fim");
        lead.Email = "=cmd@x.com";

        var linhas = ExportacaoDeLeads.Gerar([RegrasDosLeads.Detalhe(lead)]);

        var cabecalho = linhas[..linhas.IndexOf('\r')].Split(';');
        Assert.Equal(24, cabecalho.Length);
        Assert.Equal(EtapasDoLeadV1.Todas.Select(e => e.Replace('-', '_') + "_em_utc"), cabecalho[10..20]);
        Assert.Contains("\r\n'=cmd@x.com;\"'=HYPERLINK(\"\"http://mau\"\";\"\"clique\"\")\";'+55;Pediu o teste;2026-12-20 09:12;novo;'@soma;'-1;'=1+1;", linhas);
        Assert.EndsWith(";nao;\"linha 1\n=2+2; fim\"\r\n", linhas);
        Assert.DoesNotContain(cabecalho, c => c.Contains("cpf") || c.Contains("documento") || c.Contains("telefone"));
    }
}
