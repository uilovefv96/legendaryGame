# 评审片：先侧面素招，再以相同的斜视机位依次演示三种反馈。每段 87 帧，随后整组半速重放。
param([string]$Encoder='ffmpeg',[Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$folder=Get-ChildItem (Join-Path $PSScriptRoot '../../game-web-client/test-results/liuyun-review') -Directory -Filter 'sword-motion*' |
  Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'plain-000.jpg')}
if (@($folder).Count -ne 1) {throw '未找到唯一的流云三式评审序列'}
if (!(Test-Path -LiteralPath $Destination -PathType Container)) {throw '请选择已存在的输出目录'}
$inputs=@()
foreach ($name in 'plain','miss','block','hit') {
  foreach ($frame in 0..86) {
    $file=Join-Path $folder.FullName ('{0}-{1:000}.jpg' -f $name,$frame)
    if (!(Test-Path -LiteralPath $file)) {throw "缺少评审帧：$file"}
  }
  $inputs+=@('-framerate','30','-i',(Join-Path $folder.FullName "$name-%03d.jpg"))
}
$output=Join-Path $Destination 'liuyun.mp4'
$graph='[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0,split=2[a][b];[a]setpts=N/(30*TB),drawtext=font=Arial:text=1x:x=75:y=h-135:fontsize=28:fontcolor=white[n];[b]setpts=N/(15*TB),drawtext=font=Arial:text=0.5x:x=75:y=h-135:fontsize=28:fontcolor=white[s];[n][s]concat=n=2:v=1:a=0,fps=30,format=yuv420p'
& $Encoder -n -v error @inputs -filter_complex $graph -an -c:v libx264 -crf 17 -movflags +faststart $output
if ($LASTEXITCODE) {throw "编码失败：$output"}
