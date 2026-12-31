-- As Novidades por versão (projeto termos, item 4) no Azure SQL:
--   * Novidades guarda o que cada versão do dev.kit traz (título, itens e previsão), se aparece no site, quando a versão saiu, se
--     outra mais nova já saiu, e quem alterou e quando. Uma linha por versão. A situação que o site mostra é calculada, não gravada.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration Novidades do SQLite e só acrescenta: nada
-- existente é apagado ou mudado. Aplique-o pelo job sql (aplicar_sql) ANTES da API com /api/novidades; sem ele, só as rotas de
-- Novidades respondem 503, e a verificação do esquema na subida aponta a tabela e este script.

IF OBJECT_ID(N'[dbo].[Novidades]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Novidades] (
        [Id] int NOT NULL IDENTITY,
        [Versao] nvarchar(11) NOT NULL,
        [Titulo] nvarchar(120) NOT NULL,
        [Previsao] nvarchar(60) NOT NULL,
        [Itens] nvarchar(max) NOT NULL,
        [NoSite] bit NOT NULL,
        [SaiuEmUtc] datetime2 NULL,
        [Superada] bit NOT NULL,
        [Revisao] int NOT NULL,
        [AlteradaEmUtc] datetime2 NOT NULL,
        [AlteradaPor] nvarchar(100) NOT NULL,
        CONSTRAINT [PK_Novidades] PRIMARY KEY ([Id])
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Novidades_Versao' AND object_id = OBJECT_ID(N'[dbo].[Novidades]'))
    CREATE UNIQUE INDEX [IX_Novidades_Versao] ON [dbo].[Novidades] ([Versao]);
GO
