namespace DevKitPage.Core;

/// <summary>
/// A autenticação do usuário (seção <c>Jwt</c>). O segredo NÃO é versionado: vem de variável de
/// ambiente (<c>Jwt__Segredo</c>), User Secrets ou Key Vault — e a API não sobe em Production sem ele.
/// </summary>
public sealed class OpcoesDeAutenticacao
{
    public const string Secao = "Jwt";

    /// <summary>O tamanho mínimo do segredo (HMAC-SHA256 pede 256 bits).</summary>
    public const int TamanhoMinimoDoSegredo = 32;

    public string Segredo { get; set; } = string.Empty;
    public string Emissor { get; set; } = "dev.kit.page";
    public string Audiencia { get; set; } = "dev.kit.page";
    public int ExpiracaoMinutos { get; set; } = 60;

    /// <summary>
    /// A validade da renovação da MÁQUINA (o serviço do dev.kit renova o login sem o app aberto): cada uso devolve uma nova, e
    /// a máquina parada mais que isto volta a pedir o login no app.
    /// </summary>
    public int RenovacaoDaMaquinaDias { get; set; } = 30;

    /// <summary>Falhas de login seguidas antes do bloqueio.</summary>
    public int MaxFalhas { get; set; } = 5;

    public int BloqueioMinutos { get; set; } = 15;
}

/// <summary>A ingestão e a retenção (seção <c>Telemetria</c>).</summary>
public sealed class OpcoesDeTelemetria
{
    public const string Secao = "Telemetria";

    /// <summary>Por quantos dias o evento bruto é guardado. Os totais diários ficam para sempre.</summary>
    public int RetencaoDias { get; set; } = 180;

    /// <summary>Acima disto o lote é recusado com 413 (o dev.kit manda 200 por lote).</summary>
    public int MaxEventosPorLote { get; set; } = 1000;

    /// <summary>O corpo máximo do lote, em bytes (413 acima disto).</summary>
    public long MaxBytesPorLote { get; set; } = 1_048_576;

    /// <summary>
    /// O código que uma máquina apresenta para se registrar sem token de admin. Vazio desliga o
    /// registro por código (só o admin registra). Segredo: fora do repositório, como o JWT.
    /// </summary>
    public string CodigoDeRegistro { get; set; } = string.Empty;

    /// <summary>
    /// O teto GLOBAL de ocorrências de exceção guardadas (com o trace), somando todos os grupos (US #381):
    /// além das 20 por grupo, uma máquina que gere assinaturas sem fim não enche a base. Passou, saem as
    /// mais antigas; os grupos e as contagens (nos totais diários) ficam.
    /// </summary>
    public int MaxOcorrenciasGuardadas { get; set; } = 10_000;

    /// <summary>
    /// O teto de ocorrências guardadas POR EMPRESA (as máquinas anônimas contam como um grupo só), antes
    /// do global: uma empresa — ou uma máquina — que gere exceções em laço descarta as dela, e não o
    /// trace das outras.
    /// </summary>
    public int MaxOcorrenciasPorEmpresa { get; set; } = 2_000;
}

/// <summary>O formulário público de pedido de demonstração (seção <c>Demonstracoes</c>).</summary>
public sealed class OpcoesDeDemonstracao
{
    public const string Secao = "Demonstracoes";

    /// <summary>Por quantos dias o pedido é guardado (LGPD): depois disso o expurgo diário o apaga.</summary>
    public int RetencaoDias { get; set; } = 365;

    /// <summary>Quantos pedidos um mesmo IP de cliente envia por minuto; acima disto, 429.</summary>
    public int LimitePorMinuto { get; set; } = 5;
}

/// <summary>Os leads do admin (seção <c>Leads</c>, assinaturas-e-leads, item 5).</summary>
public sealed class OpcoesDeLeads
{
    public const string Secao = "Leads";

    /// <summary>Por quantos dias sem atividade o lead é guardado (LGPD): depois disso o expurgo diário o apaga. A conta e a compra ficam.</summary>
    public int RetencaoDias { get; set; } = 365;
}

/// <summary>O painel empresarial (seção <c>Painel</c>, US #381).</summary>
public sealed class OpcoesDoPainel
{
    public const string Secao = "Painel";

