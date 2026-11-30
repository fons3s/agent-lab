# Arquitetura

## Um pedido, do começo ao fim

1. **Pedido**: chega por `POST /api/pedidos` (painel ou aparelho pareado com papel "comandar") ou por um gancho `UserPromptSubmit` (sessão aberta no terminal). Vira o evento `pedido` e entra na fila.
2. **Estação**: quando há estação livre, `estacao_reservada`. O número de estações é o limite de execuções em paralelo.
3. **Execução**: o executor chama `claude -p --output-format stream-json` com:
   - `--strict-mcp-config` e um `.mcp.json` próprio, só com o servidor `agentco` (sem os conectores da sua conta);
   - `--permission-prompt-tool mcp__agentco__autorizar`;
   - para um agente habilitado: `--agents` com a definição dele, `--agent <especialidade>`, `--allowedTools` com as pré-aprovações da ficha, e a pasta do projeto como diretório de trabalho.
4. **Tradução**: cada linha do stream vira evento: `sessao_iniciada`, `ferramenta`, `texto`, `etapa_concluida` (uma tarefa da lista marcada como concluída), `ajudante` (subagente chamado/terminou), `execucao_fim` com uso (turnos, tokens, duração).
5. **Permissão**: o Claude Code chama a ferramenta `autorizar` do servidor MCP. Ela pergunta ao serviço. Se a ferramenta escreve fora dos arquivos da ficha (ou fora da pasta do projeto), nega na hora com o motivo. Senão, vira `autorizacao_pedida` e espera você no painel. Execução terminada expira os pedidos pendentes.
6. **Fim**: `execucao_fim` libera a estação. Limite do plano detectado vira `limite`: novos pedidos esperam até você liberar.

## Diário e estado

- `diario.jsonl` é só acrescentado. Cada evento tem `seq`, `em` e uma `chave` opcional; eventos com chave repetida são ignorados (ganchos podem chegar duas vezes).
- `Empresa` (em `estado.mjs`) reconstrói execuções, estações, fila, sessões, autorizações e limite aplicando os eventos em ordem. Reiniciar o serviço = reler o diário; execuções que estavam rodando viram `interrompida`.
- O navegador recebe o estado público inteiro e cada evento novo por SSE (`/api/eventos`).

## Regra do mundo

O mundo só mostra o que um evento afirmou. A única coisa inventada é a rotina de lazer (andar, café, sofá), que acontece longe das estações. Trabalho sempre aparece na estação, com o monitor ligado. Sem notícia há 15 minutos, o personagem mostra "?"; há uma hora, volta para a convivência.

## Agentes

- Ficha validada ao carregar: ferramentas conhecidas, nada de "faz tudo", ferramenta de escrita exige lista de arquivos, nada de `**` no repositório inteiro, pré-aprovações perigosas recusadas, rede só se a ficha disser.
- Ciclo: `rascunho` → `verificando` → `habilitado` (ou de volta a `rascunho` com o motivo) ↔ `pausado`.
- Habilitar instala `~/.claude/agents/<especialidade>.md` com uma marca do serviço. Arquivo com o mesmo nome criado por você não é sobrescrito.
- Id e personagem são permanentes; o nome é um apelido editável com histórico.

## Segurança local

- O serviço escuta só em `127.0.0.1`, exige token (no endereço, nunca em log de acesso) e recusa `Host` estranho.
- O acesso remoto usa outra porta e só aceita aparelhos quando ligado no painel. Ver `ACESSO_REMOTO.md`.
