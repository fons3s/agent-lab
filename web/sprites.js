// Personagens em pixel art gerados a partir de uma semente. Mesmo texto de semente → mesmo personagem, em qualquer máquina.
// O motor (formas, contorno por parte e sombreado em degraus) é genérico; a aparência vem de sortear traços de listas
// que você pode trocar à vontade (TRACOS). Cada personagem tem 8 quadros de caminhada, respiração parada e piscar.

/* ================= motor ================= */
export const K = "#1d1f24";                                   // contorno
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
export const elip = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
export function capsula(x0, y0, x1, y1, r0, r1 = r0) { return (x, y) => { const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1; let t = ((x - x0) * dx + (y - y0) * dy) / L; t = Math.max(0, Math.min(1, t)); const px = x0 + dx * t, py = y0 + dy * t, r = r0 + (r1 - r0) * t; return (x - px) ** 2 + (y - py) ** 2 <= r * r; }; }
export function retangulo(x0, y0, x1, y1, raio = 0) { return (x, y) => { const cx = Math.max(x0 + raio, Math.min(x1 - raio, x)), cy = Math.max(y0 + raio, Math.min(y1 - raio, y)); return x >= x0 && x <= x1 && y >= y0 && y <= y1 && (raio === 0 || (x - cx) ** 2 + (y - cy) ** 2 <= raio * raio); }; }
export const uniao = (...fs) => (x, y) => fs.some(f => f(x, y));
export const e = (a, b) => (x, y) => a(x, y) && b(x, y);

/** Grade de pixels. `parte` pinta uma forma com rampa [sombra, base, luz, brilho] e contorno próprio. */
export class Desenho {
  constructor(w, h) { this.w = w; this.h = h; this.p = new Array(w * h).fill(null); }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (c && x >= 0 && y >= 0 && x < this.w && y < this.h) this.p[y * this.w + x] = c; }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.p[y * this.w + x] : null; }
  parte(forma, [sombra, base, luz, brilho], { pelo = 0, contorno = true, s = 3, l = 2, mascara = null } = {}) {
    const dentro = (x, y) => { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false; let jx = 0, jy = 0;
      if (pelo) { jx = (hash(x >> 1, y >> 1) - .5) * pelo; jy = (hash(y >> 1, x >> 1) - .3) * pelo; }
      return forma(x + .5 + jx, y + .5 + jy) && (!mascara || mascara(x + .5, y + .5)); };
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!dentro(x, y)) continue;
      const borda = !dentro(x - 1, y) || !dentro(x + 1, y) || !dentro(x, y - 1) || !dentro(x, y + 1);
      let c = base;
      if (!dentro(x + s, y + s) || !dentro(x + 1, y + s + 1)) c = sombra;
      else if (!dentro(x - l, y - l)) c = luz;
      if (brilho && !dentro(x - 1, y - 1) && dentro(x + 2, y + 2) && hash(x, y) > .45) c = brilho;
      if (borda && contorno) c = contorno === true ? K : contorno;
      this.set(x, y, c);
    }
    return this;
  }
  linha(x0, y0, x1, y1, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1; for (let k = 0; k <= n; k++) this.set(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, c); return this; }
  pintar(ctx, ox, oy, s = 1, alfa = 1) { ctx.globalAlpha = alfa; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const c = this.p[y * this.w + x]; if (c) { ctx.fillStyle = c; ctx.fillRect(Math.round(ox + x * s), Math.round(oy + y * s), s, s); } } ctx.globalAlpha = 1; }
}

/** Fase contínua do passo: f vai de 0 a 4 (com frações). Parado só respira. */
export function marcha(f, parado = false) {
  const ph = f / 4 * Math.PI * 2;
  if (parado) return { passo: 0, bob: Math.round((1 - Math.cos(ph)) / 2) };
  return { passo: Math.sin(ph) * 1.6, bob: Math.round((1 - Math.cos(ph * 2)) / 2) };
}

