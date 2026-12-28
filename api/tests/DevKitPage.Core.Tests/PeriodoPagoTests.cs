using DevKitPage.Contracts.V1;

namespace DevKitPage.Core.Tests;

/// <summary>As regras puras do período pago (assinaturas-e-leads, item 2): a soma, o plano que vale agora e a validade da licença.</summary>
public sealed class PeriodoPagoTests
{
    private static readonly DateTime Agora = new(2026, 12, 23, 15, 0, 0, DateTimeKind.Utc);
    private static readonly Empresa Individual = new() { Id = 1, Individual = true, Assentos = 1 };

    private static DateTime Fim(int ano, int mes, int dia) => new(ano, mes, dia, 23, 59, 59, DateTimeKind.Utc);

    private static DateTimeOffset Em(DateTime utc) => new(DateTime.SpecifyKind(utc, DateTimeKind.Utc));

    private static Usuario Comprador(string plano = PlanosV1.Basico, DateTime? pro = null, DateTime? pago = null, string por = "")
        => new() { Papel = Papeis.Dev, Plano = plano, ProPagoAteUtc = pro, PagoAteUtc = pago, PlanoAlteradoPor = por, CriadoEmUtc = Agora };

    [Fact]
    public void O_periodo_vai_ate_o_fim_do_dia_um_mes_ou_um_ano_depois_e_a_recompra_soma_ao_que_resta()
    {
        var mensal = new PeriodoPago(null, null).Somar(PlanosV1.Pro, PlanosV1.Mensal, Agora);
        Assert.Equal(new PeriodoPago(Fim(2027, 1, 23), Fim(2027, 1, 23)), mensal);
        Assert.Equal(new PeriodoPago(null, Fim(2027, 12, 23)), new PeriodoPago(null, null).Somar(PlanosV1.Basico, PlanosV1.Anual, Agora));

        Assert.Equal(Fim(2027, 2, 23), mensal.Somar(PlanosV1.Pro, PlanosV1.Mensal, Agora.AddDays(5)).ProAteUtc); // no prazo: soma
        Assert.Equal(Fim(2027, 4, 1), mensal.Somar(PlanosV1.Pro, PlanosV1.Mensal, new DateTime(2027, 3, 1, 9, 0, 0)).ProAteUtc); // vencido: de agora
    }

    [Fact]
    public void O_pro_vem_primeiro_e_o_basico_pago_depois_dele_em_qualquer_ordem_de_compra()
    {
        var vazio = new PeriodoPago(null, null);
        // Básico comprado com o Pro no prazo: começa quando o Pro termina.
        Assert.Equal(new PeriodoPago(Fim(2027, 1, 23), Fim(2027, 2, 23)), vazio.Somar(PlanosV1.Pro, PlanosV1.Mensal, Agora).Somar(PlanosV1.Basico, PlanosV1.Mensal, Agora));
        // Pro comprado com 31 dias de Básico pela frente: o Pro vale já, e os 31 dias vêm depois.
        Assert.Equal(new PeriodoPago(Fim(2027, 1, 23), Fim(2027, 2, 23)), vazio.Somar(PlanosV1.Basico, PlanosV1.Mensal, Agora).Somar(PlanosV1.Pro, PlanosV1.Mensal, Agora));
    }

    [Theory]
    [InlineData(0, "pro")]
    [InlineData(3, "pro")] // o último dia da tolerância
    [InlineData(4, "basico")]
    public void O_pro_comprado_vale_ate_o_fim_mais_a_tolerancia(int diasDepoisDoFim, string esperado)
    {
        var fim = Fim(2027, 1, 23);
        Assert.Equal(esperado, RegrasDoPeriodoPago.Vigente(PlanosV1.Pro, fim, fim, Em(fim.AddDays(diasDepoisDoFim).AddHours(-1)), 3));
        // Tolerância zero corta no fim do período.
        Assert.Equal(diasDepoisDoFim == 0 ? "pro" : "basico", RegrasDoPeriodoPago.Vigente(PlanosV1.Pro, fim, fim, Em(fim.AddDays(diasDepoisDoFim).AddHours(-1)), 0));
    }