    /// <summary>
    /// Quantas exportações (e criações de empresa ou gestor) um mesmo usuário faz por minuto; acima
    /// disto, 429. Coletar os dados dos colaboradores é legítimo, mas não em laço.
    /// </summary>
    public int ExportacoesPorMinuto { get; set; } = 10;
}

/// <summary>Os relatos dos usuários do dev.kit (seção <c>Relatos</c>, US #602).</summary>
public sealed class OpcoesDosRelatos
{
    public const string Secao = "Relatos";

    /// <summary>
    /// Quantos relatos um mesmo usuário envia por hora; acima disto, 429 — e o dev.kit mantém o relato na fila e tenta
    /// de novo depois. Relatar é legítimo, mas não em laço.
    /// </summary>
    public int EnviosPorHora { get; set; } = 20;
}

/// <summary>
/// O controle remoto (seção <c>Remoto</c>): o limite de envios e a retenção das máquinas e dos retratos; e a conversa — a
/// fila, o TTL, a SAS, o limite de comandos por usuário, a retenção do histórico e o SSE.
/// </summary>
public sealed class OpcoesDoRemoto
{
    public const string Secao = "Remoto";

    /// <summary>
    /// Quantos envios (heartbeat e retrato somados) um mesmo usuário faz por minuto; acima disto, 429. O serviço manda um
    /// heartbeat por minuto por máquina e o retrato quando o estado muda: a folga cobre algumas máquinas.
    /// </summary>
    public int EnviosPorMinuto { get; set; } = 60;

    /// <summary>A máquina sem heartbeat nem retrato há mais que isto sai do banco, com o retrato.</summary>
    public int RetencaoDias { get; set; } = 30;

    // A conversa e os comandos remotos (fase 2).

    public const string FilaAzure = "azure";
    public const string FilaSimulada = "simulado";

    /// <summary>
    /// A fila dos comandos: <see cref="FilaAzure"/> (padrão; a chave da conta lida pela identidade gerenciada da API) ou
    /// <see cref="FilaSimulada"/> — de desenvolvimento, e a API não sobe com ela em Production.
    /// </summary>
    public string Fila { get; set; } = FilaAzure;

    /// <summary>O client id da identidade gerenciada da API atribuída ao usuário (não é segredo); vazio é a do sistema.</summary>
    public string IdentidadeClientId { get; set; } = string.Empty;

    /// <summary>O Azure Resource Manager, de onde sai a chave da conta da fila (<c>listKeys</c>).</summary>
    public string UrlDoArm { get; set; } = "https://management.azure.com/";

    /// <summary>A chave da conta fica na memória da API por este tempo (nunca no banco nem no log).</summary>
    public int ChaveEmCacheMinutos { get; set; } = 10;

    /// <summary>O TTL do comando sem <c>ttlSegundos</c>: sem o recebimento até lá, ele volta como expirado.</summary>
    public int TtlPadraoSegundos { get; set; } = 900;

    public int TtlMinimoSegundos { get; set; } = 60;

    public int TtlMaximoSegundos { get; set; } = 86400;

    /// <summary>A validade da SAS de consumo que o serviço da máquina pede (de 1 a 60).</summary>
    public int SasMinutos { get; set; } = 15;

    /// <summary>
    /// Quantos comandos um mesmo usuário manda por hora, contados no SQL (vale entre instâncias da API); acima, 429. Cada
    /// mensagem remota pode abrir um turno do agente — é o custo que o limite segura.
    /// </summary>
    public int ComandosPorHora { get; set; } = 30;

    /// <summary>Quantas escritas da conversa (comando, SAS, recebimento, resposta) um mesmo usuário faz por minuto; acima, 429.</summary>
    public int EnviosDaConversaPorMinuto { get; set; } = 60;

    /// <summary>
    /// Quantas falas do chat do dev.kit um mesmo usuário envia por minuto; acima, 429. Separado das escritas da conversa: o
    /// espelho do chat do desktop não come o limite do comando do site nem o da resposta.
    /// </summary>
    public int FalasPorMinuto { get; set; } = 60;

    /// <summary>O comando, a resposta, a fala e o evento da conversa mais velhos que isto saem do banco no expurgo diário.</summary>
    public int RetencaoDaConversaDias { get; set; } = 30;

    /// <summary>De quanto em quanto tempo o SSE relê o SQL sem aviso (o aviso desta instância acorda antes).</summary>
    public int IntervaloDoSseSegundos { get; set; } = 3;

