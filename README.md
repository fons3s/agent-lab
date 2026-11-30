# Agent Company

Um modelo neutro para montar a sua própria "empresa" de agentes do Claude Code: uma equipe com fichas, uma sessão principal que coordena, permissões que passam por você, um diário de eventos, métricas de desempenho, acesso remoto pareado e um mundo em pixel art que mostra quem está trabalhando.

É um quebra-cabeça sem imagem: todas as peças já se encaixam e funcionam, mas a aparência, os nomes, os projetos e a equipe ficam por sua conta.

```
            pedido (painel, celular ou terminal)
                          │
        ┌─────────────────▼─────────────────┐
        │  serviço (Node, sem dependências)  │
        │  fila · estações · diário.jsonl    │◄──── ganchos do Claude Code (sessões do terminal)
        └──┬──────────────┬──────────────┬───┘
           │              │              │
   claude -p (stream)  servidor MCP    /api/eventos (SSE)
   um processo por     de permissões        │
   estação             (pergunta a você)    ├── painel: equipe, pedidos, autorizações, desempenho
                                            └── mundo: escritório em pixel art, ao vivo
```

## O que tem aqui

| Peça | Onde | O que faz |
|---|---|---|
| Orquestração | `servico/executor.mjs` | Roda o Claude Code em modo não interativo (`claude -p --output-format stream-json`), um processo por estação, com fila, limite do plano, cancelamento e retomada de sessão. |
| Servidor MCP de permissões | `servico/mcp-permissao.mjs` | Servidor MCP por stdio usado em `--permission-prompt-tool`. Cada uso de ferramenta não pré-aprovado vira um pedido de autorização no painel. A ficha do agente nega antes de perguntar o que estiver fora dos arquivos dele. |
| Equipe com fichas | `equipe/`, `servico/agentes.mjs` | 8 papéis com ficha de 10 itens (objetivo, escopo, ferramentas, arquivos que pode alterar, quando pedir ajuda…). Cada agente só é habilitado depois de passar numa tarefa de verificação só de leitura; aí vira subagente em `~/.claude/agents`. |
| Ganchos | `servico/gancho.mjs`, `servico/instalar-ganchos.mjs` | Sessões que você abre no terminal aparecem no mundo: pedido, ferramentas, subagentes chamados, tarefas concluídas. |
| Diário de eventos | `servico/estado.mjs` | Tudo é um evento acrescentado em `diario.jsonl`. O estado é reconstruído a partir dele, sem duplicar (cada evento tem chave). |
| Métricas | `servico/metricas.mjs`, `GET /api/metricas` | Execuções, taxa de conclusão, duração mediana e p90, turnos, tokens, ferramentas, autorizações pedidas/negadas e quanto tempo o trabalho esperou por você. Só a partir do diário. |
| Acesso remoto | `servico/acesso.mjs` | Pareamento por código de uso único, cookie `__Host-`, papéis "ver" e "comandar", revogação e registro. Pensado para Tailscale Funnel. Nada de segredo em texto puro no disco. |
| Mundo | `web/mundo.js`, `web/sprites.js`, `web/tema.js` | Phaser 3. Cada agente tem uma estação; o monitor liga quando ele trabalha e fica vermelho quando espera você. Personagens gerados por semente. |
| Skill da missão | `claude/skills/missao/SKILL.md` | Roteiro para a sessão principal: plano da coordenação, execução em ondas, revisão, verificação e entrega só com autorização. |
| Projeto de exemplo | `exemplos/app-demo` | Um projeto pequeno onde cada agente tem algo verificável para responder. |

A ideia de RAG (busca em base local antes de responder) cabe no papel `ia-linguagem`, mas não vem implementada: depende do seu domínio.

## Começar

Precisa de Node 20 ou mais novo e, para execuções reais, do Claude Code instalado e logado.

```sh
npm test              # 39 testes com um Claude falso: rodam em qualquer máquina, sem internet
npm run teste-falso   # serviço com o Claude falso, para ver o mundo e o painel sem gastar nada
npm start             # serviço com o Claude Code de verdade
npm run ganchos       # mostra o trecho de ganchos; com "-- --aplicar" instala com cópia de segurança
```

O terminal mostra o endereço com o token (`http://127.0.0.1:7700/#token=…`). O mundo fica em `/` e o painel em `/painel`.

## Personalizar

Veja `docs/PERSONALIZAR.md`. Em resumo:

1. **Aparência**: `web/tema.js` (nome, placa, cores). Troque `semente` ou use `?semente=qualquer-coisa` para sortear outra equipe. No painel, "Sortear personagens".
2. **Equipe**: `equipe/equipe.json` e um `<especialidade>.md` por agente. Mude papéis, ferramentas, arquivos permitidos e a tarefa de verificação.
3. **Projetos**: `AGENTCO_PROJETOS=/caminho` aponta para a pasta onde ficam os seus projetos; `perfil.aplicativo` diz qual é o de cada agente.
4. **Fluxo**: `claude/skills/missao/SKILL.md`. Copie para `~/.claude/skills/missao/` e ajuste a tabela de projetos.

## Configuração

| Variável | Padrão | Para quê |
|---|---|---|
| `AGENTCO_PORTA` | `7700` | porta local (só `127.0.0.1`) |
| `AGENTCO_PORTA_REMOTA` | porta + 1 | porta para o Funnel |
| `AGENTCO_DADOS` | `~/.agent-company` | diário, aparelhos e token |
| `AGENTCO_ESTACOES` | `2` | execuções em paralelo |
| `AGENTCO_PROJETOS` | `exemplos/` | pasta dos projetos |
| `AGENTCO_SUBAGENTES` | `~/.claude/agents` | onde os habilitados são instalados |
| `AGENTCO_PERMISSAO` | `default` | modo de permissão do Claude Code |
| `AGENTCO_NOMES_RESERVADOS` | vazio | nomes que a equipe não pode usar, separados por vírgula |

## Documentos

- `docs/ARQUITETURA.md`: o fluxo de um pedido, eventos e decisões de projeto.
- `docs/PERSONALIZAR.md`: tema, personagens, equipe e projetos.
- `docs/ACESSO_REMOTO.md`: pareamento, papéis e o que fica exposto.

## Licença

MIT.
