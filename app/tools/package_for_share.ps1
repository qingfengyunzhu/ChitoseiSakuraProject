<#
.SYNOPSIS
    生成干净的协作开发分享压缩包（剔除 node_modules、Rust target、本地测试数据库与含私人 IP 的原稿）。
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File app/tools/package_for_share.ps1
    powershell -ExecutionPolicy Bypass -File app/tools/package_for_share.ps1 -IncludeSources
#>
param(
    [switch]$IncludeSources,
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"
$WorkspaceRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if (-not $OutDir) {
    $OutDir = Join-Path $WorkspaceRoot "dist_share"
}

$Timestamp = Get-Date -Format "yyyyMMdd_HHmm"
$PackName = if ($IncludeSources) { "chitosei-campus-full-$Timestamp" } else { "chitosei-campus-dev-$Timestamp" }
$StagingDir = Join-Path $env:TEMP $PackName
$ZipPath = Join-Path $OutDir "$PackName.zip"

if (Test-Path $StagingDir) { Remove-Item -Recurse -Force $StagingDir }
New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function Copy-CleanTree {
    param(
        [string]$Source,
        [string]$Destination,
        [string[]]$ExcludeDirs = @("node_modules", "target", "gen", "dist", "data", "__pycache__", ".git", ".vite", ".vite-temp"),
        [string[]]$ExcludeFiles = @("whitelist.json", "*.blend1", "*.blend2", "*.log", ".env", ".env.local")
    )
    if (-not (Test-Path $Source)) { return }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    $rcArgs = @($Source, $Destination, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NC", "/NS", "/NP")
    if ($ExcludeDirs.Count -gt 0) {
        $rcArgs += "/XD"
        $rcArgs += $ExcludeDirs
    }
    if ($ExcludeFiles.Count -gt 0) {
        $rcArgs += "/XF"
        $rcArgs += $ExcludeFiles
    }
    & robocopy @rcArgs | Out-Null
    if ($LASTEXITCODE -ge 8) {
        throw "robocopy failed for $Source with exit code $LASTEXITCODE"
    }
}

Write-Host "[Share] Staging clean project files..." -ForegroundColor Cyan

# Core docs (intentionally excludes 游戏策划案.txt which contains personal server IP)
foreach ($f in @("README.md", ".gitignore", "游戏策划案_完善版.md")) {
    $src = Join-Path $WorkspaceRoot $f
    if (Test-Path $src) { Copy-Item $src (Join-Path $StagingDir $f) }
}
Copy-CleanTree (Join-Path $WorkspaceRoot "docs") (Join-Path $StagingDir "docs")

# Self-contained runnable app/ (includes exported campus.glb, 44 YSM GLBs, UI PNGs, Figma kit)
Copy-CleanTree (Join-Path $WorkspaceRoot "app") (Join-Path $StagingDir "app")

if ($IncludeSources) {
    Write-Host "[Share] Including 3D Blender/YSM source pipelines & 素材/..." -ForegroundColor Cyan
    Copy-CleanTree (Join-Path $WorkspaceRoot "blender_campus") (Join-Path $StagingDir "blender_campus")
    Copy-CleanTree (Join-Path $WorkspaceRoot "ysm_characters") (Join-Path $StagingDir "ysm_characters")
    Copy-CleanTree (Join-Path $WorkspaceRoot "素材") (Join-Path $StagingDir "素材")
    foreach ($m in @("地图_1F.png", "地图_2F.png", "地图_3F.png")) {
        $ms = Join-Path $WorkspaceRoot $m
        if (Test-Path $ms) { Copy-Item $ms (Join-Path $StagingDir $m) }
    }
}

if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
Write-Host "[Share] Compressing to $ZipPath ..." -ForegroundColor Cyan
Compress-Archive -Path (Join-Path $StagingDir "*") -DestinationPath $ZipPath -CompressionLevel Optimal

Remove-Item -Recurse -Force $StagingDir
$sizeMb = (Get-Item $ZipPath).Length / 1MB
Write-Host ("[Share] Done! Output: {0} ({1:N2} MB)" -f $ZipPath, $sizeMb) -ForegroundColor Green
