using System.Drawing;
using System.Diagnostics;
using System.Text;
using System.Security.Principal;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace TimeEstimateChecker;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        string mode = args.Length == 0 ? "" : args[0];
        bool smoke = mode is "--smoke-test" or "--af-update-smoke" or "--smoke-restart-start" or "--smoke-restart-finish" or "--af-update-request-smoke" or "--smoke-dual-desktop" or "--smoke-worksets-start" or "--smoke-worksets-verify";
        bool restart = mode is "--smoke-restart-start" or "--smoke-restart-finish" or "--smoke-worksets-start" or "--smoke-worksets-verify";
        if (args.Length != (restart ? 2 : smoke ? 1 : 0)) return 2;
        if (mode == "--af-update-smoke" && string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("AF_WINDOWS_SMOKE_DATA_ROOT"))) return 2;
        string sid = WindowsIdentity.GetCurrent().User?.Value ?? "unknown";
        string root;
        if (restart)
        {
            root = Path.GetFullPath(args[1]);
            var parent = Path.GetDirectoryName(root);
            var leaf = Path.GetFileName(root);
            if (!string.Equals(parent?.TrimEnd(Path.DirectorySeparatorChar), Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase)
                || !leaf.StartsWith("TimeEstimateChecker-restart-", StringComparison.Ordinal)
                || !Guid.TryParseExact(leaf["TimeEstimateChecker-restart-".Length..], "N", out _)
                || !Directory.Exists(root)
                || (File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0) return 2;
        }
        else
        {
            // AF worker supplies an isolated temp directory for both TEMP and data root.
            // Never use an arbitrary environment path or the production profile for smoke.
            if (mode == "--af-update-smoke")
            {
                string expected = Path.GetFullPath(Environment.GetEnvironmentVariable("AF_WINDOWS_SMOKE_DATA_ROOT")!).TrimEnd(Path.DirectorySeparatorChar);
                if (!string.Equals(expected, Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase)
                    || !Path.GetFileName(expected).StartsWith("af-smoke-", StringComparison.Ordinal)
                    || !Directory.Exists(expected) || (File.GetAttributes(expected) & FileAttributes.ReparsePoint) != 0) return 2;
            }
            root = smoke ? Path.Combine(Path.GetTempPath(), "TimeEstimateChecker-smoke-" + Guid.NewGuid().ToString("N"))
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TimeEstimateChecker", "data");
        }
        using var mutex = new Mutex(true, @"Local\TimeEstimateChecker-" + sid + (smoke ? "-smoke" : ""), out bool first);
        if (!first)
        {
            if (!smoke) MessageBox.Show("すでに起動しています。", "時間の見積もりの甘さチェッカー");
            return 3;
        }
        try
        {
            Directory.CreateDirectory(root);
            int result;
            using (var form = new TimerWindow(root, mode))
            {
                Application.Run(form);
                result = form.ExitCode;
            }
            // WebView2's child processes can retain file handles briefly after disposal.
            // The AF worker owns the enclosing temp root; do not report success until
            // our isolated profile has actually been removed.
            if (smoke && !restart && !RemoveSmokeProfile(root)) return 1;
            if (mode == "--af-update-smoke" && result == 0)
            {
                using var output = Console.OpenStandardOutput();
                var bytes = Encoding.ASCII.GetBytes("AF-WINDOWS-SMOKE-OK\n");
                output.Write(bytes);
                output.Flush();
            }
            return result;
        }
        catch (Exception e)
        {
            if (!smoke) MessageBox.Show("起動できませんでした。WebView2 Runtimeを確認してください。\n" + e.Message, "起動エラー");
            else ReportSmokeFailure(e.Message);
            return 1;
        }
        finally
        {
            // Only the isolated, randomly named smoke profile is eligible for cleanup.
            if (smoke && !restart) { try { Directory.Delete(root, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
        }
    }
    internal static void ReportSmokeFailure(string reason)
    {
        // Synthetic smoke runs only. Never emit production task names or records.
        try { using var output=Console.OpenStandardError(); var bytes=Encoding.UTF8.GetBytes("TEC-SMOKE: "+reason+"\n"); output.Write(bytes);output.Flush(); }
        catch(IOException){}catch(UnauthorizedAccessException){}
    }
    private static bool RemoveSmokeProfile(string root)
    {
        var timeout = Stopwatch.StartNew();
        do
        {
            try
            {
                if (Directory.Exists(root)) Directory.Delete(root, true);
                return !Directory.Exists(root);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Thread.Sleep(150);
        } while (timeout.Elapsed < TimeSpan.FromSeconds(7));
        return !Directory.Exists(root);
    }
}

internal sealed class TimerWindow : RoundedWindow
{
    private const string Origin = "https://time-estimate-checker.local/";
    private const string Page = Origin + "index.html";
    private readonly WebView2 view = new() { Dock = DockStyle.Fill };
    private readonly string dataRoot;
    private readonly bool smoke;
    private readonly string mode;
    private readonly System.Windows.Forms.Timer smokeDeadline = new() { Interval = 20000 };
    private Rectangle normalBounds;
    private bool mini, micro;
    private readonly PlacementStore placementStore;
    private RunningPlacement? runPlacement;
    private string layoutPhase="setup";
    private bool layoutApplying,layoutReady;
    private int layoutGeneration;
    private bool UsesLayout => DualMode;
    private string LayoutMode=>micro?"micro":mini?"mini":"normal";
    private readonly Button compactSize;
    private bool ready;
    private bool updateBusy;
    private readonly DesktopArchive archive;
    private readonly WorksetsArchive worksetsArchive;
    private readonly System.Windows.Forms.Timer archiveTimer = new() { Interval = 1500 };
    private bool archiveBusy, closingApproved, closingAnalysis, analysisOpening, closeCheck;
    private CoreWebView2Environment? environment;
    private AnalysisWindow? analysis;
    private InlineUpdate? inlineUpdate;
    private readonly Icon? appIcon;
    private readonly Icon? windowIcon;
    private readonly NotifyIcon? trayIcon;
    private bool iconDisposed;
    private bool DualMode => !smoke || mode is "--smoke-dual-desktop" or "--smoke-worksets-start" or "--smoke-worksets-verify";
    private const int UpdateRequestExit = 0xAF51;
    // The new AF fixed-controller evaluation namespace is distinct from the old
    // offline fixture and ordinary portable builds. This is a UI eligibility
    // check, not a signature or controller-authenticity verification.
    private static bool IsManagedEvaluationPayload()
    {
        try
        {
            var versions = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "AppFactoryEvaluation", "timeestimatechecker", "managed", "versions");
            var current = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            var relative = Path.GetRelativePath(versions, current);
            if (System.Text.RegularExpressions.Regex.IsMatch(relative, @"\A[0-9]+\.[0-9]+\.[0-9]+\z")) return true;
            var preview = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "timeestimatechecker-preview", "managed", "versions");
            return Environment.GetEnvironmentVariable("TEC_OWNER_PREVIEW_LAUNCH") == "1" &&
                System.Text.RegularExpressions.Regex.IsMatch(Path.GetRelativePath(preview, current), @"\A[0-9]+\.[0-9]+\.[0-9]+\z");
        }
        catch { return false; }
    }
    public int ExitCode { get; private set; }

    public TimerWindow(string root, string smokeMode) : base("時間チェッカー")
    {
        dataRoot = root;
        archive = new DesktopArchive(root);
        worksetsArchive=new WorksetsArchive(root);
        placementStore=new PlacementStore(root);
        inlineUpdate = smokeMode.Length==0&&IsManagedEvaluationPayload()?InlineUpdate.TryCreate():null;
        mode = smokeMode;
        smoke = mode.Length != 0;
        ExitCode = smoke ? 1 : 0;
        if(UsesLayout)runPlacement=placementStore.Load();
        Text = "時間の見積もりの甘さチェッカー";
        // The same original multi-size icon is embedded in the EXE and the live tray.
        // The notification icon does not introduce background/close-to-tray behavior.
        using (var stream = typeof(TimerWindow).Assembly.GetManifestResourceStream("TimeEstimateChecker.AppIcon")!)
        using (var icon = new Icon(stream, SystemInformation.SmallIconSize))
            appIcon = (Icon)icon.Clone();
        // Do not scale the small notification icon up for the window/taskbar.
        using (var stream = typeof(TimerWindow).Assembly.GetManifestResourceStream("TimeEstimateChecker.AppIcon")!)
        using (var icon = new Icon(stream, SystemInformation.IconSize))
            windowIcon = (Icon)icon.Clone();
        Icon = windowIcon;
        ShowIcon = true;
        if (!smoke || mode == "--smoke-dual-desktop")
        {
            trayIcon = new NotifyIcon { Icon = appIcon, Text = "時間の見積もりの甘さチェッカー" };
            trayIcon.MouseClick += (_, e) =>
            {
                if (e.Button != MouseButtons.Left || IsDisposed || !Enabled) return;
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
            };
        }
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(350, UsesLayout?286:350);
        MinimumSize = new Size(310, 260);
        if(UsesLayout)SetQuietChrome(true);
        AddChrome("分析","履歴・分析を別ウィンドウで開く",()=>_ = OpenAnalysisAsync(),"analysis");
        if(UsesLayout)AddChrome("","作業セットを開く",()=>{if(ready&&layoutPhase=="setup"&&!updateBusy&&!closeCheck)_=view.CoreWebView2.ExecuteScriptAsync("openWorksets()");},"folder");
        compactSize=AddChrome("","表示サイズを切り替える（Ctrl+M）",()=>_ = CycleCompactAsync(),"size");
        compactSize.Visible=false;
        AddContent(view);
        // Give the timer's editor the initial native focus, not the first
        // chrome button (Close). DOM focus alone cannot select the host HWND.
        // Keep all chrome buttons tabbable and do not steal focus on navigation.
        if(UsesLayout)ActiveControl=view;
        archiveTimer.Tick += async (_,_)=>await AutoArchiveAsync();
        ResizeEnd += (_,_)=>RememberPlacement();
        FormClosing += CheckCloseAsync;
        Shown += async (_, _) =>
        {
            if (smoke) { if(DualMode)smokeDeadline.Interval=60000; smokeDeadline.Tick += (_, _) => Fail("smoke timeout"); smokeDeadline.Start(); }
            if (trayIcon != null) trayIcon.Visible = true;
            await InitializeAsync();
        };
        FormClosed += (_, _) => {archiveTimer.Dispose();smokeDeadline.Dispose();if(analysis is {IsDisposed:false}){closingAnalysis=true;analysis.Close();}};
    }

    protected override void Dispose(bool disposing)
    {
        bool releaseIcon = disposing && !iconDisposed;
        if (releaseIcon) { iconDisposed = true; trayIcon?.Dispose(); }
        base.Dispose(disposing);
        if (releaseIcon) { appIcon?.Dispose(); windowIcon?.Dispose(); }
    }

    private bool IsPage(string? url) => string.Equals(url, Page, StringComparison.Ordinal);
    private Size LogicalSize(int w, int h) => new((int)Math.Round(w * DeviceDpi / 96d), (int)Math.Round(h * DeviceDpi / 96d));

    private void RememberPlacement()
    {
        if(!UsesLayout||!layoutReady||layoutApplying||layoutPhase is not ("running" or "paused")||WindowState!=FormWindowState.Normal)return;
        var screen=Screen.FromRectangle(Bounds);
        var p=RunningPlacement.Capture(Bounds,screen.WorkingArea,screen.DeviceName,DeviceDpi,LayoutMode,
            RunningPlacement.Dip(ClientSize.Width,DeviceDpi),RunningPlacement.Dip(ClientSize.Height,DeviceDpi));
        if(p.Valid){runPlacement=p;placementStore.Save(p);}
    }
    private void PublishLayout()
    {
        if(view.CoreWebView2!=null)
            view.CoreWebView2.PostWebMessageAsString("layout:"+LayoutMode+":"+(++layoutGeneration)+":"+layoutPhase);
    }
    private void ApplyLayout(string target,RunningPlacement? position,bool center)
    {
        if(layoutApplying)return;
        layoutApplying=true;BeginGeometryChange();SuspendLayout();
        try{
            if(WindowState!=FormWindowState.Normal)WindowState=FormWindowState.Normal;
            var screen=position==null?Screen.FromRectangle(Bounds):
                Screen.AllScreens.FirstOrDefault(s=>s.DeviceName==position.Monitor)??Screen.FromRectangle(Bounds);
            // Move onto target monitor before choosing DPI-scaled dimensions.
            if(Screen.FromRectangle(Bounds).DeviceName!=screen.DeviceName)Location=screen.WorkingArea.Location;
            mini=target!="normal";micro=target=="micro";
            TopMost=mini;
            compactSize.Visible=mini;
            SetGlass(micro);SetAutoHideChrome(mini);
            SetQuietChrome(true);
            if(mini)SetChromeDescription(compactSize,micro?"通常に戻す（Ctrl+M）":"さらに小さく（Ctrl+M）");
            int minW=micro?190:mini?232:310,minH=micro?96:mini?148:260;
            int w=micro?190:mini?280:350,h=micro?96:mini?184:center?286:310;
            if(!center&&position?.Mode==target){
                w=Math.Clamp(position.Width,minW,1000);
                // Migrate only the former pocket default, not arbitrary user sizes.
                h=Math.Clamp(micro&&position.Width==190&&position.Height==110?96:position.Height,minH,1000);
            }
            var area=screen.WorkingArea;
            var size=SizeFromClientSize(LogicalSize(w,h));
            var destination=center||position==null
                ?new Rectangle(area.Left+Math.Max(0,(area.Width-size.Width)/2),area.Top+Math.Max(0,(area.Height-size.Height)/2),Math.Min(area.Width,size.Width),Math.Min(area.Height,size.Height))
                :position.Locate(area,DeviceDpi,size);
            // On the same monitor, avoid an intermediate size followed by a move.
            MinimumSize=Size.Empty;Bounds=destination;MinimumSize=LogicalSize(minW,minH);
            ClampToScreen();
        }finally{ResumeLayout(true);layoutApplying=false;EndGeometryChange();}
        PublishLayout();
    }
    private void OnLayoutPhase(string phase)
    {
        if(!UsesLayout||updateBusy||closeCheck||IsDisposed||phase is not ("setup" or "running" or "paused" or "result" or "worksets"))return;
        var prior=layoutPhase;
        if(layoutReady&&phase==prior)return;
        if(prior is "running" or "paused")RememberPlacement();
        layoutReady=true;layoutPhase=phase;
        if(phase=="setup")ApplyLayout("normal",runPlacement,true);
        else if(phase=="worksets"){ApplyLayout("normal",runPlacement,true);ClientSize=LogicalSize(480,560);ClampToScreen();}
        else if(phase is "running" or "paused" && prior is not ("running" or "paused"))
            ApplyLayout(runPlacement?.Mode??"normal",runPlacement,false);
        else PublishLayout();
    }
    private void LayoutCycle()
    {
        if(!layoutReady||layoutPhase is not ("running" or "paused")||layoutApplying||updateBusy||closeCheck)return;
        var screen=Screen.FromRectangle(Bounds);
        var anchor=RunningPlacement.Capture(Bounds,screen.WorkingArea,screen.DeviceName,DeviceDpi,LayoutMode,
            RunningPlacement.Dip(ClientSize.Width,DeviceDpi),RunningPlacement.Dip(ClientSize.Height,DeviceDpi));
        string target=LayoutMode switch{"normal"=>"mini","mini"=>"micro",_=>"normal"};
        ApplyLayout(target,anchor,false);RememberPlacement();
    }

    private void SetMini(bool value)
    {
        if(mini==value)return;
        if(value)
        {
            if(WindowState!=FormWindowState.Normal)WindowState=FormWindowState.Normal;
            normalBounds=Bounds;
            mini=true;micro=false;TopMost=true;
            compactSize.Visible=true;SetAutoHideChrome(true);
            MinimumSize=LogicalSize(232,148);
            ClientSize=LogicalSize(280,184);
        }
        else
        {
            mini=false;micro=false;TopMost=false;SetGlass(false);
            compactSize.Visible=false;SetAutoHideChrome(false);
            MinimumSize=LogicalSize(310,260);
            Bounds=normalBounds;
        }
        ClampToScreen();
    }
    private void ClampToScreen()
    {
        var area=Screen.FromRectangle(Bounds).WorkingArea;
        Location=new Point(Math.Clamp(Left,area.Left,Math.Max(area.Left,area.Right-Width)),
            Math.Clamp(Top,area.Top,Math.Max(area.Top,area.Bottom-Height)));
    }
    private async Task CycleCompactAsync()
    {
        if(UsesLayout){LayoutCycle();return;}
        if(!ready||!mini||view.CoreWebView2==null)return;
        if(!micro)
        {
            micro=true;SetGlass(true);
            MinimumSize=LogicalSize(190,96);
            await view.CoreWebView2.ExecuteScriptAsync("document.body.classList.add('micro')");
            ClientSize=LogicalSize(190,96);
            ClampToScreen();
        }
        else
        {
            await view.CoreWebView2.ExecuteScriptAsync("document.body.classList.remove('micro');if(document.body.classList.contains('mini'))document.getElementById('mini').click()");
            SetMini(false);
        }
    }

    private async Task<CoreWebView2> ConfigureViewAsync(WebView2 target, CoreWebView2Environment env, string role)
    {
        var assets=Path.Combine(AppContext.BaseDirectory,"assets");
        if(!File.Exists(Path.Combine(assets,"index.html")))throw new IOException("内蔵HTMLがありません。");
        target.DefaultBackgroundColor=RoundedWindow.Surface;
        await target.EnsureCoreWebView2Async(env);
        var core=target.CoreWebView2;
        core.Profile.PreferredColorScheme=RoundedWindow.Dark?CoreWebView2PreferredColorScheme.Dark:CoreWebView2PreferredColorScheme.Light;
        core.Settings.AreDevToolsEnabled=false;
        core.Settings.AreDefaultContextMenusEnabled=false;
        core.Settings.AreHostObjectsAllowed=false;
        core.Settings.IsWebMessageEnabled=true;
        core.Settings.AreDefaultScriptDialogsEnabled=false;
        core.SetVirtualHostNameToFolderMapping("time-estimate-checker.local",assets,CoreWebView2HostResourceAccessKind.Deny);
        core.NavigationStarting+=(_,e)=>{if(!IsPage(e.Uri))e.Cancel=true;};
        core.NewWindowRequested+=(_,e)=>e.Handled=true;
        core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
        core.DownloadStarting+=(_,e)=>SaveLocalExport(core,e);
        core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
        var cloud=CloudPilotPolicy.Read(assets);
        core.WebResourceRequested+=(_,e)=>{
            if(IsPage(e.Request.Uri)||e.Request.Uri.StartsWith("blob:"+Origin,StringComparison.Ordinal))return;
            if(cloud.AllowsLocal(e.Request.Uri,e.Request.Method))return;
            bool fetchContext=e.ResourceContext is CoreWebView2WebResourceContext.XmlHttpRequest or CoreWebView2WebResourceContext.Fetch;
            if(cloud.AllowsApi(e.Request.Uri,e.Request.Method,role,fetchContext))return;
            e.Response=env.CreateWebResourceResponse(null,403,"Blocked","");
        };
        core.WebMessageReceived+=(_,e)=>{
            if(!IsPage(e.Source))return;
            try
            {
                switch(e.TryGetWebMessageAsString())
                {
                    case "mini:on": if(role=="timer"&&!UsesLayout)SetMini(true);break;
                    case "mini:off": if(role=="timer"&&!UsesLayout)SetMini(false);break;
                    case "phase:setup": if(role=="timer")OnLayoutPhase("setup");break;
                    case "phase:worksets": if(role=="timer")OnLayoutPhase("worksets");break;
                    case "phase:running": if(role=="timer")OnLayoutPhase("running");break;
                    case "phase:paused": if(role=="timer")OnLayoutPhase("paused");break;
                    case "phase:result": if(role=="timer")OnLayoutPhase("result");break;
                    case "mini:cycle": if(role=="timer")_ = CycleCompactAsync();break;
                    case "mini:menu": if(role=="timer")RevealChromeFromKeyboard();break;
                    case "analysis:open": if(role=="timer")_ = OpenAnalysisAsync();break;
                    case "analysis:close": if(role=="analysis")analysis?.Close();break;
                    case "analysis:fallback-close": if(role=="timer")ClientSize=LogicalSize(350,350);break;
                    case "records:reload": _ = ReloadViewAsync(core);break;
                    case "records:changed": if(!smoke&&!closeCheck&&!updateBusy)_ = AutoArchiveAsync();break;
                    case "update:request": if(!smoke)_ = ShowInlineUpdateAsync();break;
                    case "login:listen": if(role=="analysis"&&cloud.Login!=null)_ = SignInAsync(core);break;
                    case string open when open.StartsWith("login:open:",StringComparison.Ordinal): if(role=="analysis"&&cloud.Login!=null)OpenSignIn(core,cloud.Login,open["login:open:".Length..]);break;
                }
            }
            catch(ArgumentException){}
        };
        await core.AddScriptToExecuteOnDocumentCreatedAsync(
            "Object.defineProperty(window,'tecDesktopDual',{value:"+ (DualMode?"true":"false")+
            "});Object.defineProperty(window,'tecDesktopRole',{value:"+JsonSerializer.Serialize(role)+"});");
        if(role=="timer"&&!UsesLayout)
            await core.AddScriptToExecuteOnDocumentCreatedAsync("""
                document.addEventListener("DOMContentLoaded", () => {
                    const send = () => window.chrome.webview.postMessage(document.body.classList.contains("mini") ? "mini:on" : "mini:off");
                    new MutationObserver(send).observe(document.body, {attributes:true, attributeFilter:["class"]});
                    send();
                    document.addEventListener("keydown",e=>{if(document.body.classList.contains("mini")&&e.key==="F10"){e.preventDefault();window.chrome.webview.postMessage("mini:menu");}else if(document.body.classList.contains("mini")&&e.ctrlKey&&e.key.toLowerCase()==="m"){e.preventDefault();window.chrome.webview.postMessage("mini:cycle");}});
                });
                """);
        return core;
    }

    // Google sign-in happens in the user's normal browser. Its answer comes back to this
    // computer only and goes to the page, which holds the secret that makes it usable.
    private LoopbackLogin? signIn;
    private Action<string> openBrowser=url=>{using var p=Process.Start(new ProcessStartInfo(url){UseShellExecute=true});};
    private async Task SignInAsync(CoreWebView2 core)
    {
        signIn?.Dispose();
        LoopbackLogin? mine=null;
        try
        {
            signIn=mine=new LoopbackLogin();
            core.PostWebMessageAsString("login:port:"+mine.Port);
            string? answer=await mine.WaitAsync(TimeSpan.FromMinutes(10));
            if(answer==null||signIn!=mine||analysis is not {IsDisposed:false})return;
            core.PostWebMessageAsString("login:back:"+answer);
            if(analysis.WindowState==FormWindowState.Minimized)analysis.WindowState=FormWindowState.Normal;
            analysis.Activate();
        }
        // The analysis window may be closed while the browser is open.
        catch(Exception e) when(e is System.Net.Sockets.SocketException or InvalidOperationException or ObjectDisposedException or System.Runtime.InteropServices.COMException)
        {try{core.PostWebMessageAsString("login:failed");}catch{}}
        finally{mine?.Dispose();if(signIn==mine)signIn=null;}
    }
    private void OpenSignIn(CoreWebView2 core,string login,string url)
    {
        if(signIn==null||!signIn.Expect(login,url))return;
        try{openBrowser(url);}
        catch(Exception e) when(e is System.ComponentModel.Win32Exception or InvalidOperationException or FileNotFoundException)
        {signIn.Dispose();core.PostWebMessageAsString("login:failed");}
    }

    // Explicit exports are local files only. No path is accepted from page
    // messages; only the application's fixed export names may be saved.
    private static readonly HashSet<string> ExportNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "time-estimate-prediction-trials.json","time-estimate-ai-instructions.md","time-estimate-ai-analysis.md",
        "time-estimates-transfer.json","time-estimates-received.json","time-estimates-conflict-recovery.json",
        "time-estimates.csv","time-estimates-timer-only.json","time-estimates.json"
    };
    private void SaveLocalExport(CoreWebView2 core,CoreWebView2DownloadStartingEventArgs e)
    {
        e.Handled=true;
        try
        {
            var download=e.DownloadOperation;
            string filename=Path.GetFileName(e.ResultFilePath);
            // Chromium may number a suggested file name because its ordinary
            // Downloads folder already contains a file; canonicalize only a
            // bounded suffix before matching the allowlist.
            filename=System.Text.RegularExpressions.Regex.Replace(filename,@" \([0-9]{1,6}\)(?=\.[^.]+$)","");
            if(!download.Uri.StartsWith("blob:"+Origin,StringComparison.Ordinal)||!ExportNames.Contains(filename))
                throw new IOException("出力元またはファイル名を確認できません。");
            string folder=Path.Combine(dataRoot,"exports");
            DesktopArchive.SafeDirectory(folder);
            string file=Path.Combine(folder,Path.GetFileNameWithoutExtension(filename)+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N")[..8]+Path.GetExtension(filename));
            if(File.Exists(file)||Directory.Exists(file))throw new IOException("出力先が重複しています。");
            e.ResultFilePath=file;
            EventHandler<object>? changed=null;
            changed=async (_,_)=>{
                try
                {
                    if(download.State==CoreWebView2DownloadState.InProgress)return;
                    download.StateChanged-=changed;
                    string result=download.State==CoreWebView2DownloadState.Completed&&File.Exists(file)
                        ?"記録フォルダーの exports に保存しました。":"ファイルを保存できませんでした。";
                    await core.ExecuteScriptAsync("document.getElementById('message').textContent="+JsonSerializer.Serialize(result));
                }
                catch{}
            };
            download.StateChanged+=changed;
        }
        catch
        {
            e.Cancel=true;
            _=core.ExecuteScriptAsync("document.getElementById('message').textContent='ファイルを安全に保存できませんでした。記録フォルダーを確認してください。'");
        }
    }

    private async Task InitializeAsync()
    {
        try
        {
            environment=await CoreWebView2Environment.CreateAsync(userDataFolder:Path.Combine(dataRoot,"webview2"));
            var core=await ConfigureViewAsync(view,environment,"timer");
            core.NavigationCompleted+=async (_,e)=>{
                if(ready)return;
                if(!e.IsSuccess){Fail("内蔵画面を読み込めませんでした。");return;}
                ready=true;
                if(smoke)
                {
                    if(mode=="--smoke-restart-start")await RestartStartAsync(core);
                    else if(mode=="--smoke-restart-finish")await RestartFinishAsync(core);
                    else if(mode=="--af-update-request-smoke")await UpdateRequestSmokeAsync(core);
                    else if(mode=="--smoke-dual-desktop")await DualSmokeAsync(core);
                    else if(mode=="--smoke-worksets-start")await WorksetsRestartStartAsync(core);
                    else if(mode=="--smoke-worksets-verify")await WorksetsRestartVerifyAsync(core);
                    else await SmokeAsync(core);
                }
                else
                {
                    await AutoArchiveAsync();
                    archiveTimer.Start();
                }
            };
            core.Navigate(Page);
        }
        catch(Exception e){Fail(e.Message);}
    }

    private async Task ReloadViewAsync(CoreWebView2 core)
    {
        var parent=analysis is {IsDisposed:false}? (IWin32Window)analysis : this;
        if(MessageBox.Show(parent,"編集中の内容を破棄して記録を再読み込みしますか？","記録の再読み込み",
            MessageBoxButtons.OKCancel,MessageBoxIcon.Question)!=DialogResult.OK)return;
        try{await core.ExecuteScriptAsync("desktopRefresh(true)");}catch{}
    }

    private async Task OpenAnalysisAsync()
    {
        if(!ready||!DualMode||analysisOpening||updateBusy||closeCheck||IsDisposed)return;
        if(analysis is {IsDisposed:false})
        {
            if(analysis.WindowState==FormWindowState.Minimized)analysis.WindowState=FormWindowState.Normal;
            analysis.Activate();return;
        }
        analysisOpening=true;
        try
        {
            if(await view.CoreWebView2.ExecuteScriptAsync("coordinatedWriter")!="true")
            {
                if(smoke)throw new InvalidOperationException("Web Locks unavailable");
                MessageBox.Show(this,"WebView2の更新が必要です。今回は1画面で分析を開きます。","履歴・分析");
                ClientSize=LogicalSize(820,680);
                await view.CoreWebView2.ExecuteScriptAsync("setHistory(true);document.getElementById('closeHistory').style.display='block';document.getElementById('closeHistory').onclick=()=>{setHistory(false);window.chrome.webview.postMessage('analysis:fallback-close')};");
                return;
            }
            var window=new AnalysisWindow(
                ()=>OpenRecordsFolder(),
                !smoke&&IsManagedEvaluationPayload()? ()=>_ = ShowInlineUpdateAsync() : null);
            analysis=window;closingAnalysis=false;
            window.FormClosing+=CheckAnalysisCloseAsync;
            window.FormClosed+=(_,_)=>{if(analysis==window){analysis=null;signIn?.Dispose();}};
            window.Show();
            var core=await ConfigureViewAsync(window.View,environment!,"analysis");
            var navigation=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            core.NavigationCompleted+=(_,e)=>navigation.TrySetResult(e.IsSuccess);
            core.Navigate(Page);
            if(!await navigation.Task.WaitAsync(TimeSpan.FromSeconds(12)) ||
               await core.ExecuteScriptAsync("desktopRole==='analysis' && coordinatedWriter && document.body.classList.contains('history-open')")!="true")
                throw new InvalidOperationException("分析ウィンドウを開けませんでした。");
        }
        catch(Exception e)
        {
            if(analysis is {IsDisposed:false}){closingAnalysis=true;analysis.Close();}
            if(smoke)throw;
            MessageBox.Show(this,e.Message,"履歴・分析",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
        finally{analysisOpening=false;}
    }

    private async void CheckAnalysisCloseAsync(object? sender, FormClosingEventArgs e)
    {
        if(closingAnalysis||closingApproved||analysisOpening||analysis==null)return;
        e.Cancel=true;
        if(updateBusy||closeCheck)return;
        var window=analysis;
        try
        {
            if(window.Updates!=null)await window.Updates.CancelAndWaitAsync();
            if(window.View.CoreWebView2!=null && await window.View.CoreWebView2.ExecuteScriptAsync("!!desktopHasDraft()")=="true" &&
                MessageBox.Show(window,"編集中の内容は保存されません。閉じますか？","履歴・分析",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
            closingAnalysis=true;window.Close();
        }
        catch{closingAnalysis=true;window.Close();}
    }

    private void OpenRecordsFolder()
    {
        try{DesktopArchive.SafeDirectory(dataRoot);Process.Start(new ProcessStartInfo(dataRoot){UseShellExecute=true});}
        catch(Exception e){MessageBox.Show(this,e.Message,"記録フォルダー");}
    }

    private async Task<bool> AutoArchiveAsync(bool final=false)
    {
        if(!ready||archiveBusy||IsDisposed)return false;
        archiveBusy=true;
        try
        {
            using var doc=JsonDocument.Parse(await view.CoreWebView2.ExecuteScriptAsync("desktopArchiveSnapshot()"));
            var value=doc.RootElement;
            if(!value.GetProperty("ok").GetBoolean()){if(final&&!smoke)await ArchiveStatusAsync("記録を確認できず、自動保存を保留しています。");return false;}
            if(value.TryGetProperty("empty",out var empty)&&empty.GetBoolean())
            {
                if(archive.HasExisting)throw new IOException("元の記録領域が空のため、既存のJSONは上書きしません。");
            }
            else archive.Save(value.GetProperty("text").GetString()??throw new IOException("記録がありません。"));
            if(value.TryGetProperty("worksetsBackup",out var ws)&&ws.ValueKind==JsonValueKind.String)
                worksetsArchive.Save(ws.GetString()!);
            else if(worksetsArchive.HasExisting)throw new IOException("作業セットの元データが見つかりません。バックアップは保持します。");
            if(!smoke)await ArchiveStatusAsync("");
            return true;
        }
        catch(Exception)
        {
            if(!smoke&&!IsDisposed)await ArchiveStatusAsync("JSONの自動保存に失敗しました。記録フォルダーを確認してください。元の計測記録は保持します。");
            return false;
        }
        finally{archiveBusy=false;}
    }

    private async Task ArchiveStatusAsync(string text)
    {
        try
        {
            await view.CoreWebView2.ExecuteScriptAsync("(()=>{let p=document.getElementById('desktopArchiveStatus');if(!p){p=document.createElement('p');p.id='desktopArchiveStatus';p.className='history-note';document.getElementById('message').after(p);}p.textContent="+JsonSerializer.Serialize(text)+";p.hidden=!p.textContent;})()");
        }
        catch{}
    }

    private async void CheckCloseAsync(object? sender,FormClosingEventArgs e)
    {
        if(smoke||closingApproved||!ready)return;
        e.Cancel=true;
        if(closeCheck||updateBusy)return;
        closeCheck=true;
        try
        {
            if(await view.CoreWebView2.ExecuteScriptAsync("!!desktopHasDraft()")=="true"&&MessageBox.Show(this,"編集中の作業は保存されません。終了しますか？","終了の確認",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
            if(analysis?.Updates!=null)await analysis.Updates.CancelAndWaitAsync();
            if(analysis is {IsDisposed:false} a && a.View.CoreWebView2!=null &&
               await a.View.CoreWebView2.ExecuteScriptAsync("!!desktopHasDraft()")=="true" &&
               MessageBox.Show(a,"編集中の内容は保存されません。終了しますか？","終了の確認",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
            Enabled=false;if(analysis is {IsDisposed:false})analysis.Enabled=false;
            archiveTimer.Stop();
            for(int i=0;i<15&&archiveBusy;i++)await Task.Delay(100);
            bool saved=await AutoArchiveAsync(true);
            if(!saved&&MessageBox.Show(this,"JSONへの自動保存を確認できませんでした。計測記録は元の保存領域に残ります。終了しますか？",
                "自動保存",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning)!=DialogResult.OK){archiveTimer.Start();return;}
            closingApproved=true;
            if(analysis is {IsDisposed:false}){closingAnalysis=true;analysis.Close();}
            Close();
        }
        finally{closeCheck=false;if(!IsDisposed&&!closingApproved){Enabled=true;if(analysis is {IsDisposed:false})analysis.Enabled=true;}}
    }

    private async Task DualSmokeAsync(CoreWebView2 core)
    {
        try
        {
            async Task WaitTrue(CoreWebView2 c,string js)
            {
                for(int i=0;i<80;i++){if(await c.ExecuteScriptAsync(js)=="true")return;await Task.Delay(100);}
                throw new InvalidOperationException("dual view assertion: "+js);
            }
            CloudPilotPolicy.VerifyFixtures();
            await LoopbackLogin.SelfTestAsync();
            if(FormBorderStyle!=FormBorderStyle.None||Region==null||!HasUnifiedChrome||!ChromeFits)throw new InvalidOperationException("rounded timer shell");
            if (appIcon == null || windowIcon == null || Icon != windowIcon || trayIcon?.Visible != true || trayIcon.Icon != appIcon)
                throw new InvalidOperationException("custom tray icon not initialized");
            using (var shellIcon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath))
                if (shellIcon == null) throw new InvalidOperationException("executable icon missing");
            var workArea=new Rectangle(-1600,0,1600,900);
            foreach(int dpi in new[]{96,120,144}){
                var pal=new Size(RunningPlacement.Pixels(164,dpi),RunningPlacement.Pixels(30,dpi));
                int gap=RunningPlacement.Pixels(4,dpi);
                foreach(var card in new[]{new Rectangle(-190,700,190,96),new Rectangle(-1600,0,190,96),new Rectangle(-900,5,190,890)}){
                    var placed=RoundedWindow.LocatePalette(card,workArea,pal,gap);
                    if(!workArea.Contains(placed)||placed.IntersectsWith(card))throw new InvalidOperationException("palette edge/DPI geometry");
                }
                var oversized=RoundedWindow.LocatePalette(workArea,workArea,pal,gap);
                if(!workArea.Contains(oversized)||oversized.Size!=pal)throw new InvalidOperationException("palette oversized fallback");
            }
            var single=new[]{new Rectangle(0,0,1920,1040)};var pair=new[]{single[0],new Rectangle(1920,0,1600,860)};
            foreach(var (start,areas,expected) in new[]{
                (new Rectangle(1700,900,190,96),single,new Point(1700,900)),
                (new Rectangle(1850,300,190,96),pair,new Point(1850,300)),
                (new Rectangle(3200,700,280,184),single,new Point(1640,700)),
                (new Rectangle(-1500,-400,280,184),single,new Point(0,0)),
                (new Rectangle(2000,0,3000,3000),single,new Point(0,0))})
                if(RoundedWindow.ReachableLocation(start,areas)!=expected)throw new InvalidOperationException("display change geometry "+start);
            var home=Location;Location=new Point(-30000,-30000);
            var changed=Message.Create(Handle,0x7E,IntPtr.Zero,IntPtr.Zero);WndProc(ref changed);await Task.Delay(200);
            if(!Screen.AllScreens.Any(s=>s.WorkingArea.IntersectsWith(Bounds)))throw new InvalidOperationException("window left unreachable after display change");
            Location=home;
            PreviewApproval.SelfTest();
            InlineUpdate.PreviewPolicySelfTest();
            await OnlineUpdateFlow.SelfTestAsync();
            string expectedSurface=RoundedWindow.Dark?"rgb(29, 42, 61)":"rgb(255, 255, 255)";
            await WaitTrue(core,"getComputedStyle(document.body).backgroundColor==="+JsonSerializer.Serialize(expectedSurface)+" && getComputedStyle(document.body).backgroundImage==='none'");
            await WaitTrue(core,"(()=>{const s=document.getElementById('setup'),b=document.querySelector('#form button[type=submit]').getBoundingClientRect();return getComputedStyle(s).borderTopWidth==='0px'&&getComputedStyle(s).boxShadow==='none'&&b.bottom<=innerHeight&&b.width>0;})()");
            // The first input action is tested after startup recovery has settled,
            // without retrying or bypassing the actual Enter/start/save gate.
            await WaitTrue(core,"!writerBusy && !blocked && state.active===null && localStorage.getItem(W.KEY)===null");
            var entryCheck=await core.ExecuteScriptAsync("""
                (()=>{try{
                const title=document.getElementById('title'), list=document.getElementById('titleChoices'), dl=document.getElementById('titles');
                const assert=(v,m)=>{if(!v)throw Error(m);};
                const key=(k,extra={})=>title.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...extra}));
                for(const name of ['synthetic alpha','synthetic beta','other']){const option=document.createElement('option');option.value=name;dl.append(option);}
                title.focus();title.value='synthetic';title.dispatchEvent(new Event('input',{bubbles:true}));
                assert(!title.hasAttribute('list')&&title.getAttribute('role')==='combobox'&&!list.hidden&&list.children.length===2,'local title suggestions');
                key('ArrowDown');assert(title.getAttribute('aria-activedescendant')===list.children[0].id,'suggestion arrow');
                key('Escape');assert(list.hidden&&title.value==='synthetic'&&document.activeElement===title,'suggestion escape');
                title.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
                key('Enter',{isComposing:true});assert(document.activeElement===title&&list.hidden,'suggestion IME');
                title.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
                key('ArrowDown');key('ArrowDown');key('Enter');
                assert(list.hidden&&title.value==='synthetic beta'&&document.activeElement.id==='directValue'&&!state.active,'suggestion selection');
                dl.replaceChildren();
                title.value='synthetic dual timer';
                document.getElementById('title').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
                if(document.activeElement.id!=='directValue')throw Error('title Enter focus');
                const keyEvent=(k,repeat=false)=>new KeyboardEvent('keydown',{key:k,repeat,bubbles:true,cancelable:true});
                const entry=document.getElementById('directValue');
                const buttons=[...document.getElementById('directPresets').children];
                if(buttons.filter(b=>b.tabIndex===0).length!==1)throw Error('preset tab stop');
                entry.dispatchEvent(keyEvent('ArrowDown'));
                if(document.activeElement!==buttons[0])throw Error('preset focus entry');
                buttons[0].dispatchEvent(keyEvent('ArrowRight'));
                if(document.activeElement!==buttons[1])throw Error('preset right');
                buttons[1].dispatchEvent(keyEvent('End'));
                if(document.activeElement!==buttons.at(-1))throw Error('preset End');
                buttons.at(-1).dispatchEvent(keyEvent('ArrowLeft'));
                if(document.activeElement!==buttons.at(-2))throw Error('preset left');
                buttons.at(-2).dispatchEvent(keyEvent('Home'));
                buttons[0].dispatchEvent(keyEvent('Escape'));
                if(document.activeElement!==entry||entry.value!=='')throw Error('preset escape changed draft');
                entry.dispatchEvent(keyEvent('ArrowDown'));
                buttons[0].dispatchEvent(keyEvent('ArrowRight'));
                buttons[1].dispatchEvent(keyEvent('Enter'));
                if(document.activeElement!==entry||entry.value!==buttons[1].dataset.value||state.active)throw Error('preset should fill, not start');
                entry.dispatchEvent(keyEvent('Enter',true));
                if(state.active)throw Error('repeat should not start');
                entry.value='７分';
                document.getElementById('directValue').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
                return true;
                }catch(e){return String(e);}})()
                """);
            if(entryCheck!="true")throw new InvalidOperationException("direct entry smoke: "+entryCheck);
            try{await WaitTrue(core,"!writerBusy && state.active?.title==='synthetic dual timer' && state.active.initialEstimateMs===420000");}
            catch(InvalidOperationException)
            {
                var diagnostic=await core.ExecuteScriptAsync("({busy:writerBusy,blocked,active:!!state.active,expectedTitle:state.active?.title==='synthetic dual timer',expectedEstimate:state.active?.initialEstimateMs===420000,composing:directComposing,setupHidden:document.getElementById('setup').hidden,warning:document.getElementById('message').textContent,directInvalid:document.getElementById('directValue').getAttribute('aria-invalid')})");
                throw new InvalidOperationException("dual first start: "+diagnostic);
            }
            await WaitTrue(core,"document.body.dataset.timerPhase==='running'");
            await WaitTrue(core,"motionPhase==='running' && motionMode==='normal'");
            await WaitTrue(core,"(()=>{const raw=localStorage.getItem(key),before=layoutGenerationSeen;const stale=decodeLayoutMessage('layout:micro:'+(before+1)+':setup',before,layoutPhaseSent);const fresh=decodeLayoutMessage('layout:normal:'+(before+1)+':running',before,layoutPhaseSent);return stale===null&&fresh?.mode==='normal'&&localStorage.getItem(key)===raw;})()");
            await WaitTrue(core,"(()=>{const plan=phaseMotionPlan('setup','running','normal');return plan.map(x=>x.id).join(',')==='clock,timerLabel,bar,pause,finish'&&plan.every((x,i)=>x.duration>=650&&(i===0||x.delay-plan[i-1].delay>=100))&&Math.max(...plan.map(x=>x.delay+x.duration))>=1100&&Math.max(...plan.map(x=>x.delay+x.duration))<=1500&&phaseMotionPlan('running','running','micro').length===0;})()");
            await WaitTrue(core,"phaseAnimations.length===0 && getComputedStyle(document.getElementById('clock')).transform==='none'");
            // Mode changes are a local display preference, never a timing mutation.
            await WaitTrue(core,"timerMode==='up' && document.getElementById('timerLabel').textContent==='経過時間' && !document.getElementById('bar').hidden");
            // Verify the actual embedded Chromium CSS in each timer mode without
            // interfering with the existing keyboard/pointer handlers.
            await WaitTrue(core,"(()=>{const b=document.body, before=b.className;try{return ['','mini','mini micro'].every(mode=>{b.className='desktop-shell desktop-timer '+mode;return ['clock','timerLabel','bar','pause','finish','summary','again'].every(id=>getComputedStyle(document.getElementById(id)).userSelect==='none')&&getComputedStyle(document.getElementById('title')).userSelect==='text'&&getComputedStyle(document.getElementById('directValue')).userSelect==='text';});}finally{b.className=before;}})()");

            await core.ExecuteScriptAsync("window.tecModeTestRaw=localStorage.getItem(key);document.getElementById('clock').click()");
            await WaitTrue(core,"timerMode==='down' && localStorage.getItem(timerModeKey)==='down' && document.getElementById('timerLabel').textContent==='残り時間' && localStorage.getItem(key)===window.tecModeTestRaw");
            await core.ExecuteScriptAsync("document.getElementById('clock').click()");
            await WaitTrue(core,"timerMode==='up' && localStorage.getItem(timerModeKey)==='up' && localStorage.getItem(key)===window.tecModeTestRaw");
            await WaitTrue(core,"(()=>{const a=budgetGeometry(600000,0),b=budgetGeometry(600000,720000),c=budgetGeometry(600000,3600000);return a.within===0 && b.ratio===1.2 && b.over>0 && c.marker>0 && c.marker<20 && Math.abs(c.within+c.over-100)<0.001 && !budgetGeometry(null,1000).known;})()");
            if(!await AutoArchiveAsync())throw new IOException("active JSON mirror failed");
            using(var activeDoc=JsonDocument.Parse(File.ReadAllText(archive.CurrentPath)))
                if(activeDoc.RootElement.GetProperty("active").GetProperty("title").GetString()!="synthetic dual timer")throw new IOException("active JSON mirror contents");
            await OpenAnalysisAsync();
            if(analysis==null||analysis.FormBorderStyle!=FormBorderStyle.None||analysis.Region==null||!analysis.HasUnifiedChrome)throw new InvalidOperationException("rounded analysis shell");
            var second=analysis.View.CoreWebView2;
            await WaitTrue(second,"desktopRole==='analysis' && state.active?.title==='synthetic dual timer'");
            if(File.Exists(Path.Combine(AppContext.BaseDirectory,"assets","google-start.mjs")))
            {
                // Same Web files as the public page. Without settings: no button. With synthetic
                // settings: the button, the browser and the answer on 127.0.0.1 are exercised;
                // the login server does not exist, so the last step must fail politely.
                await WaitTrue(second,"document.readyState==='complete' && typeof connectAutoSync==='function'");
                if(CloudPilotPolicy.Read(Path.Combine(AppContext.BaseDirectory,"assets")).Login is not string login)
                    await WaitTrue(second,"document.getElementById('syncToggle').hidden && document.getElementById('syncPanel').hidden");
                else
                {
                    string? opened=null;openBrowser=url=>opened=url;
                    await WaitTrue(second,"!document.getElementById('syncToggle').hidden");
                    await WaitTrue(core,"document.getElementById('syncToggle').hidden");
                    await second.ExecuteScriptAsync("document.getElementById('syncToggle').click();document.querySelector('#syncPanel button.primary').click()");
                    for(int i=0;i<80&&opened==null;i++)await Task.Delay(100);
                    if(opened==null||!opened.StartsWith(login+"/login?",StringComparison.Ordinal))throw new InvalidOperationException("sign-in address");
                    var sent=System.Web.HttpUtility.ParseQueryString(new Uri(opened).Query);
                    using var browser=new System.Net.Http.HttpClient{Timeout=TimeSpan.FromSeconds(10)};
                    string page=await browser.GetStringAsync(sent["return_to"]+"?code="+new string('c',43)+"&state="+sent["state"]);
                    if(!page.Contains("アプリに戻ってください",StringComparison.Ordinal))throw new InvalidOperationException("sign-in answer page");
                    await WaitTrue(second,"document.getElementById('syncPanel').textContent.includes('ログインできませんでした')");
                    await WaitTrue(second,"!document.getElementById('syncPanel').hidden && Object.keys(localStorage).every(k=>!k.startsWith('google-login'))");
                    await second.ExecuteScriptAsync("document.getElementById('syncToggle').click()");
                }
            }
            else if(File.Exists(Path.Combine(AppContext.BaseDirectory,"assets","pilot-runtime.json"))){
                await WaitTrue(second,"typeof window.supabase?.createClient==='function' && document.getElementById('liveAuthPanel').hidden && document.getElementById('liveSyncReview').hidden");
                await WaitTrue(core,"document.getElementById('liveAuthPanel').hidden && document.getElementById('liveSyncReview').hidden");
            }
            await WaitTrue(second,"getComputedStyle(document.getElementById('analysisHeading')).userSelect!=='none'");
            await WaitTrue(second,"getComputedStyle(document.body).backgroundColor==="+JsonSerializer.Serialize(expectedSurface)+" && getComputedStyle(document.body).backgroundImage==='none'");
            await WaitTrue(core,"!document.getElementById('running').hidden && document.getElementById('historyPanel').hidden");
            await second.ExecuteScriptAsync("document.getElementById('retroToggle').click();document.getElementById('retroTitle').value='synthetic dual retro';document.getElementById('retroSave').click();");
            await WaitTrue(second,"!writerBusy && state.records.length===1");
            await WaitTrue(core,"!blocked && state.records.length===1 && !!state.active");
            // An open editor must not overwrite a record added by another view.
            await second.ExecuteScriptAsync("document.getElementById('retroToggle').click();document.getElementById('retroTitle').value='discarded synthetic draft';");
            await core.ExecuteScriptAsync("document.getElementById('mini').click()");
            for(int i=0;i<30&&!mini;i++)await Task.Delay(100);
            if(!mini)throw new InvalidOperationException("compact not entered");
            await WaitTrue(core,"(()=>{const g=document.querySelector('#bar .time-budget-track').getBoundingClientRect();return g.width>0&&g.height>0&&g.left>=0&&g.right<=innerWidth&&g.bottom<=innerHeight;})()");
            await CycleCompactAsync();
            await WaitTrue(core,"document.body.classList.contains('micro')");
            await WaitTrue(core,"(()=>{const g=document.querySelector('#bar .time-budget-track').getBoundingClientRect(),a=document.querySelector('#running .actions').getBoundingClientRect();return g.width>0&&g.height>0&&g.top>=a.bottom&&g.right<=innerWidth&&g.bottom<=innerHeight;})()");
            await WaitTrue(core,"getComputedStyle(document.querySelector('#pause .pause-icon')).display==='block' && getComputedStyle(document.querySelector('#pause .resume-icon')).display==='none' && getComputedStyle(document.querySelector('#finish .micro-icon')).display==='block'");
            await core.ExecuteScriptAsync("document.getElementById('pause').click()");
            await WaitTrue(core,"!writerBusy && state.active?.status==='paused' && document.getElementById('pause').getAttribute('aria-label')==='再開' && getComputedStyle(document.querySelector('#pause .resume-icon')).display==='block'");
            await core.ExecuteScriptAsync("document.getElementById('pause').click()");
            await WaitTrue(core,"!writerBusy && state.active?.status!=='paused' && document.getElementById('pause').getAttribute('aria-label')==='中断'");
            await core.ExecuteScriptAsync("document.getElementById('finish').click();");
            await WaitTrue(core,"!writerBusy && state.active===null && state.records.length===2");
            await WaitTrue(core,"document.body.dataset.timerPhase==='result'");
            await WaitTrue(core,"document.body.classList.contains('micro') && !document.getElementById('result').hidden && getComputedStyle(document.getElementById('again')).position==='fixed'");
            RefreshChrome(false);
            var resultCard=Bounds;var resultView=view.Bounds;
            await WaitTrue(core,"(()=>{const b=document.getElementById('again').getBoundingClientRect(),h=document.querySelector('#result .result-hero').getBoundingClientRect();return b.bottom<=innerHeight&&b.right<=innerWidth&&b.width>0&&b.height>0&&h.bottom<=b.top;})()");
            await WaitTrue(core,"(()=>{const g=document.querySelector('#result .time-budget-track').getBoundingClientRect(),b=document.getElementById('again').getBoundingClientRect();return g.width>0&&g.height>0&&g.left>=0&&g.right<=b.left&&g.bottom<=innerHeight;})()");
            RefreshChrome(true);
            if(Bounds!=resultCard||view.Bounds!=resultView||Opacity!=1)throw new InvalidOperationException("result hover changed viewport");
            await WaitTrue(core,"(()=>{const g=document.querySelector('#result .time-budget-track').getBoundingClientRect(),b=document.getElementById('again').getBoundingClientRect();return g.height>0&&g.right<=b.left&&g.bottom<=innerHeight&&b.bottom<=innerHeight;})()");
            RefreshChrome(false);
            await core.ExecuteScriptAsync("document.getElementById('again').click()");
            await WaitTrue(core,"!document.body.classList.contains('mini')&&!document.body.classList.contains('micro')&&!document.getElementById('setup').hidden");
            for(int i=0;i<30&&mini;i++)await Task.Delay(100);
            if(mini||micro||TopMost)throw new InvalidOperationException("next task did not restore normal size");
            if(runPlacement?.Mode!="micro"||placementStore.Load()?.Mode!="micro")throw new InvalidOperationException("running placement not retained");
            await WaitTrue(second,"blocked && desktopHasDraft()");
            await second.ExecuteScriptAsync("document.getElementById('retroSave').click();");
            await WaitTrue(second,"!writerBusy && blocked");
            await second.ExecuteScriptAsync("desktopRefresh(true)");
            await WaitTrue(second,"!blocked && state.active===null && state.records.length===2 && !desktopHasDraft()");
            if(!await AutoArchiveAsync())throw new IOException("JSON mirror failed");
            using var data=JsonDocument.Parse(File.ReadAllText(archive.CurrentPath));
            if(data.RootElement.GetProperty("records").GetArrayLength()!=2||data.RootElement.GetProperty("active").ValueKind!=JsonValueKind.Null)
                throw new IOException("JSON mirror contents");
            if(!await AutoArchiveAsync())throw new IOException("repeat mirror failed");
            using(var previous=JsonDocument.Parse(File.ReadAllText(Path.Combine(dataRoot,"records.previous.json"))))
                if(previous.RootElement.GetProperty("active").GetProperty("title").GetString()!="synthetic dual timer")throw new IOException("previous JSON snapshot");
            // Real WebView2 blob download, local folder only, no save dialog.
            await second.ExecuteScriptAsync("document.getElementById('json').click()");
            string exports=Path.Combine(dataRoot,"exports");
            string? exported=null;
            for(int i=0;i<80;i++){
                if(Directory.Exists(exports)){
                    var files=Directory.GetFiles(exports,"time-estimates-*.json");
                    if(files.Length==1){try{using var output=JsonDocument.Parse(File.ReadAllText(files[0]));if(output.RootElement.GetProperty("records").GetArrayLength()==2){exported=files[0];break;}}catch{}}
                }
                await Task.Delay(100);
            }
            if(exported==null)throw new IOException("local JSON export failed");
            // Update is an ordinary page in the same analysis form.
            analysis.ShowUpdates(null,()=>Task.FromResult(false),()=>Task.FromResult<string?>(null),null);
            if(analysis.Updates==null||!analysis.Updates.Visible||analysis.View.Visible||Application.OpenForms.Count!=2)
                throw new InvalidOperationException("inline update introduced a separate window");
            analysis.Updates.ReturnToAnalysis();
            if(analysis.Updates.Visible||!analysis.View.Visible||Application.OpenForms.Count!=2)
                throw new InvalidOperationException("inline update navigation");
            analysis.ShowUpdates(null,()=>Task.FromResult(false),()=>Task.FromResult<string?>(null),null);
            await analysis.Updates.CancelAndWaitAsync();
            closingAnalysis=true;analysis.Close();
            if(Application.OpenForms.Count!=1)throw new InvalidOperationException("update window remained resident");
            // Use an additional task only after the original archive assertions.
            await core.ExecuteScriptAsync("document.getElementById('title').value='synthetic next placement';document.getElementById('directValue').value='5';document.getElementById('form').requestSubmit()");
            await WaitTrue(core,"!writerBusy && state.active?.title==='synthetic next placement' && document.body.classList.contains('micro')");
            if(!micro||!TopMost||runPlacement?.Mode!="micro")throw new InvalidOperationException("next start did not restore micro");
            await core.ExecuteScriptAsync("document.getElementById('finish').click()");
            await WaitTrue(core,"!writerBusy && state.active===null && state.records.length===3");
            await core.ExecuteScriptAsync("document.getElementById('again').click();openWorksets()");
            await WaitTrue(core,"worksetsOpen && !!document.getElementById('ws-new') && !writerBusy");
            await core.ExecuteScriptAsync("""
                document.getElementById('ws-new').click();
                for(const [id,value] of [['ws-title','synthetic set'],['ws-paste','synthetic first\t5\nsynthetic second\t']]){
                  const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
                }
                document.getElementById('ws-preview').click();
                document.getElementById('ws-confirm').click();
                """);
            await WaitTrue(core,"!!document.querySelector('#ws-items [data-act=select]') && !writerBusy");
            await core.ExecuteScriptAsync("document.querySelector('#ws-items [data-act=select]').click()");
            await WaitTrue(core,"!!worksetDraft && !worksetsOpen && state.active===null && document.getElementById('directValue').value==='5'");
            await core.ExecuteScriptAsync("document.getElementById('form').requestSubmit()");
            await WaitTrue(core,"!writerBusy && state.active?.title==='synthetic first' && state.active.initialEstimateMs===300000");
            await WaitTrue(core,"(()=>{const s=JSON.parse(localStorage.getItem(W.KEY));return s.intent===null && s.links.length===1 && s.links[0].recordId===state.active.id;})()");
            await core.ExecuteScriptAsync("document.getElementById('finish').click()");
            await WaitTrue(core,"!writerBusy && state.active===null && state.records.length===4");
            await core.ExecuteScriptAsync("document.getElementById('again').click()");
            await WaitTrue(core,"worksetsOpen && document.getElementById('ws-count')?.textContent.includes('1 / 2')");
            await WaitTrue(core,"prepareUpdateBackup().ok===false");
            await core.ExecuteScriptAsync("document.querySelector('#ws-items [data-act=select]').click()");
            await WaitTrue(core,"!!worksetDraft && state.active===null && document.getElementById('title').value==='synthetic second' && document.getElementById('directValue').value===''");
            await core.ExecuteScriptAsync("document.getElementById('form').requestSubmit()");
            await WaitTrue(core,"!writerBusy && state.active?.title==='synthetic second' && state.active.initialEstimateMs===null");
            await core.ExecuteScriptAsync("document.getElementById('finish').click()");
            await WaitTrue(core,"!writerBusy && state.active===null && state.records.length===5");
            await core.ExecuteScriptAsync("document.getElementById('again').click()");
            await WaitTrue(core,"worksetsOpen && document.getElementById('ws-count')?.textContent.includes('2 / 2')");
            await core.ExecuteScriptAsync("document.getElementById('worksetsClose').click()");
            await WaitTrue(core,"!writerBusy && !worksetsOpen && prepareUpdateBackup().ok===true && !!prepareUpdateBackup().worksetsBackup");
            if(!await AutoArchiveAsync())throw new IOException("worksets backup failed");
            var snapshot=await ReadUpdateBackupAsync(core);
            if(snapshot.Backup==null||snapshot.WorksetsBackup==null||File.ReadAllText(worksetsArchive.CurrentPath)!=snapshot.WorksetsBackup)
                throw new IOException("worksets backup mismatch");
            using(var ws=JsonDocument.Parse(snapshot.WorksetsBackup))
                if(ws.RootElement.GetProperty("worksets").GetProperty("links").GetArrayLength()!=2||
                   ws.RootElement.GetProperty("timer").GetProperty("records").GetArrayLength()!=5)
                    throw new IOException("worksets backup contents");
            await OpenAnalysisAsync();
            if(analysis==null)throw new IOException("analysis unavailable");
            await WaitTrue(analysis.View.CoreWebView2,"prepareUpdateBackup().ok===true");
            if(await ReadUpdateBackupAsync(analysis.View.CoreWebView2)!=snapshot)throw new IOException("paired snapshot mismatch");
            closingAnalysis=true;analysis.Close();
            await WaitTrue(core,"(()=>{const s=JSON.parse(localStorage.getItem(W.KEY));return s.intent===null && s.links.length===2 && new Set(s.links.map(l=>l.recordId)).size===2 && s.links.every(l=>state.records.some(r=>r.id===l.recordId));})()");
            ExitCode=0;Close();
        }
        catch(Exception e){Fail(e.Message);}
    }

    private void Fail(string reason)
    {
        ExitCode = 1;
        if (!smoke) MessageBox.Show("起動・動作確認に失敗しました。\n" + reason, "時間チェッカー");
        else Program.ReportSmokeFailure(reason);
        Close();
    }

    private async Task<(string? Backup, string Reason, string? WorksetsBackup)> ReadUpdateBackupAsync(CoreWebView2 core)
    {
        using var result = JsonDocument.Parse(await core.ExecuteScriptAsync("prepareUpdateBackup()"));
        var value = result.RootElement;
        if (value.GetProperty("ok").GetBoolean())
            return (value.GetProperty("backup").GetString(), "",value.TryGetProperty("worksetsBackup",out var ws)&&ws.ValueKind==JsonValueKind.String?ws.GetString():null);
        return (null, value.GetProperty("reason").GetString() ?? "保存状態を確認してください。",null);
    }

    private static void WriteNewBackup(string path, string content)
    {
        // Never overwrite a selected existing file, even if it appeared after
        // the save dialog. Verify durable file contents before exit handoff.
        var bytes = new UTF8Encoding(false, true).GetBytes(content);
        using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            stream.Write(bytes);
            stream.Flush(flushToDisk: true);
        }
        if (!File.ReadAllBytes(path).AsSpan().SequenceEqual(bytes))
            throw new IOException("バックアップの読戻しが一致しません。");
    }

    private async Task ShowInlineUpdateAsync()
    {
        if(updateBusy||closeCheck||IsDisposed)return;
        if(analysis==null)await OpenAnalysisAsync();
        if(analysis is {IsDisposed:false} a)
        {
            a.ShowUpdates(inlineUpdate,ApplyInlineUpdateAsync,CheckOnlineUpdateReadyAsync,Environment.GetEnvironmentVariable("TEC_INLINE_UPDATE_RESULT"));
            a.Updates?.StartOnline();
        }
    }
    private async Task<string?> CheckOnlineUpdateReadyAsync()
    {
        if(closeCheck||updateBusy||IsDisposed||!ready||analysisOpening)return "現在は更新できません。";
        var first=await ReadUpdateBackupAsync(view.CoreWebView2);
        if(first.Backup is null)return first.Reason;
        if(analysis is {IsDisposed:false} a){
            var other=await ReadUpdateBackupAsync(a.View.CoreWebView2);
            if(other.Backup is null)return other.Reason;
            if(other!=first)return "2つの画面の記録を再確認してください。";
        }
        return null;
    }
    private async Task<bool> ApplyInlineUpdateAsync()
    {
        if(updateBusy||closeCheck||IsDisposed||inlineUpdate?.Prepared!=true)return false;
        updateBusy=true;
        var a=analysis;
        IWin32Window owner=a is {IsDisposed:false}?a:this;
        try
        {
            var first=await ReadUpdateBackupAsync(view.CoreWebView2);
            if(first.Backup is null){MessageBox.Show(owner,first.Reason,"更新前の確認");return false;}
            if(a is {IsDisposed:false})
            {
                var other=await ReadUpdateBackupAsync(a.View.CoreWebView2);
                if(other.Backup is null||other!=first)
                {MessageBox.Show(owner,other.Backup is null?other.Reason:"2つの画面の記録を再確認してください。","更新前の確認");return false;}
            }
            // The explicit Update button authorizes this verified restart handoff.
            Enabled=false;if(a is {IsDisposed:false})a.Enabled=false;
            archiveTimer.Stop();
            for(int i=0;i<15&&archiveBusy;i++)await Task.Delay(100);
            var current=await ReadUpdateBackupAsync(view.CoreWebView2);
            if(current!=first)throw new IOException("記録が変わりました。再確認してください。");
            if(a is {IsDisposed:false} && (await ReadUpdateBackupAsync(a.View.CoreWebView2))!=first)
                throw new IOException("分析画面の記録が変わりました。");
            string folder=Path.Combine(dataRoot,"backups");
            DesktopArchive.SafeDirectory(folder);
            string file=Path.Combine(folder,"before-update-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N")+".json");
            WriteNewBackup(file,first.Backup);
            if(first.WorksetsBackup!=null){
                WorksetsArchive.Validate(first.WorksetsBackup);
                WriteNewBackup(Path.ChangeExtension(file,"worksets.json"),first.WorksetsBackup);
            }
            else if(worksetsArchive.HasExisting)throw new IOException("作業セットの元データを復旧してから更新してください。");
            if(!await AutoArchiveAsync(true)||(await ReadUpdateBackupAsync(view.CoreWebView2))!=first)
                throw new IOException("バックアップの再確認に失敗しました。");
            if(a is {IsDisposed:false} && (await ReadUpdateBackupAsync(a.View.CoreWebView2))!=first)
                throw new IOException("分析画面の記録が変わりました。");
            inlineUpdate.RequestApply();
            closingApproved=true;
            if(a is {IsDisposed:false}){closingAnalysis=true;a.Close();}
            ExitCode=UpdateRequestExit;Close();return true;
        }
        catch(Exception e)
        {
            if(!IsDisposed){inlineUpdate.ClearRequest();MessageBox.Show(owner,"更新を開始しませんでした。\n"+e.Message,"更新前の確認",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
            return false;
        }
        finally
        {
            updateBusy=false;
            if(!IsDisposed&&!closingApproved){Enabled=true;if(a is {IsDisposed:false})a.Enabled=true;archiveTimer.Start();}
        }
    }

    private async Task UpdateRequestSmokeAsync(CoreWebView2 core)
    {
        try
        {
            var initial = await ReadUpdateBackupAsync(core);
            if (initial.Backup is null) throw new InvalidOperationException("empty backup");
            var started = await core.ExecuteScriptAsync("""
                (() => {
                    document.getElementById("title").value="synthetic update";
                    document.querySelector("[data-min='5']").click();
                    document.getElementById("form").requestSubmit();
                    return prepareUpdateBackup().ok===false;
                })()
                """);
            if (started != "true") throw new InvalidOperationException("active update guard");
            var finished = await core.ExecuteScriptAsync("""
                (() => {
                    document.getElementById("finish").click();
                    return prepareUpdateBackup().ok===true;
                })()
                """);
            if (finished != "true") throw new InvalidOperationException("completed backup");
            var snapshot = await ReadUpdateBackupAsync(core);
            if (snapshot.Backup is null) throw new InvalidOperationException("missing backup");
            using (var data = JsonDocument.Parse(snapshot.Backup))
            {
                var records = data.RootElement.GetProperty("records");
                if (records.GetArrayLength()!=1 || records[0].GetProperty("title").GetString()!="synthetic update")
                    throw new InvalidOperationException("wrong backup data");
            }
            var path = Path.Combine(dataRoot, "synthetic-update-backup.json");
            WriteNewBackup(path, snapshot.Backup);
            bool refused = false;
            try { WriteNewBackup(path, "different"); }
            catch (IOException) { refused = true; }
            if (!refused || File.ReadAllText(path)!=snapshot.Backup)
                throw new InvalidOperationException("overwrite guard");
            var after = await ReadUpdateBackupAsync(core);
            if (after.Backup != snapshot.Backup) throw new InvalidOperationException("backup changed");
            ExitCode = UpdateRequestExit;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }

    private static async Task WorksetWait(CoreWebView2 core,string js)
    {
        for(int i=0;i<100;i++){if(await core.ExecuteScriptAsync(js)=="true")return;await Task.Delay(100);}
        throw new InvalidOperationException("worksets restart assertion: "+js);
    }

    private async Task WorksetsRestartStartAsync(CoreWebView2 core)
    {
        try{
            // This path is only reachable with a validated temporary restart profile.
            // Emulate a successful timer write followed by a failed sidecar link write.
            await WorksetWait(core,"!writerBusy && worksetsEnabled && raw===null && localStorage.getItem(W.KEY)===null");
            await core.ExecuteScriptAsync("""
                withWriter(()=>{
                    const now=Date.now(),s=W.createSet(W.empty(),{setId:'fixture-set',title:'synthetic rollback set',rows:[{title:'synthetic restart',estimateMinutes:5}],itemIds:['fixture-item'],now});
                    const sRaw=writeWorksets(null,s),id='fixture-record';
                    const request={setId:'fixture-set',itemId:'fixture-item',recordId:id,operationId:'fixture-op',startedAt:now,adoptedEstimateMs:300000,expectedRevision:s.revision};
                    const prepared=W.prepare(s,state,request);
                    writeWorksets(sRaw,prepared);
                    const active=C.start(id,'synthetic restart',300000,now,Intl.DateTimeFormat().resolvedOptions().timeZone,new Date(now).getTimezoneOffset());
                    if(!save({...state,active}))throw Error('fixture timer write');
                    render();
                });
                """);
            await WorksetWait(core,"!writerBusy && state.active?.id==='fixture-record' && JSON.parse(localStorage.getItem(W.KEY)).intent!==null");
            await core.ExecuteScriptAsync("document.getElementById('pause').click()");
            await WorksetWait(core,"!writerBusy && state.active?.status==='paused' && state.active.events.length===2");
            if(!await AutoArchiveAsync())throw new IOException("fixture backup failed");
            using(var saved=JsonDocument.Parse(File.ReadAllText(worksetsArchive.CurrentPath)))
                if(saved.RootElement.GetProperty("worksets").GetProperty("intent").ValueKind!=JsonValueKind.Object)
                    throw new IOException("prepared journal missing");
            await Task.Delay(1200);
            ExitCode=0;Close();
        }catch(Exception e){Fail(e.Message);}
    }

    private async Task WorksetsRestartVerifyAsync(CoreWebView2 core)
    {
        try{
            // Older executable completed the linked timer without knowing about the sidecar.
            // New startup must reconcile the prepared journal using the existing record ID.
            await WorksetWait(core,"!writerBusy && state.active===null && state.records.length===1 && state.records[0].id==='fixture-record' && JSON.parse(localStorage.getItem(W.KEY)).intent===null && JSON.parse(localStorage.getItem(W.KEY)).links.length===1");
            await WorksetWait(core,"W.summarize(JSON.parse(localStorage.getItem(W.KEY)),state,'fixture-set').done===1");
            using(var old=JsonDocument.Parse(File.ReadAllText(worksetsArchive.CurrentPath)))
                if(old.RootElement.GetProperty("worksets").GetProperty("intent").ValueKind!=JsonValueKind.Object)throw new IOException("old backup changed by rollback");
            if(!await AutoArchiveAsync())throw new IOException("recovered backup failed");
            var snapshot=await ReadUpdateBackupAsync(core);
            if(snapshot.Backup==null||snapshot.WorksetsBackup==null||File.ReadAllText(worksetsArchive.CurrentPath)!=snapshot.WorksetsBackup)
                throw new IOException("recovered bundle mismatch");
            // Test missing-sidecar restore through the real preview/confirm UI, using
            // synthetic data in this disposable profile only. Preserve timer raw exactly.
            await core.ExecuteScriptAsync("window.fixtureTimerRaw=localStorage.getItem(key);withWriter(()=>localStorage.removeItem(W.KEY))");
            await WorksetWait(core,"!writerBusy && localStorage.getItem(W.KEY)===null");
            if(await AutoArchiveAsync())throw new IOException("missing sidecar must not replace backup");
            if(File.ReadAllText(worksetsArchive.CurrentPath)!=snapshot.WorksetsBackup)throw new IOException("backup overwritten");
            await core.ExecuteScriptAsync("openWorksets()");
            await WorksetWait(core,"worksetsOpen && !!document.getElementById('ws-new')");
            await core.ExecuteScriptAsync("(()=>{const d=new DataTransfer();d.items.add(new File(["+JsonSerializer.Serialize(snapshot.WorksetsBackup)+"],'worksets.local.json',{type:'application/json'}));const input=document.getElementById('wsRestoreFile');document.getElementById('wsRecovery').open=true;input.files=d.files;input.dispatchEvent(new Event('change'));document.getElementById('wsRestorePreview').click();})()");
            await WorksetWait(core,"!!wsRestorePlan && !document.getElementById('wsRestoreApply').disabled && localStorage.getItem(W.KEY)===null");
            await core.ExecuteScriptAsync("document.getElementById('wsRestoreApply').click()");
            await WorksetWait(core,"!writerBusy && wsRestorePlan===null && !!localStorage.getItem(W.KEY) && localStorage.getItem(key)===window.fixtureTimerRaw && W.summarize(JSON.parse(localStorage.getItem(W.KEY)),state,'fixture-set').done===1");
            await core.ExecuteScriptAsync("document.getElementById('worksetsClose').click()");
            await WorksetWait(core,"!worksetsOpen && prepareUpdateBackup().ok===true");
            if(!await AutoArchiveAsync()||await ReadUpdateBackupAsync(core)!=snapshot)throw new IOException("restored backup differs");
            ExitCode=0;Close();
        }catch(Exception e){Fail(e.Message);}
    }

    private async Task RestartStartAsync(CoreWebView2 core)
    {
        try
        {
            var check = await core.ExecuteScriptAsync("""
                (() => {
                    if (localStorage.getItem("time-estimate-checker.v1")) return false;
                    document.getElementById("title").value="synthetic restart";
                    document.querySelector("[data-min='5']").click();
                    document.getElementById("form").requestSubmit();
                    document.getElementById("pause").click();
                    const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                    return s.active.title==="synthetic restart" && s.active.status==="paused" && s.active.events.length===2;
                })()
                """);
            if (check != "true") throw new InvalidOperationException("restart fixture start");
            // Give Chromium a normal opportunity to flush its localStorage database.
            await Task.Delay(1200);
            ExitCode = 0;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }

    private async Task RestartFinishAsync(CoreWebView2 core)
    {
        try
        {
            var check = await core.ExecuteScriptAsync("""
                (() => {
                    const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                    if (!s?.active || s.active.title!=="synthetic restart" || s.active.status!=="paused" ||
                        s.active.initialEstimateMs!==300000 || s.active.events.length!==2 ||
                        document.getElementById("running").hidden || document.getElementById("pause").textContent!=="再開") return false;
                    document.getElementById("pause").click();
                    document.getElementById("finish").click();
                    const done=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                    const r=done.records[0];
                    return done.active===null && done.records.length===1 && r.title==="synthetic restart" &&
                        r.initialEstimateMs===300000 && r.events.map(e=>e.type).join(",")==="start,pause,resume,complete" &&
                        r.paused>0 && r.wall===r.active+r.paused;
                })()
                """);
            if (check != "true") throw new InvalidOperationException("restart restore/finish");
            ExitCode = 0;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }

    private async Task SmokeAsync(CoreWebView2 core)
    {
        try
        {
            var check = await core.ExecuteScriptAsync("""
                (() => {
                  if (!document.getElementById("form") || !document.getElementById("finish")) return false;
                  document.getElementById("title").value="synthetic smoke";
                  document.querySelector("[data-min='5']").click();
                  document.getElementById("form").requestSubmit();
                  const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                  document.getElementById("mini").click();
                  return s.active.title==="synthetic smoke" && s.active.initialEstimateMs===300000;
                })()
                """);
            if (check != "true") throw new InvalidOperationException("start/storage");
            for (int i = 0; i < 30 && !TopMost; i++) await Task.Delay(100);
            if (!TopMost || !mini) throw new InvalidOperationException("mini pin");
            RefreshChrome(false);
            var cardBefore=Bounds;var viewportBefore=view.Bounds;
            if(ChromeShown)throw new InvalidOperationException("mini menu did not hide");
            RefreshChrome(true);
            if(!ChromeShown||Bounds!=cardBefore||view.Bounds!=viewportBefore||ChromePaletteBounds.IntersectsWith(Bounds))throw new InvalidOperationException("detached palette changed card or overlaps");
            RefreshChrome(false);
            if(Bounds!=cardBefore||view.Bounds!=viewportBefore)throw new InvalidOperationException("palette hide changed card");
            await CycleCompactAsync();
            if(!micro||ClientSize.Width>LogicalSize(190,96).Width||ClientSize.Height>LogicalSize(190,96).Height)throw new InvalidOperationException("micro size");
            if(await core.ExecuteScriptAsync("document.body.classList.contains('micro')")!="true")throw new InvalidOperationException("micro layout");
            RefreshChrome(false);
            if(Opacity!=1)throw new InvalidOperationException("micro card alpha must be stable");
            var microBounds=Bounds;var microView=view.Bounds;
            RefreshChrome(true);
            if(Opacity!=1||Bounds!=microBounds||view.Bounds!=microView||!ChromeShown)throw new InvalidOperationException("micro hover changed card");
            RefreshChrome(false);
            var finish = await core.ExecuteScriptAsync("""
                (() => {
                  document.getElementById("finish").click();
                  const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                  return s.active===null && s.records.length===1 && s.records[0].title==="synthetic smoke";
                })()
                """);
            if (finish != "true") throw new InvalidOperationException("finish/storage");
            for (int i = 0; i < 30 && TopMost; i++) await Task.Delay(100);
            if (TopMost || mini || Opacity!=1) throw new InvalidOperationException("restore window");
            ExitCode = 0;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }
}

internal sealed class AnalysisWindow : RoundedWindow
{
    internal WebView2 View { get; }=new();
    internal InlineUpdatePanel? Updates {get;private set;}
    internal void ShowUpdates(InlineUpdate? controller,Func<Task<bool>> apply,Func<Task<string?>> preflight,string? result)
    {
        if(Updates==null){Updates=new InlineUpdatePanel(controller,apply,preflight,()=>{Updates!.Hide();View.Show();},result);AddContent(Updates);}
        View.Hide();Updates.Show();Updates.BringToFront();
    }
    internal AnalysisWindow(Action openFolder,Action? update):base("履歴・分析")
    {
        ClientSize=new Size(860,700);
        MinimumSize=new Size(340,320);
        AddChrome("記録","自動保存した記録フォルダーを開く",openFolder,"folder");
        if(update!=null)AddChrome("更新","最新版に更新して再起動",update,"update");
        AddContent(View);
    }
}
