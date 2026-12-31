using DevKitPage.Contracts.V1;
using DevKitPage.Core;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>
/// A base do dev.kit.page: usuários, máquinas, eventos brutos, totais diários, grupos e ocorrências de
/// exceção não classificada, fotos do ROI por work item, avaliações de entrega e pedidos de demonstração. As datas vão em
/// UTC (<see cref="DateTime"/>) — o SQLite não compara <see cref="DateTimeOffset"/> no SQL, e a
/// API converte na borda.
/// </summary>
public sealed class DevKitPageDb(DbContextOptions<DevKitPageDb> options) : DbContext(options)
{
    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<Maquina> Maquinas => Set<Maquina>();
    public DbSet<EventoDeUso> Eventos => Set<EventoDeUso>();
    public DbSet<TotalDiario> TotaisDiarios => Set<TotalDiario>();
    public DbSet<PedidoDeDemonstracao> PedidosDeDemonstracao => Set<PedidoDeDemonstracao>();
    public DbSet<GrupoDeErro> GruposDeErro => Set<GrupoDeErro>();
    public DbSet<OcorrenciaDeErro> OcorrenciasDeErro => Set<OcorrenciaDeErro>();
    public DbSet<Empresa> Empresas => Set<Empresa>();
    public DbSet<AcessoAosDados> AcessosAosDados => Set<AcessoAosDados>();
    public DbSet<RoiDeWorkItem> RoisDeWorkItem => Set<RoiDeWorkItem>();
    public DbSet<AvaliacaoDeEntrega> AvaliacoesDeEntrega => Set<AvaliacaoDeEntrega>();
    public DbSet<ItemDeCatalogo> ItensDeCatalogo => Set<ItemDeCatalogo>();
    public DbSet<VersaoDeItem> VersoesDeItem => Set<VersaoDeItem>();
    public DbSet<AssinaturaDeCatalogo> AssinaturasDeCatalogo => Set<AssinaturaDeCatalogo>();
    public DbSet<LinkDeSenha> LinksDeSenha => Set<LinkDeSenha>();
    public DbSet<LinkDeDownload> LinksDeDownload => Set<LinkDeDownload>();
    public DbSet<RegistroDeEmail> EnviosDeEmail => Set<RegistroDeEmail>();
    public DbSet<TrialDeMaquina> TrialsDeMaquina => Set<TrialDeMaquina>();
    public DbSet<LicencaEmitida> LicencasEmitidas => Set<LicencaEmitida>();
    public DbSet<EventoDePagamento> EventosDePagamento => Set<EventoDePagamento>();
    public DbSet<CompraDePagamento> ComprasDePagamento => Set<CompraDePagamento>();
    public DbSet<Assinatura> Assinaturas => Set<Assinatura>();
    public DbSet<FormaDaAssinatura> FormasDaAssinatura => Set<FormaDaAssinatura>();
    public DbSet<AvisoDaAssinatura> AvisosDaAssinatura => Set<AvisoDaAssinatura>();
    public DbSet<LinkDeRenovacao> LinksDeRenovacao => Set<LinkDeRenovacao>();
    public DbSet<TrocaDeForma> TrocasDeForma => Set<TrocaDeForma>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<LeadExcluido> LeadsExcluidos => Set<LeadExcluido>();
    public DbSet<PrecoDePlano> PrecosDosPlanos => Set<PrecoDePlano>();
    public DbSet<ItemDaVenda> ItensDaVenda => Set<ItemDaVenda>();
    public DbSet<Novidade> Novidades => Set<Novidade>();
    public DbSet<Catalogo> Catalogos => Set<Catalogo>();
    public DbSet<VinculoDeCatalogo> VinculosDeCatalogo => Set<VinculoDeCatalogo>();
    public DbSet<ItemDoCatalogoEditavel> ItensEditaveis => Set<ItemDoCatalogoEditavel>();
    public DbSet<VersaoDoCatalogo> VersoesDoCatalogo => Set<VersaoDoCatalogo>();
    public DbSet<PacoteDoCatalogo> PacotesDoCatalogo => Set<PacoteDoCatalogo>();
    public DbSet<RepositorioDaEmpresa> RepositoriosDaEmpresa => Set<RepositorioDaEmpresa>();
    public DbSet<ConvencaoDaEmpresa> ConvencoesDaEmpresa => Set<ConvencaoDaEmpresa>();
    public DbSet<CiDoRepositorio> CiDosRepositorios => Set<CiDoRepositorio>();
    public DbSet<Relato> Relatos => Set<Relato>();
    public DbSet<ProjetoDeDesign> ProjetosDeDesign => Set<ProjetoDeDesign>();
    public DbSet<TelaDeDesign> TelasDeDesign => Set<TelaDeDesign>();
    public DbSet<VersaoDeDesign> VersoesDeDesign => Set<VersaoDeDesign>();
    public DbSet<AcessoAoProjeto> AcessosAosProjetos => Set<AcessoAoProjeto>();
    public DbSet<HistoricoDeLicenca> HistoricosDeLicenca => Set<HistoricoDeLicenca>();
    public DbSet<FotoDeEstado> FotosDeEstado => Set<FotoDeEstado>();
    public DbSet<HistoricoDeItemDoCatalogo> HistoricosDeItemDoCatalogo => Set<HistoricoDeItemDoCatalogo>();
    public DbSet<AnexoDeItemDoCatalogo> AnexosDeItemDoCatalogo => Set<AnexoDeItemDoCatalogo>();
    public DbSet<ProjetoCompartilhado> ProjetosCompartilhados => Set<ProjetoCompartilhado>();
    public DbSet<ItemDeProjetoCompartilhado> ItensDeProjetoCompartilhado => Set<ItemDeProjetoCompartilhado>();
    public DbSet<MaquinaRemota> MaquinasRemotas => Set<MaquinaRemota>();
    public DbSet<PermissaoDeUsuario> PermissoesDeUsuario => Set<PermissaoDeUsuario>();
    public DbSet<RecursoProvisionado> RecursosProvisionados => Set<RecursoProvisionado>();
    public DbSet<EventoDaProvisao> EventosDaProvisao => Set<EventoDaProvisao>();
    public DbSet<ComandoRemoto> ComandosRemotos => Set<ComandoRemoto>();
    public DbSet<RespostaRemota> RespostasRemotas => Set<RespostaRemota>();
    public DbSet<FalaRemota> FalasRemotas => Set<FalaRemota>();
    public DbSet<EventoDaConversa> EventosDaConversa => Set<EventoDaConversa>();
    public DbSet<AutenticadorDoUsuario> Autenticadores => Set<AutenticadorDoUsuario>();
    public DbSet<RespostaDaDecisao> RespostasDasDecisoes => Set<RespostaDaDecisao>();
    public DbSet<PendenciaDispensada> PendenciasDispensadas => Set<PendenciaDispensada>();
    public DbSet<AssinaturaDoPush> AssinaturasDoPush => Set<AssinaturaDoPush>();
    public DbSet<EntregaDoPush> EntregasDoPush => Set<EntregaDoPush>();
    public DbSet<CatalogoRemoto> CatalogosRemotos => Set<CatalogoRemoto>();
    public DbSet<ClienteDaMaquina> ClientesDaMaquina => Set<ClienteDaMaquina>();
    public DbSet<AssercaoDoCliente> AssercoesDoCliente => Set<AssercaoDoCliente>();
    public DbSet<ArtefatoDoProjeto> ArtefatosDosProjetos => Set<ArtefatoDoProjeto>();
    public DbSet<PedidoDeArtefatos> PedidosDeArtefatos => Set<PedidoDeArtefatos>();
    public DbSet<EstadoDoProjeto> EstadosDosProjetos => Set<EstadoDoProjeto>();
    public DbSet<ExecucaoDoProjeto> ExecucoesDosProjetos => Set<ExecucaoDoProjeto>();
    public DbSet<ProdutoDoUsuario> ProdutosDosUsuarios => Set<ProdutoDoUsuario>();
    public DbSet<RuleDoProduto> RulesDosProdutos => Set<RuleDoProduto>();

