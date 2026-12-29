using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// A Venda no site (bugs-v9, item 3): a tabela <c>VendaNoSite</c>, com o plano ou a forma que o admin tirou ou devolveu à venda, quem
/// gravou e quando. Nasce VAZIA — sem linha, tudo continua à venda, como antes — e só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261229120000_VendaNoSite")]
public sealed class VendaNoSiteMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("VendaNoSite", t => new
        {
            Id = t.Column<int>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Tipo = t.Column<string>(type: "TEXT", maxLength: 10, nullable: false),
            Chave = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Ligado = t.Column<bool>(type: "INTEGER", nullable: false),
            AlteradoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AlteradoPor = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
        }, constraints: t => t.PrimaryKey("PK_VendaNoSite", x => x.Id));
        m.CreateIndex("IX_VendaNoSite_Tipo_Chave", "VendaNoSite", ["Tipo", "Chave"], unique: true);
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("VendaNoSite");
}
