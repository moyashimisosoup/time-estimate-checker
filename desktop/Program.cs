using System.Drawing;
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
        bool smoke = args.SequenceEqual(new[] { "--smoke-test" });
        if (args.Length != 0 && !smoke) return 2;
        string sid = WindowsIdentity.GetCurrent().User?.Value ?? "unknown";
        string root = smoke
            ? Path.Combine(Path.GetTempPath(), "TimeEstimateChecker-smoke-" + Guid.NewGuid().ToString("N"))
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TimeEstimateChecker", "data");
        using var mutex = new Mutex(true, @"Local\TimeEstimateChecker-" + sid + (smoke ? "-smoke" : ""), out bool first);
        if (!first)
        {
            if (!smoke) MessageBox.Show("すでに起動しています。", "時間の見積もりの甘さチェッカー");
            return 3;
        }
        try
        {
            Directory.CreateDirectory(root);
            using var form = new TimerWindow(root, smoke);
            Application.Run(form);
            return form.ExitCode;
        }
        catch (Exception e)
        {
            if (!smoke) MessageBox.Show("起動できませんでした。WebView2 Runtimeを確認してください。\n" + e.Message, "起動エラー");
            return 1;
        }
        finally
        {
            // Only the isolated, randomly named smoke profile is eligible for cleanup.
            if (smoke) { try { Directory.Delete(root, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
        }
    }
}

internal sealed class TimerWindow : Form
{
    private const string Origin = "https://time-estimate-checker.local/";
    private const string Page = Origin + "index.html";
    private readonly WebView2 view = new() { Dock = DockStyle.Fill };
    private readonly string dataRoot;
    private readonly bool smoke;
    private Rectangle normalBounds;
    private bool mini;
    private bool ready;
    public int ExitCode { get; private set; }

    public TimerWindow(string root, bool isSmoke)
    {
        dataRoot = root;
        smoke = isSmoke;
        ExitCode = smoke ? 1 : 0;
        Text = "時間の見積もりの甘さチェッカー";
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(420, 620);
        MinimumSize = new Size(310, 260);
        Controls.Add(view);
        Shown += async (_, _) => await InitializeAsync();
    }

    private bool IsPage(string? url) => string.Equals(url, Page, StringComparison.Ordinal);
    private Size LogicalSize(int w, int h) => new((int)Math.Round(w * DeviceDpi / 96d), (int)Math.Round(h * DeviceDpi / 96d));

    private void SetMini(bool value)
    {
        if (mini == value) return;
        if (value)
        {
            if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
            normalBounds = Bounds;
            mini = true;
            TopMost = true;
            Text = "時間チェッカー";
            MinimumSize = LogicalSize(305, 230);
            ClientSize = LogicalSize(320, 240);
        }
        else
        {
            mini = false;
            TopMost = false;
            Text = "時間の見積もりの甘さチェッカー";
            MinimumSize = LogicalSize(310, 260);
            Bounds = normalBounds;
        }
        var area = Screen.FromRectangle(Bounds).WorkingArea;
        Location = new Point(Math.Clamp(Left, area.Left, Math.Max(area.Left, area.Right - Width)),
            Math.Clamp(Top, area.Top, Math.Max(area.Top, area.Bottom - Height)));
    }

    private async Task InitializeAsync()
    {
        try
        {
            var assets = Path.Combine(AppContext.BaseDirectory, "assets");
            if (!File.Exists(Path.Combine(assets, "index.html"))) throw new IOException("内蔵HTMLがありません。");
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(dataRoot, "webview2"));
            await view.EnsureCoreWebView2Async(env);
            var core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = true;
            core.Settings.AreDefaultScriptDialogsEnabled = false;
            core.SetVirtualHostNameToFolderMapping("time-estimate-checker.local", assets, CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, e) => { if (!IsPage(e.Uri)) e.Cancel = true; };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, e) =>
            {
                if (IsPage(e.Request.Uri) || e.Request.Uri.StartsWith("blob:" + Origin, StringComparison.Ordinal)) return;
                e.Response = env.CreateWebResourceResponse(null, 403, "Blocked", "");
            };
            core.WebMessageReceived += (_, e) =>
            {
                if (!IsPage(e.Source)) return;
                try
                {
                    switch (e.TryGetWebMessageAsString())
                    {
                        case "mini:on": SetMini(true); break;
                        case "mini:off": SetMini(false); break;
                    }
                }
                catch (ArgumentException) { }
            };
            // Only the local page can ask the host to change its own window size.
            await core.AddScriptToExecuteOnDocumentCreatedAsync("""
                document.addEventListener("DOMContentLoaded", () => {
                    const send = () => window.chrome.webview.postMessage(document.body.classList.contains("mini") ? "mini:on" : "mini:off");
                    new MutationObserver(send).observe(document.body, {attributes:true, attributeFilter:["class"]});
                    send();
                });
                """);
            core.NavigationCompleted += async (_, e) =>
            {
                if (ready) return;
                if (!e.IsSuccess) { Fail("内蔵画面を読み込めませんでした。"); return; }
                ready = true;
                if (smoke) await SmokeAsync(core);
            };
            core.Navigate(Page);
        }
        catch (Exception e) { Fail(e.Message); }
    }

    private void Fail(string reason)
    {
        ExitCode = 1;
        if (!smoke) MessageBox.Show("起動・動作確認に失敗しました。\n" + reason, "時間チェッカー");
        Close();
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
            var finish = await core.ExecuteScriptAsync("""
                (() => {
                  document.getElementById("finish").click();
                  const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                  return s.active===null && s.records.length===1 && s.records[0].title==="synthetic smoke";
                })()
                """);
            if (finish != "true") throw new InvalidOperationException("finish/storage");
            for (int i = 0; i < 30 && TopMost; i++) await Task.Delay(100);
            if (TopMost || mini) throw new InvalidOperationException("restore window");
            ExitCode = 0;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }
}
