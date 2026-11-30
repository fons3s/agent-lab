# Acesso remoto

Para acompanhar ou mandar pedidos pelo celular, sem abrir a porta local.

## Como funciona

1. No computador principal, no painel: "Ligar acesso remoto". A porta remota (padrão: porta local + 1, também só em `127.0.0.1`) passa a aceitar aparelhos; desligada, ela recusa tudo.
2. Exponha essa porta, por exemplo com `tailscale funnel --bg <porta remota>`.
3. Ainda no computador principal, gere um código: papel (`ver` ou `comandar`), validade do código (10 min, 1 h, 24 h) e por quanto tempo o aparelho fica pareado (1, 7 ou 30 dias).
4. No outro aparelho, abra o endereço do Funnel e digite o código. Ele recebe um cookie `__Host-agentco` (Secure, HttpOnly, SameSite=Strict).

## Garantias

- Código de uso único, 10 caracteres de um alfabeto sem letras ambíguas. Cinco erros no total bloqueiam o pareamento até você gerar um código novo.
- No disco ficam só resumos SHA-256 de códigos e credenciais; o segredo existe apenas no cookie.
- `ver` só lê. `comandar` manda pedidos, responde autorizações e cancela execuções. Gestão de acesso, equipe e ganchos é só no computador principal.
- Cada aparelho pode ser rebaixado para `ver` ou revogado. Tudo vai para o registro de acessos.
- Desligar o acesso remoto derruba na hora as conexões ao vivo dos aparelhos e passa a recusar novos acessos.
