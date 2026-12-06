# Personalizar

Nome, cores, equipe, telas e autonomia vêm do spec (`docs/AMBIENTE.md`) e não exigem editar código. Esta página é para quem quer mudar o próprio motor.

## Aparência (`web/tema.js`)

- `nome`, `placa`, `convivencia`, `marcos`: textos do mundo.
- `cores`: toda cor do cenário, das estações, dos balões e das luzes de estado. O padrão é neutro e claro.
- `semente`: sorteia a equipe inteira. Também funciona `?semente=…` no endereço, ou "Sortear personagens" no painel (fica salvo no navegador).

## Personagens (`web/sprites.js`)

`pessoa(semente)` devolve um gerador de quadros em pixel art (32×46) com contorno e sombreado. A semente decide pele, cabelo e estilo, roupa, calça, sapato, porte e acessório (óculos, fone, crachá, caneca, notebook). A mesma semente sempre gera o mesmo personagem.

Para usar arte própria, troque `pessoa` por uma função com a mesma assinatura (`({ f, parado, piscar }) => Desenho`) ou carregue uma spritesheet em `mundo.js`, no método `textura`.

A semente de cada agente é `<semente do tema>:<personagem.semente da ficha>`. A cor da ficha pinta a faixa da mesa dele.

## Cenário (`web/mundo.js`)

- `postos()`: posição das estações (uma por agente, em linha).
- `MOVEIS`: sofá, café, água e mesa da convivência.
- `cenario()`: tudo desenhado com retângulos e as cores do tema.

## Equipe (`equipe/`)

Cada agente tem uma ficha em `equipe.json` e instruções em `<especialidade>.md`. Itens da ficha:

1. objetivo · 2. responsabilidades · 3. fora do escopo · 4. gatilhos · 5. entrada necessária · 6. ferramentas (disponíveis, pré-aprovadas, arquivos de escrita, rede) · 7. entregas e conclusão · 8. dependências · 9. quando pedir ajuda · 10. personagem

Mais `perfil.aplicativo` (projeto do agente) e `verificacao` (pergunta só de leitura + trechos que a resposta precisa conter). Escreva uma verificação que só dá para responder lendo o projeto de verdade.

Arquivos de escrita usam glob com `**` e exclusões com `!`, relativos à pasta do projeto.

## Projetos

`AGENTCO_PROJETOS` é a pasta que contém os projetos; `perfil.aplicativo` é o nome da subpasta. O exemplo usa `exemplos/app-demo`. Ajuste também a tabela em `claude/skills/missao/SKILL.md`.
