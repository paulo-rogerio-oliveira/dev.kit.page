-- A troca da forma de pagamento da assinatura (projeto assinaturas-e-leads, item 11) no Azure SQL:
--   * TrocasDeForma guarda cada troca: quem pediu, de qual para qual, quando e como terminou. O índice único deixa uma aberta por
--     assinatura. Do cartão, só a bandeira e o final: ele é digitado na página do Asaas;
--   * FormasDaAssinatura ganha a bandeira do cartão, as tentativas e o erro da remoção no Asaas (a pendência que o admin vê) e o
--     pedido de acertar a data da próxima cobrança;
--   * ComprasDePagamento ganha a TrocaId: a troca que abriu a página do cartão.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration TrocasDeForma do SQLite e só acrescenta uma tabela e
-- colunas nulas ou com padrão: a API anterior convive com ele. Rode-o DEPOIS do Assinaturas.sql e ANTES da API que troca a forma,
-- pelo job sql dos workflows (aplicar_sql); sem ele, a conta, a compra e o webhook respondem 500, e a verificação do esquema na
-- subida aponta a tabela, as colunas e este script.

-- O índice filtrado de TrocasDeForma exige esta opção, que o sqlcmd do Windows deixa desligada.
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'[dbo].[TrocasDeForma]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[TrocasDeForma] (
        [Id] bigint NOT NULL IDENTITY,
        [AssinaturaId] bigint NOT NULL,
        [De] nvarchar(20) NOT NULL,
        [Para] nvarchar(20) NOT NULL,
        [DaFormaId] bigint NOT NULL,
        [ParaFormaId] bigint NULL,
        [Situacao] nvarchar(20) NOT NULL,
        [PedidaPor] nvarchar(100) NOT NULL,
        [Compra] nvarchar(32) NOT NULL,
        [PeriodoAteUtc] datetime2 NOT NULL,
        [IniciadaEmUtc] datetime2 NOT NULL,
        [ExpiraEmUtc] datetime2 NULL,
        [CartaoInformadoEmUtc] datetime2 NULL,
        [BandeiraDoCartao] nvarchar(20) NOT NULL,
        [FinalDoCartao] nvarchar(4) NOT NULL,
        [EncerradaEmUtc] datetime2 NULL,
        CONSTRAINT [PK_TrocasDeForma] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_TrocasDeForma_Assinaturas_AssinaturaId] FOREIGN KEY ([AssinaturaId]) REFERENCES [dbo].[Assinaturas] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_TrocasDeForma_AssinaturaId] ON [dbo].[TrocasDeForma] ([AssinaturaId]) WHERE [EncerradaEmUtc] IS NULL;
END
GO

IF COL_LENGTH(N'[dbo].[FormasDaAssinatura]', N'BandeiraDoCartao') IS NULL
    ALTER TABLE [dbo].[FormasDaAssinatura] ADD [BandeiraDoCartao] nvarchar(20) NOT NULL CONSTRAINT [DF_FormasDaAssinatura_BandeiraDoCartao] DEFAULT N'';
GO

IF COL_LENGTH(N'[dbo].[FormasDaAssinatura]', N'TentativasDeRemocao') IS NULL
    ALTER TABLE [dbo].[FormasDaAssinatura] ADD [TentativasDeRemocao] int NOT NULL CONSTRAINT [DF_FormasDaAssinatura_TentativasDeRemocao] DEFAULT 0;
GO

IF COL_LENGTH(N'[dbo].[FormasDaAssinatura]', N'ErroDaRemocao') IS NULL
    ALTER TABLE [dbo].[FormasDaAssinatura] ADD [ErroDaRemocao] nvarchar(300) NOT NULL CONSTRAINT [DF_FormasDaAssinatura_ErroDaRemocao] DEFAULT N'';
GO

IF COL_LENGTH(N'[dbo].[FormasDaAssinatura]', N'AjustePedidoEmUtc') IS NULL
    ALTER TABLE [dbo].[FormasDaAssinatura] ADD [AjustePedidoEmUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'TrocaId') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [TrocaId] bigint NULL;
GO

IF INDEXPROPERTY(OBJECT_ID(N'[dbo].[ComprasDePagamento]'), N'IX_ComprasDePagamento_TrocaId', 'IndexID') IS NULL
    CREATE INDEX [IX_ComprasDePagamento_TrocaId] ON [dbo].[ComprasDePagamento] ([TrocaId]);
GO
