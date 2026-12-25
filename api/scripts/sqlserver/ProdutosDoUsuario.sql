-- Os produtos do usuário (projeto login-sinc, item 1) no Azure SQL:
--   * ProdutosDoUsuario guarda cada produto sincronizado por um usuário do Pro (GET e PUT /api/produtos): o nome, as Rules de
--     produto num documento JSON, a versão da concorrência e a marca de remoção, que leva a exclusão às outras máquinas dele.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration ProdutosDoUsuario do SQLite e só acrescenta:
-- nada existente é apagado ou mudado. Aplique-o pelo job sql do main_devkit.yml (aplicar_sql) ANTES da API com as rotas de
-- produtos; sem ele, a verificação do esquema na subida aponta a tabela e este script.

IF OBJECT_ID(N'[dbo].[ProdutosDoUsuario]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ProdutosDoUsuario] (
        [Id] bigint NOT NULL IDENTITY,
        [UsuarioId] int NOT NULL,
        [Chave] nvarchar(80) NOT NULL,
        [Nome] nvarchar(80) NOT NULL,
        [Rules] nvarchar(max) NOT NULL,
        [Removido] bit NOT NULL,
        [Versao] int NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        [AtualizadoEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_ProdutosDoUsuario] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_ProdutosDoUsuario_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_ProdutosDoUsuario_UsuarioId_Chave] ON [dbo].[ProdutosDoUsuario] ([UsuarioId], [Chave]);
    CREATE INDEX [IX_ProdutosDoUsuario_UsuarioId_AtualizadoEmUtc] ON [dbo].[ProdutosDoUsuario] ([UsuarioId], [AtualizadoEmUtc]);
END
GO
