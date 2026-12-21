-- As compras pelo gateway Asaas (pagamento-asaas, item 1) no Azure SQL:
--   * ComprasDePagamento guarda cada checkout feito no Asaas: o código aleatório que a tela acompanha (e que vai como
--     externalReference da cobrança), o comprador, o plano e o preço cobrados, a forma (pix, boleto, cartao), o cliente e a
--     cobrança no Asaas e a situação que o webhook atualiza (pendente, paga, vencida, estornada, cancelada).
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration ComprasDePagamento do SQLite e só acrescenta:
-- nada existente é apagado ou mudado. Aplique-o pelo job sql do main_devkit.yml (aplicar_sql) ANTES da API com o checkout do
-- Asaas; sem ele, a verificação do esquema na subida aponta a tabela e este script.

IF OBJECT_ID(N'[dbo].[ComprasDePagamento]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ComprasDePagamento] (
        [Id] bigint NOT NULL IDENTITY,
        [Codigo] nvarchar(32) NOT NULL,
        [Gateway] nvarchar(20) NOT NULL,
        [Email] nvarchar(254) NOT NULL,
        [Nome] nvarchar(100) NOT NULL,
        [Documento] nvarchar(14) NOT NULL,
        [Telefone] nvarchar(20) NOT NULL,
        [Plano] nvarchar(20) NOT NULL,
        [Periodicidade] nvarchar(20) NOT NULL,
        [Valor] decimal(12,2) NOT NULL,
        [Forma] nvarchar(20) NOT NULL,
        [Situacao] nvarchar(20) NOT NULL,
        [ClienteExterno] nvarchar(100) NOT NULL,
        [CobrancaExterna] nvarchar(100) NOT NULL,
        [UrlDaFatura] nvarchar(500) NOT NULL,
        [PixCopiaECola] nvarchar(1000) NOT NULL,
        [LinhaDigitavel] nvarchar(100) NOT NULL,
        [UrlDoBoleto] nvarchar(500) NOT NULL,
        [Vencimento] datetime2 NULL,
        [CriadaEmUtc] datetime2 NOT NULL,
        [AtualizadaEmUtc] datetime2 NOT NULL,
        [PagaEmUtc] datetime2 NULL,
        CONSTRAINT [PK_ComprasDePagamento] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_ComprasDePagamento_Codigo] ON [dbo].[ComprasDePagamento] ([Codigo]);
    CREATE INDEX [IX_ComprasDePagamento_CobrancaExterna] ON [dbo].[ComprasDePagamento] ([CobrancaExterna]);
END
GO
