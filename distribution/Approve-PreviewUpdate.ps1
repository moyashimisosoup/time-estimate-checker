#requires -Version 7.0
# Owner-only, offline. No publication, no private-key export, no formal code signature.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Initialize','Sign')][string]$Mode,
    [string]$Manifest,[string]$ReviewedManifestSha256,[string]$Output
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if(-not $IsWindows -or $env:GITHUB_ACTIONS -eq 'true'){throw 'Trusted owner Windows account only'}
$keyName='TimeEstimateChecker-PreviewApproval-v1'
$provider=[System.Security.Cryptography.CngProvider]::MicrosoftSoftwareKeyStorageProvider
$opts=[System.Security.Cryptography.CngKeyOpenOptions]::None
$root=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'TimeEstimateChecker\update-trust'
$public=Join-Path $root 'preview-approval-public.pem'
function AssertPlainFolder([string]$Path){
    $d=[IO.DirectoryInfo]::new($Path)
    while($null -ne $d){
        if($d.Exists -and (($d.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)){throw 'Reparse-point folder refused'}
        $d=$d.Parent
    }
}
function WriteNew([string]$Path,[byte[]]$Bytes){
    $f=[IO.FileStream]::new($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try{$f.Write($Bytes,0,$Bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
}
$key=$null;$rsa=$null
try{
    if($Mode -eq 'Initialize'){
        AssertPlainFolder $root
        if(Test-Path -LiteralPath $public){throw 'Local trust already exists; never replace automatically.'}
        if(-not [System.Security.Cryptography.CngKey]::Exists($keyName,$provider,$opts)){
            $p=[System.Security.Cryptography.CngKeyCreationParameters]::new()
            $p.Provider=$provider
            $p.ExportPolicy=[System.Security.Cryptography.CngExportPolicies]::None
            $p.KeyUsage=[System.Security.Cryptography.CngKeyUsages]::Signing
            $p.Parameters.Add([System.Security.Cryptography.CngProperty]::new('Length',[BitConverter]::GetBytes([int]3072),[System.Security.Cryptography.CngPropertyOptions]::None))
            $key=[System.Security.Cryptography.CngKey]::Create([System.Security.Cryptography.CngAlgorithm]::Rsa,$keyName,$p)
        }else{$key=[System.Security.Cryptography.CngKey]::Open($keyName,$provider,$opts)}
        $rsa=[System.Security.Cryptography.RSACng]::new($key)
        if($rsa.KeySize -ne 3072 -or $key.ExportPolicy -ne [System.Security.Cryptography.CngExportPolicies]::None){throw 'Unexpected key properties'}
        [IO.Directory]::CreateDirectory($root)|Out-Null
        AssertPlainFolder $root
        WriteNew $public ([Text.Encoding]::ASCII.GetBytes($rsa.ExportSubjectPublicKeyInfoPem()))
        Write-Output ('Public key installed locally: '+$public)
        return
    }
    if($ReviewedManifestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Independently reviewed manifest SHA-256 required'}
    if(-not $Manifest -or -not $Output){throw 'Specify Manifest and Output'}
    $mPath=[IO.Path]::GetFullPath($Manifest)
    $oPath=[IO.Path]::GetFullPath($Output)
    AssertPlainFolder ([IO.Path]::GetDirectoryName($mPath))
    AssertPlainFolder ([IO.Path]::GetDirectoryName($oPath))
    if([IO.Path]::GetFileName($oPath) -cne 'manifest.approval.sig'){throw 'Wrong output name'}
    if((Get-Item -LiteralPath $mPath).Length -gt 65536){throw 'Manifest too large'}
    $actual=(Get-FileHash -LiteralPath $mPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if($actual -cne $ReviewedManifestSha256){throw 'Manifest digest mismatch'}
    $m=Get-Content -LiteralPath $mPath -Raw -Encoding utf8|ConvertFrom-Json
    if($m.app_id -cne 'timeestimatechecker-preview' -or $m.architecture -cne 'x64' -or $m.channel -cne 'preview' -or
        $m.schema_version -ne 1 -or $m.version -cnotmatch '^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$' -or
        $m.filename -cne 'timeestimatechecker-preview-update.zip' -or $m.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Wrong preview manifest'}
    $zip=Join-Path ([IO.Path]::GetDirectoryName($mPath)) $m.filename
    $item=Get-Item -LiteralPath $zip
    if($item.Length -ne $m.size -or $item.Length -le 0 -or $item.Length -gt 512MB -or
        (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -cne $m.sha256){throw 'Package mismatch'}
    $key=[System.Security.Cryptography.CngKey]::Open($keyName,$provider,$opts)
    $rsa=[System.Security.Cryptography.RSACng]::new($key)
    if($rsa.KeySize -ne 3072 -or $key.ExportPolicy -ne [System.Security.Cryptography.CngExportPolicies]::None){throw 'Unexpected key properties'}
    $message=[Text.Encoding]::ASCII.GetBytes([string]::Join([string][char]10,@('TEC-PREVIEW-APPROVAL-V1','app_id=timeestimatechecker-preview','channel=preview','architecture=x64',('version='+$m.version),('manifest_sha256='+$actual),'')))
    $sig=$rsa.SignData($message,[System.Security.Cryptography.HashAlgorithmName]::SHA256,[System.Security.Cryptography.RSASignaturePadding]::Pss)
    if(-not $rsa.VerifyData($message,$sig,[System.Security.Cryptography.HashAlgorithmName]::SHA256,[System.Security.Cryptography.RSASignaturePadding]::Pss)){throw 'Signature self-check failed'}
    WriteNew $oPath $sig
    Write-Output ('Approved exact manifest '+$actual+' for preview '+$m.version)
    Write-Output 'No publication performed.'
}finally{
    if($null -ne $rsa){$rsa.Dispose()}
    if($null -ne $key){$key.Dispose()}
}