    private void ConfigurarMatrix(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<RevisaoMatrixNoBanco>(e =>
        {
            e.ToTable("RevisoesMatrix");
            e.Property(r => r.Espaco).HasMaxLength(80);
            e.Property(r => r.Aplicacao).HasMaxLength(100);
            e.Property(r => r.Tipo).HasMaxLength(12);
            e.Property(r => r.DocumentoId).HasMaxLength(100);
            e.HasIndex(r => new { r.Espaco, r.Aplicacao, r.Tipo, r.DocumentoId, r.Versao }).IsUnique();
            e.HasIndex(r => r.ProjetoId);
            if (Database.IsSqlServer())
            {
                e.Property(r => r.Espaco).UseCollation("Latin1_General_100_BIN2");
                e.Property(r => r.Aplicacao).UseCollation("Latin1_General_100_BIN2");
                e.Property(r => r.Tipo).UseCollation("Latin1_General_100_BIN2");
                e.Property(r => r.DocumentoId).UseCollation("Latin1_General_100_BIN2");
            }
        });
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ConfigurarUs687(modelBuilder);
        ConfigurarRemoto(modelBuilder);
        ConfigurarCatalogoRemoto(modelBuilder);
        ConfigurarClienteDaMaquina(modelBuilder);
        ConfigurarProvisao(modelBuilder);
        ConfigurarConversa(modelBuilder);
        ConfigurarDecisoes(modelBuilder);
        ConfigurarPush(modelBuilder);
        ConfigurarMatrix(modelBuilder);

        modelBuilder.Entity<Usuario>(e =>
        {
            e.ToTable("Usuarios");
            e.Property(u => u.Login).HasMaxLength(100);
            e.Property(u => u.SenhaHash).HasMaxLength(500);
            e.Property(u => u.Papel).HasMaxLength(20);
            // A gestão de usuários (US #405). No Azure SQL as colunas vêm de api/scripts/sqlserver/Usuarios.sql.
            e.Property(u => u.Nome).HasMaxLength(ValidadorDeUsuario.TamanhoMaximoDoNome);
            // O e-mail da adesão (US #425): vazio nos usuários anteriores, então o índice não é único — a regra
            // "um e-mail, uma empresa" é do serviço (Contas). No Azure SQL a coluna vem de api/scripts/sqlserver/Us425.sql.
            e.Property(u => u.Email).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoEmail);
            e.HasIndex(u => u.Email);
            e.HasIndex(u => u.Login).IsUnique();
            e.HasOne(u => u.Empresa).WithMany().HasForeignKey(u => u.EmpresaId).OnDelete(DeleteBehavior.Restrict);
        });