    [Fact]
    public void Com_o_basico_pago_depois_o_pro_termina_no_dia_e_o_pro_sem_fim_nao_vence()
    {
        var (pro, pago) = (Fim(2027, 1, 23), Fim(2027, 2, 23));
        Assert.Equal(PlanosV1.Pro, RegrasDoPeriodoPago.Vigente(PlanosV1.Pro, pro, pago, Em(pro.AddSeconds(-1)), 3));
        Assert.Equal(PlanosV1.Basico, RegrasDoPeriodoPago.Vigente(PlanosV1.Pro, pro, pago, Em(pro), 3));
        Assert.Equal(PlanosV1.Pro, RegrasDoPeriodoPago.Vigente(PlanosV1.Pro, null, pago, Em(pago.AddYears(5)), 3));
        Assert.Equal(PlanosV1.Basico, RegrasDoPeriodoPago.Vigente(PlanosV1.Basico, null, pago, Em(Agora), 3));
    }

    [Fact]
    public void Basico_comprado_com_o_pro_no_prazo_vencido_e_do_admin()
    {
        var noPrazo = Comprador(PlanosV1.Pro, Fim(2027, 1, 10), Fim(2027, 1, 10));
        RegrasDoPeriodoPago.Aplicar(noPrazo, Individual, PlanosV1.Basico, PlanosV1.Mensal, Agora, []);
        Assert.Equal((PlanosV1.Pro, (DateTime?)Fim(2027, 1, 10), (DateTime?)Fim(2027, 2, 10)), (noPrazo.Plano, noPrazo.ProPagoAteUtc, noPrazo.PagoAteUtc));

        // Vencido ontem, ainda na tolerância: o Básico vale na hora.
        var vencido = Comprador(PlanosV1.Pro, Fim(2026, 12, 22), Fim(2026, 12, 22));
        RegrasDoPeriodoPago.Aplicar(vencido, Individual, PlanosV1.Basico, PlanosV1.Mensal, Agora, []);
        Assert.Equal((PlanosV1.Basico, (DateTime?)null, (DateTime?)Fim(2027, 1, 23), "pagamento"), (vencido.Plano, vencido.ProPagoAteUtc, vencido.PagoAteUtc, vencido.PlanoAlteradoPor));

        foreach (var plano in PlanosV1.Todos)
        {
            var doAdmin = Comprador(PlanosV1.Pro, por: "admin");
            RegrasDoPeriodoPago.Aplicar(doAdmin, Individual, plano, PlanosV1.Mensal, Agora, []);
            Assert.Equal((PlanosV1.Pro, (DateTime?)null, (DateTime?)Fim(2027, 1, 23), "admin"), (doAdmin.Plano, doAdmin.ProPagoAteUtc, doAdmin.PagoAteUtc, doAdmin.PlanoAlteradoPor));

            // O Pro comprado até 10/01 que o admin deixou sem prazo (item 12): continua sem prazo, e o que já estava pago soma.
            var convertido = Comprador(PlanosV1.Pro, pago: Fim(2027, 1, 10), por: "admin");
            RegrasDoPeriodoPago.Aplicar(convertido, Individual, plano, PlanosV1.Mensal, Agora, []);
            Assert.Equal((PlanosV1.Pro, (DateTime?)null, (DateTime?)Fim(2027, 2, 10), "admin"), (convertido.Plano, convertido.ProPagoAteUtc, convertido.PagoAteUtc, convertido.PlanoAlteradoPor));
        }
    }

