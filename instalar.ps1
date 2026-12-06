param(
    [switch]$Aplicar,
    [switch]$Obsidian,
    [string]$Repositorio
)

$ErrorActionPreference = 'Stop'

if ($Obsidian) {
    & winget.exe install --id Obsidian.Obsidian -e
    if ($LASTEXITCODE -ne 0) { throw 'O winget falhou ao instalar o Obsidian.' }
}

$distro = $null
if (Get-Command wsl.exe -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = 'Continue'
    $lista = & wsl.exe --list --quiet 2>$null
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -eq 0) {
        $distro = $lista | ForEach-Object { ($_ -replace '\x00', '').Trim() } |
            Where-Object { $_ -match '^Ubuntu(-[0-9.]+)?$' } | Select-Object -First 1
    }
}

if (!$distro) {
    Write-Host 'wsl --install -d Ubuntu-24.04'
    Write-Host 'Abra o PowerShell como administrador. Pode ser preciso reiniciar.'
    if ($Aplicar) {
        & wsl.exe --install -d Ubuntu-24.04
        if ($LASTEXITCODE -notin @(0, 3010)) { exit $LASTEXITCODE }
    }
    Write-Host 'Abra o Ubuntu para concluir a configuracao e rode este script novamente.'
    exit
}

if (!$Repositorio) {
    Write-Host 'Informe a URL sem credenciais com -Repositorio para clonar no Ubuntu.'
    exit
}

# Send shell code through stdin to preserve quoting under PowerShell 5.1.
# The last comment absorbs the CRLF added by the native pipeline.
$url = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Repositorio))
$script = @'
set -eu
repo=$(printf '%s' '__REPOSITORIO__' | base64 -d)
pasta="$HOME/agent-lab"
if [ ! -d "$pasta/.git" ]; then
    if ! command -v git >/dev/null; then
        echo 'Rode sudo apt install git no Ubuntu e tente novamente.' >&2
        exit 1
    fi
    git clone -- "$repo" "$pasta"
fi
cd "$pasta"
exec bash instalar.sh
#
'@
$script.Replace('__REPOSITORIO__', $url).Replace("`r", '') | & wsl.exe -d $distro --exec bash -s
exit $LASTEXITCODE
