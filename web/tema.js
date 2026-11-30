// Tema do mundo: nomes, rótulos, cores e a semente dos personagens. É aqui que você coloca as suas referências.
// O padrão é neutro de propósito, como um quebra-cabeça sem imagem: as peças funcionam, a aparência é sua.
// Dica: troque `semente` para sortear outra equipe inteira; `?semente=qualquer-coisa` na barra de endereço faz o mesmo sem editar.
export const TEMA = {
  nome: "Agent Company",
  placa: "AGENT COMPANY · ESTAÇÕES",
  convivencia: "CONVIVÊNCIA",
  marcos: "marcos do pedido",
  semente: "agent-lab",
  cores: {
    fora: "#d6d9de", parede: "#eceef1", paredeRiscas: "#e2e5e9", paredeFriso: "#c4c8cf", rodape: "#b6bbc4",
    piso1: "#f7f8fa", piso2: "#f0f2f5", pisoJunta: "#e4e7ec", faixa: "#c4c8cf", faixaListra: "#8f96a3",
    convivencia: "#e8eaee", convivenciaPonto: "#d9dce2",
    mesa: "#aeb5c0", mesaTampo: "#cdd2da", tela: "#20252f", telaLigada: "#dfe8ff", cadeira: "#6b7280",
    sofa: "#9aa4b5", sofaLuz: "#b7c0cf", cafe: "#8a8f99", agua: "#9fc6ee", planta: "#7c9b80", plantaEscura: "#5f7d63", vaso: "#a99178",
    placaFundo: "#2b2f36", placaTexto: "#f7f8fa", placaFriso: "#4f6bff",
    texto: "#2b2f36", textoFraco: "#6b7280", etiquetaFundo: "#2b2f36", etiquetaTexto: "#f7f8fa",
    balaoFundo: "#ffffff", balaoTexto: "#2b2f36", marco: "#4f6bff",
    luzLivre: "#9aa1ad", luzPronto: "#3fae6a", luzTrabalho: "#e0a422", luzEspera: "#e5484d", luzIncerto: "#8f96a3"
  }
};

/** Semente efetiva: a da URL (?semente=), a escolhida no painel (salva no navegador) ou a do tema. */
export function sementeAtual() {
  try { const u = new URL(location.href).searchParams.get("semente"); if (u) return u; const s = localStorage.getItem("agentco_semente"); if (s) return s; } catch { /* sem armazenamento */ }
  return TEMA.semente;
}
export const corNum = c => parseInt(String(c).slice(1), 16);
