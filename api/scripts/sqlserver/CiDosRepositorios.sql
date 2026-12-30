-- O CI dos repositórios (projeto funcionamento-workflow, item 3) no Azure SQL:
--   * CiDosRepositorios guarda, por empresa ou, sem empresa, por usuário (Espaco), e por repositório (Chave), a última leitura
--     do CI que o dev.kit fez no GitHub (os nomes dos workflows, a hora e o que mudou) e o ajuste da equipe, com versão e
--     autor. Nenhum conteúdo de workflow, log ou segredo.
-- O CI usado no projeto vai no documento do projeto (ProjetosCompartilhados.Documento) e não precisa de coluna.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration CiDosRepositorios do SQLite e só acrescenta:
-- nada existente é apagado ou mudado. Aplique-o pelo job sql (aplicar_sql) ANTES da API com /api/repositorios/ci; sem ele, só
-- essas rotas respondem 503, o heartbeat não as anuncia e a verificação do esquema na subida aponta a tabela e este script.

IF OBJECT_ID(N'[dbo].[Empresas]', N'U') IS NULL
    THROW 50001, N'Rode antes Empresas.sql: falta a tabela Empresas.', 1;
GO

IF OBJECT_ID(N'[dbo].[CiDosRepositorios]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[CiDosRepositorios] (
        [Id] bigint NOT NULL IDENTITY,
        [Espaco] nvarchar(40) NOT NULL,
        [EmpresaId] int NULL,
        [Chave] nvarchar(400) NOT NULL,
        [Leitura] nvarchar(max) NULL,
        [LidaEmUtc] datetime2 NULL,
        [LeituraRecebidaEmUtc] datetime2 NULL,
        [LeituraAutorId] int NULL,
        [Ajuste] nvarchar(max) NULL,
        [AjusteVersao] int NOT NULL,
        [AjusteAutorId] int NULL,
        [AjustadoEmUtc] datetime2 NULL,
        CONSTRAINT [PK_CiDosRepositorios] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_CiDosRepositorios_Empresas_EmpresaId] FOREIGN KEY ([EmpresaId]) REFERENCES [dbo].[Empresas] ([Id]) ON DELETE CASCADE,
        CONSTRAINT [FK_CiDosRepositorios_Usuarios_LeituraAutorId] FOREIGN KEY ([LeituraAutorId]) REFERENCES [dbo].[Usuarios] ([Id]),
        CONSTRAINT [FK_CiDosRepositorios_Usuarios_AjusteAutorId] FOREIGN KEY ([AjusteAutorId]) REFERENCES [dbo].[Usuarios] ([Id])
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_CiDosRepositorios_Espaco_Chave' AND object_id = OBJECT_ID(N'[dbo].[CiDosRepositorios]'))
    CREATE UNIQUE INDEX [IX_CiDosRepositorios_Espaco_Chave] ON [dbo].[CiDosRepositorios] ([Espaco], [Chave]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_CiDosRepositorios_EmpresaId' AND object_id = OBJECT_ID(N'[dbo].[CiDosRepositorios]'))
    CREATE INDEX [IX_CiDosRepositorios_EmpresaId] ON [dbo].[CiDosRepositorios] ([EmpresaId]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_CiDosRepositorios_LeituraAutorId' AND object_id = OBJECT_ID(N'[dbo].[CiDosRepositorios]'))
    CREATE INDEX [IX_CiDosRepositorios_LeituraAutorId] ON [dbo].[CiDosRepositorios] ([LeituraAutorId]);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_CiDosRepositorios_AjusteAutorId' AND object_id = OBJECT_ID(N'[dbo].[CiDosRepositorios]'))
    CREATE INDEX [IX_CiDosRepositorios_AjusteAutorId] ON [dbo].[CiDosRepositorios] ([AjusteAutorId]);
GO
