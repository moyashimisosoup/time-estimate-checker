namespace TimeEstimateChecker;

// A page inside the existing analysis window, not a Form.
internal sealed class InlineUpdatePanel : UserControl
{
    private readonly InlineUpdate? controller;
    private readonly Func<Task> apply;
    private readonly Action back;
    private readonly Label status=new(){AutoSize=true,MaximumSize=new Size(600,0)};
    private readonly Label detail=new(){AutoSize=true,MaximumSize=new Size(600,0)};
    private readonly TextBox digest=new(){Width=440,MaxLength=64,PlaceholderText="開発者から受け取った照合値"};
    private readonly Button check=ButtonFor("最新版を確認・取得"),local=ButtonFor("手元の更新ファイル"),restart=ButtonFor("再起動して適用"),cancel=ButtonFor("中止");
    private readonly ProgressBar progress=new(){Width=340,Height=8,Style=ProgressBarStyle.Marquee,MarqueeAnimationSpeed=30};
    private CancellationTokenSource? operation;
    private Task? pending;
    private bool applying;
    internal bool Busy=>operation!=null||applying;
    private static Button ButtonFor(string text)=>new(){Text=text,AutoSize=true,MinimumSize=new Size(120,36),FlatStyle=FlatStyle.Flat,Margin=new Padding(0,4,8,4),Padding=new Padding(8,3,8,3)};
    internal InlineUpdatePanel(InlineUpdate? controller,Func<Task> apply,Action back,string? result)
    {
        this.controller=controller;this.apply=apply;this.back=back;
        BackColor=RoundedWindow.Surface;ForeColor=RoundedWindow.Ink;
        Font=new Font("Yu Gothic UI",10);
        var flow=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(22)};
        var title=new Label{Text="アップデート",Font=new Font("Yu Gothic UI",21,FontStyle.Bold),AutoSize=true};
        var version=new Label{Text="現在の版  v"+typeof(InlineUpdatePanel).Assembly.GetName().Version!.ToString(3),AutoSize=true,Font=new Font("Yu Gothic UI",14)};
        var steps=new Label{Text="新版を確認  ›  取得・検証  ›  再起動",AutoSize=true,Padding=new Padding(0,8,0,8)};
        var help=new Label{Text="計測と分析はそのまま使えます。適用時にだけ記録を自動保存して再起動します。",AutoSize=true,MaximumSize=new Size(600,0)};
        var security=new Label{Text=controller?.HasApprovalKey==true?"評価版：登録済み公開鍵で更新承認を検証します。作業記録は送信しません。":"評価版：固定GitHub配布元のSHA-256を照合します（独立署名なし）。作業記録は送信しません。",AutoSize=true,MaximumSize=new Size(600,0)};
        var row=new FlowLayoutPanel{AutoSize=true,WrapContents=true,MaximumSize=new Size(660,0),Margin=Padding.Empty};
        var backButton=ButtonFor("分析へ戻る");backButton.Click+=(_,_)=>ReturnToAnalysis();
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
        check.Click+=(_,_)=>Start(async ct=>{
            string? offer=await controller!.CheckAsync(ct);
            if(offer==null){status.Text="新しい評価版は見つかりませんでした。";return;}
            status.Text="新版 v"+offer+" を取得・検証しています…";
            await controller.PrepareOnlineAsync(offer,ct);
            status.Text="取得・検証完了。再起動して更新できます。";
        },"公開配布情報を確認しています…");
        local.Click+=(_,_)=>{
            if(!System.Text.RegularExpressions.Regex.IsMatch(digest.Text.Trim(),@"\A[0-9a-fA-F]{64}\z")){digest.Visible=true;digest.Focus();status.Text="手動更新用の独立した照合値を入力してください。";return;}
            using var picker=new OpenFileDialog{Title="更新情報を選ぶ",Filter="更新情報 (manifest.json)|manifest.json",Multiselect=false,CheckFileExists=true};
            if(picker.ShowDialog(this)!=DialogResult.OK)return;
            string file=picker.FileName,hash=digest.Text.Trim().ToLowerInvariant();
            Start(async ct=>{await controller!.PrepareLocalAsync(file,hash,ct);status.Text="準備完了。再起動すると新しい版になります。";},"更新ファイルを検証しています…");
        };
        cancel.Click+=(_,_)=>{status.Text="安全に中止しています…";operation?.Cancel();};
        restart.Click+=async (_,_)=>{
            if(Busy||controller?.Prepared!=true)return;
            applying=true;Display();
            try{await apply();}
            finally{applying=false;if(!IsDisposed)Display();}
        };
        digest.Visible=false;
        Display();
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
        restart.Visible=staged;digest.Enabled=connected&&!Busy;
        cancel.Visible=operation!=null;cancel.Enabled=operation!=null;progress.Visible=operation!=null||applying;
    }
    internal async Task CancelAndWaitAsync()
    {
        operation?.Cancel();
        if(pending!=null)await pending;
    }
    internal void ReturnToAnalysis()=>back();
    internal void ShowStatus(string value){status.Text=value;Display();}
}
