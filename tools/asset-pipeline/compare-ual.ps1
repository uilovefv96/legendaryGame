# 在工作台逐相位截取 30 fps 序列。每条路线先原速，随后半速；不合成中间姿态。
param([string]$Encoder='ffmpeg',[Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
$folder=Get-ChildItem (Join-Path $PSScriptRoot '../../game-web-client/test-results/ual-review') -Directory -Filter 'sword-motion*' |
  Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'whole-000.jpg')}
if (@($folder).Count -ne 1) {throw '未找到唯一的迁移评审序列'}
if (!(Test-Path -LiteralPath $Destination -PathType Container)) {throw '请选择已存在的输出目录'}
$counts=@{whole=90;chain=89;dashA=136;dashB=154}
foreach ($name in $counts.Keys) {
  if (@(Get-ChildItem -LiteralPath $folder.FullName -Filter "$name-*.jpg").Count -ne $counts[$name]) {throw "$name 帧数不符"}
}
foreach ($pair in @('whole,chain,q1','dashA,dashB,q2')) {
  $first,$second,$name=$pair.Split(',')
  $a=Join-Path $folder.FullName "$first-%03d.jpg"
  $b=Join-Path $folder.FullName "$second-%03d.jpg"
  $output=Join-Path $Destination "$name.mp4"
  $graph='[0:v][1:v]concat=n=2:v=1:a=0,split=2[a][b];[a]setpts=N/(30*TB),drawtext=font=Arial:text=1x:x=w-100:y=110:fontsize=32:fontcolor=white[n];[b]setpts=N/(15*TB),drawtext=font=Arial:text=0.5x:x=w-100:y=110:fontsize=32:fontcolor=white[s];[n][s]concat=n=2:v=1:a=0,fps=30,format=yuv420p'
  & $Encoder -n -v error -framerate 30 -i $a -framerate 30 -i $b -filter_complex $graph -an -c:v libx264 -crf 17 -movflags +faststart $output
  if ($LASTEXITCODE) {throw "编码失败：$output"}
}
