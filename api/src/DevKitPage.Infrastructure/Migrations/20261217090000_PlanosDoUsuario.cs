using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// Os planos do usuário e os preços (projeto sync, item 1): o <c>Plano</c> de cada usuário — os que já existem ficam no
/// <c>basico</c>, o padrão —, a auditoria da troca e a tabela dos preços por plano e periodicidade, vazia até o admin gravar.
/// Nada é apagado: os projetos e o design de quem fica no Básico continuam guardados.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261217090000_PlanosDoUsuario")]
public sealed class PlanosDoUsuarioMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<string>("Plano", "Usuarios", type: "TEXT", maxLength: 20, nullable: false, defaultValue: "basico");
        m.AddColumn<DateTime>("PlanoAlteradoEmUtc", "Usuarios", type: "TEXT", nullable: true);
        m.AddColumn<string>("PlanoAlteradoPor", "Usuarios", type: "TEXT", maxLength: 100, nullable: false, defaultValue: "");
        m.CreateTable("PrecosDosPlanos", t => new
        {
            Id = t.Column<int>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Plano = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Periodicidade = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Valor = t.Column<decimal>(type: "TEXT", precision: 12, scale: 2, nullable: false),
            AlteradoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AlteradoPor = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
        }, constraints: t => t.PrimaryKey("PK_PrecosDosPlanos", x => x.Id));
        m.CreateIndex("IX_PrecosDosPlanos_Plano_Periodicidade", "PrecosDosPlanos", ["Plano", "Periodicidade"], unique: true);
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropTable("PrecosDosPlanos");
        m.DropColumn("PlanoAlteradoPor", "Usuarios");
        m.DropColumn("PlanoAlteradoEmUtc", "Usuarios");
        m.DropColumn("Plano", "Usuarios");
    }
}
