#requires -Version 7.0
# No key initialization, network publication or production data.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if($env:GITHUB_ACTIONS -ne 'true' -or -not $IsWindows){throw 'Hosted Windows evaluation only'}
$script=Join-Path $PSScriptRoot '../distribution/Publish-Preview0612FromCI.ps1'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($script,[ref]$tokens,[ref]$errors)
if(@($errors).Count -ne 0){throw ($errors -join '; ')}
# The publish and initialize switches must refuse on hosted CI before any network.
foreach($mode in @('publish','initialize','both')){
    $refused=$false
    try{
        if($mode -eq 'publish'){& $script -PublishApproved}
        elseif($mode -eq 'initialize'){& $script -InitializeTrust}
        else{& $script -PublishApproved -InitializeTrust}
    }catch{
        if($_.Exception.Message -notlike '*CI may prepare only*'){throw}
        $refused=$true
    }
    if(-not $refused){throw "CI guard failed: $mode"}
}
# Execute the actual asset-validation helper from the same parsed source
# without running the publishing portion. No mock claim of live publication.
foreach($name in @('Hash','VerifyAssets')){
    $fn=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    if($fn.Count -ne 1){throw "Missing function $name"}
    . ([scriptblock]::Create($fn[0].Extent.Text))
}
$tag='v0.6.12-preview'
$source='7e2d5483aabf64aa45cf97a6c806cb1abb84dc16'
$dir=Join-Path ([IO.Path]::GetTempPath()) ('tec-publisher-test-'+[Guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $dir
$expected=@{}
$assets=@()
foreach($name in @('manifest.json','manifest.approval.sig','timeestimatechecker-preview-update.zip')){
    $file=Join-Path $dir $name
    [IO.File]::WriteAllText($file,"synthetic:$name")
    $expected[$name]=$file
    $assets+=@{name=$name;state='uploaded';size=(Get-Item -LiteralPath $file).Length;digest=('sha256:'+(Hash $file))}
}
$release=@{tag_name=$tag;target_commitish=$source;draft=$true;prerelease=$true;assets=$assets}
VerifyAssets $release $true $expected
$release.draft=$false
VerifyAssets $release $false $expected
$release.draft=$true
function Reject([string]$Name,[scriptblock]$Change){
    $copy=($release|ConvertTo-Json -Depth 8|ConvertFrom-Json -AsHashtable)
    & $Change $copy
    $refused=$false
    try{VerifyAssets $copy $true $expected}catch{$refused=$true}
    if(-not $refused){throw "Accepted invalid release: $Name"}
}
Reject 'tag' {param($r) $r.tag_name='v0.6.13-preview'}
Reject 'source' {param($r) $r.target_commitish='main'}
Reject 'not draft' {param($r) $r.draft=$false}
Reject 'not prerelease' {param($r) $r.prerelease=$false}
Reject 'missing asset' {param($r) $r.assets=@($r.assets[0],$r.assets[1])}
Reject 'extra asset' {param($r) $r.assets+=@{name='Setup.exe'}}
Reject 'wrong name' {param($r) $r.assets[0].name='other.json'}
Reject 'wrong size' {param($r) $r.assets[0].size+=1}
Reject 'wrong digest' {param($r) $r.assets[0].digest='sha256:'+('0'*64)}
Reject 'unavailable digest' {param($r) $r.assets[0].digest=$null}
Reject 'incomplete upload' {param($r) $r.assets[0].state='new'}
Write-Output 'Publisher parser, three CI write guards, two valid release states, eleven invalid asset/state cases passed.'
