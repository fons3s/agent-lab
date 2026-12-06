# Ambiente: do spec à instalação

O repositório é o instalador. Quem usa descreve o ambiente num arquivo, o **spec**, e o instalador transforma esse arquivo em equipe, aparência, telas, limites de autonomia e ferramentas instaladas. Nada do que a pessoa escolhe fica dentro do repositório, então `git pull` atualiza o motor sem apagar a personalização.

```
 IA da pessoa ──entrevista──► ambiente.json ──validar──► plano ──aprovação──► aplicar ──► verificar
 (AGENTS.md)                  (o spec)                  (nada muda)          (com recibo)   (doutor)
```

## Pastas

| Pasta | Dono | Conteúdo |
|---|---|---|
| repositório | projeto | motor, modelos de equipe, temas prontos, instalador |
| `~/.agent-company/ambiente/` (`AGENTCO_AMBIENTE`) | pessoa | `ambiente.json`, `equipe/`, `tema.json`, `telas.json`, `recibo.json` |
| `~/.agent-company/` (`AGENTCO_DADOS`) | serviço | diário, aparelhos, conexão |

Sem `ambiente.json`, o serviço abre com o exemplo neutro que já vem no repositório.

## O spec (versão 1)

```json
{
  "versao": 1,
  "uso": { "tipo": "software", "descricao": "Manter dois aplicativos web", "projetos": "~/projetos" },
  "agentes": [
    { "id": "interface", "nome": "Íris", "modelo": "interface", "faz": ["telas", "acessibilidade"], "naoFaz": ["publicar"], "projeto": "meu-site", "escrita": ["web/**"], "autonomia": "perguntar" }
  ],
  "aparencia": {
    "nome": "Meu Ateliê", "placa": "MEU ATELIÊ", "tema": "neutro", "semente": "meu-atelie",
    "cores": { "fundo": "#f7f8fa", "superficie": "#ffffff", "texto": "#2b2f36", "destaque": "#4f6bff" },
    "icone": null,
    "referencias": [ { "tipo": "link", "valor": "https://exemplo.com", "observar": "cores quentes e cantos retos" } ]
  },
  "telas": { "inicio": "mundo", "ativas": ["mundo", "painel"], "blocos": ["autorizacoes", "pedidos", "equipe", "desempenho", "aparelhos"] },
  "autonomia": { "nivel": "perguntar", "execucoesParalelas": 2, "sempreNegar": [] },
  "componentes": { "claude": true, "codex": false, "graphify": true, "obsidian": true, "tailscale": false }
}
```

- `uso.tipo`: `software`, `conteudo`, `pesquisa`, `operacao` ou `outro`. Sugere um conjunto inicial de agentes; não limita nada.
- `agentes[].modelo`: uma ficha de `equipe/` ou `generico`. De 1 a 12 agentes.
- `aparencia.icone`: um emoji ou uma letra para a aba do navegador, ou `null`.
- `aparencia.referencias`: `link`, `arquivo` ou `texto`, sempre com `observar` (o que aproveitar). Elas orientam a produção visual. O instalador não baixa links.
- `telas.blocos`: quais blocos do painel aparecem e em que ordem. `autorizacoes` é obrigatório, porque sem ele um agente ficaria esperando para sempre.

## Autonomia é regra do serviço, não texto de prompt

| Nível | Ler dentro do projeto | Escrever nos arquivos da ficha | Comandos pré-aprovados da ficha | Resto |
|---|---|---|---|---|
| `observar` | sim | negado | negado | negado |
| `perguntar` (padrão) | sim | pergunta | sim | pergunta |
| `equilibrado` | sim | sim | sim | pergunta |
| `autonomo` | sim | sim | sim | nega sem perguntar |

`autonomo` serve para trabalhar sem a pessoa por perto: o que passaria por uma pergunta é recusado, nunca liberado. Ler fora da pasta do projeto conta como "resto". Em todos os níveis, escrever fora dos arquivos da ficha é negado. A autonomia de um agente pode ser menor que a do ambiente, nunca maior. `sempreNegar` vence qualquer liberação. Não existe nível que pule as permissões do Claude Code.

## Comandos

| Comando | Efeito |
|---|---|
| `npm run ambiente -- exemplo <tipo>` | imprime um spec inicial |
| `npm run ambiente -- validar <arquivo>` | lista todos os erros de uma vez, com o caminho do campo |
| `npm run ambiente -- plano <arquivo>` | mostra o que será criado, alterado e instalado; não muda nada |
| `npm run ambiente -- aplicar <arquivo> --sim` | gera o ambiente; faz cópia do anterior e grava o recibo |
| `npm run doutor` | confere cada componente e diz como resolver o que faltar |
| `npm run componentes -- --aplicar` | instala os componentes marcados no spec |

Aplicar duas vezes o mesmo spec não muda nada. Um arquivo gerado que a pessoa editou à mão é preservado e aparece no plano como conflito.

## Componentes

| Componente | Obrigatório | Para quê |
|---|---|---|
| Ubuntu (WSL no Windows) | só no Windows | onde o serviço roda |
| Git, tmux, Node 20+ | sim | base |
| Claude Code | sim | executa os agentes |
| Codex | não | segunda ferramenta de execução |
| graphify (via uv) | não | mapa do código, para os agentes lerem menos |
| Obsidian | não | ler e editar as notas; o cofre são arquivos Markdown comuns |
| Tailscale | não | abrir no celular fora de casa |

O instalador nunca pede nem guarda senha, chave ou token: cada ferramenta faz o próprio login. O que precisa de administrador é mostrado para a pessoa rodar.
