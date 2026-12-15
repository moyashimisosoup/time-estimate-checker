namespace TimeEstimateChecker;

// One explicit user action; no network or restart on panel construction.
// The real controller and host retain their existing trust and backup gates.
internal static class OnlineUpdateFlow
{
    internal static async Task<string> RunAsync(Func<Task<string?>> preflight,
        Func<CancellationToken,Task<string?>> check,Func<string,CancellationToken,Task> prepare,
        Func<Task<bool>> apply,Action<string> progress,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        string? reason=await preflight();
        ct.ThrowIfCancellationRequested();
        if(reason!=null)return reason;
        progress("最新版を確認しています…");
        string? version=await check(ct);
        ct.ThrowIfCancellationRequested();
        if(version==null)return "最新版です。";
        progress("v"+version+" に更新しています…");
        await prepare(version,ct);
        ct.ThrowIfCancellationRequested();
        // Recheck before the non-cancellable handoff. Host independently
        // rechecks both views, writes durable backups, then requests apply.
        reason=await preflight();
        ct.ThrowIfCancellationRequested();
        if(reason!=null)return reason;
        progress("記録を保護して再起動しています…");
        return await apply()?"更新を開始しました。":"更新は適用されませんでした。";
    }
    internal static async Task SelfTestAsync()
    {
        var events=new List<string>();using var stop=new CancellationTokenSource();
        string? reason=null;string? version="0.6.16";bool cancelOnPrepare=false,failPrepare=false,failSecondGate=false,applyResult=true;
        int gates=0;
        Task<string?> Gate(){events.Add("gate");gates++;return Task.FromResult(failSecondGate&&gates==2?"計測中":reason);}
        Task<string?> Check(CancellationToken ct){events.Add("check");return Task.FromResult(version);}
        Task Prepare(string v,CancellationToken ct){events.Add("prepare");if(failPrepare)throw new IOException("fixture");if(cancelOnPrepare)stop.Cancel();return Task.CompletedTask;}
        Task<bool> Apply(){events.Add("apply");return Task.FromResult(applyResult);}
        Task<string> Go()=>RunAsync(Gate,Check,Prepare,Apply,_=>{},stop.Token);
        void Expect(string order){if(string.Join(",",events)!=order)throw new InvalidOperationException("one-click ordering: "+string.Join(",",events));events.Clear();gates=0;}
        await Go();Expect("gate,check,prepare,gate,apply");
        applyResult=false;if(await Go()!="更新は適用されませんでした。")throw new InvalidOperationException("one-click rejected apply");Expect("gate,check,prepare,gate,apply");applyResult=true;
        reason="計測中";if(await Go()!=reason)throw new InvalidOperationException("one-click preflight");Expect("gate");reason=null;
        version=null;await Go();Expect("gate,check");version="0.6.16";
        failSecondGate=true;await Go();Expect("gate,check,prepare,gate");failSecondGate=false;
        failPrepare=true;try{await Go();throw new InvalidOperationException("failed preparation accepted");}catch(IOException){}Expect("gate,check,prepare");failPrepare=false;
        cancelOnPrepare=true;try{await Go();throw new InvalidOperationException("cancelled update accepted");}catch(OperationCanceledException){}Expect("gate,check,prepare");
    }
}
