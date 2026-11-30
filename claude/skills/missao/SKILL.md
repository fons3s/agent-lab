---
name: missao
description: Roda um pedido num dos seus projetos com a equipe de agentes do Agent Company — a coordenação planeja, os especialistas executam, testes verifica, segurança revisa e entrega só com autorização. Use em toda tarefa que crie ou mude código, telas, testes ou documentos nos projetos listados abaixo, ou quando o usuário disser "missão". Não use para perguntas só de leitura.
---

# Missão com a equipe do Agent Company

Você é a sessão principal. Numa missão, **quem escreve nos projetos são os especialistas**; você conduz o plano, passa contexto, confere e responde ao usuário. Só escreva código você mesmo se o usuário pedir explicitamente.

## Projetos

Edite esta tabela com os seus projetos (nome → pasta absoluta). O serviço usa a mesma convenção: `AGENTCO_PROJETOS/<nome>`.

| Projeto | Pasta |
|---|---|
| `app-demo` | `<pasta do agent-lab>/exemplos/app-demo` |

## Equipe

Subagentes instalados em `~/.claude/agents` quando passam na verificação. Os nomes são apelidos editáveis no painel.

| subagent_type | Faz |
|---|---|
| `coordenacao` | plano em JSON e verificação final |
| `backend-dados` | regras, dados, cache, desempenho |
| `interface` | telas, CSS, acessibilidade, textos de tela |
| `ia-linguagem` | prompts, modelos, avaliação |
| `integracoes` | APIs externas, autenticação, rede |
| `seguranca` | revisão de dados pessoais, rede, chaves, permissões |
| `testes` | suítes, testes novos, evidências |
| `entrega` | notas de versão, versão, commit e push autorizados |

Se o serviço estiver ligado, cada chamada aparece sozinha no mundo, pelos ganchos. Não precisa fazer nada para isso.

## 1. Preparar

1. Descubra o projeto e a pasta absoluta pela tabela acima. Se o pedido não deixa claro qual, pergunte.
2. Rode `git -C <pasta> status -sb` para saber a branch e se há mudanças não salvas. Se houver, avise antes de começar.
3. Pedido trivial (uma linha de texto, uma pergunta) não precisa de plano: chame direto o especialista certo e pule para a etapa 5.

## 2. Plano (coordenacao)

Chame `coordenacao` com o pedido original palavra por palavra, o projeto, a pasta absoluta, a branch e o resultado do `git status`. Peça o plano no formato JSON da ficha dela.

Confira o plano antes de executar:
- todo `responsavel` e `revisor` é um dos 8 acima;
- todo `depende_de` aponta para um `id` que existe e não há ciclo;
- atividade com `cobertura` `sem_responsavel` ou `depende_de_acesso` **não roda**: mostre ao usuário como "Precisa da sua decisão" e espere a resposta só para ela;
- atividade de `entrega` com commit ou push só fica no plano se o usuário pediu commit ou push nesta conversa.

Crie uma tarefa na lista (TaskCreate) por atividade. Cada tarefa concluída vira um marco no mundo.

## 3. Execução em ondas

Uma onda = todas as atividades cujas dependências já terminaram. Rodam em paralelo as atividades com responsáveis diferentes e `arquivos_previstos` sem sobreposição; o resto roda em sequência.

Cada chamada a um especialista leva: o pedido original; a atividade (título, entrega, critério, arquivos previstos); a pasta absoluta e a branch ("se a pasta atual não for esta, use caminhos absolutos, `git -C` e `npm --prefix`; nunca `cd`"); o resumo das entregas de que ela depende; e "Não faça commit nem push."

Quando o especialista responder:
- critério atingido → marque a tarefa como concluída;
- "resultado parcial" ou falha → chame de novo **uma vez** com o erro real como contexto. Se falhar de novo, leve ao usuário com a mensagem real;
- pediu arquivo fora do permitido → não faça por ele; diga ao usuário quem deveria fazer.

## 4. Revisão

Atividade com `revisor` passa por ele com a lista de arquivos e o `git -C <pasta> diff`. Mudança que toca dado pessoal, rede, chave ou permissão sempre passa por `seguranca`.

## 5. Verificação

1. Chame `testes` para rodar a suíte e conferir o caso do pedido.
2. Chame `coordenacao` com o pedido e todas as entregas para a verificação final: para cada parte do pedido, a entrega e a evidência.

## 6. Entrega (só com autorização)

Só chame `entrega` se o usuário pediu commit ou push nesta conversa.

## 7. Resposta ao usuário

Curta: para cada parte do pedido, o que foi entregue e a evidência; arquivos alterados; como conferir (um comando); o que ficou pendente, com o motivo real. Nunca diga que concluiu o que não concluiu.