    /// <summary>Quanto tempo um SSE fica aberto; depois ele fecha, e o site reconecta com o <c>Last-Event-ID</c>.</summary>
    public int DuracaoDoSseSegundos { get; set; } = 300;
}

/// <summary>
/// O key ring do DataProtection da API (seção <c>ProtecaoDeDados</c>): o que protege o push do board e o segundo fator. Em
/// Production ele tem de ser PERSISTIDO e COMPARTILHADO entre as instâncias — sem isso, cada reinício (ou cada instância) gera
/// uma chave nova e o que foi protegido antes deixa de abrir. O <see cref="Blob"/> é o caminho do Azure, com a identidade da API
/// e, quando houver cofre, a chave do Key Vault (<see cref="ChaveDoCofre"/>) protegendo o key ring; a <see cref="Pasta"/> serve a
/// um disco compartilhado (o <c>/home</c> do App Service). Fora de Production, sem nada, vale o padrão do ASP.NET (a pasta do
/// usuário que roda).
/// </summary>
public sealed class OpcoesDaProtecaoDeDados
{
    public const string Secao = "ProtecaoDeDados";

    /// <summary>
    /// O nome da aplicação no DataProtection: fixo, para todas as instâncias (e o slot) abrirem o que a outra protegeu. Trocar
    /// invalida o que já está protegido.
    /// </summary>
    public const string NomeDaAplicacao = "DevKitPage.Api";

    /// <summary>O blob do key ring (<c>https://&lt;conta&gt;.blob.core.windows.net/&lt;contêiner&gt;/keys.xml</c>); o contêiner já existe.</summary>
    public string Blob { get; set; } = string.Empty;

    /// <summary>A chave RSA do Key Vault que protege o key ring (<c>https://&lt;cofre&gt;.vault.azure.net/keys/&lt;nome&gt;</c>). Vazio: sem cofre.</summary>
    public string ChaveDoCofre { get; set; } = string.Empty;

    /// <summary>A pasta do key ring num disco compartilhado (alternativa ao <see cref="Blob"/>).</summary>
    public string Pasta { get; set; } = string.Empty;

    /// <summary>O client id da identidade atribuída ao usuário que lê o blob e o cofre (não é segredo); vazio é a do sistema.</summary>
    public string IdentidadeClientId { get; set; } = string.Empty;
}

/// <summary>
/// A provisão no Azure (seção <c>Provisao</c>): o que a API aceita no pedido e o que o worker segue ao executar. A API só
/// grava o pedido; quem tem a permissão no Azure é o worker (<c>DevKitPage.Provisao</c>), com a identidade gerenciada dele.
/// </summary>
public sealed class OpcoesDaProvisao
{
    public const string Secao = "Provisao";

    /// <summary>As regiões aceitas; vazia é <see cref="RegrasDaProvisao.RegioesPadrao"/> (o binder ACRESCENTA a uma lista com valor inicial).</summary>
    public string[] Regioes { get; set; } = [];

    /// <summary>A região sugerida; fora de <see cref="Regioes"/>, vale a primeira delas.</summary>
    public string RegiaoPadrao { get; set; } = "brazilsouth";

    /// <summary>A cota de filas ATIVAS (não removidas) por usuário.</summary>
    public int MaximoDeFilasPorUsuario { get; set; } = 1;

    /// <summary>
    /// Os planos da empresa (<c>Empresa.Plano</c>) que liberam a provisão INTEIRA, com os aplicativos, sem a permissão do admin.
    /// Vazio: só a permissão libera. Não vale para a empresa individual de quem compra pelo site: o texto do plano dela não
    /// vence, e a compra do Pro libera só a fila (<see cref="RegrasDoPeriodoPago.ProCompradoEmVigor"/>).
    /// </summary>
    public string[] PlanosQueLiberam { get; set; } = [];

    /// <summary>Quantos pedidos (criar, repetir, remover) um mesmo usuário faz por hora; acima disto, 429.</summary>
    public int PedidosPorHora { get; set; } = 20;

    /// <summary>Quantas execuções o worker faz da mesma operação antes de dar a falha transitória como definitiva.</summary>
    public int MaximoDeTentativas { get; set; } = 5;

