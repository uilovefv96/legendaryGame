# 在新目录准备仅供发布验证的工程，避免导入器的 MonoScript 元数据进入首包。
# 用法：pwsh -File ./Assets/WuxiaGame/Editor/PrepareIsolatedPlayer.ps1 D:\experiments\b1-player
# 然后在输出的 game-unity-client 下照常执行 ./build.ps1 Win64 和 ./build.ps1 WebGL。
param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../../../..").Path
$target = [IO.Path]::GetFullPath($Destination)
if ((Test-Path -LiteralPath $target) -or $target.StartsWith("$repo\", [StringComparison]::OrdinalIgnoreCase)) {
    throw '请指定仓库外尚不存在的目录。'
}
New-Item -ItemType Directory -Path $target | Out-Null
foreach ($dir in 'game-unity-client', 'tools/map-pipeline', 'game-web-client/visual-a01/regions') {
    robocopy "$repo/$dir" "$target/$dir" /E /XJ /XD Library Temp Logs Builds ServerData UserSettings node_modules .git /NFL /NDL /NJH /NJS
    if ($LASTEXITCODE -ge 8) { throw "复制失败：$dir" }
}
$manifest = "$target/game-unity-client/Packages/manifest.json"
$project = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
if ($project.dependencies.'com.soupday.cc3_unity_tools' -ne 'https://github.com/soupday/CCiC-Unity-Tools.git#2.2.7') {
    throw 'CCiC 版本变更，请复核隔离依赖。'
}
# 当前 Cloth 只供 CCiC WeightMapper 使用；Timeline、Director 由 UPM 自动清理。
$project.dependencies.PSObject.Properties.Remove('com.soupday.cc3_unity_tools')
$project.dependencies.PSObject.Properties.Remove('com.unity.modules.cloth')
$project | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $manifest -Encoding utf8NoBOM
Write-Output "$target/game-unity-client"
