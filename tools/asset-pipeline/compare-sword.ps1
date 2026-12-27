# 工作台每招 0.85 秒采 51 个相位。两圈原速、两圈半速，慢放使用真实姿态，不做光流插帧。
param([string]$Encoder='ffmpeg', [Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$repo=Resolve-Path (Join-Path $PSScriptRoot '../..')
$sequence=Get-ChildItem (Join-Path $repo 'game-web-client/test-results/visual') -Directory -Filter 'sword-motion*' |
  Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'thrust-00.jpg')}
if (@($sequence).Count -ne 1) {throw '需要先采集一次剑法对照序列'}
if (!(Test-Path -LiteralPath $Destination -PathType Container)) {throw '请选择已存在的输出目录'}
foreach ($name in 'thrust','slash') {
    $frames=Get-ChildItem -LiteralPath $sequence.FullName -Filter "$name-*.jpg"
    if ($frames.Count -ne 51) {throw "$name 帧序列不完整"}
    $inputPattern=Join-Path $sequence.FullName "$name-%02d.jpg"
    $out=Join-Path $Destination "$name.mp4"
    $graph="[0:v]loop=loop=1:size=51:start=0,split=2[a][b];[a]setpts=N/(60*TB),drawtext=font='Arial':text='1x':x=w-96:y=h-80:fontsize=32:fontcolor=white[normal];[b]setpts=N/(30*TB),drawtext=font='Arial':text='0.5x':x=w-96:y=h-80:fontsize=32:fontcolor=white[slow];[normal][slow]concat=n=2:v=1:a=0,fps=60,format=yuv420p"
    & $Encoder -n -v error -framerate 60 -i $inputPattern -filter_complex $graph -an -c:v libx264 -crf 17 -movflags +faststart $out
    if ($LASTEXITCODE) { throw "编码失败：$out" }
}