    /// <summary>A espera depois da primeira falha transitória; dobra a cada tentativa, até <see cref="EsperaMaximaSegundos"/>.</summary>
    public int EsperaInicialSegundos { get; set; } = 30;

    public int EsperaMaximaSegundos { get; set; } = 900;

    /// <summary>Por quanto tempo uma execução fica reservada a um worker: passou disto, outro a retoma (o worker caiu).</summary>
    public int ReservaMinutos { get; set; } = 10;

    /// <summary>
    /// O grupo de recursos FIXO da provisão (ex.: <c>devkit-clients</c>), já criado na assinatura: a fila e os aplicativos de todos
    /// os usuários ficam nele, com nomes únicos por usuário e as tags de dono. O worker não cria grupo e não sobe sem ele; a API
    /// grava este grupo no pedido. Vazio só no desenvolvimento (cai no <see cref="PrefixoDoGrupo"/>).
    /// </summary>
    public string Grupo { get; set; } = string.Empty;

    /// <summary>O grupo do usuário quando o <see cref="Grupo"/> não está configurado (desenvolvimento, provedor simulado): <c>rg-devkit-u{id}</c>.</summary>
    public string PrefixoDoGrupo { get; set; } = "rg-devkit-u";

    /// <summary>A cota de App Services ATIVOS (não removidos) por usuário.</summary>
    public int MaximoDeAppServicesPorUsuario { get; set; } = 2;

    /// <summary>A cota de Static Web Apps ATIVOS (não removidos) por usuário.</summary>
    public int MaximoDeStaticWebAppsPorUsuario { get; set; } = 3;

    /// <summary>
    /// O teto do custo ESTIMADO do mês dos aplicativos de um usuário, em reais (a soma do custo do plano dos não removidos).
    /// Chegou nele, novos pedidos param; o que já existe continua. Zero desliga o teto.
    /// </summary>
    public decimal LimiteDeCustoMensal { get; set; } = 150m;

    /// <summary>A partir de quantos por cento do teto o site avisa e a auditoria registra o alerta de custo.</summary>
    public int AlertaDeCustoPercentual { get; set; } = 80;

    /// <summary>
    /// As regiões do Static Web App, que existe em menos regiões que o App Service; vazia é
    /// <see cref="RegrasDaProvisao.RegioesPadraoDoStaticWebApp"/>.
    /// </summary>
    public string[] RegioesDoStaticWebApp { get; set; } = [];

    /// <summary>Os planos do App Service com o custo estimado do mês; vazia é <see cref="RegrasDaProvisao.PlanosPadraoDoAppService"/>.</summary>
    public PlanoConfigurado[] PlanosDoAppService { get; set; } = [];

    /// <summary>Os planos do Static Web App com o custo estimado do mês; vazia é <see cref="RegrasDaProvisao.PlanosPadraoDoStaticWebApp"/>.</summary>
    public PlanoConfigurado[] PlanosDoStaticWebApp { get; set; } = [];
}

/// <summary>Um plano de aplicativo da configuração: o SKU do Azure, como o site o mostra e o custo estimado do mês, em reais.</summary>
public sealed class PlanoConfigurado
{
    public string Id { get; set; } = string.Empty;
    public string Rotulo { get; set; } = string.Empty;
    public decimal CustoMensal { get; set; }
}

/// <summary>
/// O design compartilhado (seção <c>Design</c>, US #669): onde as imagens ficam e o teto de cada plano. As imagens vão
/// para o Azure Blob Storage em produção (<see cref="Armazem"/> <c>blob</c>, com a conexão do Key Vault) e para uma pasta
/// em desenvolvimento e nos testes.
/// </summary>
public sealed class OpcoesDoDesign
{
    public const string Secao = "Design";
    public const string Disco = "disco";
    public const string Blob = "blob";

    /// <summary><c>disco</c> (padrão) ou <c>blob</c>.</summary>
    public string Armazem { get; set; } = Disco;

    /// <summary>A pasta das imagens no armazém em disco.</summary>
    public string Pasta { get; set; } = "dados/design";

    /// <summary>A connection string do Storage (segredo: Key Vault ou <c>Design__ConexaoDoBlob</c>).</summary>
    public string ConexaoDoBlob { get; set; } = string.Empty;

    /// <summary>O contêiner das imagens no Storage.</summary>
    public string Conteiner { get; set; } = "design";

