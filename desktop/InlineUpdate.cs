using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TimeEstimateChecker;

// The ordinary application owns the update UI. AF still owns the package
// verification, transactional apply, health check and rollback.
internal sealed class InlineUpdate
{
    private const string Id="timeestimatechecker-preview";
    private readonly string session, profile, feed, tool;
    internal string CurrentVersion {get;}
    internal bool Prepared {get;private set;}
    private string? trusted, approvedVersion, approvedDigest;
    private readonly string? approvalKey;
    internal bool HasApprovalKey=>approvalKey!=null;
    internal bool IsApproved(string version)=>approvedVersion==version&&approvedDigest!=null;
    private readonly static Regex Hex=new(@"\A[0-9a-f]{64}\z",RegexOptions.CultureInvariant);
    private readonly static Regex VersionText=new(@"\A(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z",RegexOptions.CultureInvariant);

    private InlineUpdate(string session,string install)
    {
        approvalKey=PreviewApproval.LocalKey();
        this.session=session;profile=Path.Combine(session,"profile.json");feed=Path.Combine(session,"feed.json");
        tool=Path.Combine(install,"af-preview-feed.exe");
        CurrentVersion=typeof(InlineUpdate).Assembly.GetName().Version!.ToString(3);
        using var doc=JsonDocument.Parse(File.ReadAllText(Path.Combine(install,"app-dist.json")));
        var p=doc.RootElement;
        if(p.GetProperty("app_id").GetString()!=Id||
           p.GetProperty("installer_guid").GetString()!="dd14f6d9-3499-44ca-aa25-3b4169d7d12d"||
           p.GetProperty("signing_policy").GetString()!="unsigned-preview"||
           p.GetProperty("channel").GetString()!="preview"||p.GetProperty("architecture").GetString()!="x64"||
           p.GetProperty("exe").GetString()!="TimeEstimateChecker.exe")throw new IOException("更新設定を確認できません。");
        var fields=JsonSerializer.Deserialize<Dictionary<string,JsonElement>>(p.GetRawText())!;
        fields["version"]=JsonSerializer.SerializeToElement(CurrentVersion);
        File.WriteAllText(profile,JsonSerializer.Serialize(fields));
        File.WriteAllText(feed,JsonSerializer.Serialize(new {schema_version=1,owner="moyashimisosoup",repo="time-estimate-checker",channel="preview"}));
    }
    internal static InlineUpdate? TryCreate()
    {
        try
        {
            if(Environment.GetEnvironmentVariable("TEC_OWNER_PREVIEW_LAUNCH")!="1")return null;
            var value=Environment.GetEnvironmentVariable("TEC_INLINE_UPDATE_SESSION");
            if(string.IsNullOrEmpty(value))return null;
            string session=Path.GetFullPath(value);
            if(!string.Equals(Path.GetDirectoryName(session),Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase)||
                !Regex.IsMatch(Path.GetFileName(session),@"\Atec-inline-[0-9a-f]{32}\z")||!Directory.Exists(session))return null;
            DesktopArchive.SafeDirectory(session);
            string install=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs",Id);
            // Preserve custom install locations using the exact launcher-provided
            // directory, validated against the installed profile.
            var launcherDir=Environment.GetEnvironmentVariable("TEC_INLINE_UPDATE_INSTALL");
            if(!string.IsNullOrEmpty(launcherDir))install=Path.GetFullPath(launcherDir);
            if(!File.Exists(Path.Combine(install,"af-preview-feed.exe")))return null;
            return new InlineUpdate(session,install);
        }
        catch{return null;}
    }

