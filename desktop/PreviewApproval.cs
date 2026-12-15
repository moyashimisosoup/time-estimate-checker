using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace TimeEstimateChecker;

// Preview-only digest authorization, independent of the GitHub release account.
// This is NOT Authenticode or the AF formal signed channel. The AF worker
// still requires the independently authorized manifest hash and validates all
// package bytes, version, installed identity, health and rollback.
internal static class PreviewApproval
{
    private const string Repo="https://github.com/moyashimisosoup/time-estimate-checker/releases/download/";
    private static readonly Regex VersionText=new(@"\A(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z");
    private static readonly Regex DigestText=new(@"\A[0-9a-f]{64}\z");
    internal static byte[] Message(string version,string digest)
    {
        if(!VersionText.IsMatch(version)||!DigestText.IsMatch(digest))throw new IOException("更新情報が不正です。");
        return Encoding.ASCII.GetBytes("TEC-PREVIEW-APPROVAL-V1\napp_id=timeestimatechecker-preview\nchannel=preview\narchitecture=x64\nversion="+version+"\nmanifest_sha256="+digest+"\n");
    }
    internal static bool Verify(string pem,string version,string digest,byte[] signature)
    {
        try
        {
            if(pem.Length>8192||!pem.TrimStart().StartsWith("-----BEGIN PUBLIC KEY-----",StringComparison.Ordinal)||
                pem.Contains("PRIVATE KEY",StringComparison.Ordinal))return false;
            using var rsa=RSA.Create();
            rsa.ImportFromPem(pem);
            return rsa.KeySize>=3072&&rsa.KeySize<=4096&&signature.Length==rsa.KeySize/8&&
                rsa.VerifyData(Message(version,digest),signature,HashAlgorithmName.SHA256,RSASignaturePadding.Pss);
        }
        catch(CryptographicException){return false;}
        catch(ArgumentException){return false;}
    }
    internal static string? LocalKey()
    {
        string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TimeEstimateChecker","update-trust");
        string key=Path.Combine(root,"preview-approval-public.pem");
        if(!File.Exists(key))return null;
        DesktopArchive.SafeDirectory(root);
        var info=new FileInfo(key);
        if((info.Attributes&FileAttributes.ReparsePoint)!=0||info.Length<=0||info.Length>8192)
            throw new IOException("更新用公開鍵を確認できません。");
        return File.ReadAllText(key);
    }
    internal static async Task<byte[]> FetchAsync(string version,CancellationToken ct)
    {
        // The version and URL are fixed by the already validated AF candidate.
        if(!VersionText.IsMatch(version))throw new IOException("更新版が不正です。");
        using var deadline=CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));ct=deadline.Token;
        using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){Timeout=TimeSpan.FromSeconds(30)};
        http.DefaultRequestHeaders.UserAgent.ParseAdd("TimeEstimateChecker-Preview/1.0");
        var uri=new Uri(Repo+"v"+version+"-preview/manifest.approval.sig");
        for(int i=0;i<5;i++)
        {
            if(uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||uri.Fragment!=""||
                !new[]{"github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"}.Contains(uri.Host))
                throw new IOException("許可されていない更新先です。");
            using var response=await http.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,ct);
            if((int)response.StatusCode is 301 or 302 or 303 or 307 or 308)
            {
                uri=new Uri(uri,response.Headers.Location??throw new IOException("更新先がありません。"));
                continue;
            }
            response.EnsureSuccessStatusCode();
            if(response.Content.Headers.ContentLength>512)throw new IOException("署名サイズが不正です。");
            await using var stream=await response.Content.ReadAsStreamAsync(ct);
            using var output=new MemoryStream();
            byte[] buffer=new byte[512];int n;
            while((n=await stream.ReadAsync(buffer,ct))!=0)
            {
                if(output.Length+n>512)throw new IOException("署名サイズが不正です。");
                output.Write(buffer,0,n);
            }
            return output.ToArray();
        }
        throw new IOException("更新先の転送回数が多すぎます。");
    }
    // In-process ephemeral key only, never shipped or recorded as a trust root.
    internal static void SelfTest()
    {
        using var rsa=RSA.Create(3072);
        string version="0.6.12",hash=new string('a',64),pem=rsa.ExportSubjectPublicKeyInfoPem();
        byte[] sig=rsa.SignData(Message(version,hash),HashAlgorithmName.SHA256,RSASignaturePadding.Pss);
        if(!Verify(pem,version,hash,sig)||Verify(pem,"0.6.13",hash,sig)||
            Verify(pem,version,new string('b',64),sig)||Verify(rsa.ExportPkcs8PrivateKeyPem(),version,hash,sig))
            throw new InvalidOperationException("preview approval binding");
        using var wrong=RSA.Create(3072);
        if(Verify(wrong.ExportSubjectPublicKeyInfoPem(),version,hash,sig))throw new InvalidOperationException("wrong approval key");
        sig[0]^=1;
        if(Verify(pem,version,hash,sig))throw new InvalidOperationException("tampered approval");
    }
}
