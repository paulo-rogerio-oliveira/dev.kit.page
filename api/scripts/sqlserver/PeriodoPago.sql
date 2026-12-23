-- O período pago (assinaturas-e-leads, item 2) no Azure SQL:
--   * Usuarios ganha o PagoAteUtc (o fim do período pago, que a renovação da licença respeita), o ProPagoAteUtc (o fim do Pro
--     comprado; nulo no Pro dado pelo admin, que não vence) e o SenhaDefinidaEmUtc (quem já tem senha recebe a confirmação da
--     compra, e não outro link).
--   * ComprasDePagamento ganha a Ativacao (ativada | sem-ativacao): o que a compra paga fez na conta.
--
-- Quem comprou ANTES deste script não muda: as datas ficam nulas, que não cortam o acesso de ninguém, e o admin vê a lista em
-- GET /api/planos/sem-periodo e decide.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration PeriodoPago do SQLite e só acrescenta colunas nulas
-- ou com padrão: a API anterior convive com ele. Rode-o DEPOIS do PlanosDoUsuario.sql e do ComprasDePagamento.sql e ANTES da API
-- que grava o período, pelo job sql dos workflows (aplicar_sql); sem ele, a verificação do esquema na subida aponta as colunas e
-- este script.

IF COL_LENGTH(N'[dbo].[Usuarios]', N'PagoAteUtc') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [PagoAteUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[Usuarios]', N'ProPagoAteUtc') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [ProPagoAteUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[Usuarios]', N'SenhaDefinidaEmUtc') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [SenhaDefinidaEmUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[ComprasDePagamento]', N'Ativacao') IS NULL
    ALTER TABLE [dbo].[ComprasDePagamento] ADD [Ativacao] nvarchar(20) NOT NULL CONSTRAINT [DF_ComprasDePagamento_Ativacao] DEFAULT N'';
GO
