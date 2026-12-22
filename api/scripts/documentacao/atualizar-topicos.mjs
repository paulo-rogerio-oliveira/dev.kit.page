#!/usr/bin/env node
// Atualiza a cópia da documentação por tópico que a API embute (api/documentacao/topicos), a partir do dev.kit.docs
// num COMMIT FIXO (nunca um branch): o índice (docs/topicos/indice.json) e o markdown de cada tópico dele, mais o
// fonte.json com o repositório, o commit e a data do commit. Lê pelo `gh api` (GET), com o login do gh de quem roda.
//
//   node api/scripts/documentacao/atualizar-topicos.mjs <sha-de-40-caracteres>
//
// Depois: rode os testes da documentação (DocumentacaoEmbutidaTests e DocumentacaoApiTests) e faça o commit da pasta.
// A decisão (por que a cópia é embutida, e não lida do release) está em docs/documentacao-por-topico.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORIO = 'paulo-rogerio-oliveira/dev.kit.docs';
const commit = process.argv[2] ?? '';
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error('Informe o commit do dev.kit.docs com os 40 caracteres (um branch muda; o commit fixo não).');
  process.exit(2);
}

const destino = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'documentacao');
const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const bruto = caminho => gh(`repos/${REPOSITORIO}/contents/${caminho}?ref=${commit}`, '-H', 'Accept: application/vnd.github.raw');

const indiceTexto = bruto('docs/topicos/indice.json');
const indice = JSON.parse(indiceTexto);
const data = JSON.parse(gh(`repos/${REPOSITORIO}/commits/${commit}`)).commit.committer.date;

rmSync(join(destino, 'topicos'), { recursive: true, force: true });
const gravar = (relativo, texto) => {
  const arquivo = join(destino, ...relativo.split('/'));
  mkdirSync(dirname(arquivo), { recursive: true });
  // UTF-8 sem BOM e LF, como no dev.kit.docs.
  writeFileSync(arquivo, texto.replace(/\r\n/g, '\n'), 'utf8');
};

gravar('topicos/indice.json', indiceTexto);
for (const topico of indice.topicos) {
  if (!/^(recursos|fluxos)\/[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(topico.caminho)) throw new Error(`Caminho fora do contrato: ${topico.caminho}`);
  gravar(`topicos/${topico.caminho}`, bruto(`docs/topicos/${topico.caminho}`));
}
gravar('fonte.json', JSON.stringify({ repositorio: REPOSITORIO, commit, data }, null, 2) + '\n');
console.log(`${indice.topicos.length} tópicos do ${REPOSITORIO}@${commit.slice(0, 7)} (${data}) em ${destino}`);
