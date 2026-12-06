#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
so_conferir=false
case "${1:-}" in
  '') ;;
  --so-conferir) so_conferir=true ;;
  *) echo "Uso: ./instalar.sh [--so-conferir]" >&2; exit 2 ;;
esac

no_local="$HOME/.local/opt/agentco-node/bin"
if [[ -x "$no_local/node" ]]; then
  export PATH="$no_local:$PATH"
fi

if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 20 ? 1 : 0)'; then
  if "$so_conferir"; then
    echo 'Falta Node.js 20+. Rode ./instalar.sh para preparar o Node e executar o doutor.' >&2
    exit 1
  fi

  case "$(uname -s)" in
    Linux) sistema=linux ;;
    Darwin) sistema=darwin ;;
    *) echo 'Sistema incompatível com instalar.sh.' >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    x86_64) arquitetura=x64 ;;
    aarch64|arm64) arquitetura=arm64 ;;
    *) echo 'Arquitetura sem pacote Node.js configurado.' >&2; exit 1 ;;
  esac

  temporario=$(mktemp -d)
  trap 'rm -rf -- "$temporario"' EXIT
  base=https://nodejs.org/dist/latest-v22.x
  curl -fsSL -o "$temporario/SHASUMS256.txt" "$base/SHASUMS256.txt"
  manifesto=$(awk -v sufixo="-$sistema-$arquitetura.tar.gz" '
    $2 ~ /^node-v[0-9]+\.[0-9]+\.[0-9]+-/ &&
    substr($2, length($2) - length(sufixo) + 1) == sufixo { print $1, $2; exit }
  ' "$temporario/SHASUMS256.txt")
  read -r soma arquivo <<< "$manifesto"
  if [[ ! "$soma" =~ ^[[:xdigit:]]{64}$ || -z "$arquivo" ]]; then
    echo 'Pacote ausente no manifesto do Node.js LTS.' >&2
    exit 1
  fi

  versao="${arquivo%-$sistema-$arquitetura.tar.gz}"
  curl -fsSL -o "$temporario/$arquivo" "https://nodejs.org/dist/${versao#node-}/$arquivo"
  (
    cd -- "$temporario"
    if command -v sha256sum >/dev/null; then
      printf '%s  %s\n' "$soma" "$arquivo" | sha256sum -c -
    else
      printf '%s  %s\n' "$soma" "$arquivo" | shasum -a 256 -c -
    fi
  )
  mkdir -p -- "$HOME/.local/opt"
  preparado=$(mktemp -d "$HOME/.local/opt/.agentco-node.XXXXXXXX")
  trap 'rm -rf -- "$temporario" "$preparado"' EXIT
  tar -xzf "$temporario/$arquivo" -C "$preparado" --strip-components=1
  destino="$HOME/.local/opt/$versao"
  if [[ ! -x "$destino/bin/node" ]]; then
    mv -- "$preparado" "$destino"
  fi
  ln -sfn -- "$destino" "$HOME/.local/opt/agentco-node"
  export PATH="$no_local:$PATH"
  printf 'Para usar o Node em outro terminal, rode: export PATH="%s:$PATH"\n' "$no_local"
fi

export PATH="$HOME/.local/bin:$PATH"
codigo=0
node servico/ambiente/doutor.mjs || codigo=$?
echo 'Abra o Claude Code nesta pasta e peça "instale este ambiente".'
exit "$codigo"
