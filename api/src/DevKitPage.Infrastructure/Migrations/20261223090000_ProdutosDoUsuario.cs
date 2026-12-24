using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// Os produtos do usuário (projeto login-sinc, item 1): a tabela <c>ProdutosDoUsuario</c>, com as Rules de cada produto num
/// documento, a versão e a marca de remoção. Só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223090000_ProdutosDoUsuario")]
public sealed class ProdutosDoUsuarioMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("ProdutosDoUsuario", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            Chave = t.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
            Nome = t.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
            Rules = t.Column<string>(type: "TEXT", nullable: false),
            Removido = t.Column<bool>(type: "INTEGER", nullable: false),
            Versao = t.Column<int>(type: "INTEGER", nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AtualizadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_ProdutosDoUsuario", x => x.Id);
            t.ForeignKey("FK_ProdutosDoUsuario_Usuarios_UsuarioId", x => x.UsuarioId, "Usuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_ProdutosDoUsuario_UsuarioId_Chave", "ProdutosDoUsuario", ["UsuarioId", "Chave"], unique: true);
        m.CreateIndex("IX_ProdutosDoUsuario_UsuarioId_AtualizadoEmUtc", "ProdutosDoUsuario", ["UsuarioId", "AtualizadoEmUtc"]);
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("ProdutosDoUsuario");
}
