# APP-038 online preview updates (v0.6.12 candidate)

The personal Windows Setup remains separate from the public update payload. The online path uses the exact reviewed AF preview feed/worker (commit a3c305f207b3dd64a675352b46f4275344d65b3a), with an independent approval of the manifest digest. This is not an Authenticode signature, not a new signed production channel, and not a change to the AF trust gate.

## One-time local owner approval

On the owner's trusted Windows account only, after reviewing the fixed source of `distribution/Approve-PreviewUpdate.ps1`, run with PowerShell 7:

    pwsh -NoProfile -File distribution/Approve-PreviewUpdate.ps1 -Mode Initialize

It creates an RSA 3072-bit non-exportable current-user CNG signing key and installs only the public key in `%LOCALAPPDATA%\TimeEstimateChecker\update-trust\preview-approval-public.pem`. It refuses to replace an existing trust file. Do not export or send the private key, put a production key in CI, or trust a public key downloaded from the release it verifies. For a second authorized device, independently transfer the same public key; don't initialize a different signer there. Restart the app to read the key. Key recovery/rotation is a separate explicit owner operation.

## Each release

1. Build and verify a real newer version, using the exact final successful CI artifact and source commit. Record the independent CI manifest/ZIP SHA-256 values. The locally installed version must be lower than the target; the previous delivered candidate was 0.6.11 (source 20ecfc8d68b05b134e90c0c933079a38be052fd1); the next candidate is 0.6.12, never a same-version repackage.
2. Only the app-only `timeestimatechecker-preview-update.zip` and `manifest.json` are needed for online update; do not publish the personal Setup or frozen Python worker/feed. Review exact NuGet runtime/WebView2 notices embedded in the app ZIP and the redistribution terms. The wider Setup notices and signing/provider rights remain distinct. Do not publish until the app-only package review passes.
3. Extract the two files from the exact successful artifact into a fresh directory. On the owner signer PC, use the independently reviewed manifest digest (not a hash learned only from the download):

       pwsh -NoProfile -File distribution/Approve-PreviewUpdate.ps1 -Mode Sign -Manifest <path-to-manifest.json> -ReviewedManifestSha256 <reviewed-sha256> -Output <fresh-path-to-manifest.approval.sig>

   The signer checks the manifest and package size/hash, writes only a new signature file, and does not publish. RSA-PSS/SHA256 signs the exact ASCII bytes: domain TEC-PREVIEW-APPROVAL-V1 followed by LF-separated app_id, channel, architecture, version and manifest_sha256, ending with LF. The app verifies with the already installed public key.
4. After release approval, publish a GitHub prerelease in the fixed repository `moyashimisosoup/time-estimate-checker` with tag `vX.Y.Z-preview`, target the reviewed source commit, and attach the exact three files. Verify GitHub's asset digest, sizes and names after publication. Do not use a GitHub Actions artifact URL as an unauthenticated feed or overwrite an existing tag. Owner-authorized local `gh release create` is a suitable publishing route if the connector cannot create releases.
5. On the installed lower version with the local trust key, open Analysis > Update > Check and download. AF check validates the candidate; app verifies the approval signature, then AF download verifies manifest/archive, and the existing local worker applies only after explicit restart and saved backup. Invalid/missing approval, mismatched bytes, network failure or cancellation must not apply. Verify actual relaunch and retained synthetic records. No silent startup download.

## Remaining gates

Owner CNG key initialization and signer tool physical execution have not been performed. Real public prerelease and actual installed online update have not been exercised. Formal Authenticode/CMS channel and public Setup distribution remain separate. Existing manual independent-digest local bundle remains available.
