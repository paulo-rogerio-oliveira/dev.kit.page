# Fixture de paridade da skill de compilação (US #878)

`compilar-produto.json` é o JSON CANÔNICO de uma skill somente comando marcada como de compilação (`isCompilation`):
o arquivo que o `ExportarSkill` daqui e o `SkillJson.Export` do git.kit escrevem, byte a byte (em LF, sem quebra no fim).

O MESMO arquivo existe no git.kit, em `tests/GitKit.Core.Catalogo.Tests/Skills/ContratoDaCompilacao/`, e os dois lados
fixam o mesmo hash (`FormatosDoCatalogoCompilacaoTests` aqui, `CompilacaoDaSkillTests` lá). Mudar o formato da
marcação de um lado obriga a mudar os DOIS: regrave a fixture, confira o hash novo à mão e copie o arquivo para o outro
repositório no mesmo pedido de mudança.