/* ================= sorteio a partir da semente ================= */
function semear(texto) { let h = 1779033703 ^ texto.length; for (let i = 0; i < texto.length; i++) { h = Math.imul(h ^ texto.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
const escolher = (r, lista) => lista[Math.floor(r() * lista.length)];

/** Traços sorteados. Troque, tire ou acrescente itens: o gerador só usa o que estiver aqui. */
export const TRACOS = {
  pele: [["#8a5a3c", "#c68a64", "#e0aa84", null], ["#6b4128", "#9c6644", "#bd8660", null], ["#a66d4d", "#e6b08c", "#f6cdab", null], ["#4a2c1c", "#74492e", "#93613f", null], ["#b98563", "#f0c9a6", "#fde0c6", null], ["#7a4d32", "#b07a55", "#cf9a74", null]],
  cabelo: [["#120e0c", "#2a201b", "#43352c", null], ["#2e1a10", "#5a3624", "#7d5238", null], ["#5a2a14", "#9a4a22", "#c46a3a", null], ["#8a6a2a", "#d6b05a", "#f0d48a", null], ["#5c5f66", "#9aa0aa", "#c9ced6", null], ["#1d3b4a", "#2f6f86", "#55a3bd", null], ["#3e2458", "#6a3f94", "#9a6fc4", null]],
  roupa: [["#2c4a7a", "#3f6fb0", "#6a97d6", null], ["#2f6b4a", "#46985f", "#73c08a", null], ["#8a2f3a", "#c44a55", "#e2777f", null], ["#6b5a24", "#a88c34", "#d2b45a", null], ["#4a3a6b", "#6f58a3", "#9a85cf", null], ["#3a3f48", "#5b636f", "#858e9b", null], ["#8a4a1c", "#c9742c", "#e89b58", null], ["#1f5a5a", "#2e8a86", "#56b6b0", null], ["#d6d9df", "#f1f2f5", "#ffffff", null]],
  calca: [["#14171d", "#262b35", "#3a414e", null], ["#1d2a44", "#2e4268", "#46608f", null], ["#3a2e24", "#5a4636", "#7a614c", null], ["#2e2e33", "#4a4a52", "#66666f", null]],
  sapato: [["#0e0f12", "#22252b", "#3a3e46", null], ["#3a2414", "#5c3a22", "#7d5434", null], ["#8a8f99", "#c9ced6", "#eef0f3", null]],
  porte: [8, 9, 10, 11],
  cabeloEstilo: ["curto", "curto", "longo", "coque", "cacheado", "careca", "bone", "franja"],
  acessorio: ["nenhum", "nenhum", "oculos", "fone", "cracha", "caneca", "notebook", "oculos"],
};

/**
 * Personagem a partir de uma semente (texto). Devolve uma função ({ f, parado, piscar }) → Desenho,
 * no mesmo formato que o mundo e o painel usam para montar as animações.
 */
export function pessoa(semente) {
  const r = semear(String(semente)), T = TRACOS;
  const t = { pele: escolher(r, T.pele), cabelo: escolher(r, T.cabelo), roupa: escolher(r, T.roupa), calca: escolher(r, T.calca), sapato: escolher(r, T.sapato),
    porte: escolher(r, T.porte), estilo: escolher(r, T.cabeloEstilo), acessorio: escolher(r, T.acessorio), alto: r() < .5 ? 0 : 1, bone: escolher(r, T.roupa) };
  const gerar = ({ f = 0, parado = false, piscar = false } = {}) => {
    const d = new Desenho(32, 46), { passo, bob } = marcha(f, parado), cx = 16, w = t.porte, y0 = bob - t.alto;
    // pernas e sapatos
    d.parte(capsula(cx - 3.5, 31, cx - 3.5 - passo, 41, 2.4), t.calca); d.parte(retangulo(cx - 7 - passo, 41, cx - 1 - passo, 44, 1), t.sapato, { s: 1 });
    d.parte(capsula(cx + 3.5, 31, cx + 3.5 + passo, 41, 2.4), t.calca); d.parte(retangulo(cx + 1 + passo, 41, cx + 7 + passo, 44, 1), t.sapato, { s: 1 });
    // braço de trás, tronco e braço da frente balançam ao contrário das pernas
    const tronco = retangulo(cx - w + 1, 19 + y0, cx + w - 1, 33 + y0, 3);
    d.parte(capsula(cx - w + 1, 21 + y0, cx - w - 1 + passo, 30 + y0, 2), t.roupa);
    d.parte(tronco, t.roupa);
    d.parte(capsula(cx + w - 1, 21 + y0, cx + w + 1 - passo, 30 + y0, 2), t.roupa);
    d.parte(elip(cx - w - 1 + passo, 31 + y0, 1.8, 1.8), t.pele, { s: 1 }); d.parte(elip(cx + w + 1 - passo, 31 + y0, 1.8, 1.8), t.pele, { s: 1 });
    // gola e pescoço
    d.parte(retangulo(cx - 2, 16 + y0, cx + 2, 20 + y0), t.pele, { s: 1 });
    // cabelo atrás da cabeça (longo e cacheado)
    if (t.estilo === "longo") d.parte(retangulo(cx - 7, 6 + y0, cx + 7, 22 + y0, 4), t.cabelo, { s: 2 });
    if (t.estilo === "cacheado") d.parte(elip(cx, 10 + y0, 9, 8), t.cabelo, { pelo: 2.4, s: 2 });
    // cabeça
    const cabeca = elip(cx, 11 + y0, 6.5, 7);
    d.parte(cabeca, t.pele, { s: 2 });
    // cabelo por cima
    const topo = (x, y) => y < 8.5 + y0 + Math.sin((x - cx) * .6) * .6;
    if (t.estilo === "curto" || t.estilo === "longo") d.parte(e(elip(cx, 10 + y0, 7, 7.2), topo), t.cabelo, { s: 2 });
    if (t.estilo === "franja") d.parte(e(elip(cx, 10 + y0, 7, 7.2), (x, y) => y < 9.5 + y0 - (x - cx) * .35), t.cabelo, { s: 2 });
    if (t.estilo === "coque") { d.parte(e(elip(cx, 10 + y0, 7, 7.2), topo), t.cabelo, { s: 2 }); d.parte(elip(cx, 2.5 + y0, 3.2, 2.8), t.cabelo, { s: 1 }); }
    if (t.estilo === "cacheado") d.parte(e(elip(cx, 9 + y0, 8, 6.5), (x, y) => y < 8 + y0), t.cabelo, { pelo: 2.2, s: 2 });
    if (t.estilo === "bone") { d.parte(e(elip(cx, 9.5 + y0, 7, 6.5), (x, y) => y < 8.5 + y0), t.bone, { s: 2 }); d.parte(retangulo(cx - 1, 7 + y0, cx + 10, 9 + y0, 1), t.bone, { s: 1 }); }
    // rosto: olhos (piscam) e boca
    const oy = 12 + y0;
    if (piscar) { d.linha(cx - 4, oy, cx - 2, oy, K); d.linha(cx + 2, oy, cx + 4, oy, K); }
    else { for (const ox of [cx - 3, cx + 3]) { d.set(ox, oy - 1, K); d.set(ox, oy, K); d.set(ox + (ox < cx ? -1 : 0), oy - 1, "#ffffff"); } }
    d.linha(cx - 1, oy + 4, cx + 1, oy + 4, "#7a3a32");
    // acessórios
    if (t.acessorio === "oculos") { d.linha(cx - 5, oy - 2, cx + 5, oy - 2, K); for (const ox of [cx - 4.5, cx + 1.5]) { d.linha(ox, oy - 2, ox, oy + 1, K); d.linha(ox + 3, oy - 2, ox + 3, oy + 1, K); d.linha(ox, oy + 1, ox + 3, oy + 1, K); } }
    if (t.acessorio === "fone") { d.parte(e(elip(cx, 11 + y0, 8.2, 8.6), (x, y) => y < 9 + y0 && ((x - cx) ** 2 / 67 + (y - 11 - y0) ** 2 / 74) > .78), ["#14171d", "#2b2f36", "#4a505b", null], { contorno: false }); d.parte(retangulo(cx - 8.5, 9 + y0, cx - 6, 14 + y0, 1), ["#14171d", "#2b2f36", "#4a505b", null], { s: 1 }); d.linha(cx - 7, 14 + y0, cx - 3, 16 + y0, K); }
    if (t.acessorio === "cracha") { d.linha(cx - 3, 19 + y0, cx, 25 + y0, "#3f6fb0"); d.linha(cx + 3, 19 + y0, cx, 25 + y0, "#3f6fb0"); d.parte(retangulo(cx - 2, 25 + y0, cx + 2, 29 + y0), ["#c9ced6", "#f6f7f9", "#ffffff", null], { s: 1 }); }
    if (t.acessorio === "caneca") { d.parte(retangulo(cx + w, 27 + y0 - passo * .2, cx + w + 4, 32 + y0 - passo * .2, 1), ["#8a8f99", "#e9ecef", "#ffffff", null], { s: 1 }); }
    if (t.acessorio === "notebook") { d.parte(retangulo(cx - w - 5 + passo, 25 + y0, cx - w + 1 + passo, 33 + y0, 1), ["#3a3f48", "#7a828f", "#a9b0bb", null], { s: 1 }); }
    return d;
  };
  gerar.tracos = t;
  return gerar;
}
