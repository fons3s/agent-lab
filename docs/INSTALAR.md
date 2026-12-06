# Instalar

## Windows

1. Baixe o repositório para acessar `instalar.ps1`. No PowerShell, rode `.\instalar.ps1` para conferir o WSL e o Ubuntu.
2. Se faltar Ubuntu, abra o PowerShell como administrador e rode `.\instalar.ps1 -Aplicar`. Reinicie se o Windows pedir e abra o Ubuntu para concluir a configuração.
3. Rode `.\instalar.ps1 -Repositorio URL_DO_REPOSITORIO` com uma URL sem credenciais. O clone fica em `~/agent-lab` no Ubuntu. Acrescente `-Obsidian` se quiser instalar o aplicativo no Windows.

## Ubuntu e macOS

1. Abra o terminal na pasta do repositório. No Ubuntu, instale Git e curl com `sudo apt install git curl` se faltarem. No macOS, tenha o Homebrew disponível se quiser usá-lo para instalar Git, tmux ou Obsidian.
2. Rode `./instalar.sh`. Se faltar Node 20+, o script baixa o Node 22 LTS, confere o SHA-256 e coloca o Node em `~/.local/opt`. Siga a instrução de PATH para os próximos terminais. Use `./instalar.sh --so-conferir` para apenas conferir.
3. Se o doutor indicar que falta Claude Code, rode o comando sugerido. Abra o Claude Code na pasta do repositório e peça “instale este ambiente”.

## Aplicar e conferir

O spec fica em `${AGENTCO_AMBIENTE:-$HOME/.agent-company/ambiente}/ambiente.json`. Marque com `true` os componentes que quer instalar. O graphify inclui o uv. O cofre é preparado ao marcar Obsidian. No Windows, abra o cofre pelo Explorador com o caminho correspondente em `\\wsl.localhost\Ubuntu`, usando o nome da sua distribuição.

Rode `npm run componentes` para ver o plano e `npm run componentes -- --aplicar` para executar. Rode manualmente os comandos de administração e login indicados. Depois, confira com `npm run doutor` ou `npm run doutor -- --json`.

## Desfazer

- Guarde uma cópia de `AGENTCO_AMBIENTE` para preservar o spec e as notas. O cofre contém arquivos Markdown comuns.
- Remova apenas as ferramentas que instalou para este ambiente, pelo gerenciador que as instalou. Use `uv tool uninstall graphifyy` para o graphify e `npm uninstall -g @openai/codex` para o Codex. Para Claude Code e uv, siga a remoção oficial.
- Se o script instalou o Node, remova o link `~/.local/opt/agentco-node` e a pasta de versão para a qual ele aponta. Retire a entrada de PATH se você a adicionou ao perfil do terminal.
- Se instalou os ganchos, use a cópia feita pelo instalador ou remova só as entradas que apontam para `servico/gancho.mjs` nas configurações do Claude Code.
