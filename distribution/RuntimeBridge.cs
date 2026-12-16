// Source-only bridge for the reviewed AF Python CLI. No PyInstaller or runtime binary is bundled.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Collections.Generic;
internal static class RuntimeBridge {
    const string Runtime="af-runtime-31411";
    const string Pin="52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964";
    static string Quote(string s) {
        var b=new StringBuilder("\"");int slashes=0;
        foreach(char ch in s){
            if(ch=='\\'){slashes++;continue;}
            if(ch=='"'){b.Append('\\',2*slashes+1);b.Append('"');}
            else{b.Append('\\',slashes);b.Append(ch);}
            slashes=0;
        }
        b.Append('\\',slashes*2);b.Append('"');return b.ToString();
    }
    static string Hash(Stream s){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","").ToLowerInvariant();}
    static int Python(string exe,string[] args,string cwd) {
        var p=new ProcessStartInfo(exe,string.Join(" ",args.Select(Quote))){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=cwd,RedirectStandardOutput=true,RedirectStandardError=true};
        // Python's isolated path file and -I ignore global Python/registry/environment.
        p.EnvironmentVariables.Remove("PYTHONHOME");p.EnvironmentVariables.Remove("PYTHONPATH");
        using(var child=Process.Start(p)){
            if(child==null)return 2;
            var stdout=child.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            var stderr=child.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            child.WaitForExit();Task.WaitAll(stdout,stderr);return child.ExitCode;
        }
    }
    static void Plain(string path){
        if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("Reparse path");
    }
    static int Prepare(string zip,string output){
        if(Directory.Exists(output)||File.Exists(output))return 2;
        Plain(Path.GetDirectoryName(Path.GetFullPath(output)));
        using(var file=new FileStream(zip,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(file.Length<=0||file.Length>20*1024*1024||Hash(file)!=Pin)return 2;
            file.Position=0;
            using(var archive=new ZipArchive(file,ZipArchiveMode.Read)){
                if(archive.Entries.Count<5||archive.Entries.Count>200)return 2;
                var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);long size=0;
                foreach(var e in archive.Entries){
                    if(!Regex.IsMatch(e.FullName,@"\A[A-Za-z0-9_][A-Za-z0-9_.-]{0,100}\z")||e.FullName.EndsWith(".")||!seen.Add(e.FullName)||
                        (e.ExternalAttributes&unchecked((int)0xf0000000))==unchecked((int)0xa0000000)||e.Length<0||e.Length>60*1024*1024)return 2;
                    size+=e.Length;if(size>100*1024*1024)return 2;
                }
                if(!seen.Contains("python.exe")||!seen.Contains("python314.dll")||!seen.Contains("python314.zip")||!seen.Contains("python314._pth")||!seen.Contains("LICENSE.txt"))return 2;
                Directory.CreateDirectory(output);
                foreach(var e in archive.Entries)using(var input=e.Open())using(var dest=new FileStream(Path.Combine(output,e.FullName),FileMode.CreateNew,FileAccess.Write,FileShare.None))input.CopyTo(dest);
            }
        }
        // Only this private runtime's search-path configuration is customized.
        // No global Python, pip, PATH, registry registration, or admin privileges.
        File.WriteAllText(Path.Combine(output,"python314._pth"),"python314.zip\r\n.\r\n..\\af-tools\r\n",new UTF8Encoding(false));
        return Python(Path.Combine(output,"python.exe"),new[]{"-I","-B","-X","utf8","-c","import sys, ssl, hashlib, ctypes, zipfile, subprocess; assert sys.version_info[:3] == (3,14,11); print('TEC official runtime ready')"},output);
    }
    static int Main(string[] args){
        try{
            string name=Path.GetFileNameWithoutExtension(System.Reflection.Assembly.GetExecutingAssembly().Location).ToLowerInvariant();
            if(name=="af-runtime-prepare")return args.Length==2?Prepare(args[0],args[1]):2;
            string script=name=="af-update-worker"?"windows_update_worker.py":name=="af-preview-feed"?"windows_public_feed.py":null;
            if(script==null)return 2;
            string root=AppDomain.CurrentDomain.BaseDirectory, runtime=Path.Combine(root,Runtime), tools=Path.Combine(root,"af-tools");
            string exe=Path.Combine(runtime,"python.exe"), target=Path.Combine(tools,script);
            foreach(string path in new[]{root,runtime,tools,exe,target,Path.Combine(runtime,"python314._pth"),Path.Combine(runtime,"python314.zip")})Plain(path);
            return Python(exe,new[]{"-I","-B","-X","utf8",target}.Concat(args).ToArray(),root);
        }catch(Exception){Console.Error.WriteLine("TEC runtime unavailable; use the reviewed Setup. No update applied.");return 2;}
    }
}
