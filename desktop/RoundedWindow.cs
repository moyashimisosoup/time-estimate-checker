using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace TimeEstimateChecker;

// Native frameless shell. The drag surface is separate from the WebView,
// so typing, selecting, scrolling and the timer's controls are unaffected.
internal class RoundedWindow : Form
{
    // Same opaque surface as the WebView card, not a second title bar.
    internal static readonly bool Dark = ReadDark();
    internal static Color Surface => Dark ? Color.FromArgb(29,42,61) : Color.White;
    internal static Color Ink => Dark ? Color.FromArgb(241,247,245) : Color.FromArgb(19,27,43);
    internal static Color Muted => Dark ? Color.FromArgb(207,234,224) : Color.FromArgb(47,74,99);
    internal static Color Hover => Dark ? Color.FromArgb(38,61,76) : Color.FromArgb(237,245,243);
    private readonly System.Windows.Forms.Timer revealTimer=new(){Interval=100};
    private bool autoHide, keyboardReveal, glass;
    private long hideAfter;
    private const int ChromeHideGraceMs=280;
    private readonly ToolTip hints=new(){ShowAlways=true,InitialDelay=350,ReshowDelay=100};
    private readonly Panel chrome = new() { Dock = DockStyle.Top, Height = 36 };
    private static bool ReadDark()
    {
        try {return Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1) is int v && v==0;}
        catch{return false;}
    }
    private readonly FlowLayoutPanel controls = new() { Dock = DockStyle.Right, FlowDirection = FlowDirection.RightToLeft, WrapContents = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Margin = System.Windows.Forms.Padding.Empty, Padding = System.Windows.Forms.Padding.Empty };
    private readonly Label title = new() { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(7,0,0,0), AutoEllipsis = true };
    private const int WM_NCLBUTTONDOWN = 0xA1, HTCAPTION = 2;
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr w,IntPtr l);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);

    protected RoundedWindow(string caption, bool allowMinimize = true)
    {
        Text = caption;
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ShowIcon = false;
        BackColor = Surface;
        ForeColor = Ink;
        Padding = new Padding(5);
        chrome.BackColor = BackColor;
        title.Text = caption;
        title.Font = new Font("Yu Gothic UI",9,FontStyle.Regular);
        title.ForeColor=Muted;
        title.BackColor=Surface;
        controls.BackColor=Surface;
        hints.SetToolTip(title,"ドラッグして移動");
        revealTimer.Tick+=(_,_)=>PollChrome();
        FormClosed+=(_,_)=>{revealTimer.Dispose();hints.Dispose();};
        title.MouseDown += Drag;
        title.Paint += (_,e) =>
        {
            if(!quietChrome || autoHide || title.ClientSize.Width<ScaleDip(36))return;
            // A small, quiet drag grip, not a second title or an interactive button.
            using var pen=new Pen(Muted,Math.Max(1f,DeviceDpi/96f)){StartCap=LineCap.Round,EndCap=LineCap.Round};
            int x=ScaleDip(11), y=title.ClientSize.Height/2;
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            e.Graphics.DrawLine(pen,x,y,x+ScaleDip(15),y);
        };
        DpiChanged+=(_,_)=>ApplyChromeMetrics();
        chrome.MouseDown += Drag;
        chrome.Controls.Add(title);
        chrome.Controls.Add(controls);
        Controls.Add(chrome);
        AddChrome("","閉じる",()=>Close(),"close");
        if(allowMinimize) AddChrome("","最小化",()=>WindowState=FormWindowState.Minimized,"minimize");
    }

    protected Button AddChrome(string text,string description,Action action,string icon)
    {
        var button = new ChromeButton(icon,text) { Text = text, AccessibleName = description, AccessibleDescription = description,
            AutoSize = text.Length>0, AutoSizeMode = AutoSizeMode.GrowAndShrink, MinimumSize = new Size(34,32),
            Size=new Size(34,32), FlatStyle = FlatStyle.Flat, Font = new Font("Yu Gothic UI",9,FontStyle.Regular), ForeColor=Muted,
            BackColor=Surface, Margin=new Padding(1,1,1,0), Padding=new Padding(4,0,4,0), TabStop=true,
            TextImageRelation=TextImageRelation.ImageBeforeText,ImageAlign=ContentAlignment.MiddleCenter,TextAlign=ContentAlignment.MiddleCenter};
        button.FlatAppearance.BorderSize=0;
        button.FlatAppearance.MouseOverBackColor=icon=="close"?(Dark?Color.FromArgb(83,48,55):Color.FromArgb(250,230,230)):Hover;
        button.FlatAppearance.MouseDownBackColor=Hover;
        hints.SetToolTip(button,description);
        button.Click += (_,_)=>action();
        controls.Controls.Add(button);
        ApplyChromeMetrics();
        return button;
    }

    // Original geometric line icons; no icon font or external assets.
    private sealed class ChromeButton : Button
    {
        private readonly string kind;
        private readonly string label;
        internal ChromeButton(string kind,string text){this.kind=kind;label=text;RebuildIcon();}
        internal void UseCompact(bool compact){Text=compact?"":label;AutoSize=!compact&&label.Length>0;if(!AutoSize)Size=MinimumSize;}
        internal void UseMetrics(Size minimum)
        {
            MinimumSize=minimum;
            if(!AutoSize)Size=minimum;
        }
        protected override void OnDpiChangedAfterParent(EventArgs e){base.OnDpiChangedAfterParent(e);RebuildIcon();}
        private void RebuildIcon()
        {
            int size=Math.Max(16,(int)Math.Round(18*DeviceDpi/96d));
            var bitmap=new Bitmap(size,size);
            using(var g=Graphics.FromImage(bitmap))
            using(var p=new Pen(Muted,1.5f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round})
            {
                g.SmoothingMode=SmoothingMode.AntiAlias;g.ScaleTransform(size/20f,size/20f);
                switch(kind)
                {
                    case "close":g.DrawLine(p,5,5,15,15);g.DrawLine(p,15,5,5,15);break;
                    case "minimize":g.DrawLine(p,4,10,16,10);break;
                    case "size":
                        g.DrawRectangle(p,3,4,14,12);g.DrawRectangle(p,10,10,7,6);break;
                    case "analysis":
                        g.DrawLines(p,new[]{new PointF(3,3),new PointF(3,17),new PointF(17,17)});
                        g.DrawLine(p,7,13,7,9);g.DrawLine(p,11,13,11,5);g.DrawLine(p,15,13,15,7);break;
                    case "folder":
                        g.DrawPolygon(p,new[]{new PointF(2,5),new PointF(8,5),new PointF(10,7),new PointF(18,7),new PointF(18,16),new PointF(2,16)});break;
                    case "update":
                        g.DrawArc(p,3,3,14,14,32,280);
                        g.DrawLines(p,new[]{new PointF(17,3),new PointF(17,8),new PointF(12,8)});break;
                }
            }
            var old=Image;Image=bitmap;old?.Dispose();
        }
        protected override void Dispose(bool disposing){if(disposing){var old=Image;Image=null;old?.Dispose();}base.Dispose(disposing);}
    }
    internal bool HasUnifiedChrome => chrome.BackColor==Surface&&title.BackColor==Surface&&controls.BackColor==Surface&&
        controls.Controls.OfType<Button>().All(b=>b.BackColor==Surface&&b.Image!=null&&!string.IsNullOrEmpty(b.AccessibleName));

    // In compact mode collapse the actual native bar, not merely its text.
    // Poll screen coordinates: WebView2 child HWNDs do not bubble MouseEnter.
    private bool quietChrome;
    protected void SetQuietChrome(bool quiet)
    {
        quietChrome=quiet;
        title.Text=quiet?"":Text;
        // Keep the dedicated native drag surface; no WebView hit-testing or click-through.
        title.Cursor=quiet?Cursors.SizeAll:Cursors.Default;
        ApplyChromeMetrics();
        title.Invalidate();
    }
    private int ScaleDip(int value)=>Math.Max(1,(int)Math.Round(value*DeviceDpi/96d));
    private void ApplyChromeMetrics()
    {
        // Keep button height inside the strip, including margins, at every DPI.
        int strip=glass?28:quietChrome?28:36;
        int w=glass?26:quietChrome?30:34, h=glass?25:quietChrome?25:32;
        chrome.SuspendLayout();
        controls.SuspendLayout();
        try
        {
            chrome.Height=ScaleDip(strip);
            // Normal timer retains a genuine resize gutter. Pocket layout stays unchanged.
            Padding=new Padding(ScaleDip(glass?1:5));
            foreach(var button in controls.Controls.OfType<ChromeButton>())
            {
                button.Margin=new Padding(ScaleDip(1),ScaleDip(1),ScaleDip(1),0);
                button.UseMetrics(new Size(ScaleDip(w),ScaleDip(h)));
            }
        }
        finally{controls.ResumeLayout(true);chrome.ResumeLayout(true);}
    }
    internal bool ChromeFits => controls.Controls.OfType<Button>().Where(b=>b.Visible)
        .All(b=>b.Top>=0 && b.Bottom<=chrome.ClientSize.Height);
    protected void SetChromeDescription(Button button,string description)
    {button.AccessibleName=description;button.AccessibleDescription=description;hints.SetToolTip(button,description);}
    protected void SetAutoHideChrome(bool compact)
    {
        autoHide=compact;keyboardReveal=false;hideAfter=0;
        title.Visible=!compact;
        if(quietChrome)title.Text="";
        foreach(var b in controls.Controls.OfType<ChromeButton>())b.UseCompact(compact);
        ApplyChromeMetrics();
        if(compact){RefreshChrome(Bounds.Contains(Cursor.Position));revealTimer.Start();}
        else{revealTimer.Stop();RefreshChrome(true);}
    }
    // WinForms alpha is a whole-window blend, not a transparent WebView.
    // Restore full opacity before interactive controls are used.
    protected void SetGlass(bool enabled)
    {
        glass=enabled;
        ApplyChromeMetrics();
        RefreshChrome(!autoHide||Bounds.Contains(Cursor.Position)||keyboardReveal);
    }
    // Immediate reveal; a brief grace period avoids flickering at rounded edges.
    // Never collapse while a native keyboard control retains focus.
    private void PollChrome()
    {
        bool interacting=Bounds.Contains(Cursor.Position)||keyboardReveal||controls.ContainsFocus;
        long now=Environment.TickCount64;
        if(interacting){hideAfter=now+ChromeHideGraceMs;RefreshChrome(true);}
        else if(now>=hideAfter)RefreshChrome(false);
    }
    internal bool ChromeShown=>chrome.Visible;
    internal void RefreshChrome(bool show)
    {
        if(!autoHide)show=true;
        if(chrome.Visible!=show)chrome.Visible=show;
        double opacity=glass&&!show?0.78:1.0;
        if(Math.Abs(Opacity-opacity)>0.001)Opacity=opacity;
    }
    protected void RevealChromeFromKeyboard()
    {
        if(!autoHide)return;
        keyboardReveal=!keyboardReveal;
        RefreshChrome(keyboardReveal||Bounds.Contains(Cursor.Position));
        if(keyboardReveal)controls.Controls.OfType<Button>().FirstOrDefault(b=>b.Visible)?.Focus();
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys keyData)
    {
        if(autoHide&&keyData==Keys.F10){RevealChromeFromKeyboard();return true;}
        return base.ProcessCmdKey(ref msg,keyData);
    }
    protected void AddContent(Control content)
    {
        content.Dock=DockStyle.Fill;
        Controls.Add(content);
        // Fill content below, never over, the native drag/control strip.
        Controls.SetChildIndex(content,0);
        chrome.SendToBack();
    }

    private void Drag(object? sender,MouseEventArgs e)
    {
        if(e.Button!=MouseButtons.Left)return;
        ReleaseCapture();
        SendMessage(Handle,WM_NCLBUTTONDOWN,(IntPtr)HTCAPTION,IntPtr.Zero);
    }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // Win11 preference. Region below is also used when the compositor does
        // not round a custom non-client frame.
        try {int preference=2;DwmSetWindowAttribute(Handle,33,ref preference,sizeof(int));}catch(DllNotFoundException){}catch(EntryPointNotFoundException){}
        ApplyRoundRegion();
    }
    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        ApplyRoundRegion();
    }
    private void ApplyRoundRegion()
    {
        if(!IsHandleCreated||Width<=0||Height<=0||WindowState==FormWindowState.Minimized)return;
        int d=Math.Min(Math.Min(Width,Height),Math.Max(12,(int)Math.Round(22*DeviceDpi/96d)));
        using var shape=new GraphicsPath();
        shape.AddArc(0,0,d,d,180,90);
        shape.AddArc(Width-d,0,d,d,270,90);
        shape.AddArc(Width-d,Height-d,d,d,0,90);
        shape.AddArc(0,Height-d,d,d,90,90);
        shape.CloseFigure();
        var old=Region;
        Region=new Region(shape);
        old?.Dispose();
    }
    // A small border is reserved for native resize hit testing.
    protected override void WndProc(ref Message m)
    {
        const int WM_NCHITTEST=0x84,HTCLIENT=1;
        base.WndProc(ref m);
        if(m.Msg!=WM_NCHITTEST||m.Result!=(IntPtr)HTCLIENT||WindowState!=FormWindowState.Normal)return;
        var p=PointToClient(new Point(unchecked((short)(long)m.LParam),unchecked((short)((long)m.LParam>>16))));
        int edge=Math.Max(4,(int)Math.Round(5*DeviceDpi/96d));
        bool left=p.X<edge,right=p.X>=ClientSize.Width-edge,top=p.Y<edge,bottom=p.Y>=ClientSize.Height-edge;
        int hit=top?(left?13:right?14:12):bottom?(left?16:right?17:15):left?10:right?11:1;
        m.Result=(IntPtr)hit;
    }
}
