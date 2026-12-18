-- Os planos do usuário e os preços (projeto sync, item 1) no Azure SQL:
--   * Usuarios ganha o Plano (basico | pro) e a auditoria da troca (PlanoAlteradoEmUtc, PlanoAlteradoPor). Os usuários que
--     já existem ficam no 'basico', o padrão — o admin acessa tudo qualquer que seja o plano, e passa ao Pro quem deve.
--   * PrecosDosPlanos guarda o preço de cada plano por periodicidade (mensal, anual), em reais, com quem gravou e quando.
--     Nasce VAZIA: o checkout do plano sem preço responde 409 (preco-indefinido) até o admin gravar os preços na aba Planos.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration PlanosDoUsuario do SQLite e só acrescenta: nada
-- é apagado, e os projetos e o design de quem fica no Básico continuam guardados (voltam a abrir no Pro). Aplique-o pelo job
-- sql do main_devkit.yml (aplicar_sql) ANTES da API que lê o plano; sem ele, a verificação do esquema na subida aponta as
-- colunas e este script.

IF COL_LENGTH(N'[dbo].[Usuarios]', N'Plano') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [Plano] nvarchar(20) NOT NULL CONSTRAINT [DF_Usuarios_Plano] DEFAULT N'basico';
GO

IF COL_LENGTH(N'[dbo].[Usuarios]', N'PlanoAlteradoEmUtc') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [PlanoAlteradoEmUtc] datetime2 NULL;
GO

IF COL_LENGTH(N'[dbo].[Usuarios]', N'PlanoAlteradoPor') IS NULL
    ALTER TABLE [dbo].[Usuarios] ADD [PlanoAlteradoPor] nvarchar(100) NOT NULL CONSTRAINT [DF_Usuarios_PlanoAlteradoPor] DEFAULT N'';
GO

IF OBJECT_ID(N'[dbo].[PrecosDosPlanos]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[PrecosDosPlanos] (
        [Id] int NOT NULL IDENTITY,
        [Plano] nvarchar(20) NOT NULL,
        [Periodicidade] nvarchar(20) NOT NULL,
        [Valor] decimal(12,2) NOT NULL,
        [AlteradoEmUtc] datetime2 NOT NULL,
        [AlteradoPor] nvarchar(100) NOT NULL,
        CONSTRAINT [PK_PrecosDosPlanos] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_PrecosDosPlanos_Plano_Periodicidade] ON [dbo].[PrecosDosPlanos] ([Plano], [Periodicidade]);
END
GO