        // O plano empresarial (US #381). No Azure SQL as tabelas e as colunas novas vêm do script
        // api/scripts/sqlserver/Empresas.sql.
        modelBuilder.Entity<Empresa>(e =>
        {
            e.ToTable("Empresas");
            e.Property(x => x.Nome).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoNome);
            e.Property(x => x.Plano).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoPlano);
            e.Property(x => x.CodigoDeAdesao).HasMaxLength(20);
            e.Property(x => x.AssinaturaExterna).HasMaxLength(100);
            e.HasIndex(x => x.CodigoDeAdesao).IsUnique();
            e.HasIndex(x => x.AssinaturaExterna);
        });

        // O catálogo da empresa (US #425). No Azure SQL as tabelas vêm de api/scripts/sqlserver/Us425.sql.
        modelBuilder.Entity<ItemDeCatalogo>(e =>
        {
            e.ToTable("ItensDeCatalogo");
            e.Property(i => i.Tipo).HasMaxLength(10);
            e.Property(i => i.Nome).HasMaxLength(RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoNome);
            e.Property(i => i.Descricao).HasMaxLength(RegrasDoCatalogoDaEmpresa.TamanhoMaximoDaDescricao);
            e.Property(i => i.HashAtual).HasMaxLength(64);
            e.Property(i => i.Dependencias).HasMaxLength(4000);
            e.HasIndex(i => new { i.EmpresaId, i.Tipo, i.Nome }).IsUnique();
            e.HasOne(i => i.Empresa).WithMany().HasForeignKey(i => i.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(i => i.Autor).WithMany().HasForeignKey(i => i.AutorId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<VersaoDeItem>(e =>
        {
            e.ToTable("VersoesDeItem");
            e.Property(v => v.Hash).HasMaxLength(64);
            // Até 256 KB de UTF-8 (a regra do Core): no SQL Server é nvarchar(max), como o EF gera sem tamanho.
            e.HasIndex(v => new { v.ItemId, v.Versao }).IsUnique();
            e.HasOne(v => v.Item).WithMany().HasForeignKey(v => v.ItemId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AssinaturaDeCatalogo>(e =>
        {
            e.ToTable("AssinaturasDeCatalogo");
            e.HasIndex(a => new { a.ItemId, a.UsuarioId }).IsUnique();
            e.HasIndex(a => a.UsuarioId);
            e.HasOne(a => a.Item).WithMany().HasForeignKey(a => a.ItemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Usuario>().WithMany().HasForeignKey(a => a.UsuarioId).OnDelete(DeleteBehavior.Restrict);
        });

        // O catálogo de repositórios e as convenções da empresa (US #491). No Azure SQL as tabelas vêm de
        // api/scripts/sqlserver/Us491.sql.
        modelBuilder.Entity<RepositorioDaEmpresa>(e =>
        {
            e.ToTable("RepositoriosDaEmpresa");
            e.Property(r => r.Origem).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDaOrigem);
            e.Property(r => r.Chave).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDaOrigem);
            e.Property(r => r.Descricao).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDaDescricao);
            e.HasIndex(r => new { r.EmpresaId, r.Chave }).IsUnique();
            e.HasOne(r => r.Empresa).WithMany().HasForeignKey(r => r.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(r => r.Autor).WithMany().HasForeignKey(r => r.AutorId).OnDelete(DeleteBehavior.Restrict);
        });

        // O CI dos repositórios (funcionamento-workflow, item 3). No Azure SQL vem de api/scripts/sqlserver/CiDosRepositorios.sql.
        modelBuilder.Entity<CiDoRepositorio>(e =>
        {
            e.ToTable("CiDosRepositorios");
            e.Property(c => c.Espaco).HasMaxLength(40);
            e.Property(c => c.Chave).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoRepositorio);
            e.HasIndex(c => new { c.Espaco, c.Chave }).IsUnique();
            e.HasOne(c => c.Empresa).WithMany().HasForeignKey(c => c.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(c => c.LeituraAutor).WithMany().HasForeignKey(c => c.LeituraAutorId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(c => c.AjusteAutor).WithMany().HasForeignKey(c => c.AjusteAutorId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<ConvencaoDaEmpresa>(e =>
        {
            e.ToTable("ConvencoesDaEmpresa");
            e.Property(c => c.Nivel).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoNivel);
            e.Property(c => c.Time).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoTime);
            e.Property(c => c.Chave).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDaChave);
            // O maior teto, o do contexto (US #550): o das outras convenções é da regra. No Azure SQL a coluna cresce
            // por api/scripts/sqlserver/Us550.sql.
            e.Property(c => c.Valor).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoValorDeContexto);
            // A origem (US #663): a regra do usuário e a sugestão do agente do mesmo tema são duas linhas. No Azure SQL as
            // colunas e o índice vêm de api/scripts/sqlserver/Us663.sql.
            e.Property(c => c.Origem).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDaOrigemDaConvencao).HasDefaultValue(Contracts.V1.OrigensDeConvencao.Usuario);
            e.Property(c => c.Versao).HasDefaultValue(1);
            // O UsuarioId é o dono da convenção de nível usuário e vale 0 nos outros níveis: sem FK, de propósito.
            e.HasIndex(c => new { c.EmpresaId, c.Nivel, c.Time, c.UsuarioId, c.Chave, c.Origem }).IsUnique();
            e.HasOne(c => c.Empresa).WithMany().HasForeignKey(c => c.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(c => c.Autor).WithMany().HasForeignKey(c => c.AutorId).OnDelete(DeleteBehavior.Restrict);
        });

        // Os relatos dos usuários do dev.kit (US #602). No Azure SQL a tabela vem de api/scripts/sqlserver/Us602.sql. A
        // chave do cliente é ÚNICA por usuário quando veio (o reenvio da fila offline devolve o mesmo relato); a captura
        // é varbinary(max), com o teto do contrato conferido antes.
        modelBuilder.Entity<Relato>(e =>
        {
            e.ToTable("Relatos");
            e.Property(r => r.Categoria).HasMaxLength(20);
            e.Property(r => r.Estado).HasMaxLength(20);
            e.Property(r => r.Texto).HasMaxLength(Contracts.V1.RelatosV1.TamanhoMaximoDoTexto);
            e.Property(r => r.Contexto).HasMaxLength(Contracts.V1.RelatosV1.TamanhoMaximoDoContexto);
            e.Property(r => r.Resposta).HasMaxLength(Contracts.V1.RelatosV1.TamanhoMaximoDaResposta);
            e.Property(r => r.VersaoDevKit).HasMaxLength(Contracts.V1.RelatosV1.TamanhoMaximoDaVersao);
            e.Property(r => r.ChaveDoCliente).HasMaxLength(Contracts.V1.RelatosV1.TamanhoMaximoDaChave);
            e.HasIndex(r => new { r.UsuarioId, r.ChaveDoCliente }).IsUnique().HasFilter("[ChaveDoCliente] <> ''");
            e.HasIndex(r => new { r.EmpresaId, r.CriadoEmUtc });
            e.HasIndex(r => r.CriadoEmUtc);
            e.HasOne(r => r.Usuario).WithMany().HasForeignKey(r => r.UsuarioId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(r => r.Empresa).WithMany().HasForeignKey(r => r.EmpresaId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(r => r.RespondidoPor).WithMany().HasForeignKey(r => r.RespondidoPorId).OnDelete(DeleteBehavior.NoAction);
        });

        // O design compartilhado (US #669). No Azure SQL as tabelas vêm de api/scripts/sqlserver/Us669.sql. As imagens NÃO
        // ficam aqui: vão para o armazém (o Blob Storage), e a versão guarda a chave e o hash.
        modelBuilder.Entity<ProjetoDeDesign>(e =>
        {
            e.ToTable("ProjetosDeDesign");
            e.Property(p => p.Espaco).HasMaxLength(40);
            e.Property(p => p.Nivel).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoNivel);
            e.Property(p => p.Time).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoTime);
            e.Property(p => p.Repositorio).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoRepositorio);
            e.Property(p => p.Chave).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoRepositorio);
            // O UsuarioId é o dono do nível usuário e vale 0 nos outros: sem FK, como na convenção.
            e.HasIndex(p => new { p.Espaco, p.Nivel, p.Time, p.UsuarioId, p.Chave }).IsUnique();
            e.HasIndex(p => new { p.EmpresaId, p.AtualizadoEmUtc });
            e.HasIndex(p => new { p.UsuarioId, p.AtualizadoEmUtc });
            e.HasOne(p => p.Empresa).WithMany().HasForeignKey(p => p.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(p => p.Telas).WithOne(t => t.Projeto).HasForeignKey(t => t.ProjetoId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(p => p.Acessos).WithOne(a => a.Projeto).HasForeignKey(a => a.ProjetoId).OnDelete(DeleteBehavior.Cascade);
        });

        // Os acessos ao projeto de design: o dono (ProjetosDeDesign.DonoId) concede leitor ou editor. No Azure SQL, a
        // tabela e a coluna do dono vêm de api/scripts/sqlserver/DesignAcesso.sql.
        modelBuilder.Entity<AcessoAoProjeto>(e =>
        {
            e.ToTable("AcessosAosProjetos", t => t.HasCheckConstraint("CK_AcessosAosProjetos_Recurso",
                "(ProjetoId IS NOT NULL AND ProjetoEmOndasId IS NULL) OR (ProjetoId IS NULL AND ProjetoEmOndasId IS NOT NULL)"));
            e.Property(a => a.Papel).HasMaxLength(10);
            e.HasIndex(a => new { a.ProjetoId, a.UsuarioId }).IsUnique();
            e.HasIndex(a => new { a.ProjetoEmOndasId, a.UsuarioId }).IsUnique();
            e.HasIndex(a => a.UsuarioId);
            e.HasOne(a => a.Usuario).WithMany().HasForeignKey(a => a.UsuarioId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TelaDeDesign>(e =>
        {
            e.ToTable("TelasDeDesign");
            e.Property(t => t.Identificador).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoId);
            e.Property(t => t.Nome).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoNome);
            e.Property(t => t.Estado).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoEstado);
            e.HasIndex(t => new { t.ProjetoId, t.Identificador }).IsUnique();
            e.HasMany(t => t.Versoes).WithOne(v => v.Tela).HasForeignKey(v => v.TelaId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<VersaoDeDesign>(e =>
        {
            e.ToTable("VersoesDeDesign");
            e.Property(v => v.Tipo).HasMaxLength(20);
            e.Property(v => v.Tema).HasMaxLength(10);
            e.Property(v => v.Origem).HasMaxLength(20);
            e.Property(v => v.Alvo).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoAlvo);
            e.Property(v => v.Branch).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoBranch);
            e.Property(v => v.Commit).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoCommit);
            e.Property(v => v.Descricao).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDaDescricao);
            e.Property(v => v.AutorTipo).HasMaxLength(20);
            e.Property(v => v.Runner).HasMaxLength(Contracts.V1.DesignV1.TamanhoMaximoDoRunner);
            e.Property(v => v.Sha256).HasMaxLength(64);
            e.Property(v => v.ChaveDaImagem).HasMaxLength(300);
            // O número ÚNICO na tela é o que torna o reenvio da fila do dev.kit inofensivo (o hash decide 200 ou 409).
            e.HasIndex(v => new { v.TelaId, v.Numero }).IsUnique();
            e.HasOne(v => v.Autor).WithMany().HasForeignKey(v => v.AutorId).OnDelete(DeleteBehavior.Restrict);
        });

        // Os projetos compartilhados (US #693), no escopo do design. No Azure SQL as tabelas vêm de
        // api/scripts/sqlserver/Us693.sql.
        modelBuilder.Entity<ProjetoCompartilhado>(e =>
        {
            e.ToTable("ProjetosCompartilhados");
            e.Property(p => p.Espaco).HasMaxLength(40);
            e.Property(p => p.Nivel).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoNivel);
            e.Property(p => p.Time).HasMaxLength(RegrasDoConhecimentoDaEmpresa.TamanhoMaximoDoTime);
            e.Property(p => p.Slug).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoSlug);
            e.Property(p => p.Nome).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoNome);
            e.Property(p => p.Branch).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoBranch);
            e.Property(p => p.DestinoDaPr).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoBranch);
            e.Property(p => p.Situacao).HasMaxLength(20);
            e.Property(p => p.Documento).HasDefaultValue("");
            e.Property(p => p.Versao).IsConcurrencyToken();
            // O UsuarioId é o dono do nível usuário e vale 0 nos outros: sem FK, como no design.
            e.HasIndex(p => new { p.Espaco, p.Nivel, p.Time, p.UsuarioId, p.Slug }).IsUnique();
            e.HasIndex(p => new { p.EmpresaId, p.AtualizadoEmUtc });
            e.HasOne(p => p.Empresa).WithMany().HasForeignKey(p => p.EmpresaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(p => p.Autor).WithMany().HasForeignKey(p => p.AutorId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(p => p.Itens).WithOne(i => i.Projeto).HasForeignKey(i => i.ProjetoId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(p => p.Acessos).WithOne(a => a.ProjetoEmOndas).HasForeignKey(a => a.ProjetoEmOndasId).OnDelete(DeleteBehavior.NoAction);
        });

        // Os artefatos do projeto (controle-v4, item 2): o zip no armazém e a URL do preview. No Azure SQL a tabela vem de
        // api/scripts/sqlserver/ArtefatosDosProjetos.sql; apagar o projeto apaga as linhas (o zip vence na retenção do contêiner).
        modelBuilder.Entity<PedidoDeArtefatos>(e =>
        {
            e.ToTable("PedidosDeArtefatos");
            e.HasKey(p => new { p.ProjetoId, p.Id });
            e.Property(p => p.Id).HasMaxLength(64);
            e.Property(p => p.Revisao).IsConcurrencyToken();
            e.HasOne(p => p.Projeto).WithMany().HasForeignKey(p => p.ProjetoId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ArtefatoDoProjeto>(e =>
        {
            e.ToTable("ArtefatosDosProjetos");
            e.Property(a => a.Publicacao).HasMaxLength(64);
            e.HasIndex(a => new { a.ProjetoId, a.Publicacao }).IsUnique().HasFilter("[Publicacao] IS NOT NULL");
            e.Property(a => a.Tipo).HasMaxLength(20);
            e.Property(a => a.Repositorio).HasMaxLength(Contracts.V1.ArtefatosV1.TamanhoMaximoDoRepositorio);
            e.Property(a => a.Sha).HasMaxLength(40);
            e.Property(a => a.Chave).HasMaxLength(200);
            e.Property(a => a.NomeDoArquivo).HasMaxLength(200);
            e.Property(a => a.Url).HasMaxLength(Contracts.V1.ArtefatosV1.TamanhoMaximoDaUrl);
            e.Property(a => a.Ambiente).HasMaxLength(Contracts.V1.ArtefatosV1.TamanhoMaximoDoAmbiente);
            e.Property(a => a.Hash).HasMaxLength(64);
            e.HasIndex(a => new { a.ProjetoId, a.CriadoEmUtc });
            e.HasOne(a => a.Projeto).WithMany().HasForeignKey(a => a.ProjetoId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ItemDeProjetoCompartilhado>(e =>
        {
            e.ToTable("ItensDeProjetoCompartilhado");
            e.Property(i => i.Titulo).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoNome);
            // Na base existente quem aumenta a coluna é api/scripts/sqlserver/ProjetoEmOutraMaquina.sql.
            e.Property(i => i.Descricao).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDaDescricaoDoItem);
            e.Property(i => i.Fluxo).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoNome);
            e.Property(i => i.Dependencias).HasMaxLength(Contracts.V1.ProjetosV1.TamanhoMaximoDoTexto);
            e.Property(i => i.Situacao).HasMaxLength(20);
            e.HasIndex(i => new { i.ProjetoId, i.Numero }).IsUnique();
        });

        // O projeto em outra máquina (new-sync, item 8): o estado, a execução e os produtos do usuário. No Azure SQL as tabelas vêm de
        // api/scripts/sqlserver/ProjetoEmOutraMaquina.sql.
        modelBuilder.Entity<EstadoDoProjeto>(e =>
        {
            e.ToTable("EstadosDosProjetos");
            e.HasKey(x => x.ProjetoId);
            e.Property(x => x.ProjetoId).ValueGeneratedNever();
            e.Property(x => x.Versao).IsConcurrencyToken();
            e.HasOne(x => x.Projeto).WithOne().HasForeignKey<EstadoDoProjeto>(x => x.ProjetoId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ExecucaoDoProjeto>(e =>
        {
            e.ToTable("ExecucoesDosProjetos");
            e.HasKey(x => x.ProjetoId);
            e.Property(x => x.ProjetoId).ValueGeneratedNever();
            e.Property(x => x.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(x => x.Apelido).HasMaxLength(Contracts.V1.EstadoDoProjetoContratoV1.TamanhoMaximoDoApelido);
            e.Property(x => x.Versao).IsConcurrencyToken();
            e.HasOne(x => x.Projeto).WithOne().HasForeignKey<ExecucaoDoProjeto>(x => x.ProjetoId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ProdutoDoUsuario>(e =>
        {
            e.ToTable("ProdutosDosUsuarios");
            e.Property(p => p.Nome).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDoProduto);
            e.Property(p => p.NomeNormalizado).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDoProduto);
            e.Property(p => p.Descricao).HasMaxLength(Contracts.V1.ProdutosV1.TamanhoMaximoDaDescricao);
            e.Property(p => p.Versao).IsConcurrencyToken();
            // O nome volta a ficar livre quando o produto é excluído.
            e.HasIndex(p => new { p.UsuarioId, p.NomeNormalizado }).IsUnique().HasFilter("[ExcluidoEmUtc] IS NULL");
            e.HasOne(p => p.Usuario).WithMany().HasForeignKey(p => p.UsuarioId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(p => p.Rules).WithOne(r => r.Produto).HasForeignKey(r => r.ProdutoId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<RuleDoProduto>(e =>
        {
            e.ToTable("RulesDosProdutos");
            e.Property(r => r.Chave).HasMaxLength(Contracts.V1.ProdutosV1.TamanhoMaximoDaChave);
            e.Property(r => r.Descricao).HasMaxLength(Contracts.V1.ProdutosV1.TamanhoMaximoDaDescricaoDaRule);
            e.Property(r => r.Stack).HasMaxLength(Contracts.V1.ProdutosV1.TamanhoMaximoDaStack);
            e.Property(r => r.Repositorio).HasMaxLength(Contracts.V1.ProdutosV1.TamanhoMaximoDoRepositorio);
            e.Property(r => r.Versao).IsConcurrencyToken();
            e.HasIndex(r => new { r.ProdutoId, r.Chave }).IsUnique().HasFilter("[ExcluidaEmUtc] IS NULL");
        });

        // Os catálogos nomeados (US #461). No Azure SQL as tabelas vêm de api/scripts/sqlserver/Us461.sql.
        modelBuilder.Entity<Catalogo>(e =>
        {
            e.ToTable("Catalogos");
            e.Property(c => c.Slug).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDoSlug);
            e.Property(c => c.Nome).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDoNome);
            e.Property(c => c.Descricao).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDaDescricao);
            e.HasIndex(c => c.Slug).IsUnique();
        });

        modelBuilder.Entity<VinculoDeCatalogo>(e =>
        {
            e.ToTable("VinculosDeCatalogo");
            e.HasIndex(v => new { v.CatalogoId, v.EmpresaId }).IsUnique();
            e.HasIndex(v => v.EmpresaId);
            e.HasOne(v => v.Catalogo).WithMany().HasForeignKey(v => v.CatalogoId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(v => v.Empresa).WithMany().HasForeignKey(v => v.EmpresaId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ItemDoCatalogoEditavel>(e =>
        {
            e.ToTable("ItensEditaveisDeCatalogo");
            e.Property(i => i.Tipo).HasMaxLength(10);
            e.Property(i => i.Nome).HasMaxLength(RegrasDoCatalogoDaEmpresa.TamanhoMaximoDoNome);
            e.Property(i => i.Descricao).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDaDescricao);
            e.Property(i => i.Categoria).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDaCategoria);
            e.Property(i => i.Arquivo).HasMaxLength(RegrasDosCatalogos.TamanhoMaximoDoArquivo);
            // Até 256 KB de UTF-8 (a regra do Core): nvarchar(max) no SQL Server, como o EF gera sem tamanho.
            e.Property(i => i.Hash).HasMaxLength(64);
            e.Property(i => i.Dependencias).HasMaxLength(4000);
            e.Property(i => i.AlteradoPor).HasMaxLength(100);
            e.HasIndex(i => new { i.CatalogoId, i.Tipo, i.Nome }).IsUnique();
            e.HasOne(i => i.Catalogo).WithMany().HasForeignKey(i => i.CatalogoId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<VersaoDoCatalogo>(e =>
        {
            e.ToTable("VersoesDoCatalogo");
            e.Property(v => v.Tag).HasMaxLength(60);
            e.Property(v => v.Sha256).HasMaxLength(64);
            e.Property(v => v.PublicadaPor).HasMaxLength(100);
            e.HasIndex(v => new { v.CatalogoId, v.Versao }).IsUnique();
            e.HasOne(v => v.Catalogo).WithMany().HasForeignKey(v => v.CatalogoId).OnDelete(DeleteBehavior.Cascade);
        });

        // O zip à parte: a lista das releases não carrega os bytes (varbinary(max) no SQL Server).
        modelBuilder.Entity<PacoteDoCatalogo>(e =>
        {
            e.ToTable("PacotesDoCatalogo");
            e.HasKey(p => p.VersaoId);
            e.HasOne<VersaoDoCatalogo>().WithOne().HasForeignKey<PacoteDoCatalogo>(p => p.VersaoId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ReciboDoCatalogoGit>(e =>
        {
            e.ToTable("RecibosDoCatalogoGit");
            e.HasKey(r => r.Sha);
            e.Property(r => r.Sha).HasMaxLength(40);
            e.HasIndex(r => r.VersaoId).IsUnique();
            e.HasOne<VersaoDoCatalogo>().WithOne().HasForeignKey<ReciboDoCatalogoGit>(r => r.VersaoId).OnDelete(DeleteBehavior.Cascade);
        });

        // A conta do dev, o trial, a licença e o pagamento (US #425): o mesmo script Us425.sql no Azure SQL.
        modelBuilder.Entity<LinkDeSenha>(e =>
        {
            e.ToTable("LinksDeSenha");
            e.Property(l => l.TokenHash).HasMaxLength(64);
            e.HasIndex(l => l.TokenHash).IsUnique();
            e.HasOne(l => l.Usuario).WithMany().HasForeignKey(l => l.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        // O link de baixar o teste (assinaturas-e-leads, item 4). No Azure SQL vem de api/scripts/sqlserver/LinksDeDownload.sql.
        modelBuilder.Entity<LinkDeDownload>(e =>
        {
            e.ToTable("LinksDeDownload");
            e.Property(l => l.TokenHash).HasMaxLength(64);
            e.HasIndex(l => l.TokenHash).IsUnique();
            e.HasOne(l => l.Usuario).WithMany().HasForeignKey(l => l.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        // Os envios de e-mail (assinaturas-e-leads, item 1). No Azure SQL vêm de api/scripts/sqlserver/EnviosDeEmail.sql.
        modelBuilder.Entity<RegistroDeEmail>(e =>
        {
            e.ToTable("EnviosDeEmail");
            e.Property(r => r.Destinatario).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoEmail);
            e.Property(r => r.Tipo).HasMaxLength(20);
            e.Property(r => r.Situacao).HasMaxLength(20);
            e.Property(r => r.UltimoErro).HasMaxLength(RegrasDoEmail.TamanhoMaximoDoErro);
            e.Property(r => r.Reserva).HasMaxLength(32);
            e.HasIndex(r => r.ProximaTentativaEmUtc);
            e.HasIndex(r => r.CriadoEmUtc);
            e.HasIndex(r => new { r.UsuarioId, r.Tipo });
            e.HasOne(r => r.Usuario).WithMany().HasForeignKey(r => r.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TrialDeMaquina>(e =>
        {
            e.ToTable("TrialsDeMaquina");
            e.Property(t => t.Impressao).HasMaxLength(64);
            e.HasIndex(t => t.Impressao).IsUnique();
        });

        modelBuilder.Entity<LicencaEmitida>(e =>
        {
            e.ToTable("LicencasEmitidas");
            e.Property(l => l.Tipo).HasMaxLength(20);
            e.HasIndex(l => new { l.MaquinaId, l.EmitidaEmUtc });
            e.HasOne(l => l.Maquina).WithMany().HasForeignKey(l => l.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EventoDePagamento>(e =>
        {
            e.ToTable("EventosDePagamento");
            e.Property(p => p.EventoId).HasMaxLength(100);
            e.Property(p => p.Tipo).HasMaxLength(50);
            // O id do evento ÚNICO é o que torna o reenvio do gateway inofensivo, como o eventId da telemetria.
            e.HasIndex(p => p.EventoId).IsUnique();
        });

        // Os leads (assinaturas-e-leads, item 5), sem chave estrangeira: excluir um não toca na conta nem na compra. No Azure SQL vêm
        // de api/scripts/sqlserver/Leads.sql, que também traz os dados que já existiam.
        modelBuilder.Entity<Lead>(e =>
        {
            e.ToTable("Leads");
            e.Property(l => l.Email).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoEmail);
            e.Property(l => l.Nome).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoNome);
            e.Property(l => l.Empresa).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDaEmpresa);
            e.Property(l => l.Origem).HasMaxLength(RegrasDosLeads.TamanhoMaximoDaOrigem);
            e.Property(l => l.Midia).HasMaxLength(RegrasDosLeads.TamanhoMaximoDaOrigem);
            e.Property(l => l.Campanha).HasMaxLength(RegrasDosLeads.TamanhoMaximoDaOrigem);
            e.Property(l => l.Site).HasMaxLength(RegrasDosLeads.TamanhoMaximoDaOrigem);
            e.Property(l => l.Situacao).HasMaxLength(20);
            e.Property(l => l.Anotacao).HasMaxLength(RegrasDosLeads.TamanhoMaximoDaAnotacao);
            e.HasIndex(l => l.Email).IsUnique();
            e.HasIndex(l => l.PrimeiroContatoEmUtc);
            e.HasIndex(l => l.UltimaAtividadeEmUtc);
        });

        modelBuilder.Entity<LeadExcluido>(e =>
        {
            e.ToTable("LeadsExcluidos");
            e.HasKey(l => l.EmailHash);
            e.Property(l => l.EmailHash).HasMaxLength(64);
        });

        // As compras pelo Asaas (pagamento-asaas). No Azure SQL vêm de api/scripts/sqlserver/ComprasDePagamento.sql.
        modelBuilder.Entity<CompraDePagamento>(e =>
        {
            e.ToTable("ComprasDePagamento");
            e.Property(c => c.Codigo).HasMaxLength(32);
            e.Property(c => c.Gateway).HasMaxLength(20);
            e.Property(c => c.Email).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoEmail);
            e.Property(c => c.Nome).HasMaxLength(ValidadorDeUsuario.TamanhoMaximoDoNome);
            e.Property(c => c.Documento).HasMaxLength(14);
            e.Property(c => c.Telefone).HasMaxLength(20);
            e.Property(c => c.Plano).HasMaxLength(20);
            e.Property(c => c.Periodicidade).HasMaxLength(20);
            e.Property(c => c.Valor).HasPrecision(12, 2);
            e.Property(c => c.Forma).HasMaxLength(20);
            e.Property(c => c.Situacao).HasMaxLength(20);
            e.Property(c => c.ClienteExterno).HasMaxLength(100);
            e.Property(c => c.CobrancaExterna).HasMaxLength(100);
            e.Property(c => c.UrlDaFatura).HasMaxLength(500);
            e.Property(c => c.PixCopiaECola).HasMaxLength(1000);
            e.Property(c => c.LinhaDigitavel).HasMaxLength(100);
            e.Property(c => c.UrlDoBoleto).HasMaxLength(500);
            // Vem depois, de api/scripts/sqlserver/PeriodoPago.sql, com as colunas do período pago em Usuarios.
            e.Property(c => c.Ativacao).HasMaxLength(20);
            // As da assinatura vêm depois, de api/scripts/sqlserver/Assinaturas.sql. Sem chave estrangeira: a compra é o registro do
            // que foi cobrado, e fica mesmo que a conta saia.
            e.Property(c => c.CheckoutExterno).HasMaxLength(100);
            e.Property(c => c.AssinaturaExterna).HasMaxLength(100);
            // O código é o que a tela consulta e o externalReference do webhook; a cobrança é o recurso do webhook sem ele.
            e.HasIndex(c => c.Codigo).IsUnique();
            e.HasIndex(c => c.CobrancaExterna);
            e.HasIndex(c => c.AssinaturaExterna);
            e.HasIndex(c => c.AssinaturaId);
            // A TrocaId vem depois, de api/scripts/sqlserver/TrocasDeForma.sql.
            e.HasIndex(c => c.TrocaId);
        });

        // A assinatura e a renovação (assinaturas-e-leads, item 3). No Azure SQL vêm de api/scripts/sqlserver/Assinaturas.sql.
        modelBuilder.Entity<Assinatura>(e =>
        {
            e.ToTable("Assinaturas");
            e.Property(a => a.Plano).HasMaxLength(20);
            e.Property(a => a.Periodicidade).HasMaxLength(20);
            e.Property(a => a.Valor).HasPrecision(12, 2);
            e.Property(a => a.Situacao).HasMaxLength(20);
            e.Property(a => a.ClienteExterno).HasMaxLength(100);
            e.Property(a => a.CanceladaPor).HasMaxLength(100);
            e.Property(a => a.MotivoDoCancelamento).HasMaxLength(RegrasDaAssinatura.TamanhoMaximoDoMotivo);
            e.Ignore(a => a.FormaAtiva);
            e.HasIndex(a => a.UsuarioId).IsUnique();
            e.HasIndex(a => new { a.Situacao, a.PeriodoAteUtc });
            e.HasOne(a => a.Usuario).WithMany().HasForeignKey(a => a.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<FormaDaAssinatura>(e =>
        {
            e.ToTable("FormasDaAssinatura");
            e.Property(f => f.Forma).HasMaxLength(20);
            e.Property(f => f.AssinaturaExterna).HasMaxLength(100);
            e.Property(f => f.FinalDoCartao).HasMaxLength(4);
            e.Property(f => f.Compra).HasMaxLength(32);
            // A bandeira, o erro da remoção e o que os acompanha vêm depois, de api/scripts/sqlserver/TrocasDeForma.sql. Os padrões são
            // da API anterior, que grava a forma sem eles.
            e.Property(f => f.BandeiraDoCartao).HasMaxLength(20).HasDefaultValue(string.Empty);
            e.Property(f => f.TentativasDeRemocao).HasDefaultValue(0);
            e.Property(f => f.ErroDaRemocao).HasMaxLength(300).HasDefaultValue(string.Empty);
            // Uma forma ativa por assinatura; as encerradas são o histórico.
            e.HasIndex(f => f.AssinaturaId).IsUnique().HasFilter("[FimEmUtc] IS NULL");
            e.HasIndex(f => f.AssinaturaExterna);
            e.HasOne(f => f.Assinatura).WithMany(a => a.Formas).HasForeignKey(f => f.AssinaturaId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<AvisoDaAssinatura>(e =>
        {
            e.ToTable("AvisosDaAssinatura");
            e.Property(a => a.Tipo).HasMaxLength(20);
            // É este índice que faz cada aviso sair uma vez por período.
            e.HasIndex(a => new { a.AssinaturaId, a.PeriodoAteUtc, a.Tipo }).IsUnique();
            e.HasOne<Assinatura>().WithMany().HasForeignKey(a => a.AssinaturaId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<LinkDeRenovacao>(e =>
        {
            e.ToTable("LinksDeRenovacao");
            e.Property(l => l.TokenHash).HasMaxLength(64);
            e.HasIndex(l => l.TokenHash).IsUnique();
            e.HasIndex(l => l.AssinaturaId);
            e.HasOne(l => l.Assinatura).WithMany().HasForeignKey(l => l.AssinaturaId).OnDelete(DeleteBehavior.Cascade);
        });

        // A troca da forma de pagamento (assinaturas-e-leads, item 11). No Azure SQL vem de api/scripts/sqlserver/TrocasDeForma.sql.
        modelBuilder.Entity<TrocaDeForma>(e =>
        {
            e.ToTable("TrocasDeForma");
            e.Property(t => t.De).HasMaxLength(20);
            e.Property(t => t.Para).HasMaxLength(20);
            e.Property(t => t.Situacao).HasMaxLength(20);
            e.Property(t => t.PedidaPor).HasMaxLength(100);
            e.Property(t => t.Compra).HasMaxLength(32);
            e.Property(t => t.BandeiraDoCartao).HasMaxLength(20);
            e.Property(t => t.FinalDoCartao).HasMaxLength(4);
            // Uma troca aberta por assinatura; as encerradas são o histórico.
            e.HasIndex(t => t.AssinaturaId).IsUnique().HasFilter("[EncerradaEmUtc] IS NULL");
            e.HasOne(t => t.Assinatura).WithMany().HasForeignKey(t => t.AssinaturaId).OnDelete(DeleteBehavior.Cascade);
        });

        // Os planos do usuário e os preços (projeto sync). No Azure SQL vêm de api/scripts/sqlserver/PlanosDoUsuario.sql.
        modelBuilder.Entity<Usuario>(e =>
        {
            // O padrão 'basico' dos usuários que já existiam vem da migration e do script (a migração dos existentes).
            e.Property(u => u.Plano).HasMaxLength(20);
            e.Property(u => u.PlanoAlteradoPor).HasMaxLength(100);
        });
        modelBuilder.Entity<PrecoDePlano>(e =>
        {
            e.ToTable("PrecosDosPlanos");
            e.Property(p => p.Plano).HasMaxLength(20);
            e.Property(p => p.Periodicidade).HasMaxLength(20);
            e.Property(p => p.Valor).HasPrecision(12, 2);
            e.Property(p => p.AlteradoPor).HasMaxLength(100);
            e.HasIndex(p => new { p.Plano, p.Periodicidade }).IsUnique();
        });

        // A Venda no site (bugs-v9, item 3). No Azure SQL vem de api/scripts/sqlserver/VendaNoSite.sql.
        modelBuilder.Entity<ItemDaVenda>(e =>
        {
            e.ToTable("VendaNoSite");
            e.Property(i => i.Tipo).HasMaxLength(10);
            e.Property(i => i.Chave).HasMaxLength(20);
            e.Property(i => i.AlteradoPor).HasMaxLength(100);
            e.HasIndex(i => new { i.Tipo, i.Chave }).IsUnique();
        });

        // As Novidades por versão (termos, item 4). No Azure SQL vem de api/scripts/sqlserver/Novidades.sql.
        modelBuilder.Entity<Novidade>(e =>
        {
            e.ToTable("Novidades");
            e.Property(n => n.Versao).HasMaxLength(NovidadesV1.TamanhoMaximoDaVersao);
            e.Property(n => n.Titulo).HasMaxLength(NovidadesV1.TamanhoMaximoDoTitulo);
            e.Property(n => n.Previsao).HasMaxLength(NovidadesV1.TamanhoMaximoDaPrevisao);
            e.Property(n => n.AlteradaPor).HasMaxLength(100);
            e.Property(n => n.Revisao).IsConcurrencyToken();
            e.HasIndex(n => n.Versao).IsUnique();
        });

        modelBuilder.Entity<AcessoAosDados>(e =>
        {
            e.ToTable("AcessosAosDados");
            e.Property(x => x.Login).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoLogin);
            e.Property(x => x.OQue).HasMaxLength(500);
            e.HasIndex(x => x.EmUtc);
        });

        modelBuilder.Entity<Maquina>(e =>
        {
            e.ToTable("Maquinas");
            e.Property(m => m.MaquinaId).HasMaxLength(64);
            e.Property(m => m.Apelido).HasMaxLength(100);
            e.Property(m => m.ChaveHash).HasMaxLength(64);
            e.Property(m => m.VersaoDevKit).HasMaxLength(50);
            e.Property(m => m.Colaborador).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoColaborador);
            e.Property(m => m.Impressao).HasMaxLength(64);
            e.HasIndex(m => m.MaquinaId).IsUnique();
            e.HasIndex(m => m.ChaveHash).IsUnique();
            e.HasIndex(m => m.EmpresaId);
            e.HasOne(m => m.Empresa).WithMany().HasForeignKey(m => m.EmpresaId).OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<EventoDeUso>(e =>
        {
            e.ToTable("EventosDeUso");
            e.Property(x => x.EventId).HasMaxLength(64);
            e.Property(x => x.Tipo).HasMaxLength(50);
            e.Property(x => x.SessaoId).HasMaxLength(100);
            e.Property(x => x.Detalhe).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            // O eventId ÚNICO é o que torna o reenvio do dev.kit inofensivo.
            e.HasIndex(x => x.EventId).IsUnique();
            e.HasIndex(x => new { x.MaquinaId, x.EmUtc });
            e.HasIndex(x => x.EmUtc);
            e.HasOne(x => x.Maquina).WithMany().HasForeignKey(x => x.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TotalDiario>(e =>
        {
            e.ToTable("TotaisDiarios");
            e.Property(x => x.Tipo).HasMaxLength(50);
            e.Property(x => x.Detalhe).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.HasIndex(x => new { x.MaquinaId, x.Dia, x.Tipo, x.Detalhe }).IsUnique();
            e.HasIndex(x => x.Dia);
            e.HasOne<Maquina>().WithMany().HasForeignKey(x => x.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        // As exceções não classificadas (US #381). No Azure SQL as tabelas nascem do script
        // api/scripts/sqlserver/GruposDeErro.sql, pelo mesmo motivo dos pedidos de demonstração.
        modelBuilder.Entity<GrupoDeErro>(e =>
        {
            e.ToTable("GruposDeErro");
            e.Property(g => g.Assinatura).HasMaxLength(RegrasDeErro.TamanhoMaximoDaAssinatura);
            e.Property(g => g.Tipo).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.Property(g => g.Estado).HasMaxLength(20);
            e.Property(g => g.ResolvidoNaVersao).HasMaxLength(RegrasDeErro.TamanhoMaximoDaVersao);
            e.Property(g => g.PrimeiraVersao).HasMaxLength(50);
            e.Property(g => g.UltimaVersao).HasMaxLength(50);
            e.HasIndex(g => g.Assinatura).IsUnique();
            e.HasIndex(g => g.UltimoVistoEmUtc);
        });

        modelBuilder.Entity<OcorrenciaDeErro>(e =>
        {
            e.ToTable("OcorrenciasDeErro");
            e.Property(o => o.EventId).HasMaxLength(64);
            e.Property(o => o.VersaoDevKit).HasMaxLength(50);
            e.Property(o => o.Trace).HasMaxLength(RegrasDeErro.TamanhoMaximoDoTrace);
            e.HasIndex(o => new { o.GrupoId, o.EmUtc });
            e.HasIndex(o => o.EmUtc);
            e.HasOne(o => o.Grupo).WithMany().HasForeignKey(o => o.GrupoId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(o => o.Maquina).WithMany().HasForeignKey(o => o.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        // A foto do ROI por work item (US #387): UMA por (máquina, item) — o índice único é o que garante
        // que o upsert da ingestão nunca deixa duas. No Azure SQL a tabela vem de
        // api/scripts/sqlserver/RoiDeWorkItem.sql.
        modelBuilder.Entity<RoiDeWorkItem>(e =>
        {
            e.ToTable("RoisDeWorkItem");
            e.Property(r => r.Tipo).HasMaxLength(RegrasDeRoi.TamanhoMaximoDoTexto);
            e.Property(r => r.Estado).HasMaxLength(RegrasDeRoi.TamanhoMaximoDoTexto);
            e.Property(r => r.Horas).HasPrecision(10, 2);
            e.Property(r => r.HorasNoBoard).HasPrecision(10, 2);
            e.Property(r => r.HorasNoTimesheet).HasPrecision(10, 2);
            e.Property(r => r.EventId).HasMaxLength(64);
            e.HasIndex(r => new { r.MaquinaId, r.WorkItemId }).IsUnique();
            e.HasIndex(r => r.EmUtc);
            e.HasOne(r => r.Maquina).WithMany().HasForeignKey(r => r.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        // A avaliação de entrega (US #417): UMA por (máquina, sessão, turno) — o índice único é o que garante
        // que avaliar de novo o mesmo turno substitui, e nunca duplica. No Azure SQL a tabela vem de
        // api/scripts/sqlserver/AvaliacoesDeEntrega.sql.
        modelBuilder.Entity<AvaliacaoDeEntrega>(e =>
        {
            e.ToTable("AvaliacoesDeEntrega");
            e.Property(a => a.SessaoId).HasMaxLength(RegrasDeAvaliacao.TamanhoMaximoDaSessao);
            e.Property(a => a.Motivo).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.Property(a => a.Agente).HasMaxLength(RegrasDeAvaliacao.TamanhoMaximoDoAgente);
            e.Property(a => a.Modelo).HasMaxLength(RegrasDeAvaliacao.TamanhoMaximoDoModelo);
            e.Property(a => a.Fluxo).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.Property(a => a.EventId).HasMaxLength(64);
            e.HasIndex(a => new { a.MaquinaId, a.SessaoId, a.Turno }).IsUnique();
            e.HasIndex(a => a.EmUtc);
            e.HasOne(a => a.Maquina).WithMany().HasForeignKey(a => a.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });

        // Sem relação com a telemetria. No Azure SQL a tabela nasce do script
        // api/scripts/sqlserver/PedidosDeDemonstracao.sql (o EnsureCreated não cria tabela em base existente).
        modelBuilder.Entity<PedidoDeDemonstracao>(e =>
        {
            e.ToTable("PedidosDeDemonstracao");
            e.Property(p => p.Nome).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoNome);
            e.Property(p => p.Email).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDoEmail);
            e.Property(p => p.Empresa).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDaEmpresa);
            e.Property(p => p.Mensagem).HasMaxLength(ValidadorDeDemonstracao.TamanhoMaximoDaMensagem);
            e.HasIndex(p => p.RecebidoEmUtc);
        });
    }

    /// <summary>
    /// A US #687: a licença por usuário (as colunas novas e o histórico), os dados básicos e o contrato da empresa, as fotos
    /// do "Saúde agora" do painel e o histórico e os anexos dos itens do catálogo. No Azure SQL as tabelas e as colunas vêm
    /// de api/scripts/sqlserver/Us687.sql.
    /// </summary>
    private static void ConfigurarUs687(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Usuario>(e => e.Property(u => u.LicencaTipo).HasMaxLength(20));

        modelBuilder.Entity<Empresa>(e =>
        {
            e.Property(x => x.Cnpj).HasMaxLength(14);
            e.Property(x => x.Segmento).HasMaxLength(RegrasDaEmpresa.TamanhoMaximoDoSegmento);
            e.Property(x => x.Cidade).HasMaxLength(RegrasDaEmpresa.TamanhoMaximoDaCidade);
            e.Property(x => x.Uf).HasMaxLength(2);
            e.Property(x => x.Contato).HasMaxLength(RegrasDaEmpresa.TamanhoMaximoDoContato);
            e.Property(x => x.Telefone).HasMaxLength(RegrasDaEmpresa.TamanhoMaximoDoTelefone);
            e.Property(x => x.Site).HasMaxLength(RegrasDaEmpresa.TamanhoMaximoDoSite);
            e.Property(x => x.AlteradaPor).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoLogin);
        });

        modelBuilder.Entity<HistoricoDeLicenca>(e =>
        {
            e.ToTable("HistoricosDeLicenca");
            e.Property(h => h.Acao).HasMaxLength(20);
            e.Property(h => h.Descricao).HasMaxLength(200);
            e.Property(h => h.Motivo).HasMaxLength(RegrasDeLicenca.TamanhoMaximoDoMotivo);
            e.Property(h => h.Autor).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoLogin);
            e.HasIndex(h => new { h.UsuarioId, h.EmUtc });
            e.HasOne(h => h.Usuario).WithMany().HasForeignKey(h => h.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        // A foto do estado (o "Saúde agora"): UMA por (máquina, tipo, chave) — o índice único garante que o upsert da
        // ingestão nunca deixa duas, como no ROI.
        modelBuilder.Entity<FotoDeEstado>(e =>
        {
            e.ToTable("FotosDeEstado");
            e.Property(f => f.Tipo).HasMaxLength(50);
            e.Property(f => f.Chave).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.Property(f => f.Detalhe).HasMaxLength(ValidadorDeLote.TamanhoMaximoDoTexto);
            e.Property(f => f.EventId).HasMaxLength(64);
            e.HasIndex(f => new { f.MaquinaId, f.Tipo, f.Chave }).IsUnique();
            e.HasIndex(f => new { f.Tipo, f.EmUtc });
            e.HasOne(f => f.Maquina).WithMany().HasForeignKey(f => f.MaquinaId).OnDelete(DeleteBehavior.Cascade);
        });


        modelBuilder.Entity<HistoricoDeItemDoCatalogo>(e =>
        {
            e.ToTable("HistoricosDeItemDoCatalogo");
            e.Property(h => h.Acao).HasMaxLength(20);
            e.Property(h => h.Autor).HasMaxLength(100);
            e.HasIndex(h => new { h.ItemId, h.EmUtc });
            e.HasOne(h => h.Item).WithMany().HasForeignKey(h => h.ItemId).OnDelete(DeleteBehavior.Cascade);
        });

        // O anexo é varbinary(max) no SQL Server, com o teto do contrato conferido antes.
        modelBuilder.Entity<AnexoDeItemDoCatalogo>(e =>
        {
            e.ToTable("AnexosDeItemDoCatalogo");
            e.Property(a => a.Nome).HasMaxLength(200);
            e.Property(a => a.TipoDeConteudo).HasMaxLength(100);
            e.Property(a => a.Autor).HasMaxLength(100);
            e.HasIndex(a => a.ItemId);
            e.HasOne(a => a.Item).WithMany().HasForeignKey(a => a.ItemId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    /// <summary>
    /// O controle remoto, fase 1: o heartbeat e o retrato de cada máquina, por usuário. No Azure SQL a tabela vem de
    /// api/scripts/sqlserver/Remoto.sql. O retrato é nvarchar(max), com o teto do contrato conferido antes.
    /// </summary>
    private static void ConfigurarRemoto(ModelBuilder modelBuilder)
        => modelBuilder.Entity<MaquinaRemota>(e =>
        {
            e.ToTable("MaquinasRemotas");
            e.Property(m => m.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(m => m.Nome).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoNome);
            e.Property(m => m.VersaoDevKit).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDaVersao);
            e.Property(m => m.Origem).HasMaxLength(20);
            e.Property(m => m.EstadoDoAgente).HasMaxLength(20);
            e.Property(m => m.Retrato).HasDefaultValue("");
            // O isolamento: o mesmo id anônimo de dois usuários são duas máquinas, e nenhum grava na do outro.
            e.HasIndex(m => new { m.UsuarioId, m.MaquinaId }).IsUnique();
            e.HasIndex(m => m.AtualizadaEmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(m => m.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

    /// <summary>
    /// O catálogo de cada máquina (o handshake do chat remoto), por usuário. No Azure SQL a tabela vem de
    /// api/scripts/sqlserver/CatalogoRemoto.sql. O catálogo é nvarchar(max), com o teto do contrato conferido antes.
    /// </summary>
    private static void ConfigurarCatalogoRemoto(ModelBuilder modelBuilder)
        => modelBuilder.Entity<CatalogoRemoto>(e =>
        {
            e.ToTable("CatalogosRemotos");
            e.Property(c => c.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.HasIndex(c => new { c.UsuarioId, c.MaquinaId }).IsUnique();
            e.HasIndex(c => c.RecebidoEmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(c => c.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

    /// <summary>
    /// O client credentials da máquina (remote-control-v3 item 9): um cliente por máquina, com a chave pública, e os jti já
    /// gastos. No Azure SQL as tabelas vêm de api/scripts/sqlserver/ClienteDaMaquina.sql. A máquina ou o usuário apagados levam
    /// o vínculo.
    /// </summary>
    private static void ConfigurarClienteDaMaquina(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ClienteDaMaquina>(e =>
        {
            e.ToTable("ClientesDaMaquina");
            e.Property(c => c.ChavePublica).HasMaxLength(Contracts.V1.ClientCredentialsV1.TamanhoMaximoDaChave);
            e.Property(c => c.Carimbo).HasMaxLength(16);
            e.HasIndex(c => c.MaquinaId).IsUnique();
            e.HasIndex(c => c.UsuarioId);
            e.HasOne(c => c.Maquina).WithMany().HasForeignKey(c => c.MaquinaId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(c => c.Usuario).WithMany().HasForeignKey(c => c.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AssercaoDoCliente>(e =>
        {
            e.ToTable("AssercoesDoCliente");
            e.Property(a => a.Jti).HasMaxLength(Contracts.V1.ClientCredentialsV1.TamanhoMaximoDoJti);
            // O uso único: o mesmo jti do mesmo cliente não entra duas vezes.
            e.HasIndex(a => new { a.ClienteId, a.Jti }).IsUnique();
            e.HasIndex(a => a.ExpiraEmUtc);
            e.HasOne<ClienteDaMaquina>().WithMany().HasForeignKey(a => a.ClienteId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    /// <summary>
    /// A provisão no Azure: a permissão por usuário, o recurso (que é também o pedido repetível) e a auditoria. No Azure SQL as
    /// tabelas vêm de api/scripts/sqlserver/Provisao.sql.
    /// </summary>
    private static void ConfigurarProvisao(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<PermissaoDeUsuario>(e =>
        {
            e.ToTable("PermissoesDeUsuario");
            e.Property(p => p.Recurso).HasMaxLength(40);
            e.Property(p => p.ConcedidaPor).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoLogin);
            e.HasIndex(p => new { p.UsuarioId, p.Recurso }).IsUnique();
            e.HasOne<Usuario>().WithMany().HasForeignKey(p => p.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RecursoProvisionado>(e =>
        {
            e.ToTable("RecursosProvisionados");
            e.Property(r => r.Tipo).HasMaxLength(20);
            e.Property(r => r.Nome).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoNome);
            e.Property(r => r.Rotulo).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoRotulo);
            e.Property(r => r.Plano).HasMaxLength(20);
            e.Property(r => r.NomeDoPlano).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoNome);
            e.Property(r => r.CustoMensal).HasPrecision(10, 2);
            e.Property(r => r.Passos).HasMaxLength(100);
            e.Property(r => r.Fila).HasMaxLength(63);
            e.Property(r => r.Regiao).HasMaxLength(40);
            e.Property(r => r.GrupoDeRecursos).HasMaxLength(90);
            e.Property(r => r.Operacao).HasMaxLength(20);
            e.Property(r => r.Estado).HasMaxLength(20);
            e.Property(r => r.Erro).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoErro);
            e.Property(r => r.IdNoAzure).HasMaxLength(400);
            e.Property(r => r.Endpoint).HasMaxLength(300);
            e.Property(r => r.ReservadoPor).HasMaxLength(100);
            e.Property(r => r.Versao).IsConcurrencyToken();
            // O nome é global no Azure: o índice único barra aqui o sorteio repetido antes de o worker o pedir.
            e.HasIndex(r => r.Nome).IsUnique();
            e.HasIndex(r => new { r.UsuarioId, r.Estado });
            // A COTA atômica: uma vaga por (usuário, tipo) entre os não removidos — o pedido simultâneo que pegaria a mesma
            // vaga é barrado aqui, e a remoção concluída a devolve.
            e.HasIndex(r => new { r.UsuarioId, r.Tipo, r.Vaga }).IsUnique().HasFilter("[Estado] <> 'removido'");
            // A fila do worker: os pedidos por estado e pela próxima tentativa.
            e.HasIndex(r => new { r.Estado, r.ProximaTentativaEmUtc });
            // O recurso pago não some com o usuário: Restrict.
            e.HasOne<Usuario>().WithMany().HasForeignKey(r => r.UsuarioId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<EventoDaProvisao>(e =>
        {
            e.ToTable("EventosDaProvisao");
            e.Property(v => v.Evento).HasMaxLength(30);
            e.Property(v => v.Autor).HasMaxLength(ValidadorDeEmpresa.TamanhoMaximoDoLogin);
            e.Property(v => v.Detalhe).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoErro);
            e.HasIndex(v => new { v.RecursoId, v.EmUtc });
            e.HasIndex(v => new { v.UsuarioId, v.EmUtc });
            // O UsuarioId é o dono (ou quem recebeu a permissão): sem FK, como nas convenções — a auditoria só acrescenta.
            e.HasOne<RecursoProvisionado>().WithMany().HasForeignKey(v => v.RecursoId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    /// <summary>
    /// A conversa e os comandos remotos (fase 2 do controle remoto): o comando com o estado, a resposta do dev.kit, a fala do
    /// chat do dev.kit e o evento do SSE. No Azure SQL as tabelas vêm de api/scripts/sqlserver/Conversa.sql. O usuário apagado leva a conversa dele.
    /// </summary>
    private static void ConfigurarConversa(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ComandoRemoto>(e =>
        {
            e.ToTable("ComandosRemotos");
            e.Property(c => c.ComandoId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(c => c.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(c => c.Tipo).HasMaxLength(20);
            e.Property(c => c.Texto).HasMaxLength(Contracts.V1.ConversaV1.TamanhoMaximoDoTexto);
            e.Property(c => c.Dispositivo).HasMaxLength(20);
            e.Property(c => c.Estado).HasMaxLength(20);
            e.Property(c => c.Erro).HasMaxLength(RegrasDaProvisao.TamanhoMaximoDoErro);
            // (correções do board remoto) O fluxo escolhido no chat; no Azure SQL a coluna vem de api/scripts/sqlserver/BoardRemoto.sql.
            e.Property(c => c.Contexto).HasDefaultValue("");
            // O id viaja na fila: único por usuário, e o reenvio com ele devolve o mesmo comando.
            e.HasIndex(c => new { c.UsuarioId, c.ComandoId }).IsUnique();
            // O histórico por máquina e o limite por hora.
            e.HasIndex(c => new { c.UsuarioId, c.MaquinaId, c.CriadoEmUtc });
            e.HasIndex(c => new { c.UsuarioId, c.CriadoEmUtc });
            // O TTL: os que aguardam a entrega, pelo fim dele.
            e.HasIndex(c => new { c.Estado, c.ExpiraEmUtc });
            e.HasOne<Usuario>().WithMany().HasForeignKey(c => c.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RespostaRemota>(e =>
        {
            e.ToTable("RespostasRemotas");
            e.Property(r => r.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(r => r.RespostaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(r => r.ComandoId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(r => r.Tipo).HasMaxLength(20);
            e.Property(r => r.Texto).HasMaxLength(Contracts.V1.ConversaV1.TamanhoMaximoDoTexto);
            // O reenvio do dev.kit não duplica a resposta.
            e.HasIndex(r => new { r.UsuarioId, r.MaquinaId, r.RespostaId }).IsUnique();
            e.HasIndex(r => new { r.UsuarioId, r.MaquinaId, r.RecebidaEmUtc });
            e.HasIndex(r => r.RecebidaEmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(r => r.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<FalaRemota>(e =>
        {
            e.ToTable("FalasRemotas");
            e.Property(f => f.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(f => f.FalaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(f => f.Autor).HasMaxLength(20);
            e.Property(f => f.Origem).HasMaxLength(20);
            e.Property(f => f.Texto).HasMaxLength(Contracts.V1.ConversaV1.TamanhoMaximoDoTexto);
            e.Property(f => f.ComandoId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            // (correções do board remoto) As imagens da fala; no Azure SQL a coluna vem de api/scripts/sqlserver/BoardRemoto.sql.
            e.Property(f => f.Anexos).HasDefaultValue("");
            // (semana 7) A task da fala; no Azure SQL a coluna e o índice vêm de api/scripts/sqlserver/ConversaDaTask.sql.
            e.Property(f => f.Sessao).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId).HasDefaultValue("");
            // O reenvio do dev.kit não duplica a fala.
            e.HasIndex(f => new { f.UsuarioId, f.MaquinaId, f.FalaId }).IsUnique();
            // O histórico por máquina, na ordem em que foram ditas.
            e.HasIndex(f => new { f.UsuarioId, f.MaquinaId, f.DitaEmUtc });
            // A conversa de uma task, na mesma ordem.
            e.HasIndex(f => new { f.UsuarioId, f.MaquinaId, f.Sessao, f.DitaEmUtc });
            e.HasIndex(f => f.RecebidaEmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(f => f.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<EventoDaConversa>(e =>
        {
            e.ToTable("EventosDaConversa");
            e.Property(v => v.MaquinaId).HasMaxLength(Contracts.V1.RemotoV1.TamanhoMaximoDoId);
            e.Property(v => v.Tipo).HasMaxLength(20);
            // O SSE lê os do usuário depois do último id visto.
            e.HasIndex(v => new { v.UsuarioId, v.Id });
            e.HasIndex(v => v.EmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(v => v.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurarDecisoes(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AutenticadorDoUsuario>(e =>
        {
            e.ToTable("Autenticadores"); e.HasKey(a => a.UsuarioId);
            e.Property(a => a.SegredoProtegido).HasMaxLength(1000);
            e.HasOne<Usuario>().WithOne().HasForeignKey<AutenticadorDoUsuario>(a => a.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<RespostaDaDecisao>(e =>
        {
            e.ToTable("RespostasDasDecisoes");
            e.Property(r => r.MaquinaId).HasMaxLength(64); e.Property(r => r.PendenciaId).HasMaxLength(64);
            e.Property(r => r.SnapshotId).HasMaxLength(64); e.Property(r => r.Acao).HasMaxLength(20);
            e.Property(r => r.Opcao).HasMaxLength(200); e.Property(r => r.Origem).HasMaxLength(300);
            e.Property(r => r.Destino).HasMaxLength(300); e.Property(r => r.Sha).HasMaxLength(40);
            e.Property(r => r.Estado).HasMaxLength(20);
            // (controle-v4, item 3) O dispositivo da decisão; no Azure SQL a coluna vem de api/scripts/sqlserver/BoardRemoto.sql.
            e.Property(r => r.Dispositivo).HasMaxLength(20);
            e.HasIndex(r => new { r.UsuarioId, r.MaquinaId, r.PendenciaId, r.SnapshotId }).IsUnique().HasFilter("[Estado] <> 'vencida'");
            e.HasIndex(r => new { r.UsuarioId, r.MaquinaId, r.Estado });
            e.HasOne<Usuario>().WithMany().HasForeignKey(r => r.UsuarioId).OnDelete(DeleteBehavior.Restrict);
        });

        // (correções do board remoto) Os cards fechados no site; no Azure SQL a tabela vem de api/scripts/sqlserver/BoardRemoto.sql.
        modelBuilder.Entity<PendenciaDispensada>(e =>
        {
            e.ToTable("PendenciasDispensadas");
            e.Property(d => d.MaquinaId).HasMaxLength(64); e.Property(d => d.PendenciaId).HasMaxLength(64);
            e.HasIndex(d => new { d.UsuarioId, d.MaquinaId, d.PendenciaId }).IsUnique();
            e.HasOne<Usuario>().WithMany().HasForeignKey(d => d.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    private static void ConfigurarPush(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AssinaturaDoPush>(e =>
        {
            e.ToTable("AssinaturasDoPush");
            e.Property(a => a.Id).HasMaxLength(32);
            e.Property(a => a.EndpointHash).HasMaxLength(64);
            e.Property(a => a.DadosProtegidos).HasMaxLength(5000);
            e.Property(a => a.ChavePublicaServidor).HasMaxLength(87);
            e.HasIndex(a => a.EndpointHash).IsUnique();
            e.HasIndex(a => a.UsuarioId);
            e.HasIndex(a => a.VerificadaEmUtc);
            e.HasIndex(a => a.AtualizadaEmUtc);
            e.HasOne<Usuario>().WithMany().HasForeignKey(a => a.UsuarioId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<EntregaDoPush>(e =>
        {
            e.ToTable("EntregasDoPush");
            e.Property(x => x.Id).HasMaxLength(32); e.Property(x => x.AssinaturaId).HasMaxLength(32);
            e.Property(x => x.MaquinaId).HasMaxLength(64); e.Property(x => x.PendenciaId).HasMaxLength(64);
            e.Property(x => x.SnapshotId).HasMaxLength(64); e.Property(x => x.Estado).HasMaxLength(20);
            e.Property(x => x.Reserva).HasMaxLength(32);
            e.HasIndex(x => new { x.AssinaturaId, x.MaquinaId, x.PendenciaId, x.SnapshotId }).IsUnique();
            e.HasIndex(x => new { x.Estado, x.ProximaTentativaUtc });
            e.HasIndex(x => x.CriadaEmUtc);
            e.HasOne<AssinaturaDoPush>().WithMany().HasForeignKey(x => x.AssinaturaId).OnDelete(DeleteBehavior.Cascade);
        });
    }

    /// <summary>A data UTC lida do banco (o provider devolve <see cref="DateTimeKind.Unspecified"/>).</summary>
    public static DateTimeOffset Utc(DateTime data) => new(DateTime.SpecifyKind(data, DateTimeKind.Utc));
}
