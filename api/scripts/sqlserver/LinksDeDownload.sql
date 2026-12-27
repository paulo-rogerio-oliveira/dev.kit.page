-- O link de baixar o teste do dev.kit (projeto assinaturas-e-leads, item 4) no Azure SQL:
--   * LinksDeDownload guarda cada link que vai no e-mail do cadastro: a conta, o HASH do token (nunca o token), a validade, os
--     downloads já começados e as datas do envio, da primeira abertura, do primeiro download completo e da troca por um mais novo.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration LinksDeDownload do SQLite e só acrescenta: nada
-- existente é apagado ou mudado, e a API anterior convive com a tabela nova. Aplique-o pelo job sql do deploy (aplicar_sql)
-- ANTES da API que baixa pelo link: sem a tabela, o e-mail do cadastro não sai (fica na fila do reenvio) e as rotas
-- /api/versoes/link respondem 500 (e a verificação do esquema na subida aponta este script).

IF OBJECT_ID(N'[dbo].[LinksDeDownload]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LinksDeDownload] (
        [Id] bigint NOT NULL IDENTITY,
        [UsuarioId] int NOT NULL,
        [TokenHash] nvarchar(64) NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        [ExpiraEmUtc] datetime2 NOT NULL,
        [EnviadoEmUtc] datetime2 NULL,
        [AbertoEmUtc] datetime2 NULL,
        [Downloads] int NOT NULL,
        [BaixadoEmUtc] datetime2 NULL,
        [SubstituidoEmUtc] datetime2 NULL,
        CONSTRAINT [PK_LinksDeDownload] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_LinksDeDownload_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX [IX_LinksDeDownload_TokenHash] ON [dbo].[LinksDeDownload] ([TokenHash]);
    CREATE INDEX [IX_LinksDeDownload_UsuarioId] ON [dbo].[LinksDeDownload] ([UsuarioId]);
END
GO
