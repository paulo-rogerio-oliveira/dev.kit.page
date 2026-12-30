using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DevKitPage.Infrastructure.Migrations;

/// <summary>
/// O projeto em outra máquina (new-sync, item 8): <c>EstadosDosProjetos</c> e <c>ExecucoesDosProjetos</c>, uma linha por projeto, e os
/// produtos do usuário com as Rules (<c>ProdutosDosUsuarios</c>, <c>RulesDosProdutos</c>). Só acrescenta. O limite novo da descrição do
/// item não muda a coluna aqui: o TEXT do SQLite não tem tamanho.
/// </summary>
[DbContext(typeof(DevKitPageDb))]
[Migration("20261226120000_ProjetoEmOutraMaquina")]
public sealed class ProjetoEmOutraMaquinaMigration : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("EstadosDosProjetos", t => new
        {
            ProjetoId = t.Column<long>(type: "INTEGER", nullable: false),
            Documento = t.Column<string>(type: "TEXT", nullable: false),
            Versao = t.Column<int>(type: "INTEGER", nullable: false),
            AtualizadoPorId = t.Column<int>(type: "INTEGER", nullable: false),
            AtualizadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_EstadosDosProjetos", x => x.ProjetoId);
            t.ForeignKey("FK_EstadosDosProjetos_ProjetosCompartilhados_ProjetoId", x => x.ProjetoId, "ProjetosCompartilhados", "Id", onDelete: ReferentialAction.Cascade);
        });

        m.CreateTable("ExecucoesDosProjetos", t => new
        {
            ProjetoId = t.Column<long>(type: "INTEGER", nullable: false),
            MaquinaId = t.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
            Apelido = t.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
            Versao = t.Column<int>(type: "INTEGER", nullable: false),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            DesdeEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_ExecucoesDosProjetos", x => x.ProjetoId);
            t.ForeignKey("FK_ExecucoesDosProjetos_ProjetosCompartilhados_ProjetoId", x => x.ProjetoId, "ProjetosCompartilhados", "Id", onDelete: ReferentialAction.Cascade);
        });

        m.CreateTable("ProdutosDosUsuarios", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            UsuarioId = t.Column<int>(type: "INTEGER", nullable: false),
            Nome = t.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
            NomeNormalizado = t.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
            Descricao = t.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
            Versao = t.Column<int>(type: "INTEGER", nullable: false),
            CriadoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            AlteradoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            ExcluidoEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_ProdutosDosUsuarios", x => x.Id);
            t.ForeignKey("FK_ProdutosDosUsuarios_Usuarios_UsuarioId", x => x.UsuarioId, "Usuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_ProdutosDosUsuarios_UsuarioId_NomeNormalizado", "ProdutosDosUsuarios", ["UsuarioId", "NomeNormalizado"], unique: true,
            filter: "[ExcluidoEmUtc] IS NULL");

        m.CreateTable("RulesDosProdutos", t => new
        {
            Id = t.Column<long>(type: "INTEGER", nullable: false).Annotation("Sqlite:Autoincrement", true),
            ProdutoId = t.Column<long>(type: "INTEGER", nullable: false),
            Chave = t.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
            Descricao = t.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
            Conteudo = t.Column<string>(type: "TEXT", nullable: false),
            Stack = t.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
            Repositorio = t.Column<string>(type: "TEXT", maxLength: 300, nullable: false),
            Obrigatoria = t.Column<bool>(type: "INTEGER", nullable: false),
            SomenteComWorkItem = t.Column<bool>(type: "INTEGER", nullable: false),
            InstrucaoDoAgente = t.Column<bool>(type: "INTEGER", nullable: false),
            Versao = t.Column<int>(type: "INTEGER", nullable: false),
            AlteradaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: false),
            ExcluidaEmUtc = t.Column<DateTime>(type: "TEXT", nullable: true),
        }, constraints: t =>
        {
            t.PrimaryKey("PK_RulesDosProdutos", x => x.Id);
            t.ForeignKey("FK_RulesDosProdutos_ProdutosDosUsuarios_ProdutoId", x => x.ProdutoId, "ProdutosDosUsuarios", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_RulesDosProdutos_ProdutoId_Chave", "RulesDosProdutos", ["ProdutoId", "Chave"], unique: true, filter: "[ExcluidaEmUtc] IS NULL");
    }

    protected override void Down(MigrationBuilder m)
    {
        foreach (var tabela in new[] { "RulesDosProdutos", "ProdutosDosUsuarios", "ExecucoesDosProjetos", "EstadosDosProjetos" })
            m.DropTable(tabela);
    }
}
