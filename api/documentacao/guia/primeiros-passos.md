# Primeiros passos

Este tópico resume o guia de instalação que acompanha o pacote do dev.kit (`docs/INSTALACAO.md` e `docs/PREMISSAS.md`, na pasta do zip). Lá está o passo a passo completo; aqui, o essencial para chegar à primeira task.

## Instalar

1. **Windows 10 ou 11, 64 bits**, com internet e permissão para instalar programas. Não precisa de .NET: o app é um executável único.
2. **Extraia o zip inteiro** numa pasta fixa (por exemplo `C:\devkit`). Os executáveis ficam juntos; não rode de dentro do zip nem de uma pasta temporária.
3. **Abra o `setup.exe`**: ele instala o Git, a GitHub CLI, a CLI do agente e o TortoiseGit, oferece o .NET SDK e o Kiro CLI como opcionais e grava o seu nome e e-mail do git. Ao fim, use os botões **Entrar** de cada CLI.
4. **Abra o `devkit.exe` e entre** com a conta do dev.kit (a da sua empresa, ou crie uma em dev.kit.page). O login abre no navegador e volta ao app sozinho.
5. **Confira em Configurações** se o GitHub e o agente aparecem autenticados. No terminal, `devcli config` mostra o mesmo.

Na primeira abertura você tem 14 dias de teste; depois, a licença vem do login da conta. Os seus dados ficam fora da pasta do pacote: atualizar é extrair o pacote novo por cima.

## As premissas

- **As credenciais são suas.** O Git com nome e e-mail, a GitHub CLI autenticada (`gh auth status`) e o agente com o login dele, feito por você. O dev.kit não pede nem guarda token.
- **O dev.kit clona, não você.** Adicione o repositório pelo app ou pelo `devcli` e deixe cada task trabalhar na pasta e no branch que o dev.kit prepara.
- **O que o repositório pede, você instala.** O .NET SDK para projetos .NET, o Node para projetos web, os Build Tools para .NET Framework antigo.
- **O `devcli` simula antes de gravar.** Nada é escrito sem `--aplicar`.
- **Os portões continuam seus.** Aprovar, publicar, abrir a Pull Request e fazer o merge: o agente nunca faz isso sozinho.

## A primeira task

1. Abra o **Orquestrador** e peça em linguagem natural: "implemente o work item 120" ou "ajuste a mensagem de erro do login".
2. Ele propõe o fluxo e abre a task; o agente trabalha e chama você só quando precisa de uma decisão.
3. Confira o resultado na aba **Entrega** da task.

## Para ir além

Veja **Conversando com o Orquestrador** para o dia a dia, e a referência do [Orquestrador](../recursos/orquestrador.md) e do [devcli](../recursos/devcli.md).
