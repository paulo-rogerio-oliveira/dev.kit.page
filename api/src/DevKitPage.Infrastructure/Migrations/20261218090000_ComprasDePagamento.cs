using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// As compras pelo gateway Asaas (pagamento-asaas, item 1): a tabela <c>ComprasDePagamento</c>, com o código aleatório que a
/// tela acompanha e que vai como <c>externalReference</c> da cobrança, o comprador, o plano e o preço cobrados, a forma, a
/// cobrança no Asaas e a situação que o webhook atualiza. Só acrescenta: nada existente muda.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261218090000_ComprasDePagamento")]
public sealed class ComprasDePagamentoMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("ComprasDePagamento", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            Codigo = t.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
            Gateway = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Email = t.Column<string>(type: "TEXT", maxLength: 254, nullable: false),
            Nome = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            Documento = t.Column<string>(type: "TEXT", maxLength: 14, nullable: false),
            Telefone = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Plano = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Periodicidade = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Valor = t.Column<decimal>(type: "TEXT", precision: 12, scale: 2, nullable: false),
            Forma = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            Situacao = t.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
            ClienteExterno = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            CobrancaExterna = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            UrlDaFatura = t.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
            PixCopiaECola = t.Column<string>(type: "TEXT", maxLength: 1000, nullable: false),
            LinhaDigitavel = t.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
            UrlDoBoleto = t.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
            Vencimento = t.Column<DateTime>(type: "TEXT", nullable: true),
            CriadaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AtualizadaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            PagaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t => t.PrimaryKey("PK_ComprasDePagamento", x => x.Id));
        m.CreateIndex("IX_ComprasDePagamento_Codigo", "ComprasDePagamento", "Codigo", unique: true);
        m.CreateIndex("IX_ComprasDePagamento_CobrancaExterna", "ComprasDePagamento", "CobrancaExterna");
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("ComprasDePagamento");
}