    /// <summary>
    /// O teto por PLANO (o <c>Empresa.Plano</c>): quantas versões e quantos MB de imagens o espaço guarda. Ajustável aqui
    /// sem código; o plano fora da lista usa o <see cref="TetoPadrao"/>, e quem não tem empresa também.
    /// </summary>
    public Dictionary<string, TetoDoDesign> Tetos { get; set; } = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Empresarial"] = new() { Versoes = 500, MegaBytes = 2048 },
    };

    /// <summary>O teto de quem não tem empresa e do plano fora de <see cref="Tetos"/>.</summary>
    public TetoDoDesign TetoPadrao { get; set; } = new() { Versoes = 100, MegaBytes = 256 };

    /// <summary>Quantos envios de versão um mesmo usuário faz por minuto; acima disto, 429 (a fila do dev.kit tenta depois).</summary>
    public int EnviosPorMinuto { get; set; } = 60;
}

/// <summary>O teto de um plano no design: a quantidade de versões e o tamanho das imagens.</summary>
public sealed class TetoDoDesign
{
    public int Versoes { get; set; }
    public long MegaBytes { get; set; }
}

/// <summary>
/// O proxy na frente da API (seção <c>Proxy</c>). No Azure Container Apps todo visitante chega com o
/// IP do proxy: o IP do cliente vem no <c>X-Forwarded-For</c>, aceito SÓ de quem está nestas redes.
/// </summary>
public sealed class OpcoesDoProxy
{
    public const string Secao = "Proxy";

    /// <summary>As redes (CIDR, ex.: <c>100.100.0.0/16</c>) dos proxies confiáveis. Vazio: só o loopback.</summary>
    public string[] RedesConfiaveis { get; set; } = [];
}

/// <summary>
/// A atualização do dev.kit pelas GitHub Releases (seção <c>Atualizacao</c>, US #405). O app e a landing
/// nunca falam com o GitHub: a API consulta a release e faz o proxy do zip, e o token fica SÓ aqui.
/// </summary>
public sealed class OpcoesDeAtualizacao
{
    public const string Secao = "Atualizacao";

    /// <summary>
    /// A variável de ambiente com o PAT do GitHub (leitura do repositório do dev.kit). É a ÚNICA origem
    /// do token: um <c>Atualizacao:Token</c> no appsettings é ignorado (sobrescrito por esta variável),
    /// para o segredo nunca ir parar num arquivo versionado.
    /// </summary>
    public const string VariavelDoToken = "REPO_KEY";

    /// <summary>O repositório das releases, <c>owner/nome</c> — o do dev.kit (git.kit) por padrão.</summary>
    public string Repositorio { get; set; } = "paulo-rogerio-oliveira/git.kit";

    /// <summary>Origem independente das releases do catálogo básico; não altera a atualização do aplicativo.</summary>
    public string RepositorioDoCatalogo { get; set; } = "paulo-rogerio-oliveira/dev.kit.catalogo";

    /// <summary>A raiz da API do GitHub (trocada só em teste ou num GitHub Enterprise).</summary>
    public string UrlDaApi { get; set; } = "https://api.github.com/";

    /// <summary>
    /// Por quantos minutos a lista de releases fica em memória: a landing e cada dev.kit perguntam pela
    /// última versão, e o GitHub limita as chamadas por token.
    /// </summary>
    public int CacheMinutos { get; set; } = 5;

    /// <summary>O token, lido de <see cref="VariavelDoToken"/> na composição. Vazio: a atualização responde 503.</summary>
    public string Token { get; set; } = string.Empty;

    /// <summary>
    /// Quantos downloads (do dev.kit e do catálogo básico) um mesmo IP faz por hora (US #425): o download é
    /// anônimo desde a reversão da US #405, e o limite por IP é o que o protege de laço.
    /// </summary>
    public int DownloadsPorHora { get; set; } = 20;
}

/// <summary>A política de login do app (US #405), devolvida ao dev.kit e à landing.</summary>
public sealed class OpcoesDeLogin
{
    /// <summary>A variável de ambiente que liga a política (<c>true</c> ou <c>1</c>); desligada por padrão.</summary>
    public const string VariavelDeAmbiente = "DEVKIT_LOGIN_OBRIGATORIO";

    /// <summary>Com ela ligada, o dev.kit pede o login (um usuário daqui) antes de abrir.</summary>
    public bool Obrigatorio { get; set; }

