using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// O CI dos repositórios (projeto funcionamento-workflow, item 3): a tabela <c>CiDosRepositorios</c>, com a última leitura e o
/// ajuste da equipe por empresa ou, sem empresa, por usuário. Só acrescenta: nada existente muda. O CI usado no projeto vai no
/// documento do projeto, sem coluna.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261225230000_CiDosRepositorios")]
public sealed class CiDosRepositoriosMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("CiDosRepositorios", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Espaco = t.Column<string>(type: "TEXT", maxLength: 40, nullable: false),
            EmpresaId = t.Column<int>(type: "INTEGER", nullable: true),
            Chave = t.Column<string>(type: "TEXT", maxLength: 400, nullable: false),
            Leitura = t.Column<string>(type: "TEXT", nullable: true),
            LidaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            LeituraRecebidaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            LeituraAutorId = t.Column<int>(type: "INTEGER", nullable: true),
            Ajuste = t.Column<string>(type: "TEXT", nullable: true),
            AjusteVersao = t.Column<int>(type: "INTEGER", nullable: false),
            AjusteAutorId = t.Column<int>(type: "INTEGER", nullable: true),
            AjustadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_CiDosRepositorios", x => x.Id);
            t.ForeignKey("FK_CiDosRepositorios_Empresas_EmpresaId", x => x.EmpresaId, "Empresas", "Id", onDelete: ReferentialAction.Cascade);
            t.ForeignKey("FK_CiDosRepositorios_Usuarios_LeituraAutorId", x => x.LeituraAutorId, "Usuarios", "Id", onDelete: ReferentialAction.Restrict);
            t.ForeignKey("FK_CiDosRepositorios_Usuarios_AjusteAutorId", x => x.AjusteAutorId, "Usuarios", "Id", onDelete: ReferentialAction.Restrict);
        });
        m.CreateIndex("IX_CiDosRepositorios_Espaco_Chave", "CiDosRepositorios", ["Espaco", "Chave"], unique: true);
        m.CreateIndex("IX_CiDosRepositorios_EmpresaId", "CiDosRepositorios", "EmpresaId");
        m.CreateIndex("IX_CiDosRepositorios_LeituraAutorId", "CiDosRepositorios", "LeituraAutorId");
        m.CreateIndex("IX_CiDosRepositorios_AjusteAutorId", "CiDosRepositorios", "AjusteAutorId");
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("CiDosRepositorios");
}
