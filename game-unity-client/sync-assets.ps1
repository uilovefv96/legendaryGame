param([string]$RigRoot = 'D:\develop\experiments\three-way-tiandao-compare')
$ErrorActionPreference = 'Stop'
$root = $env:LEGENDARY_ASSETS_ROOT
if (!$root) { $root = 'D:\develop\code\legendaryGame-assets' }
node "$PSScriptRoot/sync-assets.cjs" $root $RigRoot
if ($LASTEXITCODE) { throw '资产同步失败' }
$qingxi = Join-Path $PSScriptRoot 'Assets/WuxiaGame/Art/Local/Qingxi'
New-Item -ItemType Directory -Force $qingxi | Out-Null
Copy-Item "$PSScriptRoot/CityPipeline/Qingxi/*.png","$PSScriptRoot/CityPipeline/qingxi.json" $qingxi
$rockScript = Join-Path $PSScriptRoot 'CityPipeline/qingxi-rocks.py'
if ((Get-ChildItem $qingxi -Filter '*.bytes' | Where-Object LastWriteTime -ge (Get-Item $rockScript).LastWriteTime).Count -ne 7) {
    $blender = if ($env:BLENDER_EXE) { $env:BLENDER_EXE } else { 'blender' }
    $env:LEGENDARY_ASSETS_ROOT = $root
    & $blender -b --factory-startup --python-exit-code 1 -P $rockScript
    if ($LASTEXITCODE) { throw '清溪山石减面失败' }
}
