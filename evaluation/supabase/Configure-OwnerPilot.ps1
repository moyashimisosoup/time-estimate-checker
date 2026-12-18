# Owner-only synthetic evaluation. Run only after separate activation approval.
# No network access; no secrets, OTPs or real records accepted.
param([switch]$Disable,[string]$ProjectUrl,[string]$PublishableKey)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
if(Get-Process -Name TimeEstimateCheckerOwnerPilot -ErrorAction SilentlyContinue){throw 'Close the owner pilot before changing its config.'}
$assets=Join-Path $root 'assets'
$exe=Join-Path $root 'TimeEstimateCheckerOwnerPilot.exe'
$manifestPath=Join-Path $assets 'MANIFEST.json'
$markerPath=Join-Path $assets 'owner-pilot-marker.json'
foreach($p in @($root,$assets,$exe,$manifestPath,$markerPath)){
 if(!(Test-Path -LiteralPath $p) -or ((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Not a plain isolated owner-pilot bundle.'}
}
$marker=Get-Content -LiteralPath $markerPath -Raw | ConvertFrom-Json
$manifest=Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if($marker.kind -ne 'tec-owner-two-device-v1' -or !$marker.syntheticOnly -or $manifest.kind -ne 'tec-owner-two-device-v1'){throw 'Wrong pilot kind.'}
foreach($field in $manifest.files.PSObject.Properties){
 if($field.Name -notmatch '^(index\.html|pilot-entry\.mjs|pilot-config\.mjs|pilot-runtime\.json|vendor/supabase\.js|THIRD_PARTY_NOTICES\.txt|owner-pilot-marker\.json|owner-fixture-[AB]\.json|sync/[a-z-]+\.mjs)$'){throw 'Unexpected manifest path.'}
 $p=Join-Path $assets $field.Name
 if(!(Test-Path -LiteralPath $p -PathType Leaf) -or ((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Missing or linked asset.'}
 if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne $field.Value){throw 'Asset hash mismatch. Use a fresh verified bundle.'}
}
if($Disable){
 if($ProjectUrl -or $PublishableKey){throw 'Disable does not accept a provider config.'}
 $json='null'
}else{
 if(!$ProjectUrl){$ProjectUrl=Read-Host 'Approved staging Project URL'}
 if(!$PublishableKey){$PublishableKey=Read-Host 'Staging publishable key (sb_publishable_ prefix only)'}
 if($ProjectUrl -cnotmatch '^https://[a-z0-9-]{1,63}\.supabase\.co$' -or $PublishableKey -cnotmatch '^sb_publishable_[A-Za-z0-9_-]{10,200}$'){throw 'Exact staging URL and publishable key required; do not supply admin keys.'}
 $json=([ordered]@{frontendOrigin='https://time-estimate-checker-owner-pilot.local';projectUrl=$ProjectUrl;publishableKey=$PublishableKey;baseUrl=($ProjectUrl+'/functions/v1/tec-staging-sync/')} | ConvertTo-Json -Compress)
}
$paths=@((Join-Path $assets 'pilot-config.mjs'),(Join-Path $assets 'pilot-runtime.json'),$manifestPath)
$old=@{}; foreach($p in $paths){$old[$p]=[IO.File]::ReadAllBytes($p)}
$utf8=[Text.UTF8Encoding]::new($false)
function WritePlain($path,$content){
 $tmp=$path+'.tmp-'+[Guid]::NewGuid().ToString('N')
 $backup=$tmp+'.previous'
 try{[IO.File]::WriteAllText($tmp,$content,$utf8);[IO.File]::Replace($tmp,$path,$backup)}
 finally{foreach($transient in @($tmp,$backup)){if(Test-Path -LiteralPath $transient){Remove-Item -LiteralPath $transient -Force}}}
}
$stage='config-module'
try{
 WritePlain $paths[0] ('export default '+$json+";"+[Environment]::NewLine)
 $stage='runtime-json'
 WritePlain $paths[1] ($json+[Environment]::NewLine)
 $stage='manifest-digests'
 foreach($name in @('pilot-config.mjs','pilot-runtime.json')){
  $manifest.files.PSObject.Properties[$name].Value=(Get-FileHash -LiteralPath (Join-Path $assets $name) -Algorithm SHA256).Hash.ToLowerInvariant()
 }
 $stage='manifest-write'
 WritePlain $manifestPath (($manifest | ConvertTo-Json -Depth 10)+[Environment]::NewLine)
}catch{
 $kind=$_.Exception.GetType().Name
 foreach($p in $paths){[IO.File]::WriteAllBytes($p,$old[$p])}
 throw "Configuration failed at ${stage} (${kind}). Original bytes restored; verify before running."
}
if($Disable){Write-Host 'Owner pilot disabled locally. Server unchanged.'}else{Write-Host 'Owner pilot configured locally. Server unchanged. Do not distribute this copy.'}
