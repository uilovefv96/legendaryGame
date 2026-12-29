param([string]$Output='D:\develop\experiments\overnight-20261229\item29-qingxi-ferry')
$ErrorActionPreference='Stop'
$dir=(New-Item -ItemType Directory -Force -Path $Output).FullName
$log=Join-Path $dir 'player.log'
# 需要可见的交互窗口以保证 D3D11 实际渲染；按进程筛选专用显存。
if(Test-Path $log) { Copy-Item $log "$dir/previous.log"; Clear-Content $log }
$proc=Start-Process "$PSScriptRoot/Builds/Windows/Legendary.exe" -WindowStyle Normal -PassThru -ArgumentList "-screen-width 1920 -screen-height 1080 -screen-fullscreen 0 -scene qingxi -qingxiBoard `"$dir`" -logFile `"$log`""
$peak=0
while (!$proc.WaitForExit(500)) {
    $samples=(Get-Counter '\GPU Process Memory(*)\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples
    $usage=($samples | Where-Object InstanceName -Like "pid_$($proc.Id)_*" | Measure-Object CookedValue -Sum).Sum
    if(!(Test-Path $log)) { continue }
    $phase=(Select-String '^QX STEADY|^READY |^CROWD count=' $log | Select-Object -Last 1).Line
    "$phase $([math]::Round($usage/1MB,1))" | Add-Content "$dir/memory.txt"
    $peak=[Math]::Max([double]$peak,[double]$usage)
    if ((Test-Path $log) -and (Select-String 'Exception:|Shader error' $log -Quiet)) {
        $proc.CloseMainWindow() | Out-Null
        throw "场景异常：$log"
    }
    if (((Get-Date)-$proc.StartTime).TotalSeconds -gt 150) {
        $proc.CloseMainWindow() | Out-Null
        throw '抓拍超时'
    }
}
if ($proc.ExitCode -ne 0 -or !$peak) { throw "播放器或显存采样失败：$log" }
[math]::Round($peak/1MB) | Set-Content "$dir/vram.txt"
Get-Content $log | Select-String '^QX |^QINGXI_CLIMB'
