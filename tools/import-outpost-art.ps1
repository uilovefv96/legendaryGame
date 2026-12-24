param([Parameter(Mandatory)][string]$Archive)

$ErrorActionPreference = 'Stop'
$expected = 'E4D79BD4514BAD153CFA1CC8F4C8D8BF10ED39BF69BD98B83BDC46C03D14BB9C'
if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $expected) {
    throw 'This script expects the Tiny Swords CC0 Update 010 archive.'
}
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root 'game-client/Assets/Resources/TinySwords'
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Archive).Path)

function Export-Sprite($Name, $Source, [Drawing.Rectangle]$Crop = [Drawing.Rectangle]::Empty, [switch]$Trim, [switch]$Feet) {
    $stream = $zip.GetEntry("Tiny Swords (Update 010)/$Source").Open()
    $bitmap = [Drawing.Bitmap]::new($stream)
    $sprite = $null
    try {
        if ($Crop.IsEmpty) { $Crop = [Drawing.Rectangle]::new(0, 0, $bitmap.Width, $bitmap.Height) }
        if ($Trim) {
            $left = $Crop.Right; $right = $Crop.Left; $top = $Crop.Bottom; $bottom = $Crop.Top
            for ($y = $Crop.Top; $y -lt $Crop.Bottom; $y++) {
                for ($x = $Crop.Left; $x -lt $Crop.Right; $x++) {
                    if ($bitmap.GetPixel($x, $y).A -eq 0) { continue }
                    $left = [Math]::Min($left, $x); $right = [Math]::Max($right, $x)
                    $top = [Math]::Min($top, $y); $bottom = [Math]::Max($bottom, $y)
                }
            }
            if ($left -gt $right) { throw "Empty sprite: $Source" }
            $Crop = [Drawing.Rectangle]::FromLTRB($left, $top, $right + 1, $bottom + 1)
        }
        $sprite = $bitmap.Clone($Crop, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $path = Join-Path $target "$Name.png"
        $sprite.Save($path, [Drawing.Imaging.ImageFormat]::Png)
        if (-not (Test-Path -LiteralPath "$path.meta")) {
            $template = if ($Feet) { 'TorchMonster.png.meta' } else { 'Grass.png.meta' }
            (Get-Content -LiteralPath (Join-Path $target $template) -Raw) -replace '(?m)^guid: [a-f0-9]+', "guid: $([Guid]::NewGuid().ToString('N'))" |
                Set-Content -LiteralPath "$path.meta" -NoNewline -Encoding utf8
        }
    } finally {
        if ($null -ne $sprite) { $sprite.Dispose() }
        $bitmap.Dispose()
        $stream.Dispose()
    }
}

try {
    for ($row = 0; $row -lt 3; $row++) {
        for ($col = 0; $col -lt 3; $col++) {
            Export-Sprite "OutpostGrass$($row * 3 + $col)" 'Terrain/Ground/Tilemap_Flat.png' ([Drawing.Rectangle]::new($col * 64, $row * 64, 64, 64))
        }
    }
    for ($col = 0; $col -lt 3; $col++) {
        Export-Sprite "OutpostCliff$col" 'Terrain/Ground/Tilemap_Elevation.png' ([Drawing.Rectangle]::new($col * 64, 192, 64, 64))
    }
    Export-Sprite 'OutpostGrass9' 'Terrain/Ground/Tilemap_Flat.png' ([Drawing.Rectangle]::new(192, 192, 64, 64))
    Export-Sprite 'OutpostBridge' 'Terrain/Bridge/Bridge_All.png' ([Drawing.Rectangle]::new(0, 0, 192, 64))
    Export-Sprite 'OutpostWater' 'Terrain/Water/Water.png'
    Export-Sprite 'OutpostRocks' 'Terrain/Water/Rocks/Rocks_02.png' -Trim
    Export-Sprite 'OutpostRuins' 'Factions/Knights/Buildings/Tower/Tower_Destroyed.png' -Trim
    # 瞭望塔源图是横排动画图集，只取第一帧，避免在同一张 Sprite 上显示整排塔。
    Export-Sprite 'OutpostTower' 'Factions/Goblins/Buildings/Wood_Tower/Wood_Tower_Red.png' ([Drawing.Rectangle]::new(0, 0, 256, 192)) -Trim
    Export-Sprite 'OutpostBoss' 'Factions/Goblins/Troops/TNT/Red/TNT_Red.png' ([Drawing.Rectangle]::new(0, 0, 192, 192)) -Trim -Feet
    Export-Sprite 'OutpostBarricade' 'Terrain/Bridge/Bridge_All.png' ([Drawing.Rectangle]::new(64, 128, 64, 64)) -Trim
    # 保留每帧相同的透明边距，避免逐帧裁边后角色脚底跳动。
    Export-Sprite 'OutpostKnightAttack' 'Factions/Knights/Troops/Warrior/Yellow/Warrior_Yellow.png' ([Drawing.Rectangle]::new(0, 384, 1152, 1152))
    Export-Sprite 'OutpostBossCast' 'Factions/Goblins/Troops/TNT/Red/TNT_Red.png' ([Drawing.Rectangle]::new(0, 384, 1344, 192))
    Export-Sprite 'OutpostBlast' 'Effects/Explosion/Explosions.png'
} finally {
    $zip.Dispose()
}