    /// <summary>O valor da variável como booleano: <c>true</c>/<c>1</c> liga; qualquer outra coisa (ou nada) desliga.</summary>
    public static bool Ler(string? valor)
    {
        var texto = (valor ?? string.Empty).Trim();
        return texto == "1" || string.Equals(texto, "true", StringComparison.OrdinalIgnoreCase);
    }
}

/// <summary>A conta do dev (seção <c>Conta</c>, US #425): a adesão por código e e-mail e o link de definir a senha.</summary>
public sealed class OpcoesDaConta
{
    public const string Secao = "Conta";

    /// <summary>
    /// A raiz PÚBLICA do site (o Static Web App), de onde sai o link <c>/definir-senha?token=…</c> do e-mail. Vazia,
    /// o link é relativo — serve ao teste, e o e-mail de verdade precisa dela.
    /// </summary>
    public string UrlDoSite { get; set; } = string.Empty;

    /// <summary>Por quantas horas os links do e-mail valem: o de definir a senha (uso único) e o de baixar o teste.</summary>
    public int ValidadeDoLinkHoras { get; set; } = 24;

    /// <summary>A validade que vale: a configurada, nunca menos de uma hora.</summary>
    public int HorasDoLink => Math.Max(1, ValidadeDoLinkHoras);

    /// <summary>Quantos downloads um link do teste começa dentro da validade: a sobra é para o interrompido recomeçar.</summary>
    public int DownloadsPorLink { get; set; } = 5;

    /// <summary>O teto que vale: o configurado, nunca menos de um.</summary>
    public int DownloadsDoLink => Math.Max(1, DownloadsPorLink);

    /// <summary>Quantos pedidos anônimos da conta (adesão, link, senha, checkout) um mesmo IP faz por minuto; acima, 429.</summary>
    public int LimitePorMinuto { get; set; } = 10;
}

/// <summary>
/// O envio de e-mail (seção <c>Email</c>, US #425) por SMTP. Sem <see cref="Host"/>, nada sai: em Development o e-mail
/// vai inteiro para o log; fora dele o envio fica registrado como falha, e o <c>/health</c> de Production, Degraded.
/// </summary>
public sealed class OpcoesDeEmail
{
    public const string Secao = "Email";

    public const string RemetentePadrao = "dev.kit <nao-responda@devkit.app>";

    /// <summary>A porta do SMTP com TLS direto (RFC 8314).</summary>
    public const int PortaDoTlsDireto = 465;

    public string Host { get; set; } = string.Empty;
    public int Porta { get; set; } = 587;

    /// <summary>Exige o STARTTLS nas portas sem TLS direto; <c>false</c> manda sem cifrar (só um servidor local).</summary>
    public bool Ssl { get; set; } = true;

    /// <summary>TLS desde o primeiro byte. Ausente, a porta decide: na <see cref="PortaDoTlsDireto"/>, sim; nas outras, não.</summary>
    public bool? TlsDireto { get; set; }

    public string Usuario { get; set; } = string.Empty;
    public string Senha { get; set; } = string.Empty;

    /// <summary>O padrão só mostra o formato: com ele o envio não está configurado (<see cref="RegrasDoEmail.FaltasDoSmtp"/>).</summary>
    public string Remetente { get; set; } = RemetentePadrao;

    /// <summary>Quanto esperar pelo servidor SMTP em cada tentativa (de 1 a 60 s): quem pediu o e-mail espera a primeira.</summary>
    public int TempoLimiteSegundos { get; set; } = 20;

    /// <summary>Por quantos dias o registro de cada envio (o destinatário e a situação) fica guardado.</summary>
    public int RetencaoDias { get; set; } = 90;
}

/// <summary>
/// A licença assinada do dev.kit (seção <c>Licencas</c>, US #425): Ed25519, com a chave privada na configuração
/// (a app setting <c>Licencas__ChavePrivada</c> do App Service, sem Key Vault — a semente de 32 bytes em base64). A
/// pública vai embutida no app.
/// </summary>
public sealed class OpcoesDeLicenca
{
    public const string Secao = "Licencas";

    /// <summary>A semente Ed25519 em base64. Vazia: as rotas de licença respondem 503 (o app segue com o que tem).</summary>
    public string ChavePrivada { get; set; } = string.Empty;

