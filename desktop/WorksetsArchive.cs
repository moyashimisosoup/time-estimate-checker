using System.Text;
using System.Text.Json;
namespace TimeEstimateChecker;

// Separate, versioned local recovery bundle. Never used by ordinary export/sync.
internal sealed class WorksetsArchive(string root)
{
    internal string CurrentPath=>Path.Combine(root,"worksets.local.json");
    private string? lastText;
    internal bool HasExisting=>File.Exists(CurrentPath);
    internal static void Validate(string text)
    {
        if(Encoding.UTF8.GetByteCount(text)>12*1024*1024)throw new IOException("作業セットバックアップが大きすぎます。");
        using var doc=JsonDocument.Parse(text);var o=doc.RootElement;
        if(o.GetProperty("kind").GetString()!="tec.worksets.local-backup"||o.GetProperty("schema_version").GetInt32()!=1||
           o.GetProperty("timer").GetProperty("records").ValueKind!=JsonValueKind.Array||
           o.GetProperty("worksets").GetProperty("schema_version").GetInt32()!=1||
           o.GetProperty("worksets").GetProperty("sets").ValueKind!=JsonValueKind.Array||
           o.GetProperty("worksets").GetProperty("links").ValueKind!=JsonValueKind.Array)
            throw new IOException("作業セットバックアップの形式が不正です。");
    }
    private static void Plain(string path)
    {
        if(Directory.Exists(path)||(File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0))
            throw new IOException("作業セットバックアップの保存先が不正です。");
    }
    internal void Save(string text)
    {
        Validate(text);DesktopArchive.SafeDirectory(root);
        string current=CurrentPath,previous=Path.Combine(root,"worksets.local.previous.json");
        Plain(current);Plain(previous);
        if(File.Exists(current)){
            if(new FileInfo(current).Length>12*1024*1024)throw new IOException("既存のバックアップが大きすぎます。");
            string old=File.ReadAllText(current);Validate(old);
            if(lastText!=null&&old!=lastText)throw new IOException("バックアップが外部変更されました。");
            if(old==text){lastText=text;return;}
        }
        string temp=Path.Combine(root,".worksets-"+Guid.NewGuid().ToString("N")+".tmp");
        try{
            byte[] bytes=new UTF8Encoding(false,true).GetBytes(text);
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(bytes);f.Flush(true);}
            if(File.Exists(current))File.Replace(temp,current,previous,false);else File.Move(temp,current);
            if(!File.ReadAllBytes(current).AsSpan().SequenceEqual(bytes))throw new IOException("作業セットバックアップの読戻しが一致しません。");
            lastText=text;
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
}
