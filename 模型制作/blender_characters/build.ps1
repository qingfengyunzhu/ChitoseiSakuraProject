param(
    [switch]$SkipRender,
    [switch]$SkipShowcases,
    [switch]$ExportGlb,
    [string[]]$Characters
)

$ErrorActionPreference = "Stop"
$BlenderExe = "D:\Blender5.3\blender.exe"
$MainPy = Join-Path $PSScriptRoot "main.py"

$ExtraArgs = @()
if ($SkipRender) { $ExtraArgs += "--skip-render" }
if ($SkipShowcases) { $ExtraArgs += "--skip-showcases" }
if ($ExportGlb) { $ExtraArgs += "--export-glb" }
if ($Characters -and $Characters.Count -gt 0) {
    $ExtraArgs += "--characters"
    $ExtraArgs += $Characters
}

Write-Host "Running Blender 5.3 character roster & animation pipeline..." -ForegroundColor Cyan
& $BlenderExe --background --python $MainPy -- @ExtraArgs
if ($LASTEXITCODE -ne 0) {
    throw "Blender exited with code $LASTEXITCODE"
}
Write-Host "Character pipeline completed successfully." -ForegroundColor Green
