// Controle de acesso remoto (etapa 1b). O que fica guardado em disco nunca permite entrar sozinho:
// códigos de pareamento e credenciais de aparelho são gravados só como resumo SHA-256; o segredo existe apenas no cookie do aparelho.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sem 0/O, 1/I/L: fácil de ditar e digitar
const resumo = t => createHash("sha256").update(String(t)).digest();
const igual = (a, b) => a.length === b.length && timingSafeEqual(a, b);
export const PAPEIS = ["ver", "comandar"];
export const VALIDADE_CODIGO = { "10min": 10 * 60e3, "1h": 3600e3, "24h": 24 * 3600e3 };
export const VALIDADE_APARELHO = { "1d": 24 * 3600e3, "7d": 7 * 24 * 3600e3, "30d": 30 * 24 * 3600e3 };
const MAX_ERROS = 5, BLOQUEIO_MS = 15 * 60e3;

export class Acesso {
  constructor({ arquivo, relogio = Date.now }) {
    this.arquivo = arquivo; this.relogio = relogio;
    this.d = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : { remoto: false, aparelhos: [], registro: [] };
    this.codigos = []; // só em memória: reiniciar o serviço invalida todos
    this.erros = 0; this.bloqueadoAte = 0;
    this.aoRevogar = () => {};
  }
  salvar() { const tmp = this.arquivo + ".tmp"; writeFileSync(tmp, JSON.stringify(this.d, null, 1), { mode: 0o600 }); renameSync(tmp, this.arquivo); }
  anotar(tipo, extra = {}) { this.d.registro.push({ em: this.relogio(), tipo, ...extra }); this.d.registro = this.d.registro.slice(-200); this.salvar(); }

  ligar(sim) { this.d.remoto = !!sim; if (!sim) this.codigos = []; this.anotar(sim ? "remoto_ligado" : "remoto_desligado"); }

  // Gerado só no computador principal. Uso único; 10 caracteres (~49 bits) com no máximo 5 tentativas erradas no total.
  novoCodigo({ papel = "ver", validade = "10min", duracao = "7d" } = {}) {
    if (!PAPEIS.includes(papel) || !VALIDADE_CODIGO[validade] || !VALIDADE_APARELHO[duracao]) throw new Error("Opção inválida.");
    const codigo = Array.from({ length: 10 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
    const expira = this.relogio() + VALIDADE_CODIGO[validade];
    this.codigos = this.codigos.filter(c => c.expira > this.relogio());
    this.codigos.push({ hash: resumo(codigo), papel, duracao, expira });
    this.erros = 0; this.bloqueadoAte = 0; // gerar um código novo no computador principal destrava o pareamento
    this.anotar("codigo_gerado", { papel, duracao, expira });
    return { codigo: codigo.slice(0, 5) + "-" + codigo.slice(5), expira, papel, duracao };
  }

  parear(codigoDigitado, nome, origem) {
    const agora = this.relogio();
    if (!this.d.remoto) return { erro: "O acesso remoto está desligado no computador principal.", status: 503 };
    if (agora < this.bloqueadoAte) return { erro: "Pareamento bloqueado por excesso de tentativas. Gere um código novo no computador principal.", status: 429 };
    const limpo = String(codigoDigitado || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const h = resumo(limpo), i = this.codigos.findIndex(c => c.expira > agora && igual(c.hash, h));
    if (i < 0) {
      this.erros++;
      if (this.erros >= MAX_ERROS) { this.bloqueadoAte = agora + BLOQUEIO_MS; this.codigos = []; this.anotar("pareamento_bloqueado", { origem }); }
      else this.anotar("codigo_errado", { origem });
      return { erro: "Código inválido ou vencido.", status: 401 };
    }
    const [c] = this.codigos.splice(i, 1); this.erros = 0;
    const id = "apa_" + randomBytes(6).toString("hex"), segredo = randomBytes(32).toString("base64url");
    const aparelho = { id, nome: String(nome || "Aparelho").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 40) || "Aparelho", papel: c.papel, hash: resumo(segredo).toString("hex"),
      criado: agora, expira: agora + VALIDADE_APARELHO[c.duracao], ultimo: agora, origem: origem || null, revogado: false };
    this.d.aparelhos.push(aparelho); this.anotar("pareado", { aparelho: id, nome: aparelho.nome, papel: c.papel, origem });
    return { aparelho, credencial: id + "." + segredo, maxAge: Math.floor((aparelho.expira - agora) / 1000) };
  }

  autenticar(credencial, origem) {
    const m = /^(apa_[0-9a-f]{12})\.([\w-]{43})$/.exec(String(credencial || "")); if (!m) return null;
    const a = this.d.aparelhos.find(x => x.id === m[1]);
    if (!a || a.revogado || a.expira < this.relogio() || !igual(Buffer.from(a.hash, "hex"), resumo(m[2]))) return null;
    if (this.relogio() - a.ultimo > 60e3 || a.origem !== origem) { a.ultimo = this.relogio(); a.origem = origem || a.origem; this.salvar(); }
    return a;
  }

  revogar(id, motivo = "revogado_em_casa") {
    const a = this.d.aparelhos.find(x => x.id === id); if (!a || a.revogado) return false;
    a.revogado = true; this.anotar(motivo, { aparelho: id, nome: a.nome }); this.aoRevogar(id); return true;
  }
  mudarPapel(id, papel) { const a = this.d.aparelhos.find(x => x.id === id && !x.revogado); if (!a || !PAPEIS.includes(papel)) return false; a.papel = papel; this.anotar("papel_alterado", { aparelho: id, papel }); return true; }

  publico() {
    const agora = this.relogio();
    return { remoto: this.d.remoto, bloqueado: agora < this.bloqueadoAte, codigosAtivos: this.codigos.filter(c => c.expira > agora).length,
      aparelhos: this.d.aparelhos.filter(a => !a.revogado && a.expira > agora).map(({ hash, ...a }) => a), registro: this.d.registro.slice(-30).reverse() };
  }
}
