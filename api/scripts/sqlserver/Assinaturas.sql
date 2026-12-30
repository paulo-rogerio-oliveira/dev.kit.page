-- A assinatura e a renovação (projeto assinaturas-e-leads, item 3) no Azure SQL:
--   * Assinaturas guarda a assinatura de cada usuário: o plano, a periodicidade, o valor contratado, a situação (ativa | vencida |
--     cancelada), o cliente no Asaas, o fim do período pago e, no cancelamento, quando, por quem e o motivo;
--   * FormasDaAssinatura guarda a forma de renovação ativa (uma por assinatura, pelo índice único) e o histórico das anteriores;
--   * AvisosDaAssinatura guarda os e-mails da renovação já pedidos: o índice único por período faz cada um sair uma vez;
--   * LinksDeRenovacao guarda os links do e-mail do Pix: só o HASH do token, nunca o token;
--   * ComprasDePagamento ganha o que liga a cobrança à assinatura, e Usuarios ganha a RenovacaoEncerrada (quem cancelou não tem a
--     tolerância do atraso).
--
-- As compras de antes não viram assinatura: Recorrente nasce 0, e o período já pago delas não muda.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration Assinaturas do SQLite e só acrescenta tabelas e colunas
-- nulas ou com padrão: a API anterior convive com ele. Rode-o DEPOIS do ComprasDePagamento.sql e do PeriodoPago.sql e ANTES da API
-- que cria a assinatura, pelo job sql dos workflows (aplicar_sql); sem ele, a compra, o webhook e a conta respondem 500, e a
-- verificação do esquema na subida aponta as tabelas, as colunas e este script.

-- O índice filtrado de FormasDaAssinatura exige esta opção, que o sqlcmd do Windows deixa desligada.
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'[dbo].[Assinaturas]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Assinaturas] (
        [Id] bigint NOT NULL IDENTITY,
        [UsuarioId] int NOT NULL,
        [Plano] nvarchar(20) NOT NULL,
        [Periodicidade] nvarchar(20) NOT NULL,
        [Valor] decimal(12,2) NOT NULL,
        [Situacao] nvarchar(20) NOT NULL,
        [ClienteExterno] nvarchar(100) NOT NULL,
        [PeriodoAteUtc] datetime2 NULL,
        [CriadaEmUtc] datetime2 NOT NULL,
        [AtualizadaEmUtc] datetime2 NOT NULL,
        [CanceladaEmUtc] datetime2 NULL,
        [CanceladaPor] nvarchar(100) NOT NULL,
        [MotivoDoCancelamento] nvarchar(500) NOT NULL,
        CONSTRAINT [PK_Assinaturas] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Assinaturas_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_Assinaturas_UsuarioId] ON [dbo].[Assinaturas] ([UsuarioId]);
    CREATE INDEX [IX_Assinaturas_Situacao_PeriodoAteUtc] ON [dbo].[Assinaturas] ([Situacao], [PeriodoAteUtc]);
END
GO

IF OBJECT_ID(N'[dbo].[FormasDaAssinatura]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[FormasDaAssinatura] (
        [Id] bigint NOT NULL IDENTITY,
        [AssinaturaId] bigint NOT NULL,
        [Forma] nvarchar(20) NOT NULL,
        [AssinaturaExterna] nvarchar(100) NOT NULL,
        [FinalDoCartao] nvarchar(4) NOT NULL,
        [Compra] nvarchar(32) NOT NULL,
        [InicioEmUtc] datetime2 NOT NULL,
        [FimEmUtc] datetime2 NULL,
        [RemocaoPedidaEmUtc] datetime2 NULL,
        CONSTRAINT [PK_FormasDaAssinatura] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_FormasDaAssinatura_Assinaturas_AssinaturaId] FOREIGN KEY ([AssinaturaId]) REFERENCES [dbo].[Assinaturas] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_FormasDaAssinatura_AssinaturaId] ON [dbo].[FormasDaAssinatura] ([AssinaturaId]) WHERE [FimEmUtc] IS NULL;
    CREATE INDEX [IX_FormasDaAssinatura_AssinaturaExterna] ON [dbo].[FormasDaAssinatura] ([AssinaturaExterna]);
END
GO

IF OBJECT_ID(N'[dbo].[AvisosDaAssinatura]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[AvisosDaAssinatura] (
        [Id] bigint NOT NULL IDENTITY,
        [AssinaturaId] bigint NOT NULL,
        [PeriodoAteUtc] datetime2 NOT NULL,
        [Tipo] nvarchar(20) NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_AvisosDaAssinatura] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_AvisosDaAssinatura_Assinaturas_AssinaturaId] FOREIGN KEY ([AssinaturaId]) REFERENCES [dbo].[Assinaturas] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_AvisosDaAssinatura_AssinaturaId_PeriodoAteUtc_Tipo] ON [dbo].[AvisosDaAssinatura] ([AssinaturaId], [PeriodoAteUtc], [Tipo]);
END
GO

IF OBJECT_ID(N'[dbo].[LinksDeRenovacao]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LinksDeRenovacao] (
        [Id] bigint NOT NULL IDENTITY,
        [AssinaturaId] bigint NOT NULL,
        [TokenHash] nvarchar(64) NOT NULL,
        [PeriodoAteUtc] datetime2 NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        [ExpiraEmUtc] datetime2 NOT NULL,
        [RevogadoEmUtc] datetime2 NULL,
        CONSTRAINT [PK_LinksDeRenovacao] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_LinksDeRenovacao_Assinaturas_AssinaturaId] FOREIGN KEY ([AssinaturaId]) REFERENCES [dbo].[Assinaturas] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_LinksDeRenovacao_TokenHash] ON [dbo].[LinksDeRenovacao] ([TokenHash]);
    CREATE INDEX [IX_LinksDeRenovacao_AssinaturaId] ON [dbo].[LinksDeRenovacao] ([AssinaturaId]);
END
GO

IF COL_LENGTH(N'[dbo].[Usuarios]', N'RenovacaoEncerrada') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [RenovacaoEncerrada] bit NOT NULL CONSTRAINT [DF_Usuarios_RenovacaoEncerrada] DEFAULT 0;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'Recorrente') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [Recorrente] bit NOT NULL CONSTRAINT [DF_ComprasDePagamento_Recorrente] DEFAULT 0;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'AssinaturaId') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [AssinaturaId] bigint NULL;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'RenovaDeUtc') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [RenovaDeUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'CheckoutExterno') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [CheckoutExterno] nvarchar(100) NOT NULL CONSTRAINT [DF_ComprasDePagamento_CheckoutExterno] DEFAULT N'';
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'AssinaturaExterna') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [AssinaturaExterna] nvarchar(100) NOT NULL CONSTRAINT [DF_ComprasDePagamento_AssinaturaExterna] DEFAULT N'';
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'RemocaoPedidaEmUtc') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [RemocaoPedidaEmUtc] datetime2 NULL;
GO

IF INDEXPROPERTY(OBJECT_ID(N'[dbo].[ComprasDePagamento]'), N'IX_ComprasDePagamento_AssinaturaExterna', 'IndexID') IS NULL
    CREATE INDEX [IX_ComprasDePagamento_AssinaturaExterna] ON [dbo].[ComprasDePagamento] ([AssinaturaExterna]);
GO

IF INDEXPROPERTY(OBJECT_ID(N'[dbo].[ComprasDePagamento]'), N'IX_ComprasDePagamento_AssinaturaId', 'IndexID') IS NULL
    CREATE INDEX [IX_ComprasDePagamento_AssinaturaId] ON [dbo].[ComprasDePagamento] ([AssinaturaId]);
GO
