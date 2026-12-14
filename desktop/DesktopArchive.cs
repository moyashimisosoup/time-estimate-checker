using System.Text;
using System.Text.Json;

namespace TimeEstimateChecker;

// A human-readable local mirror, not a second database or new restore authority.
// The existing WebView2 data remains authoritative, including active timers.
internal sealed class DesktopArchive
{
    private readonly string root;
    private string? lastText;
    private const int MaxBytes = 10 * 1024 * 1024;
    internal string CurrentPath => Path.Combine(root,"records.json");
    internal DesktopArchive(string root) { this.root=Path.GetFullPath(root); }
    internal static void SafeDirectory(string path)
    {
        // Reject reparse points both before and after creating a directory.
        void Check()
        {
            for(DirectoryInfo? d=new DirectoryInfo(path);d!=null;d=d.Parent)
                if(d.Exists && (d.Attributes & FileAttributes.ReparsePoint)!=0)
                    throw new IOException("記録フォルダーがリンクになっています。");
        }
        Check();Directory.CreateDirectory(path);Check();
    }
    private static void PlainFile(string path)
    {
        if(File.Exists(path) && (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
            throw new IOException("記録ファイルがリンクになっています。");
        if(Directory.Exists(path))throw new IOException("記録ファイルの場所がフォルダーになっています。");
    }
    private static void Validate(string text)
    {
        if(Encoding.UTF8.GetByteCount(text)>MaxBytes)throw new IOException("記録ファイルが大きすぎます。");
        using var doc=JsonDocument.Parse(text);
        var obj=doc.RootElement;
        if(obj.GetProperty("schema_version").GetInt32()!=1||obj.GetProperty("records").ValueKind!=JsonValueKind.Array||
           !obj.TryGetProperty("active",out _)||obj.GetProperty("predictionTrials").ValueKind!=JsonValueKind.Array)
            throw new IOException("記録ファイルの形式を確認してください。");
    }
    internal bool HasExisting => File.Exists(CurrentPath);
    internal void Save(string text)
    {
        Validate(text);SafeDirectory(root);
        string current=CurrentPath,previous=Path.Combine(root,"records.previous.json");
        PlainFile(current);PlainFile(previous);
        if(lastText==text && File.Exists(current))return;
        // Never replace a malformed or unrelated existing file.
        if(File.Exists(current))
        {
            if(new FileInfo(current).Length>MaxBytes)throw new IOException("既存の記録ファイルが大きすぎます。");
            string old=File.ReadAllText(current);
            Validate(old);
            if(lastText!=null && old!=lastText)
                throw new IOException("自動保存ファイルが外部で変更されています。");
            if(old==text){lastText=text;return;}
        }
        string temp=Path.Combine(root,".records-"+Guid.NewGuid().ToString("N")+".tmp");
        try
        {
            byte[] bytes=new UTF8Encoding(false,true).GetBytes(text);
            using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            {stream.Write(bytes);stream.Flush(flushToDisk:true);}
            if(File.Exists(current))File.Replace(temp,current,previous,ignoreMetadataErrors:false);
            else File.Move(temp,current);
            if(!File.ReadAllBytes(current).AsSpan().SequenceEqual(bytes))
                throw new IOException("自動保存の読戻しが一致しません。");
            lastText=text;
        }
        finally {if(File.Exists(temp))File.Delete(temp);}
    }
}
