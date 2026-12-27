# 本机交互配置。不接收命令行密钥、不发送请求、不回显字段值。
using namespace System.Windows.Forms
$ErrorActionPreference = 'Stop'
$repoPath = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envPath = Join-Path $repoPath '.env.local'
git -C $repoPath check-ignore -q -- .env.local
if ($LASTEXITCODE -ne 0) { throw '本地配置未被 Git 忽略，已停止。' }
Add-Type -AssemblyName System.Windows.Forms
$panel = [Form]::new()
$panel.Text = 'Legendary Online · 混元本机配置'
$panel.StartPosition = 'CenterScreen'
$panel.FormBorderStyle = 'FixedDialog'
$panel.ClientSize = '600,320'
$panel.MaximizeBox = $false
$note = [Label]::new()
$note.SetBounds(18,15,566,54)
$note.Text = "本机明文保存到 $envPath（Git 已忽略）。`n免费模型联调只填第一项。云 API 密钥对为可选项，请使用轮换后的新值。"
$panel.Controls.Add($note)
$fields = [ordered]@{}
$y = 72
foreach ($name in 'TOKENHUB_API_KEY','TENCENT_SECRET_ID','TENCENT_SECRET_KEY') {
    $label = [Label]::new()
    $label.SetBounds(18,$y,200,24)
    $label.Text = $name
    $box = [TextBox]::new()
    $box.PasswordChar = '*'
    $box.SetBounds(220,$y,360,26)
    $fields[$name] = $box
    $panel.Controls.AddRange(@($label,$box))
    $y += 40
}
$warning = [Label]::new()
$warning.SetBounds(18,202,558,54)
$warning.Text = '留空项保留原值。保存只修改此项目本机配置，不开通服务。'
$save = [Button]::new()
$save.SetBounds(355,264,105,34)
$save.Text = '保存到本机'
$cancel = [Button]::new()
$cancel.SetBounds(475,264,105,34)
$cancel.Text = '取消'
$cancel.DialogResult = 'Cancel'
$panel.CancelButton = $cancel
$panel.Controls.AddRange(@($warning,$save,$cancel))
$save.Add_Click({
    $updates = @{}
    foreach ($name in $fields.Keys) {
        $value = $fields[$name].Text.Trim()
        if (!$value) { continue }
        if ($value -notmatch '^[A-Za-z0-9_+./=-]{16,256}$' -or
            ($name -eq 'TOKENHUB_API_KEY' -and !$value.StartsWith('sk-')) -or
            ($name -eq 'TENCENT_SECRET_ID' -and !$value.StartsWith('AKID'))) {
            $warning.Text = "请核对 $name ，只填密钥值，不含字段名、引号和反斜线。"
            return
        }
        $updates[$name] = $value
    }
    if (!$updates.Count -or $updates.ContainsKey('TENCENT_SECRET_ID') -ne $updates.ContainsKey('TENCENT_SECRET_KEY')) {
        $warning.Text = '请填写 TokenHub API Key 或完整的腾讯云密钥对。'
        return
    }
    try {
        $lines = @()
        if (Test-Path -LiteralPath $envPath) {
            if ((Get-Item -LiteralPath $envPath -Force).LinkType) { throw '拒绝链接文件' }
            $lines = @([IO.File]::ReadAllLines($envPath) | Where-Object {
                $_ -notmatch '^\s*(?:export\s+)?(\w+)\s*=' -or !$updates.ContainsKey($Matches[1])
            })
        }
        foreach ($key in $updates.Keys) { $lines += "$key=$($updates[$key])" }
        [IO.File]::WriteAllLines($envPath,[string[]]$lines,[Text.UTF8Encoding]::new($false))
        $panel.DialogResult = 'OK'
    } catch { $warning.Text = '无法保存，请核对本机文件权限和文件类型。' }
})
try {
    if ($panel.ShowDialog() -eq 'OK') { '已保存本机配置。' } else { '已取消。' }
} finally { $panel.Dispose() }
