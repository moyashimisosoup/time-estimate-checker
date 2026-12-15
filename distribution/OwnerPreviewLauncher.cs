// APP-038 owner-only unsigned OFFLINE preview. Never used by a signed channel.
// The reviewed AF worker performs the trusted-digest, version, ZIP, lock and
// health checks; this small native entry only supplies explicit user intent.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyFileVersion("0.6.12.0")]
internal static class OwnerPreviewLauncher
{
    const string Id = "timeestimatechecker-preview";
    const string Guid = "dd14f6d9-3499-44ca-aa25-3b4169d7d12d";
    const string Caption = "時間の見積もりの甘さチェッカー（評価版）";
    const int UpdateRequest = 44881;
    static readonly string Dir = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Profile = Path.Combine(Dir, "app-dist.json");
    static readonly string Worker = Path.Combine(Dir, "af-update-worker.exe");
    static readonly string Feed = Path.Combine(Dir, "af-preview-feed.exe");
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Id, "managed");
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1048576, RecursionLimit = 16 };

    static string Q(string value)
    {
        if (value.IndexOf('"') >= 0 || value.EndsWith("\\", StringComparison.Ordinal))
            throw new ArgumentException("Invalid path");
        return "\"" + value + "\"";
    }
    static Dictionary<string, object> ReadObject(string path)
    {
        if (new FileInfo(path).Length > 1048576) throw new IOException("File too large");
        return Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
    }
    static string Field(Dictionary<string, object> data, string key)
    {
        object value;
        if (!data.TryGetValue(key, out value) || !(value is string)) throw new IOException("Invalid metadata");
        return (string)value;
    }
    static string VersionField(Dictionary<string, object> data)
    {
        string value = Field(data, "version");
        if (!Regex.IsMatch(value, @"\A(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z"))
            throw new IOException("Invalid version");
        return value;
    }
    static Dictionary<string, object> TrustedProfile()
    {
        var p = ReadObject(Profile);
        if (Field(p,"app_id") != Id || Field(p,"installer_guid") != Guid ||
            Field(p,"channel") != "preview" || Field(p,"architecture") != "x64" ||
            Field(p,"signing_policy") != "unsigned-preview" ||
            Field(p,"distribution_source") != "offline" || Field(p,"update_adapter") != "offline-fixture" ||
            Field(p,"rollback_policy") != "compatible" || Field(p,"exe") != "TimeEstimateChecker.exe" ||
            !p.ContainsKey("data_schema") || !Object.Equals(p["data_schema"],1))
            throw new IOException("Wrong preview profile");
        VersionField(p);
        return p;
    }
    static string Digest(string path)
    {
        using (var f = File.OpenRead(path))
        using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();
    }
    static int RunWorker(string profile, string command, bool launch, string session = null, string notice = null)
    {
        var info = new ProcessStartInfo(Worker, "--profile " + Q(profile) + " --managed-root " + Q(Root) + " " + command);
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.WorkingDirectory = Dir;
        info.EnvironmentVariables.Remove("TEC_OWNER_PREVIEW_LAUNCH");
        info.EnvironmentVariables.Remove("TEC_INLINE_UPDATE_SESSION");
        info.EnvironmentVariables.Remove("TEC_INLINE_UPDATE_RESULT");
        info.EnvironmentVariables.Remove("TEC_INLINE_UPDATE_INSTALL");
        if (launch) {
            info.EnvironmentVariables["TEC_OWNER_PREVIEW_LAUNCH"] = "1";
            if(session!=null){info.EnvironmentVariables["TEC_INLINE_UPDATE_SESSION"]=session;info.EnvironmentVariables["TEC_INLINE_UPDATE_INSTALL"]=Dir;}
            if(notice!=null)info.EnvironmentVariables["TEC_INLINE_UPDATE_RESULT"]=notice;
        }
        using (var process = Process.Start(info))
        {
            if (process == null) throw new IOException("Worker could not start");
            // Hold the installer-compatible mutex and the worker's own lock for
            // the real application lifetime. Never terminate a user's timer.
            process.WaitForExit();
            return process.ExitCode;
        }
    }
    static int Apply(string manifest, string expected)
    {
        var p = TrustedProfile();
        if (!Regex.IsMatch(expected, @"\A[0-9a-f]{64}\z") || Digest(manifest) != expected)
            throw new IOException("Manifest digest mismatch");
        var m = ReadObject(manifest);
        if (Field(m,"app_id") != Id || Field(m,"architecture") != "x64" ||
            Field(m,"channel") != "preview" || Field(m,"filename") != Id+"-update.zip")
            throw new IOException("Wrong update channel");
        p["version"] = VersionField(m);
        string archive = Path.Combine(Path.GetDirectoryName(manifest), Id+"-update.zip");
        string temporary = Path.GetTempFileName();
        try
        {
            File.WriteAllText(temporary, Json.Serialize(p));
            return RunWorker(temporary, "apply --manifest "+Q(manifest)+" --archive "+Q(archive)+
                " --trusted-manifest-sha256 "+expected+" --confirm", false);
        }
        finally { File.Delete(temporary); }
    }
    // The preview feed is not a signer; no download or apply without an
    // independently authorized digest. Signed channels use the AF controller.
    static Dictionary<string,object> Capture(string exe,string arguments,int timeout)
    {
        var start=new ProcessStartInfo(exe,arguments){UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardOutput=true,RedirectStandardError=true,WorkingDirectory=Dir};
        start.EnvironmentVariables.Remove("TEC_OWNER_PREVIEW_LAUNCH");
        using(var child=Process.Start(start))
        {
            if(child==null)throw new IOException("CLI unavailable");
            var output=child.StandardOutput.ReadToEndAsync();
            var errors=child.StandardError.ReadToEndAsync();
            if(!child.WaitForExit(timeout)){try{child.Kill();}catch{}throw new IOException("CLI timeout");}
            if(!Task.WaitAll(new Task[]{output,errors},5000)||child.ExitCode!=0||output.Result.Length>1048576)
                throw new IOException("CLI failed");
            return Json.Deserialize<Dictionary<string,object>>(output.Result);
        }
    }
    static Dictionary<string,object> Status()
    {
        TrustedProfile();
        return Capture(Worker,"--profile "+Q(Profile)+" --managed-root "+Q(Root)+" status",30000);
    }
    static int ApplyBundled(string expected)
    {
        var p=TrustedProfile();
        string manifest=Path.Combine(Dir,"initial","manifest.json");
        if(!Regex.IsMatch(expected,@"\A[0-9a-f]{64}\z")||Digest(manifest)!=expected)
            throw new IOException("Bundled manifest mismatch");
        var m=ReadObject(manifest);
        string target=VersionField(p);
        if(VersionField(m)!=target||Field(m,"app_id")!=Id||Field(m,"channel")!="preview"||
            Field(m,"architecture")!="x64"||Field(m,"filename")!=Id+"-update.zip")
            throw new IOException("Wrong bundled package");
        var state=Status();
        if(Field(state,"active")==target)return 0;
        if(new Version(target)<=new Version(Field(state,"high_water")))return 2;
        return Apply(manifest,expected);
    }
    static string MakeWork()
    {
        string work=Path.Combine(Path.GetTempPath(),"tec-feed-"+System.Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);
        return work;
    }
    static Dictionary<string,object> FeedCommand(string work,string version,string command,int timeout)
    {
        var p=TrustedProfile();p["version"]=version;
        string profile=Path.Combine(work,"profile.json"),feed=Path.Combine(work,"feed.json");
        File.WriteAllText(profile,Json.Serialize(p));
        File.WriteAllText(feed,Json.Serialize(new {schema_version=1,owner="moyashimisosoup",
            repo="time-estimate-checker",channel="preview"}));
        return Capture(Feed,"--profile "+Q(profile)+" --feed "+Q(feed)+" "+command,timeout);
    }
    static Dictionary<string,object> CheckOnline()
    {
        string version=Field(Status(),"high_water");
        string work=MakeWork();
        try{return FeedCommand(work,version,"check --current-version "+version+" --confirm-network",35000);}
        finally{try{Directory.Delete(work,true);}catch{}}
    }
    static int DownloadAndApply(string version,string expected)
    {
        if(!Regex.IsMatch(version,@"\A(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z")||
            !Regex.IsMatch(expected,@"\A[0-9a-f]{64}\z"))return 2;
        string work=MakeWork();
        try
        {
            string output=Path.Combine(work,"package");
            var result=FeedCommand(work,version,"download --version "+version+" --trusted-manifest-sha256 "+
                expected+" --output "+Q(output)+" --confirm-network",300000);
            if(Field(result,"status")!="downloaded-and-checked"||Field(result,"version")!=version)return 2;
            return Apply(Path.Combine(output,"manifest.json"),expected);
        }
        finally{try{Directory.Delete(work,true);}catch{}}
    }

    static bool ConfirmBackup()
    {
        return MessageBox.Show("記録のバックアップを保存しましたか？\n本体の記録は削除しません。バックアップがない場合はキャンセルしてください。",
            Caption, MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) == DialogResult.OK;
    }
    static string AskDigest()
    {
        using (var f = new Form { Text="更新ファイルの確認", Width=510, Height=200, StartPosition=FormStartPosition.CenterParent, MinimizeBox=false, MaximizeBox=false })
        {
            var label = new Label { Text="開発者から別途提示された manifest の SHA-256 を貼り付けます。\nZIP 内の値や同梱の値をそのまま信頼しないでください。", Left=12, Top=12, Width=465, Height=55 };
            var input = new TextBox { Left=12, Top=73, Width=460, MaxLength=64 };
            var ok = new Button { Text="確認", DialogResult=DialogResult.OK, Left=290, Top=108, Width=88 };
            var cancel = new Button { Text="取消", DialogResult=DialogResult.Cancel, Left=384, Top=108, Width=88 };
            f.Controls.AddRange(new Control[]{label,input,ok,cancel}); f.AcceptButton=ok; f.CancelButton=cancel;
            return f.ShowDialog()==DialogResult.OK ? input.Text.Trim().ToLowerInvariant() : null;
        }
    }
    // Only an exit from this exact launch, with a new session-local request,
    // can trigger apply. No polling, resident window or background installer.
    static bool ApplySession(string session)
    {
        string request=Path.Combine(session,"apply.json");
        string manifest=Path.Combine(session,"package","manifest.json");
        if(!File.Exists(request))return false;
        var d=ReadObject(request);
        if(d.Count!=2 || Field(d,"intent")!="apply-and-restart")return false;
        string expected=Field(d,"sha256");
        return Apply(manifest,expected)==0;
    }
    static int LaunchLoop()
    {
        string notice=null;
        while(true)
        {
            string session=Path.Combine(Path.GetTempPath(),"tec-inline-"+System.Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(session);
            try
            {
                int code=RunWorker(Profile,"launch",true,session,notice);
                if(code!=UpdateRequest)return code;
                // Old installed payloads return 0xAF51 without a session
                // request. Reopen once; never spawn the old maintenance GUI.
                try {notice=ApplySession(session)?"updated":"not-applied";}
                catch(Exception){notice="not-applied";}
            }
            finally{try{Directory.Delete(session,true);}catch{}}
        }
    }

    static bool Maintenance()
    {
        bool startApp=false;
        using (var f = new Form {Text=Caption+" - メンテナンス", Width=510, Height=410, StartPosition=FormStartPosition.CenterScreen, MinimizeBox=false})
        {
            var title = new Label {Left=16, Top=15, Width=460, Height=65, Text="Windows版の更新・復旧\n評価版専用。最新版を確認する場合だけ通信します。\n署名済み正式版の自動更新とは異なります。"};
            var status = new Label {Left=16, Top=286, Width=460, Height=70, Text="更新前に記録をバックアップしてください。"};
            var online = new Button {Left=16, Top=88, Width=460, Height=42, Text="最新版を確認する"};
            var update = new Button {Left=16, Top=137, Width=460, Height=42, Text="手元の更新ファイルを選ぶ"};
            var recover = new Button {Left=16, Top=186, Width=225, Height=42, Text="中断した更新の復旧"};
            var rollback = new Button {Left=251, Top=186, Width=225, Height=42, Text="直前の版に戻す"};
            var launch = new Button {Left=16, Top=235, Width=460, Height=42, Text="アプリを起動"};
            bool busy=false;
            Action<bool> setBusy = value => {busy=value; online.Enabled=update.Enabled=recover.Enabled=rollback.Enabled=launch.Enabled=!value;};
            f.FormClosing += (sender,e) => {if(busy)e.Cancel=true;};
            Action<Func<int>,string> execute = async (action,done) =>
            {
                setBusy(true); status.Text="処理中です。ウィンドウを閉じないでください。";
                try {int code=await Task.Run(action);status.Text=code==0?done:"処理できませんでした。現在の版を保全しています。更新が中断した場合は復旧を選んでください。";}
                catch(Exception){status.Text="更新ファイル・照合値・保存状態を確認してください。";}
                finally{setBusy(false);}
            };
            online.Click += async (sender,e) =>
            {
                if(MessageBox.Show(f,"GitHubの公開配布情報を確認します。作業記録は送信しません。","最新版の確認",
                    MessageBoxButtons.OKCancel,MessageBoxIcon.Question)!=DialogResult.OK)return;
                setBusy(true);status.Text="最新版を確認しています。";
                try
                {
                    var candidate=await Task.Run(()=>CheckOnline());
                    if(Field(candidate,"status")=="no-newer-in-checked-window")
                    {status.Text="新しい評価版の公開はありません。現在の版をそのまま使えます。";return;}
                    string version=VersionField(candidate);
                    if(!ConfirmBackup()){status.Text="更新はキャンセルしました。";return;}
                    string trusted=AskDigest();
                    if(trusted==null){status.Text="照合値が未指定のため、更新は適用しません。";return;}
                    if(!Regex.IsMatch(trusted,@"\A[0-9a-f]{64}\z")){status.Text="照合値を確認してください。";return;}
                    if(MessageBox.Show(f,"評価版 "+version+" を取得・検証して更新しますか？","更新の確認",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                    status.Text="取得・検証しています。ウィンドウを閉じないでください。";
                    int result=await Task.Run(()=>DownloadAndApply(version,trusted));
                    status.Text=result==0?"更新しました。［アプリを起動］で開けます。":"更新に失敗しました。現在の版を保全しています。";
                }
                catch(Exception){status.Text="最新版を確認できませんでした。現在の版をそのまま使えます。";}
                finally{setBusy(false);}
            };
            update.Click += (sender,e) =>
            {
                if(!ConfirmBackup())return;
                string manifest;
                using(var dialog=new OpenFileDialog {Title="更新ファイルの manifest.json を選択",Filter="更新情報 (manifest.json)|manifest.json",CheckFileExists=true,Multiselect=false})
                {if(dialog.ShowDialog(f)!=DialogResult.OK)return;manifest=dialog.FileName;}
                string expected=AskDigest(); if(expected==null)return;
                if(!Regex.IsMatch(expected,@"\A[0-9a-f]{64}\z")){status.Text="SHA-256 は64桁の16進数です。";return;}
                execute(()=>Apply(manifest,expected),"更新しました。［アプリを起動］で新しい版を開けます。");
            };
            recover.Click += (sender,e) =>
            {
                if(MessageBox.Show("中断した更新だけを復旧します。記録は削除しません。",Caption,MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                execute(()=>RunWorker(Profile,"recover --confirm",false),"復旧処理が完了しました。");
            };
            rollback.Click += (sender,e) =>
            {
                if(!ConfirmBackup() || MessageBox.Show("互換性の確認済みの直前の評価版に戻しますか？",Caption,MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                execute(()=>RunWorker(Profile,"rollback --confirm",false),"直前の版に切り替えました。");
            };
            launch.Click += (sender,e) => { if(!busy){startApp=true;f.Close();} };
            f.Controls.AddRange(new Control[]{title,status,online,update,recover,rollback,launch});Application.Run(f);
        }
        return startApp;
    }
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            // Installer checks the same named mutex. An independent maintenance
            // entry uses the same boundary even when the main app is unavailable.
            bool first;
            using(var mutex=new Mutex(true,@"Local\AppFactoryApps."+Id,out first))
            {
                if(!first){if(args.Length!=2||args[0]!="--apply-bundled")MessageBox.Show("アプリまたは更新画面が開いています。",Caption);return 3;}
                TrustedProfile();
                if(args.Length==2&&args[0]=="--apply-bundled")return ApplyBundled(args[1]);
                bool maintenance=Path.GetFileNameWithoutExtension(Application.ExecutablePath).Equals("Maintenance",StringComparison.OrdinalIgnoreCase);
                if(args.Length==1 && args[0]=="--maintenance")maintenance=true;
                else if(args.Length!=0)return 2;
                if(maintenance&&!Maintenance())return 0;
                return LaunchLoop();
            }
        }
        catch(Exception){if(args.Length!=2||args[0]!="--apply-bundled")MessageBox.Show("評価版を起動できません。正規のSetupと保存状態を確認してください。",Caption);return 2;}
    }
}
