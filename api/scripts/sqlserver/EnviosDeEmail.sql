-- Os envios de e-mail (projeto assinaturas-e-leads, item 1) no Azure SQL:
--   * EnviosDeEmail guarda cada e-mail que a API tem de entregar: o usuário e o destinatário, o tipo (adesao, cadastro, link,
--     compra, teste), a situação (pendente, enviado, falhou), as tentativas, o último erro e as datas. O corpo e o token do
--     link NÃO são guardados: a nova tentativa gera um link novo.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha a migration EnviosDeEmail do SQLite e só acrescenta: nada
-- existente é apagado ou mudado, e a API anterior convive com a tabela nova. Aplique-o pelo job sql do deploy (aplicar_sql)
-- ANTES da API que registra os envios: sem a tabela, a adesão, o cadastro, o link de senha e a compra respondem 500 (e a
-- verificação do esquema na subida aponta este script).

IF OBJECT_ID(N'[dbo].[EnviosDeEmail]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[EnviosDeEmail] (
        [Id] bigint NOT NULL IDENTITY,
        [UsuarioId] int NOT NULL,
        [Destinatario] nvarchar(254) NOT NULL,
        [Tipo] nvarchar(20) NOT NULL,
        [Situacao] nvarchar(20) NOT NULL,
        [Tentativas] int NOT NULL,
        [UltimoErro] nvarchar(300) NOT NULL,
        [Reserva] nvarchar(32) NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        [UltimaTentativaEmUtc] datetime2 NULL,
        [ProximaTentativaEmUtc] datetime2 NULL,
        [EnviadoEmUtc] datetime2 NULL,
        CONSTRAINT [PK_EnviosDeEmail] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_EnviosDeEmail_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE
    );
    CREATE INDEX [IX_EnviosDeEmail_ProximaTentativaEmUtc] ON [dbo].[EnviosDeEmail] ([ProximaTentativaEmUtc]);
    CREATE INDEX [IX_EnviosDeEmail_CriadoEmUtc] ON [dbo].[EnviosDeEmail] ([CriadoEmUtc]);
    CREATE INDEX [IX_EnviosDeEmail_UsuarioId_Tipo] ON [dbo].[EnviosDeEmail] ([UsuarioId], [Tipo]);
END
GO
