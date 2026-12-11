# Installe le clonage de voix (Qwen3-TTS) dans son propre environnement Python : .venv-clonage
# Lance depuis le dossier 3-2-1-action- :  powershell -ExecutionPolicy Bypass -File scripts\installer-clonage.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

Write-Host "1/4  Environnement Python .venv-clonage..." -ForegroundColor Cyan
if (-not (Test-Path ".venv-clonage")) {
  $ok = $false
  foreach ($v in @("-3.12", "-3.11")) {
    try { & py $v -m venv .venv-clonage; if ($LASTEXITCODE -eq 0) { $ok = $true; break } } catch {}
  }
  if (-not $ok) { python -m venv .venv-clonage }
}
$py = Join-Path (Get-Location) ".venv-clonage\Scripts\python.exe"
& $py -m pip install --upgrade pip

Write-Host "2/4  PyTorch pour carte RTX 50xx (CUDA 12.8)..." -ForegroundColor Cyan
& $py -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128

Write-Host "3/4  Qwen3-TTS..." -ForegroundColor Cyan
& $py -m pip install -U qwen-tts soundfile

Write-Host "4/4  Vérification de la carte graphique..." -ForegroundColor Cyan
& $py -c "import torch; print('CUDA :', torch.cuda.is_available(), '-', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'processeur')"

# Ajoute CLONAGE_PYTHON dans .env (une seule fois)
if (-not (Select-String -Path ".env" -Pattern "^CLONAGE_PYTHON=" -Quiet)) {
  Add-Content ".env" "`nCLONAGE_PYTHON=$py"
}
Write-Host "C'est prêt ! Fais 'npm run build', puis redémarre Claude." -ForegroundColor Green