    [Fact]
    public void Quem_comprou_antes_do_periodo_gravado_nao_perde_o_que_resta_na_recompra()
    {
        CompraDePagamento Antiga(string plano, string periodicidade) => new() { Plano = plano, Periodicidade = periodicidade, PagaEmUtc = Agora.AddDays(-10) };

        var pro = Comprador(PlanosV1.Pro);
        RegrasDoPeriodoPago.Aplicar(pro, Individual, PlanosV1.Pro, PlanosV1.Mensal, Agora, [Antiga(PlanosV1.Pro, PlanosV1.Anual)]);
        Assert.Equal(Fim(2028, 1, 13), pro.ProPagoAteUtc); // 13/12/2027 do ano já pago, mais um mês

        // A conta de teste que pagou o Pro e nunca foi ativada: a próxima compra também entrega o que resta dele.
        var teste = Comprador();
        RegrasDoPeriodoPago.Aplicar(teste, null, PlanosV1.Basico, PlanosV1.Mensal, Agora, [Antiga(PlanosV1.Pro, PlanosV1.Mensal)]);
        Assert.Equal((PlanosV1.Pro, (DateTime?)Fim(2027, 1, 13), (DateTime?)Fim(2027, 2, 13)), (teste.Plano, teste.ProPagoAteUtc, teste.PagoAteUtc));

        // Sem registro da compra, o Pro que ela tem não é cortado por uma suposição: segue na lista do admin.
        var semRegistro = Comprador(PlanosV1.Pro);
        RegrasDoPeriodoPago.Aplicar(semRegistro, Individual, PlanosV1.Basico, PlanosV1.Mensal, Agora, []);
        Assert.Equal((PlanosV1.Pro, (DateTime?)null), (semRegistro.Plano, semRegistro.ProPagoAteUtc));
        Assert.True(RegrasDoPeriodoPago.EsperaDecisao(semRegistro, Individual, comprouAntes: false));

        // Quem o admin passou ao Básico continua nele.
        var rebaixado = Comprador(por: "admin");
        RegrasDoPeriodoPago.Aplicar(rebaixado, Individual, PlanosV1.Basico, PlanosV1.Mensal, Agora, [Antiga(PlanosV1.Pro, PlanosV1.Mensal)]);
        Assert.Equal((PlanosV1.Basico, (DateTime?)null), (rebaixado.Plano, rebaixado.ProPagoAteUtc));
    }

    /// <summary>O Pro que dá a fila do controle remoto (item 10): o comprado, e só enquanto vale.</summary>
    [Fact]
    public void O_pro_comprado_em_vigor_exclui_o_do_admin_o_vencido_e_a_conta_sem_acesso()
    {
        var (fim, empresarial) = (Fim(2027, 1, 23), new Empresa { Id = 2, Assentos = 10 });
        CompraDePagamento Paga(string plano) => new() { Plano = plano, Periodicidade = PlanosV1.Mensal, PagaEmUtc = Agora };
        bool EmVigor(Usuario usuario, Empresa? empresa, DateTime em, params CompraDePagamento[] compras)
            => RegrasDoPeriodoPago.ProCompradoEmVigor(usuario, empresa, compras, Em(em), 3);

        Assert.True(EmVigor(Comprador(PlanosV1.Pro, fim, fim), Individual, Agora));
        Assert.True(EmVigor(Comprador(PlanosV1.Pro, fim, fim), Individual, fim.AddDays(2))); // na tolerância, como as rotas do Pro
        Assert.False(EmVigor(Comprador(PlanosV1.Pro, fim, fim), Individual, fim.AddDays(4)));
        Assert.False(EmVigor(Comprador(PlanosV1.Basico, null, fim), Individual, Agora));
        Assert.True(EmVigor(Comprador(PlanosV1.Pro), Individual, Agora)); // comprado antes de o período ser gravado

        // O Pro do admin: sem compra, não; com o Pro comprado por cima, enquanto a compra vale.
        foreach (var (doAdmin, empresa) in new (Usuario, Empresa?)[] { (Comprador(PlanosV1.Pro, por: "admin"), Individual), (Comprador(PlanosV1.Pro), null) })
        {
            Assert.False(EmVigor(doAdmin, empresa, Agora));
            Assert.False(EmVigor(doAdmin, empresa, Agora, Paga(PlanosV1.Basico)));
            Assert.True(EmVigor(doAdmin, empresa, Agora, Paga(PlanosV1.Pro)));
            Assert.False(EmVigor(doAdmin, empresa, fim.AddDays(4), Paga(PlanosV1.Pro)));

            // Na tolerância só quem ainda vai renovar: a assinatura cancelada (item 3) para no fim do período pago.
            Assert.True(EmVigor(doAdmin, empresa, fim.AddDays(2), Paga(PlanosV1.Pro)));
            doAdmin.RenovacaoEncerrada = true;
            Assert.True(EmVigor(doAdmin, empresa, Agora, Paga(PlanosV1.Pro)));
            Assert.False(EmVigor(doAdmin, empresa, fim.AddDays(2), Paga(PlanosV1.Pro)));
        }
        Assert.False(EmVigor(Comprador(PlanosV1.Pro, por: "admin"), empresarial, Agora, Paga(PlanosV1.Pro)));

        foreach (var mudar in new Action<Usuario>[] { u => u.EhAdmin = true, u => u.BloqueadoPeloAdmin = true, u => u.LicencaRevogadaEmUtc = Agora })
        {
            var semAcesso = Comprador(PlanosV1.Pro, fim, fim);
            mudar(semAcesso);
            Assert.False(EmVigor(semAcesso, Individual, Agora));
        }
    }

