# 同期専用DBロールのパスワードを作り、画面に出さずに2か所へ貼り付けるための道具（PowerShell 7、Windows）。
# SQLに入るのは SCRAM-SHA-256 の検証値だけで、パスワードそのものは入らない。通信はしない。ファイルにも書かない。
param([switch]$SelfTest)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
function Get-Hmac([byte[]]$Key,[string]$Text){ ,[Security.Cryptography.HMACSHA256]::HashData($Key,[Text.Encoding]::UTF8.GetBytes($Text)) }
function Get-ScramKeys([string]$Password,[byte[]]$Salt,[int]$Iterations){
    $salted=[Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2([Text.Encoding]::UTF8.GetBytes($Password),$Salt,$Iterations,[Security.Cryptography.HashAlgorithmName]::SHA256,32)
    @{ Stored=[Security.Cryptography.SHA256]::HashData([byte[]](Get-Hmac $salted 'Client Key')); Server=[byte[]](Get-Hmac $salted 'Server Key') }
}
function New-RoleSql([string]$Password){
    $salt=[Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
    $k=Get-ScramKeys $Password $salt 4096
    'alter role tec_archive_runtime password ''SCRAM-SHA-256$4096:{0}${1}:{2}'';' -f [Convert]::ToBase64String($salt),[Convert]::ToBase64String($k.Stored),[Convert]::ToBase64String($k.Server)
}
function New-Password { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant() }
function New-ClipboardData([string]$Text){
    $d=[Windows.Forms.DataObject]::new(); $d.SetText($Text)
    # Windowsのクリップボード履歴とクラウド同期に残さない指定。
    foreach($f in 'CanIncludeInClipboardHistory','CanUploadToCloudClipboard'){ $d.SetData($f,[IO.MemoryStream]::new([byte[]](0,0,0,0))) }
    $d.SetData('ExcludeClipboardContentFromMonitorProcessing',[IO.MemoryStream]::new([byte[]](1,0,0,0)))
    ,$d
}
Add-Type -AssemblyName System.Windows.Forms
if($SelfTest){
    # RFC 7677 section 3 の公開例（利用者 user、パスワード pencil）。
    $k=Get-ScramKeys 'pencil' ([Convert]::FromBase64String('W22ZaJ0SNY7soEsUEjb6gQ==')) 4096
    $n='rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0'
    $auth="n=user,r=rOprNGfwEbeRWgbNEkqO,r=$n,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,c=biws,r=$n"
    if([Convert]::ToBase64String([byte[]](Get-Hmac $k.Server $auth)) -cne '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4='){throw 'server key mismatch'}
    $sig=[byte[]](Get-Hmac $k.Stored $auth); $proof=[Convert]::FromBase64String('dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=')
    $client=[byte[]](0..31|ForEach-Object{$proof[$_] -bxor $sig[$_]})
    if([Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData($client)) -cne [Convert]::ToBase64String($k.Stored)){throw 'stored key mismatch'}
    $p=New-Password; $sql=New-RoleSql $p
    if($p -cnotmatch '^[0-9a-f]{64}$' -or $sql.Contains($p) -or $sql -cnotmatch '^alter role tec_archive_runtime password ''SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}='';$'){throw 'unexpected SQL'}
    if((New-ClipboardData 'synthetic').GetText() -cne 'synthetic'){throw 'clipboard data mismatch'}
    'PASS self-test'; return
}
if([Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA'){throw 'pwsh を -STA で起動してください。'}
$password=New-Password; $sql=New-RoleSql $password
try{
    [Windows.Forms.Clipboard]::SetDataObject((New-ClipboardData $sql),$true)
    '1/2 SQLをコピーしました。Supabaseの SQL Editor に貼り付けて実行してください（パスワードは含まれません）。'
    $null=Read-Host '成功したら Enter を押してください。失敗したら Ctrl+C で中止してください'
    [Windows.Forms.Clipboard]::SetDataObject((New-ClipboardData $password),$true)
    '2/2 パスワードをコピーしました。Edge Functions の Secrets に、名前 TEC_RUNTIME_DB_PASSWORD の値として貼り付けて保存してください。'
    $null=Read-Host '保存したら Enter を押してください'
    '完了しました。クリップボードを消しました。'
}finally{ [Windows.Forms.Clipboard]::Clear(); $password=$null; $sql=$null }
