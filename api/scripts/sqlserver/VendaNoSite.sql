-- A Venda no site (projeto bugs-v9, item 3) no Azure SQL:
--   * VendaNoSite guarda o plano (basico, pro) ou a forma de pagamento (pix, cartao) que o admin tirou ou devolveu à venda no
--     site, com quem gravou e quando. Nasce VAZIA: sem linha, tudo continua à venda, como antes deste recurso. Desligar tira da
--     landing e do /comprar e recusa a compra nova; a assinatura que já existe renova, troca a forma e mantém o acesso.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration VendaNoSite do SQLite e só acrescenta: nada
-- existente é apagado ou mudado. Aplique-o pelo job sql (aplicar_sql) ANTES da API com /api/planos/venda; sem ele, tudo continua
-- à venda, só a gravação da Venda no site responde 409 com este script, e a verificação do esquema na subida aponta a tabela.

IF OBJECT_ID(N'[dbo].[VendaNoSite]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[VendaNoSite] (
        [Id] int NOT NULL IDENTITY,
        [Tipo] nvarchar(10) NOT NULL,
        [Chave] nvarchar(20) NOT NULL,
        [Ligado] bit NOT NULL,
        [AlteradoEmUtc] datetime2 NOT NULL,
        [AlteradoPor] nvarchar(100) NOT NULL,
        CONSTRAINT [PK_VendaNoSite] PRIMARY KEY ([Id])
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_VendaNoSite_Tipo_Chave' AND object_id = OBJECT_ID(N'[dbo].[VendaNoSite]'))
    CREATE UNIQUE INDEX [IX_VendaNoSite_Tipo_Chave] ON [dbo].[VendaNoSite] ([Tipo], [Chave]);
GO
