import { Link } from 'react-router-dom';
import { LinkEmNovaAba } from '../componentes/LinkEmNovaAba';
import { PaginaInstitucional } from '../componentes/PaginaInstitucional';
import { SOBRE } from '../conteudo/institucional';

/** Quem desenvolve o dev.kit (/sobre, projeto termos, item 3; proposta sobre-nos v005): a pessoa, a experiência, os números e o contato. */
export function Sobre() {
  const { pessoa, experiencia, confianca, projeto, contato } = SOBRE;
  return (
    <PaginaInstitucional rotulo={SOBRE.rotulo} titulo={SOBRE.titulo} subtitulo={SOBRE.subtitulo}>
      <div className="sobre-corpo">
        <section className="cartao sobre-pessoa" aria-labelledby="sobre-pessoa">
          <span className="sobre-iniciais" aria-hidden="true">{pessoa.iniciais}</span>
          <h2 id="sobre-pessoa">{pessoa.nome}</h2>
          <p>{pessoa.papel}</p>
          <LinkEmNovaAba className="botao botao-primario" para={pessoa.linkedin.destino}>
            {pessoa.linkedin.rotulo} <span aria-hidden="true">↗</span>
          </LinkEmNovaAba>
        </section>
        <div className="sobre-texto">
          <section className="cartao" aria-labelledby="sobre-experiencia">
            <h2 id="sobre-experiencia">{experiencia.titulo}</h2>
            <p className="sobre-cargo">{experiencia.cargo}</p>
            <p>{experiencia.resumo}</p>
          </section>
          <section className="cartao" aria-labelledby="sobre-confianca">
            <h2 id="sobre-confianca">{confianca.titulo}</h2>
            <ul className="sobre-numeros">
              {confianca.numeros.map((n) => <li key={n.texto}><strong>{n.valor}</strong> <span>{n.texto}</span></li>)}
            </ul>
            <ul className="sobre-argumentos">
              {confianca.argumentos.map((a) => <li key={a.nome}><strong>{a.nome}</strong> {a.texto}</li>)}
            </ul>
          </section>
          <section className="cartao" aria-labelledby="sobre-projeto">
            <h2 id="sobre-projeto">{projeto.titulo}</h2>
            <p>{projeto.texto}</p>
          </section>
          <section className="cartao" aria-labelledby="sobre-contato">
            <h2 id="sobre-contato">{contato.titulo}</h2>
            <p>{contato.texto}</p>
            <div className="ctas">
              {contato.acoes.map((a) => <Link key={a.destino} className="botao botao-fantasma" to={a.destino}>{a.rotulo}</Link>)}
            </div>
          </section>
        </div>
      </div>
    </PaginaInstitucional>
  );
}
