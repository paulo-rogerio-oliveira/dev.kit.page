using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// Os leads (assinaturas-e-leads, item 5): as tabelas <c>Leads</c> e <c>LeadsExcluidos</c> e a <see cref="Carga"/> do que já existe.
/// Só acrescenta: nenhuma tabela anterior muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223180000_Leads")]
public sealed class LeadsMigration : Migration
{
    /// <summary>
    /// Os cadastros de teste, os pedidos de demonstração e os checkouts viram leads, um por e-mail. Só entra o que está gravado: a etapa
    /// sem registro fica nula, como o aceite do teste (não era guardado) e a origem. Insere apenas os e-mails que ainda não são leads,
    /// então rodar de novo não duplica nem mexe no que o admin escreveu. É a mesma carga de <c>api/scripts/sqlserver/Leads.sql</c>.
    /// </summary>
    public const string Carga = """
        WITH Fatos (Email, Etapa, Em, Nome, Empresa, Aceite) AS (
            SELECT lower(trim(p.Email)), 'demonstracao', p.RecebidoEmUtc, p.Nome, p.Empresa, p.ConsentimentoEmUtc FROM PedidosDeDemonstracao p
            UNION ALL
            -- O cadastro do teste cria a conta sem empresa; a compra dela cria a empresa individual depois. A conta que nasceu da compra
            -- nasce junto com a empresa, a do admin não tem e-mail e a da adesão recebeu o e-mail da adesão: nenhuma delas pediu o teste.
            SELECT lower(trim(u.Email)), 'teste', u.CriadoEmUtc, u.Nome, '', NULL
            FROM Usuarios u LEFT JOIN Empresas e ON e.Id = u.EmpresaId
            WHERE u.Email <> '' AND u.EhAdmin = 0 AND u.Papel = 'dev'
              AND (u.EmpresaId IS NULL OR (e.Individual = 1 AND e.CriadaEmUtc > u.CriadoEmUtc))
              AND NOT EXISTS (SELECT 1 FROM EnviosDeEmail a WHERE a.UsuarioId = u.Id AND a.Tipo = 'adesao')
            UNION ALL
            SELECT lower(trim(v.Destinatario)), 'teste', v.CriadoEmUtc, u.Nome, '', NULL FROM EnviosDeEmail v JOIN Usuarios u ON u.Id = v.UsuarioId WHERE v.Tipo = 'cadastro'
            UNION ALL
            SELECT lower(trim(v.Destinatario)), 'enviado', v.EnviadoEmUtc, '', '', NULL FROM EnviosDeEmail v WHERE v.Tipo = 'cadastro' AND v.EnviadoEmUtc IS NOT NULL
            UNION ALL
            SELECT lower(trim(v.Destinatario)), 'falhou', v.UltimaTentativaEmUtc, '', '', NULL FROM EnviosDeEmail v
            WHERE v.Tipo = 'cadastro' AND v.Situacao = 'falhou' AND v.UltimaTentativaEmUtc IS NOT NULL
            UNION ALL
            SELECT lower(trim(u.Email)), 'enviado', d.EnviadoEmUtc, '', '', NULL FROM LinksDeDownload d JOIN Usuarios u ON u.Id = d.UsuarioId WHERE d.EnviadoEmUtc IS NOT NULL
            UNION ALL
            SELECT lower(trim(u.Email)), 'abriu', d.AbertoEmUtc, '', '', NULL FROM LinksDeDownload d JOIN Usuarios u ON u.Id = d.UsuarioId WHERE d.AbertoEmUtc IS NOT NULL
            UNION ALL
            SELECT lower(trim(u.Email)), 'baixou', d.BaixadoEmUtc, '', '', NULL FROM LinksDeDownload d JOIN Usuarios u ON u.Id = d.UsuarioId WHERE d.BaixadoEmUtc IS NOT NULL
            UNION ALL
            -- A licença emitida para a conta: só o dev.kit instalado a pede. O último login não serve, porque também é o do site.
            SELECT lower(trim(u.Email)), 'entrou', l.EmitidaEmUtc, '', '', NULL FROM LicencasEmitidas l JOIN Usuarios u ON u.Id = l.UsuarioId
            UNION ALL
            SELECT lower(trim(c.Email)), 'iniciou', c.CriadaEmUtc, c.Nome, '', NULL FROM ComprasDePagamento c WHERE c.AssinaturaId IS NULL AND c.RenovaDeUtc IS NULL
            UNION ALL
            SELECT lower(trim(c.Email)), 'comprou', c.PagaEmUtc, '', '', NULL FROM ComprasDePagamento c
            WHERE c.AssinaturaId IS NULL AND c.RenovaDeUtc IS NULL AND c.PagaEmUtc IS NOT NULL
            UNION ALL
            SELECT lower(trim(u.Email)), 'cancelou', e.AssinaturaCanceladaEmUtc, '', '', NULL FROM Empresas e JOIN Usuarios u ON u.EmpresaId = e.Id
            WHERE e.Individual = 1 AND e.AssinaturaCanceladaEmUtc IS NOT NULL
        )
        INSERT INTO Leads (Email, Nome, Empresa, Origem, Midia, Campanha, Site, PediuDemonstracaoEmUtc, PediuTesteEmUtc, EmailFalhouEmUtc, EmailEnviadoEmUtc,
            AbriuLinkEmUtc, BaixouEmUtc, EntrouEmUtc, IniciouCompraEmUtc, ComprouEmUtc, CancelouEmUtc, AceiteDoTesteEmUtc, AceiteDaDemonstracaoEmUtc,
            Situacao, Anotacao, PrimeiroContatoEmUtc, UltimaAtividadeEmUtc)
        SELECT f.Email,
            substr(COALESCE(MAX(CASE WHEN f.Etapa = 'demonstracao' THEN NULLIF(f.Nome, '') END), MAX(CASE WHEN f.Etapa = 'teste' THEN NULLIF(f.Nome, '') END),
                MAX(CASE WHEN f.Etapa = 'iniciou' THEN NULLIF(f.Nome, '') END), ''), 1, 100),
            substr(COALESCE(MAX(NULLIF(f.Empresa, '')), ''), 1, 100), '', '', '', '',
            MIN(CASE WHEN f.Etapa = 'demonstracao' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'teste' THEN f.Em END),
            CASE WHEN MIN(CASE WHEN f.Etapa = 'enviado' THEN f.Em END) IS NULL THEN MAX(CASE WHEN f.Etapa = 'falhou' THEN f.Em END) END,
            MIN(CASE WHEN f.Etapa = 'enviado' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'abriu' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'baixou' THEN f.Em END),
            MIN(CASE WHEN f.Etapa = 'entrou' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'iniciou' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'comprou' THEN f.Em END),
            MAX(CASE WHEN f.Etapa = 'cancelou' THEN f.Em END), NULL, MIN(f.Aceite), 'novo', '',
            MIN(CASE WHEN f.Etapa IN ('demonstracao', 'teste', 'iniciou') THEN f.Em END), MAX(f.Em)
        FROM Fatos f
        WHERE f.Email <> '' AND NOT EXISTS (SELECT 1 FROM Leads x WHERE x.Email = f.Email)
        GROUP BY f.Email
        HAVING MIN(CASE WHEN f.Etapa IN ('demonstracao', 'teste', 'iniciou') THEN f.Em END) IS NOT NULL;
        """;

    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("Leads", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Email = t.Column<string>(type: "TEXT", maxLength: 254, nullable: false),
            Nome = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Empresa = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Origem = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Midia = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Campanha = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Site = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            PediuDemonstracaoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            PediuTesteEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            EmailFalhouEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            EmailEnviadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            AbriuLinkEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            BaixouEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            EntrouEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            IniciouCompraEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            ComprouEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            CancelouEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            AceiteDoTesteEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            AceiteDaDemonstracaoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            Situacao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Anotacao = t.Column<string>(type: "TEXT", maxLength: 2000, nullable: false),
            PrimeiroContatoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            UltimaAtividadeEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t => t.PrimaryKey("PK_Leads", x => x.Id));
        m.CreateIndex("IX_Leads_Email", "Leads", "Email", unique: true);
        m.CreateIndex("IX_Leads_PrimeiroContatoEmUtc", "Leads", "PrimeiroContatoEmUtc");
        m.CreateIndex("IX_Leads_UltimaAtividadeEmUtc", "Leads", "UltimaAtividadeEmUtc");

        m.CreateTable("LeadsExcluidos", t => new
        {
            EmailHash = t.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
            ExcluidoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t => t.PrimaryKey("PK_LeadsExcluidos", x => x.EmailHash));

        // Aqui a tabela acabou de nascer e ninguém foi excluído: só o script do Azure SQL, que roda de novo, confere os excluídos.
        m.Sql(Carga);
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropTable("LeadsExcluidos");
        m.DropTable("Leads");
    }
}
