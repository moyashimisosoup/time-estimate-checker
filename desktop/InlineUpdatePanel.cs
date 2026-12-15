namespace TimeEstimateChecker;

// A page inside the existing analysis window, not a Form.
internal sealed class InlineUpdatePanel : UserControl
{
    private readonly InlineUpdate? controller;
    private readonly Func<Task<bool>> apply;
    private readonly Func<Task<string?>> preflight;
    private readonly Action back;
    private readonly Label status=new(){AutoSize=true,MaximumSize=new Size(600,0)};
    private readonly Label detail=new(){AutoSize=true,MaximumSize=new Size(600,0)};
    private readonly TextBox digest=new(){Width=440,MaxLength=64,PlaceholderText="開発者から受け取った照合値"};
    private readonly Button check=ButtonFor("更新する"),local=ButtonFor("手動更新"),restart=ButtonFor("再起動して適用"),cancel=ButtonFor("中止"),backButton=ButtonFor("分析へ戻る");
    private readonly ProgressBar progress=new(){Width=340,Height=8,Style=ProgressBarStyle.Marquee,MarqueeAnimationSpeed=30};
    private CancellationTokenSource? operation;
    private Task? pending;
    private bool applying,manualPrepared;
    internal bool Busy=>operation!=null||applying;
    private static Button ButtonFor(string text)=>new(){Text=text,AutoSize=true,MinimumSize=new Size(120,36),FlatStyle=FlatStyle.Flat,Margin=new Padding(0,4,8,4),Padding=new Padding(8,3,8,3)};
    internal InlineUpdatePanel(InlineUpdate? controller,Func<Task<bool>> apply,Func<Task<string?>> preflight,Action back,string? result)
    {
        this.controller=controller;this.apply=apply;this.preflight=preflight;this.back=back;
        BackColor=RoundedWindow.Surface;ForeColor=RoundedWindow.Ink;
        Font=new Font("Yu Gothic UI",10);
        var flow=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(22)};
        var title=new Label{Text="アップデート",Font=new Font("Yu Gothic UI",21,FontStyle.Bold),AutoSize=true};
        var version=new Label{Text="現在の版  v"+typeof(InlineUpdatePanel).Assembly.GetName().Version!.ToString(3),AutoSize=true,Font=new Font("Yu Gothic UI",14)};
        var steps=new Label{Text="更新ボタン1回で完了",AutoSize=true,Padding=new Padding(0,8,0,8)};
        var help=new Label{Text="更新できる状態なら、確認・取得・検証・記録の保護・再起動を自動で行います。計測中や編集中は更新しません。",AutoSize=true,MaximumSize=new Size(600,0)};
        var security=new Label{Text=controller?.HasApprovalKey==true?"評価版：登録済み公開鍵で更新承認を検証します。作業記録は送信しません。":"評価版：固定GitHub配布元のSHA-256を照合します（独立署名なし）。作業記録は送信しません。",AutoSize=true,MaximumSize=new Size(600,0)};
        var row=new FlowLayoutPanel{AutoSize=true,WrapContents=true,MaximumSize=new Size(660,0),Margin=Padding.Empty};
        backButton.Click+=async (_,_)=>{if(applying)return;await CancelAndWaitAsync();if(!IsDisposed)ReturnToAnalysis();};
        row.Controls.AddRange([check,local,restart,cancel]);
        flow.Controls.AddRange([title,version,steps,help,status,detail,progress,row,security,digest,backButton]);
        flow.BackColor=RoundedWindow.Surface;
        foreach(var button in row.Controls.OfType<Button>().Append(backButton))
        {
            button.BackColor=RoundedWindow.Surface;button.ForeColor=RoundedWindow.Muted;
            button.FlatAppearance.BorderColor=RoundedWindow.Muted;
            button.FlatAppearance.MouseOverBackColor=RoundedWindow.Hover;
        }
        digest.BackColor=RoundedWindow.Surface;digest.ForeColor=RoundedWindow.Ink;
        Controls.Add(flow);
        status.Text=controller==null?"この版は新しい更新機構に接続されていません。最新版Setupで一度だけ更新してください。":
            result=="updated"?"更新しました。":result=="not-applied"?"更新できなかったため、現在の版を起動しました。":controller.Prepared?"更新の準備ができました。":"更新を確認できます。";
        check.Click+=(_,_)=>StartOnline();
        local.Click+=(_,_)=>{
            if(!System.Text.RegularExpressions.Regex.IsMatch(digest.Text.Trim(),@"\A[0-9a-fA-F]{64}\z")){digest.Visible=true;digest.Focus();status.Text="手動更新用の独立した照合値を入力してください。";return;}
            using var picker=new OpenFileDialog{Title="更新情報を選ぶ",Filter="更新情報 (manifest.json)|manifest.json",Multiselect=false,CheckFileExists=true};
            if(picker.ShowDialog(this)!=DialogResult.OK)return;
            string file=picker.FileName,hash=digest.Text.Trim().ToLowerInvariant();
            manualPrepared=false;Start(async ct=>{await controller!.PrepareLocalAsync(file,hash,ct);manualPrepared=true;status.Text="準備完了。再起動すると新しい版になります。";},"更新ファイルを検証しています…");
        };
        cancel.Click+=(_,_)=>{status.Text="安全に中止しています…";operation?.Cancel();};
        restart.Click+=async (_,_)=>{
            if(Busy||controller?.Prepared!=true)return;
            applying=true;Display();
            try{if(!await apply()&&!IsDisposed)status.Text="更新は適用されませんでした。";}
            finally{applying=false;if(!IsDisposed)Display();}
        };
        digest.Visible=false;
        Display();
    }
    internal void StartOnline()
    {
        if(Busy||controller==null)return;
        manualPrepared=false;digest.Visible=false;
        Start(async ct=>{
            string result=await OnlineUpdateFlow.RunAsync(preflight,controller.CheckAsync,controller.PrepareOnlineAsync,async ()=>{
                applying=true;Display();
                try{return await apply();}
                finally{applying=false;}
            },s=>{if(!IsDisposed)status.Text=s;},ct);
            if(!IsDisposed)status.Text=result;
        },"更新できる状態か確認しています…");
    }
    private void Start(Func<CancellationToken,Task> action,string message)
    {
        if(Busy||controller==null)return;
        operation=new CancellationTokenSource();status.Text=message;detail.Text="";
        Display();pending=Run(action,operation);
    }
    private async Task Run(Func<CancellationToken,Task> action,CancellationTokenSource token)
    {
        try{await action(token.Token);}
        catch(OperationCanceledException){status.Text="中止しました。現在の版は変更されていません。";}
        catch(Exception){status.Text="更新できませんでした。現在の版は変更されていません。";detail.Text="通信・更新ファイル・照合値を確認して再試行してください。";}
        finally{operation=null;token.Dispose();if(!IsDisposed)Display();}
    }
    private void Display()
    {
        bool connected=controller!=null,staged=controller?.Prepared==true;
        check.Enabled=connected&&!Busy;
        local.Enabled=connected&&!Busy;restart.Enabled=connected&&!Busy&&staged;
        restart.Visible=manualPrepared&&staged;digest.Enabled=connected&&!Busy;
        backButton.Enabled=!applying;
        cancel.Visible=operation!=null&&!applying;cancel.Enabled=operation!=null&&!applying;progress.Visible=operation!=null||applying;
    }
    internal async Task CancelAndWaitAsync()
    {
        operation?.Cancel();
        if(pending!=null)await pending;
    }
    internal void ReturnToAnalysis(){if(!Busy)back();}
    internal void ShowStatus(string value){status.Text=value;Display();}
}
