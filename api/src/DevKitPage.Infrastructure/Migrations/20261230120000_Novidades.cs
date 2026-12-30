using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// As Novidades por versão (termos, item 4): a tabela <c>Novidades</c>, uma linha por versão do dev.kit, com o que ela traz, se aparece
/// no site, quando saiu e quem alterou. Nasce vazia e só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261230120000_Novidades")]
public sealed class NovidadesMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("Novidades", t => new
        {
            Id = t.Column<int>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Versao = t.Column<string>(type: "TEXT", maxLength: 11, nullable: false),
            Titulo = t.Column<string>(type: "TEXT", maxLength: 120, nullable: false),
            Previsao = t.Column<string>(type: "TEXT", maxLength: 60, nullable: false),
            Itens = t.Column<string>(type: "TEXT", nullable: false),
            NoSite = t.Column<bool>(type: "INTEGER", nullable: false),
            SaiuEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            Superada = t.Column<bool>(type: "INTEGER", nullable: false),
            Revisao = t.Column<int>(type: "INTEGER", nullable: false),
            AlteradaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AlteradaPor = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
        }, constraints: t => t.PrimaryKey("PK_Novidades", x => x.Id));
        m.CreateIndex("IX_Novidades_Versao", "Novidades", "Versao", unique: true);
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("Novidades");
}