    /// <summary>A validade da licença de quem assina (dias).</summary>
    public int ValidadeDias { get; set; } = 30;

    /// <summary>O trial, contado da primeira abertura (dias).</summary>
    public int TrialDias { get; set; } = 14;

    /// <summary>A partir de qual dia da licença atual a renovação vale: antes disto, a renovação é recusada (409).</summary>
    public int RenovaAPartirDoDia { get; set; } = 7;

    /// <summary>
    /// Os dias de atraso do pagamento (assinaturas-e-leads, item 2) em que o acesso pago continua depois do fim do período: a
    /// licença renova e o Pro abre. 0 corta no fim do período.
    /// </summary>
    public int ToleranciaDoPagamentoDias { get; set; } = RegrasDoPeriodoPago.DiasDeTolerancia;
}

/// <summary>
/// O gateway de pagamento da compra individual (seção <c>Pagamentos</c>, US #425, fase 5). O segredo do webhook vem
/// do Key Vault; sem ele, o webhook recusa tudo (401).
/// </summary>
public sealed class OpcoesDePagamento
{
    public const string Secao = "Pagamentos";

    /// <summary>O segredo HMAC-SHA256 com que o gateway assina o aviso (o cabeçalho <c>X-Gateway-Assinatura</c>).</summary>
    public string SegredoDoWebhook { get; set; } = string.Empty;

    /// <summary>A tolerância do carimbo de tempo da assinatura: o aviso mais velho que isto é recusado (repetição).</summary>
    public int ToleranciaSegundos { get; set; } = 300;

    /// <summary>
    /// O checkout do gateway, com <c>{email}</c> e <c>{plano}</c> substituídos. Vazio: o site usa o checkout
    /// SIMULADO (vai direto a <c>/compra-concluida?simulado=1</c>) — o de desenvolvimento e o do e2e.
    /// </summary>
    public string UrlDoCheckout { get; set; } = string.Empty;

    /// <summary>O portal do gateway onde o cliente gerencia a assinatura (o "Gerenciar assinatura" da /conta).</summary>
    public string UrlDoPortal { get; set; } = string.Empty;
}

/// <summary>
/// O gateway Asaas (seção <c>Pagamentos:Asaas</c>, pagamento-asaas — docs/pagamentos-asaas.md). A <see cref="ApiKey"/> e o
/// <see cref="TokenDoWebhook"/> são SEGREDOS: app settings do App Service (<c>Pagamentos__Asaas__ApiKey</c>), Key Vault ou
/// user-secrets em desenvolvimento — nunca num appsettings versionado, num log ou numa resposta. Sem a chave, o checkout
/// continua SIMULADO (o de desenvolvimento e o do e2e), como antes.
/// </summary>
public sealed class OpcoesDoAsaas
{
    public const string Secao = "Pagamentos:Asaas";

    /// <summary>A URL do sandbox do Asaas, o padrão: uma chave de produção sem a URL de produção é recusada (401), e não cobra.</summary>
    public const string UrlDoSandbox = "https://api-sandbox.asaas.com/v3";

    /// <summary>A URL de produção do Asaas.</summary>
    public const string UrlDeProducao = "https://api.asaas.com/v3";

    /// <summary>A URL base da API v3 — parametrizável para simular (sandbox) ou cobrar (produção).</summary>
    public string BaseUrl { get; set; } = UrlDoSandbox;

    /// <summary>A chave de API (o header <c>access_token</c>). <b>Segredo.</b> Vazia: o checkout é o simulado.</summary>
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>
    /// O token que o Asaas manda no header <c>asaas-access-token</c> de cada webhook (o <c>authToken</c> do cadastro do
    /// webhook, 32 a 255 caracteres). <b>Segredo.</b> Vazio: o webhook do Asaas recusa tudo (401).
    /// </summary>
    public string TokenDoWebhook { get; set; } = string.Empty;

    /// <summary>
    /// Os <c>billingType</c> habilitados, separados por vírgula: <c>PIX</c> e <c>CREDIT_CARD</c> (o padrão, os dois). Um
    /// <c>BOLETO</c> que ainda esteja na configuração é ignorado: ele saiu da venda. Texto, e não lista, para a app setting
    /// <c>Pagamentos__Asaas__Formas</c> substituir o padrão em vez de somar a ele.
    /// </summary>
    public string Formas { get; set; } = "PIX,CREDIT_CARD";

