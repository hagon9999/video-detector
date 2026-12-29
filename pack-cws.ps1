$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$parent = Split-Path -Parent $root
$extDir = Join-Path $root "extension"
$cwsDir = Join-Path $root "cws-build"
$manifestSrc = Join-Path $extDir "manifest.json"

if (-not (Test-Path $manifestSrc)) {
    throw "Khong tim thay extension\manifest.json"
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$manifest = Get-Content $manifestSrc -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = $manifest.version
$outZip = Join-Path $parent "video-detector-cws-v$ver.zip"

# 1. Tao thu muc cws-build sach tu extension/ (giu nguyen source goc)
if (Test-Path $cwsDir) { Remove-Item $cwsDir -Recurse -Force }
New-Item -ItemType Directory -Path $cwsDir -Force | Out-Null
Copy-Item -Path (Join-Path $extDir "*") -Destination $cwsDir -Recurse -Force

# 2. Chinh manifest.json: bo truong "key" va go *://*.youtube.com/*
$cwsManifestPath = Join-Path $cwsDir "manifest.json"
$cwsManifest = Get-Content $cwsManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$cwsManifest.PSObject.Properties.Remove("key")
foreach ($cs in $cwsManifest.content_scripts) {
    if ($cs.matches) {
        $cs.matches = @($cs.matches | Where-Object { $_ -notmatch "youtube\.com" })
    }
}
$manifestJson = $cwsManifest | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText($cwsManifestPath, $manifestJson, $utf8NoBom)

# 3. Chinh site_hooks.js: bo extractYouTube() va listener yt-navigate-finish
$hooksPath = Join-Path $cwsDir "site_hooks.js"
$hooks = [System.IO.File]::ReadAllText($hooksPath, [System.Text.Encoding]::UTF8)
$hooks = [regex]::Replace($hooks, "(?s)\s*function extractYouTube\(\)\s*\{.*?\n  \}\r?\n", "`n")
$hooks = $hooks.Replace('if (host.includes("youtube.com")) extractYouTube();' + "`r`n" + '    else if (host.includes("vimeo.com"))', 'if (host.includes("vimeo.com"))')
$hooks = $hooks.Replace('if (host.includes("youtube.com")) extractYouTube();' + "`n" + '    else if (host.includes("vimeo.com"))', 'if (host.includes("vimeo.com"))')
$hooks = [regex]::Replace($hooks, '\s*window\.addEventListener\("yt-navigate-finish",[^\n]*\);\r?\n', "`n")
$hooks = $hooks.Replace("YouTube, ", "")
[System.IO.File]::WriteAllText($hooksPath, $hooks, $utf8NoBom)

# 4. Chinh background.js: chan domain YouTube
$bgPath = Join-Path $cwsDir "background.js"
$bg = [System.IO.File]::ReadAllText($bgPath, [System.Text.Encoding]::UTF8)
$blockHelper = @'
const BLOCKED_HOSTS_RE = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|googlevideo\.com)$/i;
function isBlockedUrl(u) {
  try { return BLOCKED_HOSTS_RE.test(new URL(u).hostname); } catch { return false; }
}
'@
$bg = $bg.Replace("function classify(url, contentType, contentDisposition) {", "$blockHelper`nfunction classify(url, contentType, contentDisposition) {`n  if (isBlockedUrl(url)) return null;")
$bg = $bg.Replace('if (msg.kind !== "blob" && SPLIT_EXT_RE.test(clean)) break;', 'if (isBlockedUrl(msg.url) || isBlockedUrl(sender.url)) break;' + "`n      " + 'if (msg.kind !== "blob" && SPLIT_EXT_RE.test(clean)) break;')
$bg = $bg.Replace('case "download": {' + "`r`n" + '      (async () => {', 'case "download": {' + "`n      " + 'if (isBlockedUrl(msg.url) || isBlockedUrl(msg.referer)) { break; }' + "`n      " + '(async () => {')
$bg = $bg.Replace('case "download": {' + "`n" + '      (async () => {', 'case "download": {' + "`n      " + 'if (isBlockedUrl(msg.url) || isBlockedUrl(msg.referer)) { break; }' + "`n      " + '(async () => {')
[System.IO.File]::WriteAllText($bgPath, $bg, $utf8NoBom)

# 5. Chinh popup.js: chan nut Tai trang / Them link voi domain YouTube
$popupPath = Join-Path $cwsDir "popup.js"
$popup = [System.IO.File]::ReadAllText($popupPath, [System.Text.Encoding]::UTF8)
$ytGuard = @'
const CWS_YT_RE = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
function isYouTubeUrl(u) {
  try { return CWS_YT_RE.test(new URL(u).hostname); } catch { return false; }
}
'@
$popup = $popup.Replace('$("#page").onclick = (e) => {' + "`r`n" + '  if (!tab) return;', "$ytGuard`n" + '$("#page").onclick = (e) => {' + "`n  " + 'if (!tab) return;' + "`n  " + 'if (isYouTubeUrl(tab.url)) { alert("Phien ban Chrome Web Store khong ho tro tai video tu YouTube."); return; }')
$popup = $popup.Replace('$("#page").onclick = (e) => {' + "`n" + '  if (!tab) return;', "$ytGuard`n" + '$("#page").onclick = (e) => {' + "`n  " + 'if (!tab) return;' + "`n  " + 'if (isYouTubeUrl(tab.url)) { alert("Phien ban Chrome Web Store khong ho tro tai video tu YouTube."); return; }')
$popup = $popup.Replace('if (!isMagnet && !/^https?:\/\//i.test(u)) { $("#addurl").focus(); return; }', 'if (!isMagnet && !/^https?:\/\//i.test(u)) { $("#addurl").focus(); return; }' + "`n  " + 'if (isYouTubeUrl(u)) { alert("Phien ban Chrome Web Store khong ho tro tai video tu YouTube."); return; }')
[System.IO.File]::WriteAllText($popupPath, $popup, $utf8NoBom)

# 6. Kiem tra cu phap JS trong cws-build
if (Get-Command node -ErrorAction SilentlyContinue) {
    Get-ChildItem $cwsDir -Filter "*.js" | ForEach-Object {
        node --check $_.FullName
        if ($LASTEXITCODE -ne 0) {
            throw "Loi cu phap JS trong ban CWS: $($_.Name)"
        }
    }
    Write-Host "[OK] Da kiem tra cu phap JS trong cws-build" -ForegroundColor Green
}

# 7. Xac minh khong con youtube.com trong manifest.json & extractYouTube trong site_hooks.js
$checkManifest = [System.IO.File]::ReadAllText($cwsManifestPath)
if ($checkManifest -match '"key"' -or $checkManifest -match 'youtube\.com') {
    throw "Xac minh that bai: manifest.json ban CWS van con 'key' hoac 'youtube.com'"
}
$checkHooks = [System.IO.File]::ReadAllText($hooksPath)
if ($checkHooks -match 'extractYouTube') {
    throw "Xac minh that bai: site_hooks.js ban CWS van con extractYouTube"
}

# 8. Dong goi noi dung cws-build (manifest.json o goc file zip dung chuan CWS)
if (Test-Path $outZip) { Remove-Item $outZip -Force }
Compress-Archive -Path (Join-Path $cwsDir "*") -DestinationPath $outZip -CompressionLevel Optimal -Force

$sizeKB = [math]::Round((Get-Item $outZip).Length / 1KB, 1)
Write-Host "[XONG] Ban CWS da san sang: $outZip ($sizeKB KB)" -ForegroundColor Cyan
Write-Host "       (Thu muc source goc extension/ van giu nguyen day du.)" -ForegroundColor DarkGray
