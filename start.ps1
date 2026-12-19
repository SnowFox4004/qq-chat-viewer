param(
  [string]$BindHost = $(if ($env:QQ_VIEWER_HOST) { $env:QQ_VIEWER_HOST } else { "127.0.0.1" }),
  [int]$Port = $(if ($env:QQ_VIEWER_PORT) { [int]$env:QQ_VIEWER_PORT } else { 8765 }),
  [switch]$Lan
)

$ErrorActionPreference = "Stop"
if ($Lan) { $BindHost = "0.0.0.0" }

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$python = Join-Path $backend ".venv\Scripts\python.exe"

if (-not (Test-Path $python)) {
  Write-Host "首次运行，正在初始化后端依赖 (uv sync)..." -ForegroundColor Cyan
  Push-Location $backend
  uv sync
  Pop-Location
}

if (-not (Test-Path (Join-Path $frontend "dist\index.html"))) {
  Write-Host "检测到前端尚未构建，正在安装依赖并构建前端..." -ForegroundColor Cyan
  Push-Location $frontend
  if (Get-Command pnpm -ErrorAction SilentlyContinue) {
    pnpm install
    pnpm build
  } else {
    npm install
    npm run build
  }
  Pop-Location
}

Write-Host "本机访问: http://127.0.0.1:${Port}" -ForegroundColor Green
if ($BindHost -eq "0.0.0.0") {
  $lanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1 -ExpandProperty IPAddress)
  if ($lanIp) {
    Write-Host "局域网/手机访问: http://${lanIp}:${Port}" -ForegroundColor Cyan
  }
} else {
  Write-Host "提示：如需手机局域网访问，可运行 .\start.ps1 -Lan" -ForegroundColor DarkGray
}
Write-Host "按 Ctrl+C 停止服务" -ForegroundColor DarkGray

Push-Location $backend
& $python -m uvicorn app.main:app --host $BindHost --port $Port
Pop-Location
