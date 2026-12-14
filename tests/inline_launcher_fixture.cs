// Test-only substitute for the worker process. No install operations or
// production data access. Exercise the exact launcher lifetime and exit loop.
using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
class Fixture
{
    static string Hash(string p)
    {
        using(var f=File.OpenRead(p))using(var h=SHA256.Create())
            return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();
    }
    static int Main(string[] args)
    {
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"||
           Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||
           Environment.GetEnvironmentVariable("TEC_DISTRIBUTION_CI")!="1"||
           args.Length<5)return 3;
        string root=AppDomain.CurrentDomain.BaseDirectory;
        string log=Path.Combine(root,"fixture.log");
        string kind=File.ReadAllText(Path.Combine(root,"fixture-mode.txt"));
        string command=args[4];
        if(command=="apply")
        {
            File.AppendAllText(log,"apply\n");
            return kind=="failure"?2:0;
        }
        if(command!="launch")return 3;
        string notice=Environment.GetEnvironmentVariable("TEC_INLINE_UPDATE_RESULT");
        File.AppendAllText(log,"launch:"+notice+"\n");
        if(!String.IsNullOrEmpty(notice))return 0;
        if(kind=="normal")return 0;
        if(kind=="missing")return 44881;
        string session=Environment.GetEnvironmentVariable("TEC_INLINE_UPDATE_SESSION");
        if(String.IsNullOrEmpty(session)||!Directory.Exists(session))return 3;
        string package=Path.Combine(session,"package");
        Directory.CreateDirectory(package);
        string manifest=Path.Combine(package,"manifest.json");
        File.WriteAllText(manifest,"{\"app_id\":\"timeestimatechecker-preview\",\"architecture\":\"x64\",\"channel\":\"preview\",\"filename\":\"timeestimatechecker-preview-update.zip\",\"version\":\"0.6.8\"}",new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(session,"apply.json"),new JavaScriptSerializer().Serialize(new {intent="apply-and-restart",sha256=kind=="wrong-digest"?new string('0',64):Hash(manifest)}));
        return 44881;
    }
}