    private async Task<JsonDocument> RunAsync(string[] args,CancellationToken cancellation)
    {
        using var process=new Process{StartInfo=new ProcessStartInfo(tool){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true}};
        foreach(var arg in new[]{"--profile",profile,"--feed",feed}.Concat(args))process.StartInfo.ArgumentList.Add(arg);
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        timeout.CancelAfter(TimeSpan.FromMinutes(5));
        if(!process.Start())throw new IOException("更新の確認を開始できません。");
        var output=process.StandardOutput.ReadToEndAsync();
        var errors=process.StandardError.ReadToEndAsync();
        try{await process.WaitForExitAsync(timeout.Token);}
        catch(OperationCanceledException){try{if(!process.HasExited)process.Kill(true);}catch{}await process.WaitForExitAsync();throw;}
        await errors;
        string result=await output;
        if(process.ExitCode!=0||result.Length>1048576)throw new IOException("更新情報を確認できませんでした。");
        return JsonDocument.Parse(result);
    }
    internal async Task<string?> CheckAsync(CancellationToken ct)
    {
        ClearPackage();approvedVersion=null;approvedDigest=null;
        using var result=await RunAsync(["check","--current-version",CurrentVersion,"--confirm-network"],ct);
        var p=result.RootElement;
        if(p.GetProperty("status").GetString()=="no-newer-in-checked-window")return null;
        if(p.GetProperty("status").GetString()!="candidate")throw new IOException("更新情報を確認できません。");
        string v=p.GetProperty("version").GetString()!;
        CheckVersion(v);
        string hash=p.GetProperty("manifest").GetProperty("sha256").GetString()!;
        // No-key preview follows KOMU DESK: the explicitly requested check
        // accepts the fixed GitHub repository's asset digest, not an independent signature.
        // A registered owner key remains mandatory; never fall back on signature failure.
        byte[]? signature=approvalKey==null?null:await PreviewApproval.FetchAsync(v,ct);
        approvedDigest=GitHubPreviewDigest(v,hash,approvalKey,signature);
        approvedVersion=v;
        return v;
    }
    internal static string GitHubPreviewDigest(string version,string hash,string? key,byte[]? signature)
    {
        if(!VersionText.IsMatch(version)||!Hex.IsMatch(hash))throw new IOException("GitHubの更新情報が不正です。");
        if(key!=null&&(signature==null||!PreviewApproval.Verify(key,version,hash,signature)))
            throw new IOException("独立した更新承認の署名を確認できません。");
        return hash;
    }
    internal static void PreviewPolicySelfTest()
    {
        string v="0.6.14",hash=new string('a',64);
        if(GitHubPreviewDigest(v,hash,null,null)!=hash)throw new InvalidOperationException("GitHub preview digest");
        using var rsa=RSA.Create(3072);
        string key=rsa.ExportSubjectPublicKeyInfoPem();
        byte[] sig=rsa.SignData(PreviewApproval.Message(v,hash),HashAlgorithmName.SHA256,RSASignaturePadding.Pss);
        if(GitHubPreviewDigest(v,hash,key,sig)!=hash)throw new InvalidOperationException("signed preview digest");
        void Reject(string version,string digest,string? pem,byte[]? signature)
        {
            try{GitHubPreviewDigest(version,digest,pem,signature);}
            catch(IOException){return;}
            throw new InvalidOperationException("invalid preview accepted");
        }
        Reject("0.6.14",hash,key,null);
        Reject(v,new string('b',64),key,sig);
        Reject("0.6.15",hash,key,sig);
        Reject(v,hash,"invalid key",sig);
        Reject(v,"invalid",null,null);
        Reject("v0.6.14",hash,null,null);
    }
    private void CheckVersion(string v)
    {
        if(!VersionText.IsMatch(v)||new Version(v)<=new Version(CurrentVersion))throw new IOException("新しい版を指定してください。");
    }
    private string Package=>Path.Combine(session,"package");
    private void ClearPackage()
    {
        Prepared=false;trusted=null;
        if(Directory.Exists(Package)){DesktopArchive.SafeDirectory(Package);Directory.Delete(Package,true);}
    }
    internal async Task PrepareOnlineAsync(string version,CancellationToken ct)
    {
        CheckVersion(version);
        if(!IsApproved(version))throw new IOException("最新版を確認してから取得してください。");
        string digest=approvedDigest!;
        ClearPackage();
        var p=JsonSerializer.Deserialize<Dictionary<string,JsonElement>>(File.ReadAllText(profile))!;
        p["version"]=JsonSerializer.SerializeToElement(version);
        File.WriteAllText(profile,JsonSerializer.Serialize(p));
        try
        {
            using var result=await RunAsync(["download","--version",version,"--trusted-manifest-sha256",digest,"--output",Package,"--confirm-network"],ct);
            if(result.RootElement.GetProperty("status").GetString()!="downloaded-and-checked"||
                result.RootElement.GetProperty("version").GetString()!=version)throw new IOException("取得に失敗しました。");
            await Task.Run(()=>VerifyPrepared(digest),ct);
            ct.ThrowIfCancellationRequested();
        }
        catch{ClearPackage();throw;}
    }
    // Offline option uses the very same AF apply gate at restart. Never
    // trust a digest supplied by the ZIP or the same download metadata.
    internal async Task PrepareLocalAsync(string manifest,string digest,CancellationToken ct)
    {
        if(!Hex.IsMatch(digest))throw new IOException("開発者から取得した照合値を確認してください。");
        ClearPackage();
        try
        {
            Directory.CreateDirectory(Package);
            await Task.Run(()=>{
                string archive=Path.Combine(Path.GetDirectoryName(manifest)!,Id+"-update.zip");
                CopyBounded(manifest,Path.Combine(Package,"manifest.json"),65536,ct);
                CopyBounded(archive,Path.Combine(Package,Id+"-update.zip"),512L*1024*1024,ct);
                VerifyPrepared(digest);
            },ct);
            ct.ThrowIfCancellationRequested();
        }
        catch{ClearPackage();throw;}
    }
    private static void CopyBounded(string from,string to,long limit,CancellationToken ct)
    {
        using var source=new FileStream(from,FileMode.Open,FileAccess.Read,FileShare.Read);
        if(source.Length<=0||source.Length>limit)throw new IOException("更新ファイルのサイズが不正です。");
        using var target=new FileStream(to,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        var buffer=new byte[65536];long total=0;int read;
        while((read=source.Read(buffer))>0){ct.ThrowIfCancellationRequested();total+=read;if(total>limit)throw new IOException("更新ファイルが大きすぎます。");target.Write(buffer,0,read);}
        target.Flush(true);
    }
    private void VerifyPrepared(string digest)
    {
        var bytes=File.ReadAllBytes(Path.Combine(Package,"manifest.json"));
        if(bytes.Length>65536||Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()!=digest)throw new IOException("照合値が一致しません。");
        using var d=JsonDocument.Parse(bytes);var m=d.RootElement;
        if(m.GetProperty("app_id").GetString()!=Id||m.GetProperty("channel").GetString()!="preview"||
           m.GetProperty("architecture").GetString()!="x64"||m.GetProperty("filename").GetString()!=Id+"-update.zip")throw new IOException("別のアプリの更新です。");
        CheckVersion(m.GetProperty("version").GetString()!);
        using var zip=File.OpenRead(Path.Combine(Package,Id+"-update.zip"));
        if(zip.Length!=m.GetProperty("size").GetInt64()||Convert.ToHexString(SHA256.HashData(zip)).ToLowerInvariant()!=m.GetProperty("sha256").GetString())throw new IOException("更新ファイルの整合性を確認できません。");
        trusted=digest;Prepared=true;
    }
    internal void RequestApply()
    {
        if(!Prepared||trusted==null)throw new IOException("更新の準備ができていません。");
        // Atomic new file, session owned by launcher, consumed only on 0xAF51.
        string target=Path.Combine(session,"apply.json"),tmp=target+".tmp";
        using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
        {JsonSerializer.Serialize(stream,new {intent="apply-and-restart",sha256=trusted});stream.Flush(true);}
        File.Move(tmp,target);
    }
    internal void ClearRequest(){var path=Path.Combine(session,"apply.json");if(File.Exists(path))File.Delete(path);}
}
