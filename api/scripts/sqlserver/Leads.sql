-- Os leads (projeto assinaturas-e-leads, item 5) no Azure SQL:
--   * Leads guarda cada possível cliente, um por e-mail: o nome, a empresa, a origem da visita, a data de cada etapa até a compra, os
--     aceites dados, a situação e a anotação do admin. Nunca CPF, CNPJ, token nem senha;
--   * LeadsExcluidos guarda só o HASH do e-mail do lead que o admin excluiu, ou que a retenção apagou;
--   * a carga traz o que já existe: os cadastros de teste, os pedidos de demonstração e os checkouts.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente, espelha a migration Leads do SQLite e só acrescenta: nada existente é apagado ou mudado, e a API anterior
-- convive com as tabelas novas. Rode-o pelo job sql do deploy (aplicar_sql) ANTES da API que registra os leads: sem as tabelas, o
-- cadastro, o download e a compra seguem funcionando, mas nenhuma etapa é registrada e /api/admin/leads responde 500 (a verificação
-- do esquema na subida aponta este script). Vem depois de Us425, ComprasDePagamento, EnviosDeEmail, LinksDeDownload e Assinaturas.
--
-- Rodar de novo só acrescenta o e-mail que ainda não é um lead: não duplica, não muda o que o admin escreveu e não traz de volta o
-- excluído. A etapa sem registro fica nula; o aceite do teste e a origem não eram guardados antes, e ficam vazios.

IF OBJECT_ID(N'[dbo].[Leads]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Leads] (
        [Id] bigint NOT NULL IDENTITY,
        [Email] nvarchar(254) NOT NULL,
        [Nome] nvarchar(100) NOT NULL,
        [Empresa] nvarchar(100) NOT NULL,
        [Origem] nvarchar(100) NOT NULL,
        [Midia] nvarchar(100) NOT NULL,
        [Campanha] nvarchar(100) NOT NULL,
        [Site] nvarchar(100) NOT NULL,
        [PediuDemonstracaoEmUtc] datetime2 NULL,
        [PediuTesteEmUtc] datetime2 NULL,
        [EmailFalhouEmUtc] datetime2 NULL,
        [EmailEnviadoEmUtc] datetime2 NULL,
        [AbriuLinkEmUtc] datetime2 NULL,
        [BaixouEmUtc] datetime2 NULL,
        [EntrouEmUtc] datetime2 NULL,
        [IniciouCompraEmUtc] datetime2 NULL,
        [ComprouEmUtc] datetime2 NULL,
        [CancelouEmUtc] datetime2 NULL,
        [AceiteDoTesteEmUtc] datetime2 NULL,
        [AceiteDaDemonstracaoEmUtc] datetime2 NULL,
        [Situacao] nvarchar(20) NOT NULL,
        [Anotacao] nvarchar(2000) NOT NULL,
        [PrimeiroContatoEmUtc] datetime2 NOT NULL,
        [UltimaAtividadeEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_Leads] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_Leads_Email] ON [dbo].[Leads] ([Email]);
    CREATE INDEX [IX_Leads_PrimeiroContatoEmUtc] ON [dbo].[Leads] ([PrimeiroContatoEmUtc]);
    CREATE INDEX [IX_Leads_UltimaAtividadeEmUtc] ON [dbo].[Leads] ([UltimaAtividadeEmUtc]);
END
GO

IF OBJECT_ID(N'[dbo].[LeadsExcluidos]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LeadsExcluidos] (
        [EmailHash] nvarchar(64) NOT NULL,
        [ExcluidoEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_LeadsExcluidos] PRIMARY KEY ([EmailHash])
    );
END
GO

