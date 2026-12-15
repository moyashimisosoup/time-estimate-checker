using System.Text.Json;
namespace TimeEstimateChecker;

// Local display preference only. Never included in timer data or AI export.
internal sealed record RunningPlacement(int SchemaVersion,string Mode,string Monitor,bool Right,bool Bottom,int OffsetX,int OffsetY,int Width,int Height)
{
    internal bool Valid => SchemaVersion==1 && Mode is "normal" or "mini" or "micro" &&
        !string.IsNullOrEmpty(Monitor) && Monitor.Length<=256 && OffsetX>=0 && OffsetY>=0 &&
        OffsetX<=20000 && OffsetY<=20000 && Width>=100 && Width<=4000 && Height>=80 && Height<=4000;
    internal static int Dip(int pixels,int dpi)=>(int)Math.Round(pixels*96d/Math.Max(96,dpi));
    internal static int Pixels(int dip,int dpi)=>(int)Math.Round(dip*Math.Max(96,dpi)/96d);
    internal static RunningPlacement Capture(Rectangle bounds,Rectangle area,string monitor,int dpi,string mode,int width,int height)
    {
        int left=Math.Max(0,bounds.Left-area.Left),right=Math.Max(0,area.Right-bounds.Right);
        int top=Math.Max(0,bounds.Top-area.Top),bottom=Math.Max(0,area.Bottom-bounds.Bottom);
        return new(1,mode,monitor,right<left,bottom<top,Dip(Math.Min(left,right),dpi),Dip(Math.Min(top,bottom),dpi),width,height);
    }
    internal Rectangle Locate(Rectangle area,int dpi,Size size)
    {
        int w=Math.Min(size.Width,area.Width),h=Math.Min(size.Height,area.Height);
        int x=Right?area.Right-w-Pixels(OffsetX,dpi):area.Left+Pixels(OffsetX,dpi);
        int y=Bottom?area.Bottom-h-Pixels(OffsetY,dpi):area.Top+Pixels(OffsetY,dpi);
        return new(Math.Clamp(x,area.Left,area.Right-w),Math.Clamp(y,area.Top,area.Bottom-h),w,h);
    }
}
internal sealed class PlacementStore(string root)
{
    internal string PathName=>Path.Combine(root,"desktop-ui.json");
    private bool protectOriginal;
    internal RunningPlacement? Load()
    {
        try{
            if(!File.Exists(PathName))return null;
            var info=new FileInfo(PathName);
            if(info.Length>16384||(info.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException();
            var p=JsonSerializer.Deserialize<RunningPlacement>(File.ReadAllText(PathName));
            if(p?.Valid!=true)throw new IOException();
            return p;
        }catch{protectOriginal=true;return null;}
    }
    internal bool Save(RunningPlacement p)
    {
        if(protectOriginal||!p.Valid)return false;
        string? tmp=null;
        try{
            DesktopArchive.SafeDirectory(root);
            if(File.Exists(PathName)&&(File.GetAttributes(PathName)&FileAttributes.ReparsePoint)!=0)return false;
            tmp=Path.Combine(root,".desktop-ui-"+Guid.NewGuid().ToString("N")+".tmp");
            using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){JsonSerializer.Serialize(f,p);f.Flush(true);}
            File.Move(tmp,PathName,true);
            return JsonSerializer.Deserialize<RunningPlacement>(File.ReadAllText(PathName))==p;
        }catch{return false;}
        finally{if(tmp!=null)try{File.Delete(tmp);}catch{}}
    }
}
