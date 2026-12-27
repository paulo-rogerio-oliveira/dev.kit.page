using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// Os envios de e-mail (assinaturas-e-leads, item 1): a tabela <c>EnviosDeEmail</c>, com o destinatário, o tipo, a situação, as
/// tentativas, o último erro e as datas — sem o corpo nem o token do link. Só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223090000_EnviosDeEmail")]
public sealed class EnviosDeEmailMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("EnviosDeEmail", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            Destinatario = t.Column<string>(type: "TEXT", maxLength: 254, nullable: false),
            Tipo = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Situacao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Tentativas = t.Column<int>(type: "INTEGER", nullable: false),
            UltimoErro = t.Column<string>(type: "TEXT", maxLength: 300, nullable: false),
            Reserva = t.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            UltimaTentativaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            ProximaTentativaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            EnviadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_EnviosDeEmail", x => x.Id);
            t.ForeignKey("FK_EnviosDeEmail_Usuarios_UsuarioId", x => x.UsuarioId, "Usuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_EnviosDeEmail_ProximaTentativaEmUtc", "EnviosDeEmail", "ProximaTentativaEmUtc");
        m.CreateIndex("IX_EnviosDeEmail_CriadoEmUtc", "EnviosDeEmail", "CriadoEmUtc");
        m.CreateIndex("IX_EnviosDeEmail_UsuarioId_Tipo", "EnviosDeEmail", ["UsuarioId", "Tipo"]);
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("EnviosDeEmail");
}
