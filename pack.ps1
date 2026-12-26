$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$parent = Split-Path -Parent $root
$manifestPath = Join-Path $root "extension\manifest.json"

if (-not (Test-Path $manifestPath)) {
    throw "Khong tim thay extension\manifest.json"
}

$manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = $manifest.version
$outZip = Join-Path $parent "video-detector-v$ver.zip"

# Kiem tra cu phap JS neu may co Node.js
if (Get-Command node -ErrorAction SilentlyContinue) {
    Get-ChildItem (Join-Path $root "extension") -Filter "*.js" | ForEach-Object {
        node --check $_.FullName
        if ($LASTEXITCODE -ne 0) {
            throw "Loi cu phap JS trong file: $($_.Name)"
        }
    }
    Write-Host "[OK] Da kiem tra cu phap JS" -ForegroundColor Green
}

# Tao thu muc tam va chi copy file nguon sach (bo qua .venv, cache, file sinh tu dong)
$tempStage = Join-Path $env:TEMP ("vd-pack-" + [guid]::NewGuid().ToString("N"))
$stageDir = Join-Path $tempStage "video-detector"
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

$excludeDirs = @(".venv", "__pycache__", ".git", "node_modules")
$excludeFiles = @("host.log", "host.log.1", "run_host.bat", "run_host.sh", "com.videodetector.host.json", "pack.bat", "pack.ps1")

Get-ChildItem -Path $root -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($root.Length + 1)
    $parts = $rel -split '[\\/]'
    if ($parts | Where-Object { $excludeDirs -contains $_ }) { return }
    if ($excludeFiles -contains $_.Name) { return }
    if ($_.Extension -in @(".pyc", ".log", ".zip")) { return }

    $dest = Join-Path $stageDir $rel
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    Copy-Item $_.FullName $dest -Force
}

if (Test-Path $outZip) { Remove-Item $outZip -Force }
Compress-Archive -Path $stageDir -DestinationPath $outZip -CompressionLevel Optimal -Force
Remove-Item $tempStage -Recurse -Force

$sizeKB = [math]::Round((Get-Item $outZip).Length / 1KB, 1)
Write-Host "[XONG] Da tao: $outZip ($sizeKB KB)" -ForegroundColor Cyan