    /// <summary>Em quantos dias, contados de hoje (horário de Brasília), a cobrança vence.</summary>
    public int DiasDeVencimento { get; set; } = 3;

    /// <summary>Por quantos minutos a página do cartão (Asaas Checkout) fica aberta; o Asaas aceita de 10 a 1440.</summary>
    public int MinutosDoCheckout { get; set; } = 60;

    /// <summary>O tempo máximo de cada chamada ao Asaas.</summary>
    public int TimeoutSegundos { get; set; } = 30;

    /// <summary>O <c>User-Agent</c> das chamadas (obrigatório nas contas Asaas criadas a partir de 13/06/2024).</summary>
    public string UserAgent { get; set; } = "dev.kit.page/1.0";

    /// <summary>O Asaas está ligado (há chave)? Sem ela, o checkout é o simulado.</summary>
    public bool Configurado => !string.IsNullOrWhiteSpace(ApiKey);
}

/// <summary>
/// A renovação da assinatura pelo Pix (seção <c>Renovacao</c>, assinaturas-e-leads, item 3). O último aviso sai no fim da
/// tolerância, que é a do acesso: <see cref="OpcoesDeLicenca.ToleranciaDoPagamentoDias"/>.
/// </summary>
public sealed class OpcoesDaRenovacao
{
    public const string Secao = "Renovacao";

    /// <summary>Quantos dias antes do fim do período sai o primeiro aviso; 0 o desliga.</summary>
    public int DiasDoAviso { get; set; } = 5;

    /// <summary>Por quantos dias o link do e-mail abre a renovação, contados do envio: quem deixou vencer ainda paga por ele.</summary>
    public int DiasDoLink { get; set; } = 30;

    /// <summary>A validade que vale: a configurada, nunca menos de um dia.</summary>
    public int ValidadeDoLinkDias => Math.Max(1, DiasDoLink);

    /// <summary>De quantos em quantos minutos a rotina roda (1 a 60).</summary>
    public int IntervaloMinutos { get; set; } = 5;
}

/// <summary>A base embarcada (seção <c>Banco</c>): o provider é configuração, não código.</summary>
public sealed class OpcoesDoBanco
{
    public const string Secao = "Banco";
    public const string Sqlite = "Sqlite";
    public const string SqlServer = "SqlServer";

    /// <summary><c>Sqlite</c> (padrão, base embarcada) ou <c>SqlServer</c> (Azure SQL).</summary>
    public string Provider { get; set; } = Sqlite;

    /// <summary>O journal que o SQLite escolhe sozinho: o <c>DELETE</c> no armazenamento de rede, sem mexer nos demais.</summary>
    public const string JournalAutomatico = "auto";

    /// <summary>
    /// (API fora do ar, 16/11) O journal do SQLite, aplicado na subida: <c>auto</c> (padrão) troca o WAL pelo <c>delete</c>
    /// quando o arquivo está num compartilhamento de rede — o <c>/home</c> do App Service — e não mexe no resto; <c>wal</c>,
    /// <c>delete</c>, <c>truncate</c> ou <c>persist</c> fixam o modo; vazio não mexe. O WAL não funciona em rede
    /// (sqlite.org/wal.html), e o deploy e a troca de instância põem dois contêineres na mesma base.
    /// </summary>
    public string JournalDoSqlite { get; set; } = JournalAutomatico;

    /// <summary>
    /// (API fora do ar, 16/11) A idade a partir da qual a trava de migration do EF no SQLite (<c>__EFMigrationsLock</c>) é de um
    /// processo que morreu com ela, e a subida a libera. As migrations levam segundos, e a plataforma derruba em 230 s o
    /// contêiner que não abre a porta; abaixo de 1, vale 1.
    /// </summary>
    public int TravaAbandonadaMinutos { get; set; } = 5;
}

/// <summary>A semente da base (seção <c>Seed</c>).</summary>
public sealed class OpcoesDaSemente
{
    public const string Secao = "Seed";

    public string AdminLogin { get; set; } = "admin";

    /// <summary>
    /// A senha inicial do admin (variável <c>Seed__AdminPassword</c> ou User Secrets). Vazia, a API
    /// gera uma aleatória e a escreve UMA vez no log da primeira subida.
    /// </summary>
    public string AdminPassword { get; set; } = string.Empty;
}
