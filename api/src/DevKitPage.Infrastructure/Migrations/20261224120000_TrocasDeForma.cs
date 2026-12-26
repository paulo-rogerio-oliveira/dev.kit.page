using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// A troca da forma de pagamento (assinaturas-e-leads, item 11): <c>TrocasDeForma</c>, com uma aberta por assinatura; nas formas, a
/// bandeira do cartão e o que falta fazer no Asaas; nas compras, a troca que abriu a página do cartão. Só acrescenta.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261224120000_TrocasDeForma")]
public sealed class TrocasDeFormaMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("TrocasDeForma", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            AssinaturaId = t.Column<long>(type: "INTEGER", nullable: false),
            De = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Para = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            DaFormaId = t.Column<long>(type: "INTEGER", nullable: false),
            ParaFormaId = t.Column<long>(type: "INTEGER", nullable: true),
            Situacao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            PedidaPor = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Compra = t.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
            PeriodoAteUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            IniciadaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            ExpiraEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            CartaoInformadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
            BandeiraDoCartao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            FinalDoCartao = t.Column<string>(type: "TEXT", maxLength: 4, nullable: false),
            EncerradaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_TrocasDeForma", x => x.Id);
            t.ForeignKey("FK_TrocasDeForma_Assinaturas_AssinaturaId", x => x.AssinaturaId, "Assinaturas", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_TrocasDeForma_AssinaturaId", "TrocasDeForma", "AssinaturaId", unique: true, filter: "[EncerradaEmUtc] IS NULL");

        m.AddColumn<string>("BandeiraDoCartao", "FormasDaAssinatura", type: "TEXT", maxLength: 20, nullable: false, defaultValue: "");
        m.AddColumn<int>("TentativasDeRemocao", "FormasDaAssinatura", type: "INTEGER", nullable: false, defaultValue: 0);
        m.AddColumn<string>("ErroDaRemocao", "FormasDaAssinatura", type: "TEXT", maxLength: 300, nullable: false, defaultValue: "");
        m.AddColumn<DateTime>("AjustePedidoEmUtc", "FormasDaAssinatura", type: "TEXT", nullable: true);
        m.AddColumn<long>("TrocaId", "ComprasDePagamento", type: "INTEGER", nullable: true);
        m.CreateIndex("IX_ComprasDePagamento_TrocaId", "ComprasDePagamento", "TrocaId");
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropIndex("IX_ComprasDePagamento_TrocaId", "ComprasDePagamento");
        m.DropColumn("TrocaId", "ComprasDePagamento");
        foreach (var coluna in new[] { "AjustePedidoEmUtc", "ErroDaRemocao", "TentativasDeRemocao", "BandeiraDoCartao" })
            m.DropColumn(coluna, "FormasDaAssinatura");
        m.DropTable("TrocasDeForma");
    }
}
