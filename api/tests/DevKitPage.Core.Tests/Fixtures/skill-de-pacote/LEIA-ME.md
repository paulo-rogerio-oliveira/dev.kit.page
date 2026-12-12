# Fixture de paridade da skill de pacote (projeto visual, item 1)

`empacotar-produto.json` é o JSON CANÔNICO de uma skill somente comando marcada como a do pacote (`isPackage`): o
arquivo que o `FormatosDoCatalogo.ExportarSkill` daqui e o `SkillJson.Export` do git.kit escrevem, byte a byte (em LF,
sem quebra no fim).

O MESMO arquivo existe no git.kit, em `tests/GitKit.Core.Catalogo.Tests/Skills/ContratoDoPacote/`, e os dois lados
fixam o mesmo hash (`FormatosDoCatalogoPacoteTests` aqui, `PacoteDaSkillTests` lá). Mudar o formato da marcação de um
lado obriga a mudar os DOIS: regrave a fixture, confira o hash novo à mão e copie o arquivo para o outro repositório no
mesmo pedido de mudança.
