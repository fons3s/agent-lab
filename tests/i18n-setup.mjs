import { readFileSync, readdirSync } from "node:fs";
import { definirCatalogo, definirPreferencias } from "../web/i18n.js";

const pasta = new URL("../web/i18n/", import.meta.url);
for (const arquivo of readdirSync(pasta)) {
  const partes = /^(.+)\.(pt-BR|en-US)\.json$/.exec(arquivo);
  if (partes) definirCatalogo(partes[1], partes[2], JSON.parse(readFileSync(new URL(arquivo, pasta), "utf8")));
}
definirPreferencias({ locale: "pt-BR" });
