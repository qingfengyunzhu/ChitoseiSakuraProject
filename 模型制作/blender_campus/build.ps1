param(
    [switch]$SkipRender,
    [switch]$SkipFurniture
)

$ErrorActionPreference = "Stop"
$BlenderExe = "D:\Blender5.3\blender.exe"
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
