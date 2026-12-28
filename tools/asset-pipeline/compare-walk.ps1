# 将同相位工作台截图排成两栏；不插帧，前两圈原速，后一圈半速。
param([string]$Encoder='ffmpeg', [string]$Destination)
$ErrorActionPreference='Stop'
$repo=Resolve-Path (Join-Path $PSScriptRoot '../..')
$sequence=Get-ChildItem (Join-Path $repo 'game-web-client/test-results/visual') -Directory -Filter 'qingshan-v4*'
if (@($sequence).Count -ne 1) {throw '需要先采集一次 V4 步态序列'}
if (!$Destination) {
    $assetPath = ([string]$env:LEGENDARY_ASSETS_ROOT).Trim()
    if (!$assetPath) { $assetPath = Join-Path $repo '../legendaryGame-assets' }
    $assetsRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($assetPath)
    $Destination = Join-Path $assetsRoot 'work/qingshan-v4'
}
foreach ($view in 'front','side','angle') {
    foreach ($rev in 'v3','v4') {
        $frames=Get-ChildItem -LiteralPath $sequence.FullName -Filter "$view-$rev-*.jpg"
        if ($frames.Count -ne 56) {throw "$view $rev 帧序列不完整"}
    }
    $left=Join-Path $sequence.FullName "$view-v3-%02d.jpg"
    $right=Join-Path $sequence.FullName "$view-v4-%02d.jpg"
    $out=Join-Path $Destination "walk-$view.mp4"
    $labels="drawtext=font='Arial':text='V3':x=48:y=48:fontsize=40:fontcolor=white,drawtext=font='Arial':text='V4':x=1008:y=48:fontsize=40:fontcolor=white"
    $graph="[0:v][1:v]hstack,$labels,split=2[a][b];[a]loop=loop=1:size=56:start=0,setpts=N/(48*TB)[normal];[b]setpts=N/(24*TB)[slow];[normal][slow]concat=n=2:v=1:a=0,fps=24,format=yuv420p"
    & $Encoder -n -v error -framerate 48 -i $left -framerate 48 -i $right -filter_complex $graph -an -c:v libx264 -crf 17 -movflags +faststart $out
    if ($LASTEXITCODE) { throw "编码失败：$out" }
}