WITH Fatos (Email, Etapa, Em, Nome, Empresa, Aceite) AS (
    SELECT LOWER(LTRIM(RTRIM(p.Email))), 'demonstracao', p.RecebidoEmUtc, p.Nome, p.Empresa, p.ConsentimentoEmUtc FROM [dbo].[PedidosDeDemonstracao] p
    UNION ALL
    -- O cadastro do teste cria a conta sem empresa; a compra dela cria a empresa individual depois. A conta que nasceu da compra
    -- nasce junto com a empresa, a do admin não tem e-mail e a da adesão recebeu o e-mail da adesão: nenhuma delas pediu o teste.
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'teste', u.CriadoEmUtc, u.Nome, '', NULL
    FROM [dbo].[Usuarios] u LEFT JOIN [dbo].[Empresas] e ON e.Id = u.EmpresaId
    WHERE u.Email <> '' AND u.EhAdmin = 0 AND u.Papel = 'dev'
      AND (u.EmpresaId IS NULL OR (e.Individual = 1 AND e.CriadaEmUtc > u.CriadoEmUtc))
      AND NOT EXISTS (SELECT 1 FROM [dbo].[EnviosDeEmail] a WHERE a.UsuarioId = u.Id AND a.Tipo = 'adesao')
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(v.Destinatario))), 'teste', v.CriadoEmUtc, u.Nome, '', NULL FROM [dbo].[EnviosDeEmail] v JOIN [dbo].[Usuarios] u ON u.Id = v.UsuarioId WHERE v.Tipo = 'cadastro'
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(v.Destinatario))), 'enviado', v.EnviadoEmUtc, '', '', NULL FROM [dbo].[EnviosDeEmail] v WHERE v.Tipo = 'cadastro' AND v.EnviadoEmUtc IS NOT NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(v.Destinatario))), 'falhou', v.UltimaTentativaEmUtc, '', '', NULL FROM [dbo].[EnviosDeEmail] v
    WHERE v.Tipo = 'cadastro' AND v.Situacao = 'falhou' AND v.UltimaTentativaEmUtc IS NOT NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'enviado', d.EnviadoEmUtc, '', '', NULL FROM [dbo].[LinksDeDownload] d JOIN [dbo].[Usuarios] u ON u.Id = d.UsuarioId WHERE d.EnviadoEmUtc IS NOT NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'abriu', d.AbertoEmUtc, '', '', NULL FROM [dbo].[LinksDeDownload] d JOIN [dbo].[Usuarios] u ON u.Id = d.UsuarioId WHERE d.AbertoEmUtc IS NOT NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'baixou', d.BaixadoEmUtc, '', '', NULL FROM [dbo].[LinksDeDownload] d JOIN [dbo].[Usuarios] u ON u.Id = d.UsuarioId WHERE d.BaixadoEmUtc IS NOT NULL
    UNION ALL
    -- A licença emitida para a conta: só o dev.kit instalado a pede. O último login não serve, porque também é o do site.
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'entrou', l.EmitidaEmUtc, '', '', NULL FROM [dbo].[LicencasEmitidas] l JOIN [dbo].[Usuarios] u ON u.Id = l.UsuarioId
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(c.Email))), 'iniciou', c.CriadaEmUtc, c.Nome, '', NULL FROM [dbo].[ComprasDePagamento] c WHERE c.AssinaturaId IS NULL AND c.RenovaDeUtc IS NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(c.Email))), 'comprou', c.PagaEmUtc, '', '', NULL FROM [dbo].[ComprasDePagamento] c
    WHERE c.AssinaturaId IS NULL AND c.RenovaDeUtc IS NULL AND c.PagaEmUtc IS NOT NULL
    UNION ALL
    SELECT LOWER(LTRIM(RTRIM(u.Email))), 'cancelou', e.AssinaturaCanceladaEmUtc, '', '', NULL FROM [dbo].[Empresas] e JOIN [dbo].[Usuarios] u ON u.EmpresaId = e.Id
    WHERE e.Individual = 1 AND e.AssinaturaCanceladaEmUtc IS NOT NULL
)
INSERT INTO [dbo].[Leads] (Email, Nome, Empresa, Origem, Midia, Campanha, Site, PediuDemonstracaoEmUtc, PediuTesteEmUtc, EmailFalhouEmUtc, EmailEnviadoEmUtc,
    AbriuLinkEmUtc, BaixouEmUtc, EntrouEmUtc, IniciouCompraEmUtc, ComprouEmUtc, CancelouEmUtc, AceiteDoTesteEmUtc, AceiteDaDemonstracaoEmUtc,
    Situacao, Anotacao, PrimeiroContatoEmUtc, UltimaAtividadeEmUtc)
SELECT f.Email,
    SUBSTRING(COALESCE(MAX(CASE WHEN f.Etapa = 'demonstracao' THEN NULLIF(f.Nome, '') END), MAX(CASE WHEN f.Etapa = 'teste' THEN NULLIF(f.Nome, '') END),
        MAX(CASE WHEN f.Etapa = 'iniciou' THEN NULLIF(f.Nome, '') END), ''), 1, 100),
    SUBSTRING(COALESCE(MAX(NULLIF(f.Empresa, '')), ''), 1, 100), '', '', '', '',
    MIN(CASE WHEN f.Etapa = 'demonstracao' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'teste' THEN f.Em END),
    CASE WHEN MIN(CASE WHEN f.Etapa = 'enviado' THEN f.Em END) IS NULL THEN MAX(CASE WHEN f.Etapa = 'falhou' THEN f.Em END) END,
    MIN(CASE WHEN f.Etapa = 'enviado' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'abriu' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'baixou' THEN f.Em END),
    MIN(CASE WHEN f.Etapa = 'entrou' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'iniciou' THEN f.Em END), MIN(CASE WHEN f.Etapa = 'comprou' THEN f.Em END),
    MAX(CASE WHEN f.Etapa = 'cancelou' THEN f.Em END), NULL, MIN(f.Aceite), 'novo', '',
    MIN(CASE WHEN f.Etapa IN ('demonstracao', 'teste', 'iniciou') THEN f.Em END), MAX(f.Em)
FROM Fatos f
WHERE f.Email <> '' AND NOT EXISTS (SELECT 1 FROM [dbo].[Leads] x WHERE x.Email = f.Email)
  AND NOT EXISTS (SELECT 1 FROM [dbo].[LeadsExcluidos] x WHERE x.EmailHash = CONVERT(nvarchar(64), HASHBYTES('SHA2_256', CONVERT(nvarchar(254), f.Email)), 2))
GROUP BY f.Email
HAVING MIN(CASE WHEN f.Etapa IN ('demonstracao', 'teste', 'iniciou') THEN f.Em END) IS NOT NULL;
GO