    [Fact]
    public void A_licenca_respeita_o_periodo_pago_com_a_tolerancia_e_a_validade_do_admin_vem_antes()
    {
        var pago = Fim(2027, 1, 23);
        var usuario = Comprador(PlanosV1.Pro, pago, pago);
        Assert.Equal(Em(pago.AddDays(3)), RegrasDeLicenca.Licenca(usuario, Individual).ValidaAte);
        Assert.Equal(Em(pago), RegrasDeLicenca.Licenca(usuario, Individual, diasDeTolerancia: 0).ValidaAte);
        Assert.Equal(RecusaDaRenovacao.Nenhuma, RegrasDeLicenca.Avaliar(usuario, Individual, null, Em(pago.AddDays(3).AddSeconds(-1)), 7));
        Assert.Equal(RecusaDaRenovacao.LicencaVencida, RegrasDeLicenca.Avaliar(usuario, Individual, null, Em(pago.AddDays(3)), 7));

        usuario.LicencaValidaAteUtc = Fim(2027, 1, 2);
        Assert.Equal((Em(Fim(2027, 1, 2)), true), (RegrasDeLicenca.Licenca(usuario, Individual).ValidaAte, RegrasDeLicenca.Licenca(usuario, Individual).DefinidaPeloAdmin));

        // No plano empresarial quem paga é a empresa: o período de uma compra antiga dele não corta a licença.
        usuario.LicencaValidaAteUtc = null;
        Assert.Null(RegrasDeLicenca.Licenca(usuario, new Empresa { Assentos = 10 }).ValidaAte);
    }

    [Fact]
    public void A_compra_so_retira_a_validade_do_admin_que_ja_passou_ou_a_extensao_do_teste()
    {
        DateTime? Depois(DateTime doAdmin, Empresa? empresa)
        {
            var usuario = Comprador();
            usuario.LicencaValidaAteUtc = doAdmin;
            RegrasDoPeriodoPago.Aplicar(usuario, empresa, PlanosV1.Pro, PlanosV1.Mensal, Agora, []);
            return usuario.LicencaValidaAteUtc;
        }

        Assert.Null(Depois(Fim(2026, 12, 20), Individual)); // já passou
        Assert.Equal(Fim(2027, 1, 5), Depois(Fim(2027, 1, 5), Individual)); // a do admin continua valendo antes
        Assert.Null(Depois(Fim(2027, 1, 5), null)); // a extensão do teste não encurta o que foi pago
        Assert.Equal(Fim(2027, 6, 1), Depois(Fim(2027, 6, 1), null)); // nem a compra encurta a extensão maior
    }

    [Fact]
    public void O_email_da_compra_leva_o_plano_e_a_validade_e_so_quem_nao_tem_senha_recebe_o_link()
    {
        var usuario = Comprador(PlanosV1.Pro, Fim(2027, 1, 23), Fim(2027, 2, 23));
        usuario.Login = "ana@solo.com";
        Assert.Contains("Plano Pro até 23/01/2027; depois, plano Básico até 23/02/2027.", RegrasDoEmail.CompraConfirmada(usuario, Agora).Texto);
        Assert.DoesNotContain("definir-senha", RegrasDoEmail.CompraConfirmada(usuario, Agora).Texto);
        usuario.PagoAteUtc = usuario.ProPagoAteUtc;
        Assert.Contains("Plano Pro, com acesso até 23/01/2027.",
            RegrasDoEmail.ComLink(TiposDeEmailV1.Compra, usuario, new OpcoesDaConta { UrlDoSite = "https://site.test" }, "t", Agora).Texto);

        Assert.False(RegrasDaConta.TemSenha(new Usuario()));
        Assert.True(RegrasDaConta.TemSenha(new Usuario { SenhaDefinidaEmUtc = Agora }));
        Assert.True(RegrasDaConta.TemSenha(new Usuario { UltimoLoginEmUtc = Agora })); // a senha definida antes da coluna
        Assert.True(RegrasDaConta.TemSenha(new Usuario { DeveTrocarSenha = true })); // a temporária do admin
    }
}
