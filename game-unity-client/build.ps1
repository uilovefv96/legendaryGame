param([ValidateSet('Win64','WebGL')] [string]$Target = 'Win64',
      [string]$Unity = 'D:\develop\Unity\Editors\6000.0.30f1\Editor\Unity.exe')
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot/sync-assets.ps1"
$log = Join-Path $env:TEMP "Linchuan-$Target.log"
$process = Start-Process $Unity -WindowStyle Hidden -Wait -PassThru -ArgumentList @(
    '-batchmode', '-quit', '-projectPath', "`"$PSScriptRoot`"", '-buildTarget', $Target,
    '-executeMethod', 'WuxiaGame.Editor.ClientBuild.Build', '-logFile', "`"$log`""
)
if ($process.ExitCode -ne 0) { throw "Unity 构建失败：$log" }
Get-Content $log | Select-String '^RESULT '
