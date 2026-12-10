using DevKit.Matrix;

namespace DevKitPage.Core;

/// <summary>Somente definição: execução e avaliação são obrigações posteriores ao disparo.</summary>
public static class RegrasProntidaoMatrix
{
    public static void Validar(MatrizMatrix matriz, MapaMatrix mapa)
    {
        RegrasMatrix.Exigir(matriz.Celulas.Length > 0, "Matriz vazia.");
        RegrasMatrix.Exigir(matriz.Componentes.All(c => mapa.Componentes.Any(e => e.Id == c.Id))
            && matriz.Layers.All(l => mapa.Layers.Any(e => e.Id == l.Id)), "Eixo da matriz ausente na revisão do mapa.");
        foreach (var componente in matriz.Componentes)
            foreach (var layer in matriz.Layers)
                RegrasMatrix.Exigir(matriz.Celulas.Any(c => c.Componente == componente.Id && c.Layer == layer.Id),
                    $"Coordenada {componente.Id} × {layer.Id} sem decisão de aplicabilidade.");
        RegrasMatrix.Exigir(matriz.Celulas.All(c => c.Responsaveis.Length > 0), "Célula sem responsável, inclusive na não aplicação.");
        // matrix-v2: os responsáveis ficam na célula (D6), então a linha acima já exige dono para toda obrigação de célula aplicável;
        // aqui a ".1" nunca falta e uma célula aplicável sempre tem obrigação ativa.
        foreach (var c in matriz.Celulas)
        {
            var obrigacoes = c.ObrigacoesEfetivas();
            RegrasMatrix.Exigir(obrigacoes[0].Id == c.Id + ".1", $"Célula {c.Id} sem a obrigação {c.Id}.1.");
            RegrasMatrix.Exigir(!c.Aplicavel || obrigacoes.Any(o => o.Desativacao is null), $"Célula aplicável {c.Id} sem obrigação ativa: desative a célula com justificativa.");
        }
        foreach (var relacao in mapa.Relacoes.Where(r => matriz.Celulas.Any(c => c.Aplicavel
            && (c.Componente == r.Origem || c.Componente == r.Destino) && r.Layers.Contains(c.Layer))))
            RegrasMatrix.Exigir((matriz.Coberturas ?? []).Any(c => c.Relacao == relacao.Id
                && matriz.Celulas.Any(x => x.Id == c.Celula && x.Responsaveis.Length > 0)),
                $"Relação {relacao.Id} sem obrigação e dono explícitos.");
    }
}
