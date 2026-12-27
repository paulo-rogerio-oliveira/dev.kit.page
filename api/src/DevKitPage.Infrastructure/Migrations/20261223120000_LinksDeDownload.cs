using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// O link de baixar o teste (assinaturas-e-leads, item 4): a tabela <c>LinksDeDownload</c>, com o hash do token, a validade, os
/// downloads gastos e as datas do envio, da abertura e do download. Só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223120000_LinksDeDownload")]
public sealed class LinksDeDownloadMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("LinksDeDownload", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            TokenHash = t.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            ExpiraEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            EnviadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            AbertoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            Downloads = t.Column<int>(type: "INTEGER", nullable: false),
            BaixadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            SubstituidoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_LinksDeDownload", x => x.Id);
            t.ForeignKey("FK_LinksDeDownload_Usuarios_UsuarioId", x => x.UsuarioId, "Usuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_LinksDeDownload_TokenHash", "LinksDeDownload", "TokenHash", unique: true);
        m.CreateIndex("IX_LinksDeDownload_UsuarioId", "LinksDeDownload", "UsuarioId");
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("LinksDeDownload");
}
