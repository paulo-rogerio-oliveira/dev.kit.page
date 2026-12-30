using System.Security.Claims;
using DevKitPage.Contracts.V1;
using DevKitPage.Core;

namespace DevKitPage.Api;

public static class EndpointsDosProjetos
{
    public static void MapearProjetos(this IEndpointRouteBuilder app)
    {
        app.MapearMatrix();
        var grupo = app.MapGroup("/api/projetos").WithTags("Projetos").ExigirPlanoPro(PlanosV1.RecursoProjetos);
        grupo.MapearAcessosDosProjetos();
        // O que o SITE confere antes de usar (o heartbeat é do dev.kit): a decisão do item, o modelo e (repo-e-matriz, item 3) o
        // repositório novo no Novo projeto do Board.
        grupo.MapGet("/recursos", () => Results.Ok(new { recursos = new[] { CicloDosItensV1.Recurso, CriacaoRemotaV1.RecursoModelo,
            CriacaoRemotaV1.RecursoRepositorioNovo } }));
        grupo.MapPost("/importar-decisoes", (EnvioDeProjetoV1 envio, HttpRequest request, ClaimsPrincipal quem,
            IProjetosDaEmpresa projetos, CancellationToken ct) => ComEscopo(quem, async e =>
            {
                if (!Compativel(request)) return ClienteAntigo();
                var r = await projetos.ImportarDecisoesLocaisAsync(e, envio, ct);
                return r.Valor is { } valor ? valor.Novo
                    ? Results.Created($"/api/projetos/{valor.Projeto.Id}", valor.Projeto) : Results.Ok(valor.Projeto)
                    : EndpointsDaUs425.Resultado(r);
            }));
        grupo.MapPost("/{id:long}/itens/{numero:int}/parada", (long id, int numero, ParadaDeEscritaDoItemV1 parada,
            HttpRequest request, ClaimsPrincipal quem, IMaquinas maquinas, IProjetosDaEmpresa projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var maquina = await maquinas.AutenticarAsync(request.Headers[ContratoV1.CabecalhoDaChave].ToString(), ct);
                if (maquina is null) return Results.Problem("Confirmação de parada exige a credencial da máquina do host.", statusCode: 401);
                var resultado = await projetos.ConfirmarParadaAsync(e, id, numero, maquina.MaquinaId, parada, ct);
                return EndpointsDaUs425.Resultado(resultado);
            }));
        grupo.MapPost("/{id:long}/itens/{numero:int}/decisao", (long id, int numero, PedidoDeDecisaoDoItemV1 pedido,
            HttpRequest request, ClaimsPrincipal quem, IProjetosDaEmpresa projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                if (!Compativel(request)) return ClienteAntigo();
                var resultado = await projetos.DecidirItemAsync(e, id, numero, pedido, ct);
                return resultado.Status == 200 ? Results.Ok(resultado.Impacto)
                    : Results.Problem(resultado.Mensagem, statusCode: resultado.Status);
            }));
        grupo.MapGet("/resumos", (string? time, DateTimeOffset? desde, ClaimsPrincipal quem, IConsultaDeProjetos projetos, CancellationToken ct)
            => ComEscopo(quem, async e => Results.Ok(await projetos.ListarResumosAsync(e, time, desde, ct))));
        grupo.MapGet("", (string? time, DateTimeOffset? desde, HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var lista = await projetos.ListarAsync(e, time, desde, ct);
                return !Compativel(request) && lista.Any(p => p.Itens.Any(CicloDosItensV1.Retirado)) ? ClienteAntigo() : Results.Ok(lista);
            }));
        grupo.MapGet("/{id:long}", (long id, HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => ComEscopo(quem, async e => await projetos.ObterAsync(e, id, ct) is { } p
                ? !Compativel(request) && p.Itens.Any(CicloDosItensV1.Retirado) ? ClienteAntigo() : Results.Ok(p)
                : Results.Problem("Projeto não encontrado.", statusCode: 404)));
        grupo.MapGet("/{id:long}/prontidao-disparo", (long id, string? acao, ClaimsPrincipal quem, IProjetosCompartilhados projetos,
            IConsultaDeProjetos consulta, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var pedida = string.IsNullOrEmpty(acao) ? DisparoDeProjetoRemoto.Disparar : acao;
                if (!DisparoDeProjetoRemoto.Acoes.Contains(pedida))
                    return Results.Problem($"A ação é uma de: {string.Join(", ", DisparoDeProjetoRemoto.Acoes)}.", statusCode: 400);
                return await projetos.ObterAsync(e, id, ct) is { } p
                    ? Results.Ok(new { acao = pedida, pendencia = await consulta.PendenciaDoDisparoAsync(e, p.Slug, pedida, ct) })
                    : Results.Problem("Projeto não encontrado.", statusCode: 404);
            }));
        grupo.MapPut("", (EnvioDeProjetoV1 envio, HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => Gravar(quem, request, projetos, null, envio, ct));
        grupo.MapPut("/{id:long}", (long id, EnvioDeProjetoV1 envio, HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => Gravar(quem, request, projetos, id, envio, ct));
        grupo.MapPut("/{id:long}/configuracao-do-pacote", (long id, EdicaoDaConfiguracaoDoPacoteV1 edicao,
            HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var atual = await projetos.ObterAsync(e, id, ct);
                if (atual is null) return Results.Problem("Projeto não encontrado.", statusCode: 404);
                if (!RegrasDeAcesso.PodeEditar(atual.Papel))
                    return Results.Problem("Edição exige editor ou dono do projeto.", statusCode: 403);
                if (edicao.VersaoEsperada != atual.Versao)
                    return Results.Problem("O projeto mudou. Releia antes de salvar.", statusCode: 409);
                if (edicao.ConfiguracaoDoPacote is not ("Debug" or "Release"))
                    return Results.Problem("A configuração do pacote deve ser Debug ou Release.", statusCode: 400);
                var envio = new EnvioDeProjetoV1(atual.Slug, atual.Nome, atual.Nivel, atual.Time, atual.Repositorios, atual.Branch,
                    atual.SemanaConvertida, atual.Definicao, atual.Anexos, atual.Autonomia, atual.Paralelismo, atual.DestinoDaPr,
                    atual.Situacao, edicao.VersaoEsperada, atual.Itens, atual.FeatureId, atual.EpicId, atual.Iteracao, atual.Board,
                    atual.BranchesDasTasks, DateTimeOffset.UtcNow, atual.BaseDoBranch, atual.FluxoPadrao, atual.Agente, atual.Modelo,
                    atual.Modelos, atual.PoliticaDeFinalizacao, atual.SkillDoPacote, atual.SkillsDoPacote, edicao.ConfiguracaoDoPacote,
                    atual.NivelNoBoard, atual.EstadosNoBoard, atual.DisparadoEm, atual.Produtos)
                    { EdicaoPeloBoard = true };
                return await Gravar(quem, request, projetos, id, envio, ct);
            }));
        grupo.MapPut("/{id:long}/skill-do-pacote", (long id, EdicaoDaSkillDoPacoteV1 edicao,
            HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var atual = await projetos.ObterAsync(e, id, ct);
                if (atual is null) return Results.Problem("Projeto não encontrado.", statusCode: 404);
                if (!RegrasDeAcesso.PodeEditar(atual.Papel))
                    return Results.Problem("Edição exige editor ou dono do projeto.", statusCode: 403);
                if (edicao.VersaoEsperada != atual.Versao)
                    return Results.Problem("O projeto mudou. Releia antes de salvar.", statusCode: 409);
                var nome = edicao.SkillDoPacote?.Trim();
                if (nome is null || nome.Length > ProjetosV1.TamanhoMaximoDoNome
                    || nome.Length > 0 && !(atual.SkillsDoPacote?.Any(s => s.Nome == nome) ?? false))
                    return Results.Problem("Skill fora do cadastro sincronizado do host.", statusCode: 400);
                var envio = new EnvioDeProjetoV1(atual.Slug, atual.Nome, atual.Nivel, atual.Time, atual.Repositorios, atual.Branch,
                    atual.SemanaConvertida, atual.Definicao, atual.Anexos, atual.Autonomia, atual.Paralelismo, atual.DestinoDaPr,
                    atual.Situacao, edicao.VersaoEsperada, atual.Itens, atual.FeatureId, atual.EpicId, atual.Iteracao, atual.Board,
                    atual.BranchesDasTasks, DateTimeOffset.UtcNow, atual.BaseDoBranch, atual.FluxoPadrao, atual.Agente, atual.Modelo,
                    atual.Modelos, atual.PoliticaDeFinalizacao, nome, atual.SkillsDoPacote, atual.ConfiguracaoDoPacote,
                    atual.NivelNoBoard, atual.EstadosNoBoard, atual.DisparadoEm, atual.Produtos) { EdicaoPeloBoard = true };
                return await Gravar(quem, request, projetos, id, envio, ct);
            }));
        grupo.MapPut("/{id:long}/itens/{numero:int}", (long id, int numero, EdicaoRemotaDoItemV1 edicao,
            HttpRequest request, ClaimsPrincipal quem, IProjetosCompartilhados projetos, CancellationToken ct)
            => ComEscopo(quem, async e =>
            {
                var atual = await projetos.ObterAsync(e, id, ct);
                if (atual is null) return Results.Problem("Projeto não encontrado.", statusCode: 404);
                if (!RegrasDeAcesso.PodeEditar(atual.Papel))
                    return Results.Problem("Edição exige editor ou dono do projeto.", statusCode: 403);
                if (edicao.VersaoEsperada != atual.Versao)
                    return Results.Problem("O projeto mudou. Rascunho preservado: releia antes de salvar.", statusCode: 409);
                try
                {
                    var envio = EdicaoRemotaDoItem.Preparar(atual, numero, edicao, DateTimeOffset.UtcNow);
                    return await Gravar(quem, request, projetos, id, envio, ct);
                }
                catch (ArgumentException ex) { return Results.Problem(ex.Message, statusCode: 400); }
            }));
    }

    private static bool Compativel(HttpRequest request) => request.Headers[CicloDosItensV1.Cabecalho] == "1";

    private static IResult ClienteAntigo() => Results.Problem("Este projeto exige " + CicloDosItensV1.Recurso
        + "; atualize o cliente para preservar as decisões humanas dos itens.", statusCode: 426);

    private static Task<IResult> Gravar(ClaimsPrincipal quem, HttpRequest request, IProjetosCompartilhados projetos, long? id, EnvioDeProjetoV1 envio, CancellationToken ct)
        => ComEscopo(quem, async e =>
        {
            if (!Compativel(request))
            {
                var atual = id is { } numero ? await projetos.ObterAsync(e, numero, ct)
                    : (await projetos.ListarAsync(e, null, null, ct)).FirstOrDefault(p => p.Slug == envio.Slug);
                if ((envio.Itens ?? []).Any(CicloDosItensV1.Retirado) || atual?.Itens.Any(CicloDosItensV1.Retirado) == true)
                    return ClienteAntigo();
            }
            var r = await projetos.GravarAsync(e, id, envio, ct);
            return r.Status switch
            {
                201 => Results.Created($"/api/projetos/{r.Projeto!.Id}", r.Projeto),
                200 => Results.Ok(r.Projeto),
                409 => Results.Problem(r.Mensagem, statusCode: 409, extensions: new Dictionary<string, object?> { ["atual"] = r.Projeto }),
                _ => Results.Problem(r.Mensagem, statusCode: r.Status),
            };
        });

    private static Task<IResult> ComEscopo(ClaimsPrincipal quem, Func<EscopoDoDesign, Task<IResult>> acao)
        => Seguranca.EscopoDoDesign(quem) is { } e ? acao(e) : Task.FromResult(Results.Forbid());
}
