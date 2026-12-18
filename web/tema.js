import { t } from "./i18n.js";
// Tema do mundo: nomes, rótulos, cores e a semente dos personagens. É aqui que você coloca as suas referências.
// O padrão é neutro de propósito, como um quebra-cabeça sem imagem: as peças funcionam, a aparência é sua.
// Dica: troque `semente` para sortear outra equipe inteira; `?semente=qualquer-coisa` na barra de endereço faz o mesmo sem editar.
const rotulosTema = {};
const rotTema = (chave, padrao, traducao) => rotulosTema[chave] && rotulosTema[chave] !== padrao ? rotulosTema[chave] : traducao === "comum.tema." + chave ? padrao : traducao;
export const TEMA = {
  nome: "Agent Company",
  get placa() { return rotTema("placa", "AGENT COMPANY · ESTAÇÕES", t("comum.tema.placa")); },
  set placa(valor) { rotulosTema.placa = valor; },
  get convivencia() { return rotTema("convivencia", "CONVIVÊNCIA", t("comum.tema.convivencia")); },
  set convivencia(valor) { rotulosTema.convivencia = valor; },
  get marcos() { return rotTema("marcos", "marcos do pedido", t("comum.tema.marcos")); },
  set marcos(valor) { rotulosTema.marcos = valor; },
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

function claridade(cor) {
  const [r, g, b] = cor.slice(1).match(/../g).map(c => { const v = parseInt(c, 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b;
}
// As cores de estado e de aviso não vêm do spec: em tema escuro, trocam por versões que dão para ler.
const ESCURO = { verde: "#6fd69a", azul: "#9db8ff", amarelo: "#f2c14e", vermelho: "#ff9a9d", aviso: "#3a2f14", avisoLinha: "#8a6d24" };

export async function carregarTema(token) {
  try {
    const resposta = await fetch("/api/ambiente", { headers: token ? { Authorization: "Bearer " + token } : {}, credentials: "same-origin" });
    if (!resposta.ok) return null;
    const ambiente = await resposta.json(), { cores, ...tema } = ambiente.tema;
    Object.assign(TEMA, tema, { nome: ambiente.nome });
    if (cores) {
      Object.assign(TEMA.cores, cores);
      const painel = document.body.dataset.tela === "painel";
      const css = { fundo: painel ? cores.piso1 : cores.fora, painel: cores.balaoFundo, texto: cores.texto,
        fundo2: cores.piso2 ?? cores.piso1, campo: cores.balaoFundo, botao: cores.piso2 ?? cores.piso1,
        fraco: cores.textoFraco, linha: cores.paredeFriso, destaque: cores.marco, roxo: cores.marco,
        sobreDestaque: cores.marco && (claridade(cores.marco) > .179 ? "#000000" : "#ffffff") };
      if (cores.balaoFundo && claridade(cores.balaoFundo) < .179) { Object.assign(css, ESCURO); document.documentElement.style.colorScheme = "dark"; }
      for (const [nome, valor] of Object.entries(css)) if (valor) document.documentElement.style.setProperty("--" + nome, valor);
    }
    if (ambiente.icone) {
      const link = document.createElement("link"); link.rel = "icon";
      link.href = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="82" font-size="84" text-anchor="middle">' + ambiente.icone + "</text></svg>");
      document.head.append(link);
    }
    return ambiente;
  } catch { return null; }
}
