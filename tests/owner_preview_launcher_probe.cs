// Hosted CI probe, never shipped. Call the actual compiled launcher's private
// offline apply boundary, without automating a human file picker or backup prompt.
using System;
using System.IO;
using System.Reflection;

class Probe
{
    static int Main(string[] args)
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted" ||
            Environment.GetEnvironmentVariable("TEC_DISTRIBUTION_CI")!="1" ||
            args.Length!=2) return 3;
        try
        {
            var assembly=Assembly.LoadFrom(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"AFLauncher.exe"));
            var type=assembly.GetType("OwnerPreviewLauncher",true);
            var method=type.GetMethod("Apply",BindingFlags.NonPublic|BindingFlags.Static);
            return (int)method.Invoke(null,new object[]{args[0],args[1]});
        }
        catch(TargetInvocationException e)
        {
            if(e.InnerException is IOException) return 2;
            throw;
        }
    }
}
