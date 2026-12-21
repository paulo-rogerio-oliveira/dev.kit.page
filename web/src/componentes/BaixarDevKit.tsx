import { useEffect, useState } from 'react';
import { api } from '../api/cliente';
import type { VersaoDoDevKit } from '../api/tipos';
import { formatar } from '../formatar';

/** O que a página sabe da última versão: ainda perguntando, a versão, ou indisponível (o 503 da API). */
export type EstadoDaVersao = { tipo: 'carregando' } | { tipo: 'pronta'; versao: VersaoDoDevKit } | { tipo: 'indisponivel' };

/**
 * A última versão do dev.kit, lida UMA vez em `GET /api/versoes/ultima` pela página que mostra os downloads — a landing
 * tem o teste grátis no topo, no hero, nos planos e na chamada final, e todos repartem a mesma resposta.
 */
export function useUltimaVersao(): EstadoDaVersao {
  const [estado, setEstado] = useState<EstadoDaVersao>({ tipo: 'carregando' });
  useEffect(() => {
    let vivo = true;
    api.ultimaVersao()
      .then((versao) => vivo && setEstado({ tipo: 'pronta', versao }))
      .catch(() => vivo && setEstado({ tipo: 'indisponivel' }));
    return () => {
      vivo = false;
    };
  }, []);
  return estado;
}

/** O porquê do download sem link: ainda consultando ou indisponível. */
export const motivoSemDownload = (estado: EstadoDaVersao) =>
  estado.tipo === 'carregando' ? 'Consultando a última versão…' : 'Download indisponível no momento.';

/**
 * O download do dev.kit (US #405), que é também o TESTE GRÁTIS: o link aponta para o zip pela API (o proxy da GitHub
 * Release: o visitante nunca vê o GitHub nem o token dele), e desde a US #425 é ANÔNIMO — quem baixa começa os 14 dias
 * na primeira abertura, e a API limita os downloads por IP. Desde a US #467 é um LINK de verdade para o alias permanente
 * `/api/versoes/ultima/download`.
 *
 * Duas variantes (landing-2, item 1):
 * - `chamada`: o botão primário "Testar grátis" do topo, do hero e da chamada final — só o link (com a seta decorativa,
 *   quando pedida). Sem versão, é um botão desabilitado com o motivo no título; quem mostra o motivo por extenso é a
 *   nota da página (o hero).
 * - `nota` (padrão): o grupo dos planos, com a versão, a data, o tamanho e o endereço escrito para copiar e colar.
 */
export function BaixarDevKit({ estado, texto, variante = 'nota', seta = false }: {
  estado: EstadoDaVersao;
  texto: string;
  variante?: 'chamada' | 'nota';
  seta?: boolean;
}) {
  const conteudo = <>{texto}{seta && <span aria-hidden="true"> →</span>}</>;

  if (variante === 'chamada') {
    return estado.tipo === 'pronta'
      ? <a className="botao botao-primario cta" href={api.enderecoDoDownload()}>{conteudo}</a>
      : <button className="botao botao-primario cta" type="button" disabled title={motivoSemDownload(estado)}>{conteudo}</button>;
  }

  const grupo = `Download do dev.kit: ${texto}`;
  if (estado.tipo !== 'pronta') {
    return (
      <div className="baixar" role="group" aria-label={grupo}>
        <button className="botao botao-escuro cta" type="button" disabled>{conteudo}</button>
        <span className="baixar-nota">{motivoSemDownload(estado)}</span>
      </div>
    );
  }

  const { versao } = estado;
  // A versão COMPLETA (9.1) do projeto versoes-e-novidades; uma API anterior a ele só manda o inteiro.
  const numero = versao.versaoCompleta || versao.versao;
  const endereco = api.enderecoDoDownload();
  return (
    <div className="baixar" role="group" aria-label={grupo}>
      <a className="botao botao-escuro cta" href={endereco}>{conteudo}</a>
      <span className="baixar-nota">
        versão {numero} · {formatar.data(versao.publicadaEm)} · {formatar.megabytes(versao.tamanhoBytes)} · 14 dias grátis, sem login
      </span>
      <span className="baixar-endereco">
        Ou copie o endereço: <code>{endereco}</code>
      </span>
    </div>
  );
}
