using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// A assinatura (assinaturas-e-leads, item 3): <c>Assinaturas</c>, as formas de renovação com o histórico, os avisos já pedidos, os
/// links do e-mail (só o hash do token) e, nas compras, o que as liga à assinatura. Só acrescenta: as compras de antes ficam com
/// <c>Recorrente</c> falso e não viram assinatura.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223150000_Assinaturas")]
public sealed class AssinaturasMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("Assinaturas", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            Plano = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Periodicidade = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Valor = t.Column<decimal>(type: "TEXT", precision: 12, scale: 2, nullable: false),
            Situacao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            ClienteExterno = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            PeriodoAteUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            CriadaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AtualizadaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            CanceladaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            CanceladaPor = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            MotivoDoCancelamento = t.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_Assinaturas", x => x.Id);
            t.ForeignKey("FK_Assinaturas_Usuarios_UsuarioId", x => x.UsuarioId, "Usuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_Assinaturas_UsuarioId", "Assinaturas", "UsuarioId", unique: true);
        m.CreateIndex("IX_Assinaturas_Situacao_PeriodoAteUtc", "Assinaturas", ["Situacao", "PeriodoAteUtc"]);

        m.CreateTable("FormasDaAssinatura", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            AssinaturaId = t.Column<long>(type: "INTEGER", nullable: false),
            Forma = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            AssinaturaExterna = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            FinalDoCartao = t.Column<string>(type: "TEXT", maxLength: 4, nullable: false),
            Compra = t.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
            InicioEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            FimEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            RemocaoPedidaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_FormasDaAssinatura", x => x.Id);
            t.ForeignKey("FK_FormasDaAssinatura_Assinaturas_AssinaturaId", x => x.AssinaturaId, "Assinaturas", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_FormasDaAssinatura_AssinaturaId", "FormasDaAssinatura", "AssinaturaId", unique: true, filter: "[FimEmUtc] IS NULL");
        m.CreateIndex("IX_FormasDaAssinatura_AssinaturaExterna", "FormasDaAssinatura", "AssinaturaExterna");

        m.CreateTable("AvisosDaAssinatura", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            AssinaturaId = t.Column<long>(type: "INTEGER", nullable: false),
            PeriodoAteUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            Tipo = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_AvisosDaAssinatura", x => x.Id);
            t.ForeignKey("FK_AvisosDaAssinatura_Assinaturas_AssinaturaId", x => x.AssinaturaId, "Assinaturas", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_AvisosDaAssinatura_AssinaturaId_PeriodoAteUtc_Tipo", "AvisosDaAssinatura", ["AssinaturaId", "PeriodoAteUtc", "Tipo"], unique: true);

        m.CreateTable("LinksDeRenovacao", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            AssinaturaId = t.Column<long>(type: "INTEGER", nullable: false),
            TokenHash = t.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
            PeriodoAteUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            ExpiraEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            RevogadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_LinksDeRenovacao", x => x.Id);
            t.ForeignKey("FK_LinksDeRenovacao_Assinaturas_AssinaturaId", x => x.AssinaturaId, "Assinaturas", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_LinksDeRenovacao_TokenHash", "LinksDeRenovacao", "TokenHash", unique: true);
        m.CreateIndex("IX_LinksDeRenovacao_AssinaturaId", "LinksDeRenovacao", "AssinaturaId");

        m.AddColumn<bool>("RenovacaoEncerrada", "Usuarios", type: "INTEGER", nullable: false, defaultValue: false);
        m.AddColumn<bool>("Recorrente", "ComprasDePagamento", type: "INTEGER", nullable: false, defaultValue: false);
        m.AddColumn<long>("AssinaturaId", "ComprasDePagamento", type: "INTEGER", nullable: true);
        m.AddColumn<DateTime>("RenovaDeUtc", "ComprasDePagamento", type: "TEXT", nullable: true);
        m.AddColumn<string>("CheckoutExterno", "ComprasDePagamento", type: "TEXT", maxLength: 100, nullable: false, defaultValue: "");
        m.AddColumn<string>("AssinaturaExterna", "ComprasDePagamento", type: "TEXT", maxLength: 100, nullable: false, defaultValue: "");
        m.AddColumn<DateTime>("RemocaoPedidaEmUtc", "ComprasDePagamento", type: "TEXT", nullable: true);
        m.CreateIndex("IX_ComprasDePagamento_AssinaturaExterna", "ComprasDePagamento", "AssinaturaExterna");
        m.CreateIndex("IX_ComprasDePagamento_AssinaturaId", "ComprasDePagamento", "AssinaturaId");
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropIndex("IX_ComprasDePagamento_AssinaturaId", "ComprasDePagamento");
        m.DropIndex("IX_ComprasDePagamento_AssinaturaExterna", "ComprasDePagamento");
        foreach (var coluna in new[] { "RemocaoPedidaEmUtc", "AssinaturaExterna", "CheckoutExterno", "RenovaDeUtc", "AssinaturaId", "Recorrente" })
            m.DropColumn(coluna, "ComprasDePagamento");
        m.DropColumn("RenovacaoEncerrada", "Usuarios");
        m.DropTable("LinksDeRenovacao");
        m.DropTable("AvisosDaAssinatura");
        m.DropTable("FormasDaAssinatura");
        m.DropTable("Assinaturas");
    }
}
