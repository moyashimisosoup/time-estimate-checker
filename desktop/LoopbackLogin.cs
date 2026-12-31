using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
namespace TimeEstimateChecker;

// Receives one sign-in answer from the user's own browser. Listens on 127.0.0.1 only, on a
// free port, for one path, and stops after the answer. It never sees a password, an e-mail
// address or a usable credential: the one-time code works only with the secret in the page.
internal sealed class LoopbackLogin : IDisposable
{
    private readonly TcpListener listener=new(IPAddress.Loopback,0);
    private readonly CancellationTokenSource stop=new();
    private string? state;
    internal int Port { get; }
    internal LoopbackLogin(){listener.ExclusiveAddressUse=true;listener.Start(4);Port=((IPEndPoint)listener.LocalEndpoint).Port;}

    // Only the configured login server may be opened, and only with this address to return to.
    internal bool Expect(string login,string url)
    {
        var m=Regex.Match(url,@"\A"+Regex.Escape(login)+@"/login\?app=time-estimate&return_to=http%3A%2F%2F127\.0\.0\.1%3A"+Port+@"%2Flogin&state=([A-Za-z0-9_-]{43})&challenge=[A-Za-z0-9_-]{43}\z");
        if(!m.Success||state!=null||stop.IsCancellationRequested)return false;
        state=m.Groups[1].Value;return true;
    }
    internal async Task<string?> WaitAsync(TimeSpan limit)
    {
        stop.CancelAfter(limit);
        try
        {
            while(true)
            {
                using var client=await listener.AcceptTcpClientAsync(stop.Token);
                string? answer=await AnswerAsync(client);
                if(answer!=null)return answer;
            }
        }
        catch(OperationCanceledException){return null;}
        catch(Exception e) when(e is SocketException or ObjectDisposedException && stop.IsCancellationRequested){return null;}
        finally{listener.Stop();}
    }
    private async Task<string?> AnswerAsync(TcpClient client)
    {
        using var quick=CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
        quick.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            var stream=client.GetStream();var buffer=new byte[16384];int n=0;string head;
            while(true)
            {
                int read=await stream.ReadAsync(buffer.AsMemory(n),quick.Token);
                if(read==0)return null;
                n+=read;head=Encoding.Latin1.GetString(buffer,0,n);
                if(head.Contains("\r\n\r\n",StringComparison.Ordinal))break;
                if(n==buffer.Length)return null;
            }
            string? query=Read(head);
            string text=query==null?"ページがありません。":query.StartsWith("?error=",StringComparison.Ordinal)?"ログインしませんでした":"ログインできました";
            await stream.WriteAsync(Page(query==null?"404 Not Found":"200 OK",text,query!=null),quick.Token);
            await stream.FlushAsync(quick.Token);
            return query;
        }
        // A browser may open a spare connection and send nothing. Keep waiting for the answer.
        catch(OperationCanceledException) when(!stop.IsCancellationRequested){return null;}
        catch(IOException){return null;}
    }
    private string? Read(string head)
    {
        var lines=head.Split("\r\n");
        var m=Regex.Match(lines[0],@"\AGET /login(\?(?:code=[A-Za-z0-9_-]{43}|error=[a-z_]{1,40})&state=([A-Za-z0-9_-]{43})) HTTP/1\.[01]\z");
        var hosts=lines.Skip(1).Where(x=>x.StartsWith("Host:",StringComparison.OrdinalIgnoreCase)).Select(x=>x[5..].Trim()).ToArray();
        return m.Success&&state!=null&&m.Groups[2].Value==state&&hosts.Length==1&&hosts[0]=="127.0.0.1:"+Port?m.Groups[1].Value:null;
    }
    private static byte[] Page(string status,string text,bool done)
    {
        string body="<!doctype html><html lang=\"ja\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>時間の見積もりチェッカー</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;font-family:system-ui,sans-serif;color:#1d2a3d;background:linear-gradient(120deg,#d0ebdf,#e2edf0 50%,#dbe6ee)}h1{font-size:24px;margin:0 0 8px}p{margin:0;font-size:16px}</style><h1>"+text+"</h1>"+(done?"<p>アプリに戻ってください</p>":"")+"</html>";
        byte[] content=Encoding.UTF8.GetBytes(body);
        string head="HTTP/1.1 "+status+"\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: "+content.Length+"\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\nConnection: close\r\n\r\n";
        return [..Encoding.ASCII.GetBytes(head),..content];
    }
    public void Dispose(){if(stop.IsCancellationRequested)return;stop.Cancel();listener.Stop();}

    internal static async Task SelfTestAsync()
    {
        void Need(bool x,string name){if(!x)throw new InvalidOperationException("loopback sign-in: "+name);}
        const string login="https://login.example.invalid";
        string s=new('s',43),c=new('c',43);
        string Url(int port,string server=login,string path="%2Flogin")=>server+"/login?app=time-estimate&return_to=http%3A%2F%2F127.0.0.1%3A"+port+path+"&state="+s+"&challenge="+c;
        async Task<string> Send(int port,string request)
        {
            using var t=new TcpClient();await t.ConnectAsync(IPAddress.Loopback,port);
            var stream=t.GetStream();await stream.WriteAsync(Encoding.ASCII.GetBytes(request));
            using var reader=new StreamReader(stream,Encoding.UTF8);
            return await reader.ReadToEndAsync().WaitAsync(TimeSpan.FromSeconds(8));
        }
        using(var one=new LoopbackLogin())
        {
            Need(!one.Expect(login,Url(one.Port,"https://evil.example.invalid"))&&!one.Expect(login,Url(one.Port==65535?1024:one.Port+1))&&!one.Expect(login,Url(one.Port,path:"%2Fother"))&&!one.Expect(login,Url(one.Port)+"&x=1")&&!one.Expect(login,"file:///C:/Windows"),"address");
            var wait=one.WaitAsync(TimeSpan.FromSeconds(30));
            string host="\r\nHost: 127.0.0.1:"+one.Port+"\r\n\r\n",good="GET /login?code="+c+"&state="+s+" HTTP/1.1";
            Need((await Send(one.Port,good+host)).StartsWith("HTTP/1.1 404",StringComparison.Ordinal),"before opening");
            Need(one.Expect(login,Url(one.Port))&&!one.Expect(login,Url(one.Port)),"once");
            foreach(var bad in new[]{"GET /favicon.ico HTTP/1.1"+host,good.Replace(s,new string('x',43))+host,good+"\r\nHost: evil.example.invalid\r\n\r\n","POST"+good[3..]+host})
                Need((await Send(one.Port,bad)).StartsWith("HTTP/1.1 404",StringComparison.Ordinal),"refuse");
            Need(!wait.IsCompleted,"still waiting");
            string page=await Send(one.Port,good+host);
            Need(page.StartsWith("HTTP/1.1 200",StringComparison.Ordinal)&&page.Contains("ログインできました",StringComparison.Ordinal)&&!page.Contains(c,StringComparison.Ordinal),"answer page");
            Need(await wait=="?code="+c+"&state="+s,"answer");
        }
        var closed=new LoopbackLogin();var pending=closed.WaitAsync(TimeSpan.FromSeconds(30));closed.Dispose();
        Need(await pending.WaitAsync(TimeSpan.FromSeconds(5))==null,"cancel");
    }
}
