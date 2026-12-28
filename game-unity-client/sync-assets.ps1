param([string]$RigRoot = 'D:\develop\experiments\three-way-tiandao-compare')
$ErrorActionPreference = 'Stop'
$root = $env:LEGENDARY_ASSETS_ROOT
if (!$root) { $root = 'D:\develop\code\legendaryGame-assets' }
node "$PSScriptRoot/sync-assets.cjs" $root $RigRoot
if ($LASTEXITCODE) { throw '资产同步失败' }
