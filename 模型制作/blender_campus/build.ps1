param(
    [switch]$SkipRender,
    [switch]$SkipFurniture
)

$ErrorActionPreference = "Stop"
$BlenderCandidates = @(
    "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe",
    "D:\Blender5.3\blender.exe"
)
$BlenderExe = $BlenderCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $BlenderExe) { throw "Blender 5.3 executable not found." }
$MainPy = Join-Path $PSScriptRoot "main.py"

$ExtraArgs = @()
if ($SkipRender) { $ExtraArgs += "--skip-render" }
if ($SkipFurniture) { $ExtraArgs += "--skip-furniture" }

Write-Host "Running Blender 5.3 campus build pipeline..." -ForegroundColor Cyan
& $BlenderExe --background --python $MainPy -- @ExtraArgs
if ($LASTEXITCODE -ne 0) {
    throw "Blender exited with code $LASTEXITCODE"
}
Write-Host "Campus build completed successfully." -ForegroundColor Green
