using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace DevKitPage.Infrastructure;

/// <summary>O que o banco recusou numa gravação, pelo código do provider: separa a corrida entre duas gravações do defeito.</summary>
internal static class ErrosDoBanco
{
    /// <summary>A gravação feriu a chave primária, um índice único ou uma chave estrangeira.</summary>
    public static bool ViolaIntegridade(DbUpdateException erro) => erro.InnerException switch
    {
        SqlException { Number: 547 or 2601 or 2627 } => true,
        SqliteException { SqliteErrorCode: 19 } => true,
        _ => false,
    };

    /// <summary>O texto não coube na coluna: a base ainda não recebeu o script que a aumenta. No SQLite não acontece.</summary>
    public static bool TextoNaoCabe(DbUpdateException erro) => erro.InnerException is SqlException { Number: 2628 or 8152 };
}
