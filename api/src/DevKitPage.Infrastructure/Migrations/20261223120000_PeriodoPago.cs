using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// O período pago (assinaturas-e-leads, item 2): até quando vai o que cada usuário comprou, quando ele definiu a senha e o que a
/// compra paga fez na conta. Só acrescenta, sem preencher: quem comprou antes fica com o fim nulo, que não corta o acesso, e
/// aparece ao admin em <c>GET /api/planos/sem-periodo</c>.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261223120000_PeriodoPago")]
public sealed class PeriodoPagoMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<DateTime>("PagoAteUtc", "Usuarios", type: "TEXT", nullable: true);
        m.AddColumn<DateTime>("ProPagoAteUtc", "Usuarios", type: "TEXT", nullable: true);
        m.AddColumn<DateTime>("SenhaDefinidaEmUtc", "Usuarios", type: "TEXT", nullable: true);
        m.AddColumn<string>("Ativacao", "ComprasDePagamento", type: "TEXT", maxLength: 20, nullable: false, defaultValue: "");
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropColumn("Ativacao", "ComprasDePagamento");
        m.DropColumn("SenhaDefinidaEmUtc", "Usuarios");
        m.DropColumn("ProPagoAteUtc", "Usuarios");
        m.DropColumn("PagoAteUtc", "Usuarios");
    }
}
