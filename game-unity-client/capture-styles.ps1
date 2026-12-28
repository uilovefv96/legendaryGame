param([string]$Output = 'D:\develop\experiments\overnight-20261229\phase1-style-lookdev')
$ErrorActionPreference = 'Stop'
$dir = (New-Item -ItemType Directory -Force -Path $Output).FullName
# 必须用正常桌面窗口，隐藏或最小化会导致 D3D11 跳过渲染。
& "$PSScriptRoot/Builds/Windows/Legendary.exe" -screen-width 1920 -screen-height 1080 -screen-fullscreen 0 -lookBoard $dir -logFile "$dir/player.log" | Out-Null
if ($LASTEXITCODE) { throw "播放器异常退出，参见 $dir/player.log" }
python "$PSScriptRoot/style-board.py" $dir
if ($LASTEXITCODE) { throw '九宫格验收失败' }
