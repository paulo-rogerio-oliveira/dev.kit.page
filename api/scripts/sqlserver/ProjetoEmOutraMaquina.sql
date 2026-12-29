-- O projeto em outra máquina e os produtos do usuário (projeto new-sync, item 8) no Azure SQL:
--   * ItensDeProjetoCompartilhado.Descricao deixa de ter 2.000 caracteres: a API aceita até 20.000 e confere o limite;
--   * EstadosDosProjetos guarda o andamento do projeto (bases, prioridade, fase, PRs e o que há de cada item), com versão própria;
--   * ExecucoesDosProjetos guarda qual máquina abre os itens do projeto, uma por vez;
--   * ProdutosDosUsuarios e RulesDosProdutos guardam os produtos de cada usuário e as Rules deles, com a marca de exclusão e a
--     Rule inativa (RulesDosProdutos.Ativa, item 11), que fica só no site.
--
-- Por que um script: com Banco:Provider=SqlServer a API sobe com EnsureCreated, que cria o esquema só numa base VAZIA. Este
-- script é idempotente (pode rodar de novo sem efeito), espelha as migrations ProjetoEmOutraMaquina e RuleInativa do SQLite, não apaga nada e
-- convive com a API anterior. Rode-o DEPOIS do Us693.sql e ANTES da API com /api/produtos, pelo job sql dos workflows
-- (aplicar_sql); sem ele, só as rotas novas ficam fora (503), e a verificação do esquema na subida aponta as tabelas e este script.

-- Os índices filtrados exigem esta opção, que o sqlcmd do Windows deixa desligada.
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'[dbo].[ItensDeProjetoCompartilhado]', N'U') IS NULL
    THROW 50001, N'Rode antes Us693.sql: faltam as tabelas dos projetos.', 1;
GO

-- -1 é nvarchar(max). Vem antes das tabelas: a API que anuncia o estado do projeto já conta com a descrição longa.
IF COL_LENGTH(N'[dbo].[ItensDeProjetoCompartilhado]', N'Descricao') <> -1
    ALTER TABLE [dbo].[ItensDeProjetoCompartilhado] ALTER COLUMN [Descricao] nvarchar(max) NOT NULL;
GO

IF OBJECT_ID(N'[dbo].[EstadosDosProjetos]', N'U') IS NULL
    CREATE TABLE [dbo].[EstadosDosProjetos] (
        [ProjetoId] bigint NOT NULL,
        [Documento] nvarchar(max) NOT NULL,
        [Versao] int NOT NULL,
        [AtualizadoPorId] int NOT NULL,
        [AtualizadoEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_EstadosDosProjetos] PRIMARY KEY ([ProjetoId]),
        CONSTRAINT [FK_EstadosDosProjetos_ProjetosCompartilhados_ProjetoId] FOREIGN KEY ([ProjetoId]) REFERENCES [dbo].[ProjetosCompartilhados] ([Id]) ON DELETE CASCADE
    );
GO

IF OBJECT_ID(N'[dbo].[ExecucoesDosProjetos]', N'U') IS NULL
    CREATE TABLE [dbo].[ExecucoesDosProjetos] (
        [ProjetoId] bigint NOT NULL,
        [MaquinaId] nvarchar(64) NOT NULL,
        [Apelido] nvarchar(80) NOT NULL,
        [Versao] int NOT NULL,
        [UsuarioId] int NOT NULL,
        [DesdeEmUtc] datetime2 NOT NULL,
        CONSTRAINT [PK_ExecucoesDosProjetos] PRIMARY KEY ([ProjetoId]),
        CONSTRAINT [FK_ExecucoesDosProjetos_ProjetosCompartilhados_ProjetoId] FOREIGN KEY ([ProjetoId]) REFERENCES [dbo].[ProjetosCompartilhados] ([Id]) ON DELETE CASCADE
    );
GO

IF OBJECT_ID(N'[dbo].[ProdutosDosUsuarios]', N'U') IS NULL
    CREATE TABLE [dbo].[ProdutosDosUsuarios] (
        [Id] bigint NOT NULL IDENTITY,
        [UsuarioId] int NOT NULL,
        [Nome] nvarchar(80) NOT NULL,
        [NomeNormalizado] nvarchar(80) NOT NULL,
        [Descricao] nvarchar(500) NOT NULL,
        [Versao] int NOT NULL,
        [CriadoEmUtc] datetime2 NOT NULL,
        [AlteradoEmUtc] datetime2 NOT NULL,
        [ExcluidoEmUtc] datetime2 NULL,
        CONSTRAINT [PK_ProdutosDosUsuarios] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_ProdutosDosUsuarios_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [dbo].[Usuarios] ([Id]) ON DELETE CASCADE
    );
GO

IF OBJECT_ID(N'[dbo].[RulesDosProdutos]', N'U') IS NULL
    CREATE TABLE [dbo].[RulesDosProdutos] (
        [Id] bigint NOT NULL IDENTITY,
        [ProdutoId] bigint NOT NULL,
        [Chave] nvarchar(200) NOT NULL,
        [Descricao] nvarchar(200) NOT NULL,
        [Conteudo] nvarchar(max) NOT NULL,
        [Stack] nvarchar(200) NOT NULL,
        [Repositorio] nvarchar(300) NOT NULL,
        [Obrigatoria] bit NOT NULL,
        [SomenteComWorkItem] bit NOT NULL,
        [InstrucaoDoAgente] bit NOT NULL,
        [Ativa] bit NOT NULL CONSTRAINT [DF_RulesDosProdutos_Ativa] DEFAULT CAST(1 AS bit),
        [Versao] int NOT NULL,
        [AlteradaEmUtc] datetime2 NOT NULL,
        [ExcluidaEmUtc] datetime2 NULL,
        CONSTRAINT [PK_RulesDosProdutos] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_RulesDosProdutos_ProdutosDosUsuarios_ProdutoId] FOREIGN KEY ([ProdutoId]) REFERENCES [dbo].[ProdutosDosUsuarios] ([Id]) ON DELETE CASCADE
    );
GO

-- Para a base que rodou este script antes do item 11: as Rules que já existem ficam ativas.
IF COL_LENGTH(N'[dbo].[RulesDosProdutos]', N'Ativa') IS NULL
    ALTER TABLE [dbo].[RulesDosProdutos] ADD [Ativa] bit NOT NULL CONSTRAINT [DF_RulesDosProdutos_Ativa] DEFAULT CAST(1 AS bit);
GO

-- O nome do produto e a chave da Rule são únicos entre os vigentes: o excluído libera o nome.
IF INDEXPROPERTY(OBJECT_ID(N'[dbo].[ProdutosDosUsuarios]'), N'IX_ProdutosDosUsuarios_UsuarioId_NomeNormalizado', 'IndexID') IS NULL
    CREATE UNIQUE INDEX [IX_ProdutosDosUsuarios_UsuarioId_NomeNormalizado] ON [dbo].[ProdutosDosUsuarios] ([UsuarioId], [NomeNormalizado]) WHERE [ExcluidoEmUtc] IS NULL;
GO

IF INDEXPROPERTY(OBJECT_ID(N'[dbo].[RulesDosProdutos]'), N'IX_RulesDosProdutos_ProdutoId_Chave', 'IndexID') IS NULL
    CREATE UNIQUE INDEX [IX_RulesDosProdutos_ProdutoId_Chave] ON [dbo].[RulesDosProdutos] ([ProdutoId], [Chave]) WHERE [ExcluidaEmUtc] IS NULL;
GO
