# Agent Company

Instalador de um ambiente próprio de agentes do Claude Code. Você conta para a sua IA como quer trabalhar, ela escreve um arquivo com as suas escolhas (o **spec**) e o instalador monta o resto: equipe, aparência, telas, limites de autonomia e ferramentas.

O repositório é neutro de propósito. Nome, cores, personagens, papéis e projetos são seus e ficam fora dele, então atualizar o motor não apaga a sua personalização.

## Instalar

```sh
git clone https://github.com/fons3s/agent-lab && cd agent-lab
./instalar.sh        # confere a máquina e instala o Node se faltar
claude               # e peça: "instale este ambiente"
```

No Windows, comece por `instalar.ps1`, que prepara o Ubuntu (WSL). O passo a passo está em `docs/INSTALAR.md`.

> **Em teste.** O instalador foi testado no Ubuntu (WSL). Windows (`instalar.ps1`), macOS e a instalação automática de Codex, Obsidian, graphify e Tailscale ainda não passaram por teste real. Se algo falhar, abra uma issue.

A IA pergunta, um bloco por vez: para que você vai usar, o que cada agente faz e não faz, nome e aparência (com as suas referências visuais), telas e controles, e o nível de autonomia. Depois mostra o plano e espera o seu sim.

| Nível | O que acontece |
|---|---|
| `observar` | só lê o projeto |
| `perguntar` | pede autorização para escrever (padrão) |
| `equilibrado` | escreve nos arquivos da ficha; pergunta o resto |
| `autonomo` | escreve nos arquivos da ficha; recusa o resto, sem perguntar |

Quem aplica o nível é o serviço, a cada uso de ferramenta, e não um texto no prompt. O contrato completo está em `docs/AMBIENTE.md`.

## Como funciona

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
| Ambiente | `servico/ambiente/`, `modelos/usos/` | Valida o spec, mostra o plano, gera equipe, tema e telas com recibo e cópia de segurança, confere e instala os componentes. |
| Autonomia | `servico/ambiente/autonomia.mjs` | Decide permitir, perguntar ou negar cada uso de ferramenta, pelo nível, pela ficha e pelo caminho real do arquivo. |
| Telas em sincronia | `web/ao-vivo.js` | Mundo e painel usam a mesma conexão, a mesma regra e o relógio do serviço. Uma queda aparece na tela. |
| Equipe com fichas | `equipe/`, `servico/agentes.mjs` | 8 papéis com ficha de 10 itens (objetivo, escopo, ferramentas, arquivos que pode alterar, quando pedir ajuda…). Cada agente só é habilitado depois de passar numa tarefa de verificação só de leitura; aí vira subagente em `~/.claude/agents`. |
| Ganchos | `servico/gancho.mjs`, `servico/instalar-ganchos.mjs` | Sessões que você abre no terminal aparecem no mundo: pedido, ferramentas, subagentes chamados, tarefas concluídas. |
| Diário de eventos | `servico/estado.mjs` | Tudo é um evento acrescentado em `diario.jsonl`. O estado é reconstruído a partir dele, sem duplicar (cada evento tem chave). |
| Métricas | `servico/metricas.mjs`, `GET /api/metricas` | Execuções, taxa de conclusão, duração mediana e p90, turnos, tokens, ferramentas, autorizações pedidas/negadas e quanto tempo o trabalho esperou por você. Só a partir do diário. |
| Acesso remoto | `servico/acesso.mjs` | Pareamento por código de uso único, cookie `__Host-`, papéis "ver" e "comandar", revogação e registro. Pensado para Tailscale Funnel. Nada de segredo em texto puro no disco. |
| Mundo | `web/mundo.js`, `web/sprites.js`, `web/tema.js` | Phaser 3. Cada agente tem uma estação; o monitor liga quando ele trabalha e fica vermelho quando espera você. Personagens gerados por semente. |
| Skill da missão | `claude/skills/missao/SKILL.md` | Roteiro para a sessão principal: plano da coordenação, execução em ondas, revisão, verificação e entrega só com autorização. |
| Projeto de exemplo | `exemplos/app-demo` | Um projeto pequeno onde cada agente tem algo verificável para responder. |

A ideia de RAG (busca em base local antes de responder) cabe no papel `ia-linguagem`, mas não vem implementada: depende do seu domínio.

## Experimentar sem instalar

Precisa de Node 20 ou mais novo e, para execuções reais, do Claude Code instalado e logado.

```sh
npm test              # 81 testes com um Claude falso: rodam em qualquer máquina, sem internet
npm run teste-falso   # serviço com o Claude falso, para ver o mundo e o painel sem gastar nada
npm start             # serviço com o Claude Code de verdade
npm run ganchos       # mostra o trecho de ganchos; com "-- --aplicar" instala com cópia de segurança
```

O terminal mostra o endereço com o token (`http://127.0.0.1:7700/#token=…`). O mundo fica em `/` e o painel em `/painel`.

## Personalizar

Edite o spec e aplique de novo:

```sh
npm run ambiente -- exemplo software > ../meu-ambiente.json
npm run ambiente -- plano ../meu-ambiente.json
npm run ambiente -- aplicar ../meu-ambiente.json --sim
npm run doutor
```

Reinicie o serviço depois de aplicar. Para trocar a arte dos personagens ou o cenário, veja `docs/PERSONALIZAR.md`.

## Configuração

| Variável | Padrão | Para quê |
|---|---|---|
| `AGENTCO_PORTA` | `7700` | porta local (só `127.0.0.1`) |
| `AGENTCO_PORTA_REMOTA` | porta + 1 | porta para o Funnel |
| `AGENTCO_AMBIENTE` | `~/.agent-company/ambiente` | spec e arquivos gerados |
| `AGENTCO_DADOS` | `~/.agent-company` | diário, aparelhos e token |
| `AGENTCO_ESTACOES` | `2` | execuções em paralelo |
| `AGENTCO_PROJETOS` | `exemplos/` | pasta dos projetos |
| `AGENTCO_SUBAGENTES` | `~/.claude/agents` | onde os habilitados são instalados |
| `AGENTCO_PERMISSAO` | `default` | modo de permissão do Claude Code |
| `AGENTCO_NOMES_RESERVADOS` | vazio | nomes que a equipe não pode usar, separados por vírgula |

## Documentos

- `docs/INSTALAR.md`: Windows, Ubuntu e macOS, e como desfazer.
- `docs/AMBIENTE.md`: o spec, a autonomia e os comandos.
- `docs/ARQUITETURA.md`: o fluxo de um pedido, eventos e decisões de projeto.
- `docs/PERSONALIZAR.md`: tema, personagens, equipe e projetos.
- `docs/ACESSO_REMOTO.md`: pareamento, papéis e o que fica exposto.

## Licença

MIT.
