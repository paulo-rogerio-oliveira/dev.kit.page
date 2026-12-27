using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>A Rule de produto que o dono desativa e guarda só no site (new-sync, item 11). As que já existem ficam ativas.</summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261227120000_RuleInativa")]
public sealed class RuleInativaMigration : Migration
{
    protected override void Up(MigrationBuilder m)
        => m.AddColumn<bool>("Ativa", "RulesDosProdutos", type: "INTEGER", nullable: false, defaultValue: true);

    protected override void Down(MigrationBuilder m) => m.DropColumn("Ativa", "RulesDosProdutos");
}
