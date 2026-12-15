#requires -Version 7.0
# Fixed, independently reviewed release candidate. Publication: owner Windows only.
# Default: download and verify exact CI payload; no key creation or publication.
[CmdletBinding()]
param([switch]$PublishApproved,[switch]$InitializeTrust)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if(-not $IsWindows){throw 'Windows required'}
if($env:GITHUB_ACTIONS -eq 'true' -and ($PublishApproved -or $InitializeTrust)){throw 'CI may prepare only; owner Windows account required for trust and publication'}
if($InitializeTrust -and -not $PublishApproved){throw 'InitializeTrust requires an explicitly approved release operation'}
if(-not (Get-Command gh -CommandType Application -ErrorAction SilentlyContinue)){throw 'GitHub CLI required on the owner computer'}
$repo='moyashimisosoup/time-estimate-checker'
$version='0.6.12'
$tag="v$version-preview"
$run=49471442415
$artifactId=16847612281
$artifactName='time-estimate-checker-compact-preview-0.6.12'
$artifactDigest='sha256:376e08a6d08c4193ac294f43864e526a95396ab0f6ff826cad63e736eded13f3'
$source='7e2d5483aabf64aa45cf97a6c806cb1abb84dc16'
$merge='8ab72996d74efe32a58e208e49a74312fd2443aa'
$tree='26bb5237d79322fc5f47dc8e1f087c01c01277df'
$manifestHash='2f357c4a08c7d58440bd678d430d64626d3d4fd44a2a90b880dcb91b5d0bd019'
$zipHash='d2ae2736b4e77b3231eee4fd2f112cd233252d5e28dff9c9c3d9b89f9651c1df'
$zipName='timeestimatechecker-preview-update.zip'
$signerBlob='61a7f14af75c516f6871a536ef0bd4ab891ba4b4'
function GhJson([string]$Endpoint){
    $out=& gh api --hostname github.com $Endpoint
    if($LASTEXITCODE -ne 0){throw "GitHub API read failed: $Endpoint"}
    return (($out -join [Environment]::NewLine)|ConvertFrom-Json)
}
function GhRun([string[]]$Arguments){
    & gh @Arguments
    if($LASTEXITCODE -ne 0){throw 'GitHub CLI operation failed; inspect state before retrying'}
}
function Hash([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function AssertPlain([string]$Path){
    $p=Get-Item -LiteralPath $Path -Force
    while($null -ne $p){
        if(($p.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'Reparse point refused'}
        if($p -is [IO.FileInfo]){$p=$p.Directory}else{$p=$p.Parent}
    }
}
function ReleasesForTag {
    $matches=@()
    for($page=1;$page -le 100;$page++){
        $batch=@(GhJson "repos/$repo/releases?per_page=100&page=$page")
        $matches+=@($batch|Where-Object {$_.tag_name -ceq $tag})
        if($batch.Count -lt 100){return $matches}
    }
    throw 'Release listing did not terminate'
}
function VerifyAssets($Release,[bool]$Draft,[hashtable]$Expected){
    if($Release.tag_name -cne $tag -or $Release.target_commitish -cne $source -or
       $Release.draft -ne $Draft -or -not $Release.prerelease){throw 'Release identity/state mismatch'}
    $assets=@($Release.assets)
    if($assets.Count -ne $Expected.Count){throw 'Unexpected release asset count'}
    foreach($name in $Expected.Keys){
        $matches=@($assets|Where-Object {$_.name -ceq $name})
        if($matches.Count -ne 1){throw "Missing/duplicate asset: $name"}
        $asset=$matches[0]
        $file=$Expected[$name]
        if($asset.state -cne 'uploaded' -or $asset.size -ne (Get-Item -LiteralPath $file).Length -or
           $asset.digest -cne ('sha256:'+(Hash $file))){throw "Remote asset mismatch: $name"}
    }
}
# No use of the moving branch or latest artifact.
$r=GhJson "repos/$repo/actions/runs/$run"
if($r.id -ne $run -or $r.head_sha -cne $source -or $r.status -cne 'completed' -or $r.conclusion -cne 'success'){
    throw 'CI run identity or result mismatch'
}
$art=GhJson "repos/$repo/actions/artifacts/$artifactId"
if($art.id -ne $artifactId -or $art.name -cne $artifactName -or $art.expired -or
   $art.digest -cne $artifactDigest -or $art.workflow_run.id -ne $run -or
   $art.workflow_run.head_sha -cne $source){throw 'Artifact identity/digest mismatch'}
foreach($commit in @($source,$merge)){
    $c=GhJson "repos/$repo/git/commits/$commit"
    if($c.sha -cne $commit -or $c.tree.sha -cne $tree){throw 'CI and source tree differ'}
}
$temp=[IO.Path]::GetTempPath()
AssertPlain $temp
$stage=Join-Path $temp ('tec-release-'+[Guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $stage
# Only the publisher downloads from Actions; the installed app downloads from Releases.
GhRun @('run','download',"$run",'-R',"github.com/$repo",'-n',$artifactName,'-D',$stage)
$manifest=Join-Path $stage 'manifest.json'
$zip=Join-Path $stage $zipName
AssertPlain $manifest
AssertPlain $zip
if((Hash $manifest) -cne $manifestHash -or (Hash $zip) -cne $zipHash){throw 'Independently reviewed hashes do not match'}
if((Get-Item -LiteralPath $manifest).Length -gt 65536){throw 'Manifest size mismatch'}
$m=Get-Content -LiteralPath $manifest -Raw -Encoding utf8|ConvertFrom-Json
if($m.schema_version -ne 1 -or $m.app_id -cne 'timeestimatechecker-preview' -or
   $m.channel -cne 'preview' -or $m.architecture -cne 'x64' -or $m.version -cne $version -or
   $m.filename -cne $zipName -or $m.sha256 -cne $zipHash -or
   $m.size -ne 50482562 -or (Get-Item -LiteralPath $zip).Length -ne $m.size){throw 'Manifest identity mismatch'}
Write-Output "Verified CI payload: $stage"
if(-not $PublishApproved){
    Write-Output 'Preparation only. No signing key or release was changed.'
    return
}
# This switch is reserved for the owner after reviewing app-only rights and approving public preview.
# Refuse existing release/tag rather than replacing assets, tags, or an incomplete draft.
if(@(ReleasesForTag).Count -ne 0){throw 'Release already exists; inspect without overwrite'}
$refs=@(GhJson "repos/$repo/git/matching-refs/tags/$tag")
if(@($refs|Where-Object {$_.ref -ceq "refs/tags/$tag"}).Count -ne 0){throw 'Tag already exists; inspect without overwrite'}
# Fetch the exact reviewed signer source and verify its Git blob ID locally.
$s=GhJson "repos/$repo/contents/distribution/Approve-PreviewUpdate.ps1?ref=$source"
if($s.sha -cne $signerBlob -or $s.encoding -cne 'base64'){throw 'Unexpected signer source'}
$bytes=[Convert]::FromBase64String($s.content)
$prefix=[Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)"+[char]0)
$blobBytes=[byte[]]($prefix+$bytes)
if([Convert]::ToHexString([Security.Cryptography.SHA1]::HashData($blobBytes)).ToLowerInvariant() -cne $signerBlob){throw 'Signer blob mismatch'}
$signer=Join-Path $stage 'Approve-PreviewUpdate.ps1'
[IO.File]::WriteAllBytes($signer,$bytes)
$public=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'TimeEstimateChecker\update-trust\preview-approval-public.pem'
if(-not (Test-Path -LiteralPath $public -PathType Leaf)){
    if(-not $InitializeTrust){throw 'One-time local trust initialization not approved'}
    & $signer -Mode Initialize
}
AssertPlain $public
# Confirm the registered public key belongs to this local non-exportable signer.
$key=[Security.Cryptography.CngKey]::Open('TimeEstimateChecker-PreviewApproval-v1',[Security.Cryptography.CngProvider]::MicrosoftSoftwareKeyStorageProvider,[Security.Cryptography.CngKeyOpenOptions]::None)
try{
    $rsa=[Security.Cryptography.RSACng]::new($key)
    try{
        if($rsa.KeySize -ne 3072 -or $key.ExportPolicy -ne [Security.Cryptography.CngExportPolicies]::None -or
            (Get-Content -LiteralPath $public -Raw).Trim() -cne $rsa.ExportSubjectPublicKeyInfoPem().Trim()){
            throw 'Registered public key does not match local signer; never replace automatically'
        }
    }finally{$rsa.Dispose()}
}finally{$key.Dispose()}
$sig=Join-Path $stage 'manifest.approval.sig'
& $signer -Mode Sign -Manifest $manifest -ReviewedManifestSha256 $manifestHash -Output $sig
if((Get-Item -LiteralPath $sig).Length -ne 384){throw 'Unexpected RSA signature size'}
if((Hash $manifest) -cne $manifestHash -or (Hash $zip) -cne $zipHash){throw 'Payload changed after signing'}
$expected=@{'manifest.json'=$manifest;'manifest.approval.sig'=$sig}
$expected[$zipName]=$zip
# Create draft first. Never attach Setup, logs, signer, private keys, or evidence files.
GhRun @('release','create',$tag,$manifest,$sig,$zip,'-R',"github.com/$repo",'--draft','--prerelease','--latest=false','--target',$source,'--title',"Time Estimate Checker $version preview",'--notes','UI update; independently approved owner preview. App-only assets.')
$draft=@(ReleasesForTag)
if($draft.Count -ne 1){throw 'Draft readback ambiguous'}
VerifyAssets $draft[0] $true $expected
GhRun @('release','edit',$tag,'-R',"github.com/$repo",'--draft=false','--prerelease','--latest=false')
$published=GhJson "repos/$repo/releases/tags/$tag"
VerifyAssets $published $false $expected
$ref=GhJson "repos/$repo/git/ref/tags/$tag"
if($ref.object.type -cne 'commit' -or $ref.object.sha -cne $source){throw 'Published tag mismatch; inspect immediately'}
Write-Output "Published and verified exact app-only prerelease: $($published.html_url)"
Write-Output 'Restart the already installed older app to load local trust; use the in-app update page. Physical update still requires verification.'
