using System.Text.Json;
using System.Text.RegularExpressions;
namespace TimeEstimateChecker;

// The public build includes no pilot config. Nothing broadens the ordinary
// offline WebView network boundary. A private, reviewed pilot asset bundle
// can enable only the exact Supabase authentication and archive endpoints.
internal sealed class CloudPilotPolicy
{
    internal const string LocalOrigin = "https://time-estimate-checker.local";
    private readonly string? project;
    private readonly bool assets;
    private CloudPilotPolicy(bool assets, string? project) { this.assets=assets; this.project=project; }
    private static readonly HashSet<string> LocalFiles=new(StringComparer.Ordinal){
        "vendor/supabase.js","pilot-entry.mjs","pilot-config.mjs",
        "sync/account.mjs","sync/archive.mjs","sync/auth-panel.mjs","sync/client.mjs",
        "sync/conflict-review.mjs","sync/migration.mjs","sync/outbox.mjs","sync/owner-pilot-fixture.mjs","sync/protocol.mjs",
        "sync/reflection.mjs","sync/review-panel.mjs","sync/revision-review.mjs",
        "sync/session-fence.mjs","sync/supabase-auth.mjs","sync/web-identity.mjs"
    };
    // A build carrying any private pilot configuration, even an invalid one, never opens
    // the ordinary profile: its records, WebView data and single-instance lock are separate.
    internal const string OrdinaryProfile="TimeEstimateChecker", PilotProfile="TimeEstimateChecker-SyncPilot";
    internal static readonly bool SyncPilot=IsSyncPilot(Path.Combine(AppContext.BaseDirectory,"assets"));
    internal static string Profile=>SyncPilot?PilotProfile:OrdinaryProfile;
    internal static bool IsSyncPilot(string root)
    {
        string path=Path.Combine(root,"pilot-runtime.json");
        if(!File.Exists(path))return false;
        try{return new FileInfo(path).Length>8192||File.ReadAllText(path).Trim()!="null";}
        catch{return true;}
    }
    internal static CloudPilotPolicy Read(string root)
    {
        try{
            string path=Path.Combine(root,"pilot-runtime.json");
            var f=new FileInfo(path);
            if(!f.Exists||f.Length>8192||(f.Attributes&FileAttributes.ReparsePoint)!=0)return new(false,null);
            return Parse(File.ReadAllText(path));
        }catch{return new(false,null);}
    }
    internal static CloudPilotPolicy Parse(string json)
    {
        try{
            if(json.Length>8192)return new(false,null);
            using var doc=JsonDocument.Parse(json);
            var root=doc.RootElement;
            if(root.ValueKind==JsonValueKind.Null)return new(true,null);
            if(root.ValueKind!=JsonValueKind.Object)return new(false,null);
            var fields=root.EnumerateObject().ToArray();
            if(fields.Length!=4||!fields.Select(x=>x.Name).ToHashSet(StringComparer.Ordinal).SetEquals(new[]{"frontendOrigin","projectUrl","publishableKey","baseUrl"}))return new(false,null);
            string? front=root.GetProperty("frontendOrigin").GetString(),p=root.GetProperty("projectUrl").GetString(),key=root.GetProperty("publishableKey").GetString(),api=root.GetProperty("baseUrl").GetString();
            if(front!=LocalOrigin||p==null||!Regex.IsMatch(p,@"\Ahttps://[a-z0-9-]{1,63}\.supabase\.co\z")||key==null||!Regex.IsMatch(key,@"\Asb_publishable_[A-Za-z0-9_-]{10,200}\z")||api!=p+"/functions/v1/tec-staging-sync/")return new(false,null);
            return new(true,p);
        }catch{return new(false,null);}
    }
    internal bool AllowsLocal(string uri,string method)
    {
        if(!assets||method!="GET"||!uri.StartsWith(LocalOrigin+"/",StringComparison.Ordinal))return false;
        return LocalFiles.Contains(uri[(LocalOrigin.Length+1)..]);
    }
    internal bool AllowsApi(string uri,string method,string role,bool fetchContext)
    {
        if(project==null||role!="analysis"||!fetchContext||!uri.StartsWith(project+"/",StringComparison.Ordinal))return false;
        string path=uri[project.Length..];
        bool get=path is "/auth/v1/user" or "/auth/v1/.well-known/jwks.json";
        bool post=path is "/auth/v1/otp" or "/auth/v1/verify" or "/auth/v1/token?grant_type=refresh_token" or "/auth/v1/logout?scope=local" or "/functions/v1/tec-staging-sync/v3/push" or "/functions/v1/tec-staging-sync/v3/pull";
        return method=="GET"&&get||method=="POST"&&post||method=="OPTIONS"&&(get||post);
    }
    internal static void VerifyFixtures()
    {
        const string p="https://synthetic.supabase.co";
        string json=JsonSerializer.Serialize(new{frontendOrigin=LocalOrigin,projectUrl=p,publishableKey="sb_publishable_synthetic_only",baseUrl=p+"/functions/v1/tec-staging-sync/"});
        var enabled=Parse(json);var disabled=Parse("null");var broken=Parse(json.Replace("sb_publishable_","sb_secret_"));
        void Need(bool x){if(!x)throw new InvalidOperationException("cloud pilot request policy fixture");}
        Need(enabled.AllowsLocal(LocalOrigin+"/vendor/supabase.js","GET"));
        Need(disabled.AllowsLocal(LocalOrigin+"/sync/account.mjs","GET"));
        Need(!enabled.AllowsLocal(LocalOrigin+"/vendor/supabase.js?x=1","GET")&&!enabled.AllowsLocal(LocalOrigin+"/pilot-runtime.json","GET"));
        Need(!disabled.AllowsApi(p+"/auth/v1/otp","POST","analysis",true)&&!broken.AllowsApi(p+"/auth/v1/otp","POST","analysis",true));
        Need(enabled.AllowsApi(p+"/auth/v1/otp","POST","analysis",true)&&enabled.AllowsApi(p+"/auth/v1/token?grant_type=refresh_token","POST","analysis",true)&&enabled.AllowsApi(p+"/auth/v1/.well-known/jwks.json","GET","analysis",true));
        Need(enabled.AllowsApi(p+"/functions/v1/tec-staging-sync/v3/pull","POST","analysis",true)&&enabled.AllowsApi(p+"/functions/v1/tec-staging-sync/v3/push","OPTIONS","analysis",true));
        Need(!enabled.AllowsApi(p+"/auth/v1/otp","POST","timer",true)&&!enabled.AllowsApi(p+"/auth/v1/otp","POST","analysis",false));
        foreach(var t in new[]{p+"/rest/v1/records",p+"/auth/v1/admin/users",p+"/auth/v1/otp?extra=1",p+".evil.invalid/auth/v1/otp",p+"/functions/v1/another/v3/push","http://synthetic.supabase.co/auth/v1/otp",p+"/auth/v1/../auth/v1/otp"})Need(!enabled.AllowsApi(t,"POST","analysis",true));
    }
}
