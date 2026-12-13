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
        bool smoke = mode is "--smoke-test" or "--af-update-smoke" or "--smoke-restart-start" or "--smoke-restart-finish" or "--af-update-request-smoke";
        bool restart = mode is "--smoke-restart-start" or "--smoke-restart-finish";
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
            return 1;
        }
        finally
        {
            // Only the isolated, randomly named smoke profile is eligible for cleanup.
            if (smoke && !restart) { try { Directory.Delete(root, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
        }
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

internal sealed class TimerWindow : Form
{
    private const string Origin = "https://time-estimate-checker.local/";
    private const string Page = Origin + "index.html";
    private readonly WebView2 view = new() { Dock = DockStyle.Fill };
    private readonly string dataRoot;
    private readonly bool smoke;
    private readonly string mode;
    private readonly System.Windows.Forms.Timer smokeDeadline = new() { Interval = 20000 };
    private Rectangle normalBounds;
    private bool mini;
    private bool ready;
    private bool updateBusy;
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
            var relative = Path.GetRelativePath(versions, AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar));
            return System.Text.RegularExpressions.Regex.IsMatch(relative, @"\A[0-9]+\.[0-9]+\.[0-9]+\z");
        }
        catch { return false; }
    }
    public int ExitCode { get; private set; }

    public TimerWindow(string root, string smokeMode)
    {
        dataRoot = root;
        mode = smokeMode;
        smoke = mode.Length != 0;
        ExitCode = smoke ? 1 : 0;
        Text = "時間の見積もりの甘さチェッカー";
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(420, 620);
        MinimumSize = new Size(310, 260);
        Controls.Add(view);
        Shown += async (_, _) =>
        {
            if (smoke) { smokeDeadline.Tick += (_, _) => Fail("smoke timeout"); smokeDeadline.Start(); }
            await InitializeAsync();
        };
        FormClosed += (_, _) => smokeDeadline.Dispose();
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
                        case "update:request":
                            if (!smoke && IsManagedEvaluationPayload()) _ = RequestUpdateAsync(core);
                            break;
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
                if (smoke)
                {
                    if (mode == "--smoke-restart-start") await RestartStartAsync(core);
                    else if (mode == "--smoke-restart-finish") await RestartFinishAsync(core);
                    else if (mode == "--af-update-request-smoke") await UpdateRequestSmokeAsync(core);
                    else await SmokeAsync(core);
                }
                else if (IsManagedEvaluationPayload())
                {
                    await core.ExecuteScriptAsync("""
                        (() => {
                            const archive = document.getElementById("archive");
                            if (!archive || document.getElementById("desktopUpdateRequest")) return;
                            const section = document.createElement("div");
                            section.className = "dash-card";
                            const heading = document.createElement("h3");
                            heading.textContent = "Windows版の更新";
                            const note = document.createElement("p");
                            note.className = "history-note";
                            note.textContent = "記録をバックアップしてから更新画面を開きます。自動で通信・更新はしません。";
                            const button = document.createElement("button");
                            button.id = "desktopUpdateRequest";
                            button.type = "button";
                            button.textContent = "バックアップして更新画面へ";
                            button.addEventListener("click", () => window.chrome.webview.postMessage("update:request"));
                            section.append(heading, note, button);
                            archive.append(section);
                        })()
                        """);
                }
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

    private async Task<(string? Backup, string Reason)> ReadUpdateBackupAsync(CoreWebView2 core)
    {
        using var result = JsonDocument.Parse(await core.ExecuteScriptAsync("prepareUpdateBackup()"));
        var value = result.RootElement;
        if (value.GetProperty("ok").GetBoolean())
            return (value.GetProperty("backup").GetString(), "");
        return (null, value.GetProperty("reason").GetString() ?? "保存状態を確認してください。");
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

    private async Task RequestUpdateAsync(CoreWebView2 core)
    {
        if (updateBusy || IsDisposed) return;
        updateBusy = true;
        try
        {
            var snapshot = await ReadUpdateBackupAsync(core);
            if (snapshot.Backup is null)
            {
                MessageBox.Show(this, snapshot.Reason, "更新前の確認", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (MessageBox.Show(this,
                "計測記録と予測記録を新しいJSONファイルに保存し、このアプリを閉じて更新画面へ戻ります。続けますか？",
                "更新前の確認", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            using var dialog = new SaveFileDialog
            {
                Title = "更新前のバックアップ",
                Filter = "JSONファイル (*.json)|*.json",
                DefaultExt = "json",
                AddExtension = true,
                FileName = "time-estimates-before-update-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".json",
                OverwritePrompt = true
            };
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            var current = await ReadUpdateBackupAsync(core);
            if (current.Backup != snapshot.Backup)
                throw new InvalidOperationException("保存内容が変わりました。もう一度確認してください。");
            WriteNewBackup(dialog.FileName, snapshot.Backup);
            var after = await ReadUpdateBackupAsync(core);
            if (after.Backup != snapshot.Backup)
                throw new InvalidOperationException("保存内容が変わりました。更新を中止しました。");
            ExitCode = UpdateRequestExit;
            Close();
        }
        catch (Exception e)
        {
            if (!IsDisposed) MessageBox.Show(this, "更新を開始しませんでした。\n" + e.Message, "更新前の確認",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally { updateBusy = false; }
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
            // Only the generated AI release candidate exposes these controls.
            if (await core.ExecuteScriptAsync("Boolean(document.getElementById('aiBridgeBundle'))") == "true")
            {
                var ai = await core.ExecuteScriptAsync("""
                    (() => {
                      const $=id=>document.getElementById(id);
                      if (!$("aiDraftToggle")?.onclick || !isolatedDesktop) return false;
                      $("historyToggle").click();$("aiDraftToggle").click();
                      $("aiDraftGuide").click();
                      if (!$("aiDraftGuideText").value.includes("tec.retrospective-draft")) return false;
                      $("aiDraftInput").value=JSON.stringify({contract_version:"0.1",app_id:"time-estimate-checker",schema_id:"tec.retrospective-draft",schema_version:"0.1",operation:"create_draft",payload:{kind:"retrospective",title:"synthetic AI",start:"2024-01-02T14:10:00+09:00",end:"2024-01-02T14:40:00+09:00",zone:"Asia/Tokyo",time_precision:"exact"}});
                      $("aiDraftPreview").click();
                      if ($("aiDraftConfirm").disabled) return false;
                      $("aiDraftConfirm").click();
                      const s=JSON.parse(localStorage.getItem("time-estimate-checker.v1"));
                      return s.active===null && s.records.length===2 && s.records[0].title==="synthetic AI" && s.aiDraftReceipts.length===1 && s.aiDraftReceipts[0].recordId===s.records[0].id;
                    })()
                    """);
                if (ai != "true") throw new InvalidOperationException("AI WebView2 save");
                var aiBackup = await core.ExecuteScriptAsync("""
                    (() => {
                      document.getElementById("aiDraftToggle").click();
                      const b=prepareUpdateBackup();
                      return b.ok && JSON.parse(b.backup).aiDraftReceipts.length===1;
                    })()
                    """);
                if (aiBackup != "true") throw new InvalidOperationException("AI WebView2 backup");
            }
            ExitCode = 0;
            Close();
        }
        catch (Exception e) { Fail(e.Message); }
    }
}
