import { chaveDoRepositorio, ondeRodaASuite, origemDoCi, textoDasMudancas, textoDoCi } from '../../api/ciDosRepositorios';
import type { Projeto } from '../../api/projetos';
import { formatar } from '../../formatar';
import { nomeDoRepositorio } from '../../paginas/catalogo/conteudo';
import { Selo } from '../Selo';

/**
 * (funcionamento-workflow, item 7) O CI com que o projeto encerra, SÓ para consulta: por repositório, o que o dev.kit cobra, de
 * onde veio e o que mudou. O projeto sem o campo (a API ou o dev.kit antigos) fica sem o cartão; com ele, o repositório que
 * falta na lista aparece como ainda sem leitura.
 */
export function CiDoProjeto({ projeto }: { projeto: Projeto }) {
  if (!projeto.ciDosRepositorios?.length) return null;
  const porChave = new Map(projeto.ciDosRepositorios.map(ci => [chaveDoRepositorio(ci.repositorio), ci]));
  const linhas = projeto.repositorios.map(url => ({ chave: chaveDoRepositorio(url), nome: nomeDoRepositorio(url), ci: porChave.get(chaveDoRepositorio(url)) }));
  const repetido = (nome: string) => linhas.filter(l => l.nome.toLowerCase() === nome.toLowerCase()).length > 1;
  const ultima = linhas.map(l => l.ci?.lidaEm).filter((em): em is string => !!em).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
  const leitura = ultima && formatar.diaEHora(ultima);
  return <section className="cartao projeto-ci" aria-labelledby="projeto-ci-titulo"><h3 id="projeto-ci-titulo">CI dos repositórios</h3>
    <p>{leitura ? `O que o dev.kit cobra ao encerrar, lido do GitHub em ${leitura}.` : 'O que o dev.kit cobra ao encerrar. Nenhum repositório foi lido ainda.'}</p>
    <ul>{linhas.map(({ chave, nome, ci }) => {
      const origem = origemDoCi(ci);
      const mudou = textoDasMudancas(ci?.mudancas);
      const lidoEm = ci?.lidaEm && formatar.diaEHora(ci.lidaEm);
      // A data de cada mudança é a da leitura que a encontrou; a linha lida em outra hora que a do topo diz a dela.
      const detalhe = [mudou && (lidoEm ? `${mudou} em ${lidoEm.split(' às ')[0]}` : mudou), ondeRodaASuite(ci)].filter(Boolean)
        .map((frase, i) => (i ? frase.charAt(0).toLowerCase() + frase.slice(1) : frase).replace(/\.$/, '')).join('; ');
      return <li key={chave}>
        <strong>{repetido(nome) ? chave : nome}</strong>
        <div><span>{textoDoCi(ci)}</span>
          {(detalhe || (lidoEm && lidoEm !== leitura)) && <small>{[detalhe && `${detalhe}.`, lidoEm && lidoEm !== leitura && `Lido em ${lidoEm}.`].filter(Boolean).join(' ')}</small>}</div>
        <Selo variante={origem.variante}>{origem.rotulo}</Selo>
      </li>;
    })}</ul>
  </section>;
}
