import { useState } from 'react';
import type { Midia as DadosDaMidia } from '../conteudo/landing';
import { Janela } from './Janela';
import { Midia } from './Midia';
import { usePrefereMenosMovimento } from './usePrefereMenosMovimento';

/**
 * O vídeo curto de uso no primeiro enquadramento da landing (landing-2, item 1; propostas home v010 e home-mobile v008):
 * a moldura clara com o título, o vídeo sem som em loop e, abaixo dele — nunca por cima —, a legenda e o botão que
 * pausa e retoma o loop. Com prefers-reduced-motion fica o pôster parado, sem o botão; se o vídeo falhar, a imagem
 * entra no lugar e o botão sai junto.
 */
export function VideoDoHero({ janela, legenda, midia, pausar, reproduzir }: {
  janela: string;
  legenda: string;
  midia: DadosDaMidia;
  pausar: string;
  reproduzir: string;
}) {
  const menosMovimento = usePrefereMenosMovimento();
  const [pausado, setPausado] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const comControle = Boolean(midia.video) && !menosMovimento && !falhou;

  return (
    <figure className="video-do-hero">
      <Janela titulo={janela}>
        <Midia midia={midia} pausado={pausado} aoFalhar={() => setFalhou(true)} />
      </Janela>
      <figcaption className="legenda-do-video">
        <span>{legenda}</span>
        {comControle && (
          <button type="button" className="botao-do-video" onClick={() => setPausado((p) => !p)}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
              {pausado
                ? <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" />
                : <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>}
            </svg>
            {pausado ? reproduzir : pausar}
          </button>
        )}
      </figcaption>
    </figure>
  );
}
