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
    private long hideAfter, animationStart;
    private const int ChromeHideGraceMs=340;
    private const int PaletteMotionMs=440;
    private ToolPalette? palette;
    private Control? contentView;
    private double animationFrom, animationTo;
    private bool paletteAnimating, geometryChanging, dismissedUntilExit;
    protected void BeginGeometryChange(){geometryChanging=true;HidePaletteImmediately();}
    protected void EndGeometryChange(){geometryChanging=false;PlacePalette();if(autoHide){hideAfter=Environment.TickCount64+ChromeHideGraceMs;SetPaletteTarget(PointerNearPalette(),false);}}
    // No activation on pointer reveal; explicit keyboard entry remains available.
    private sealed class ToolPalette : Form
    {
        private readonly Action dismiss;
        internal ToolPalette(Action dismiss){this.dismiss=dismiss;FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;BackColor=Surface;AutoScaleMode=AutoScaleMode.None;}
        protected override bool ShowWithoutActivation=>true;
        protected override CreateParams CreateParams {get{var p=base.CreateParams;p.ExStyle|=0x80;return p;}}
        protected override bool ProcessCmdKey(ref Message msg,Keys keyData)
        {if(keyData==Keys.Escape||keyData==Keys.F10){dismiss();return true;}return base.ProcessCmdKey(ref msg,keyData);}
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if(Width<=0||Height<=0)return;
            using var path=new GraphicsPath();
            int d=Math.Min(Height,Math.Min(Width,Math.Max(10,(int)Math.Round(16*DeviceDpi/96d))));
            path.AddArc(0,0,d,d,180,90);path.AddArc(Width-d,0,d,d,270,90);
            path.AddArc(Width-d,Height-d,d,d,0,90);path.AddArc(0,Height-d,d,d,90,90);path.CloseFigure();
            var old=Region;Region=new Region(path);old?.Dispose();
        }
    }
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
        FormClosed+=(_,_)=>{revealTimer.Dispose();hints.Dispose();if(palette is {IsDisposed:false})palette.Dispose();};
        VisibleChanged+=(_,_)=>{if(!Visible)HidePaletteImmediately();};
        LocationChanged+=(_,_)=>PlacePalette();
        SizeChanged+=(_,_)=>{if(WindowState==FormWindowState.Minimized)HidePaletteImmediately();else PlacePalette();};
        title.MouseDown += Drag;
        title.Paint += (_,e) =>
        {
            if(!quietChrome || title.ClientSize.Width<ScaleDip(autoHide?16:36))return;
            // A small, quiet drag grip, not a second title or an interactive button.
            using var pen=new Pen(Muted,Math.Max(1f,DeviceDpi/96f)){StartCap=LineCap.Round,EndCap=LineCap.Round};
            int x=ScaleDip(autoHide?3:11), y=title.ClientSize.Height/2;
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            e.Graphics.DrawLine(pen,x,y,x+ScaleDip(autoHide?9:15),y);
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
        PlacePalette();
    }
    internal bool ChromeFits => controls.Controls.OfType<Button>().Where(b=>b.Visible)
        .All(b=>b.Top>=0 && b.Bottom<=chrome.ClientSize.Height);
    protected void SetChromeDescription(Button button,string description)
    {button.AccessibleName=description;button.AccessibleDescription=description;hints.SetToolTip(button,description);}
    protected void SetAutoHideChrome(bool compact)
    {
        SuspendLayout();
        try{
            autoHide=compact;keyboardReveal=false;dismissedUntilExit=false;hideAfter=0;
            title.Visible=true;
            if(quietChrome)title.Text="";
            foreach(var btn in controls.Controls.OfType<ChromeButton>())btn.UseCompact(compact);
            if(compact){
                palette??=new ToolPalette(DismissPaletteKeyboard);
                if(chrome.Parent!=palette){palette.Controls.Add(chrome);chrome.Dock=DockStyle.Fill;}
                chrome.Visible=true;
                ApplyChromeMetrics();
                RefreshChrome(Bounds.Contains(Cursor.Position));
                revealTimer.Start();
            }else{
                revealTimer.Stop();HidePaletteImmediately();
                if(chrome.Parent!=this){Controls.Add(chrome);chrome.Dock=DockStyle.Top;chrome.SendToBack();}
                // A hidden shown-once Form remains in Application.OpenForms.
                // Dispose the retired tool palette after restoring its controls.
                if(palette!=null){palette.Dispose();palette=null;}
                ApplyChromeMetrics();chrome.Visible=true;Opacity=1;
            }
        }finally{ResumeLayout(true);}
    }
    protected void SetGlass(bool enabled)
    {
        glass=enabled;
        ApplyChromeMetrics();
        // The card never changes alpha on pointer movement; only palette fades.
        Opacity=1;
    }
    internal static Rectangle LocatePalette(Rectangle card,Rectangle area,Size preferred,int gap)
    {
        int w=Math.Min(area.Width,preferred.Width),h=Math.Min(area.Height,preferred.Height);
        int x=Math.Clamp(card.Right-w,area.Left,area.Right-w);
        int y=Math.Clamp(card.Top,area.Top,area.Bottom-h);
        if(card.Top-gap-h>=area.Top)return new Rectangle(x,card.Top-gap-h,w,h);
        if(card.Bottom+gap+h<=area.Bottom)return new Rectangle(x,card.Bottom+gap,w,h);
        if(card.Right+gap+w<=area.Right)return new Rectangle(card.Right+gap,y,w,h);
        if(card.Left-gap-w>=area.Left)return new Rectangle(card.Left-gap-w,y,w,h);
        // Oversized custom window: keep controls reachable within the work area.
        // Only the small palette rectangle may overlap the card in this case.
        return new Rectangle(x,Math.Clamp(card.Top,area.Top,area.Bottom-h),w,h);
    }
    private Rectangle PaletteBounds()
    {
        var area=Screen.FromRectangle(Bounds).WorkingArea;
        return LocatePalette(Bounds,area,new Size(ScaleDip((glass?28:32)*controls.Controls.Count+20),ScaleDip(30)),ScaleDip(4));
    }
    private void PlacePalette()
    {
        if(geometryChanging||!autoHide||palette is not {IsDisposed:false}||!IsHandleCreated)return;
        var bounds=PaletteBounds();if(palette.Bounds!=bounds)palette.Bounds=bounds;
    }
    private bool CanShowPalette=>!geometryChanging&&autoHide&&Visible&&WindowState!=FormWindowState.Minimized&&!IsDisposed&&palette is {IsDisposed:false};
    private bool PointerNearPalette()
    {
        var p=Cursor.Position;
        if(Bounds.Contains(p))return true;
        if(palette is not {Visible:true})return false;
        var r=palette.Bounds;
        // Only a narrow geometric bridge keeps the palette alive, never an HWND.
        Rectangle bridge;
        if(r.Bottom<=Top)bridge=Rectangle.FromLTRB(Math.Max(r.Left,Left),r.Bottom,Math.Min(r.Right,Right),Top);
        else if(r.Top>=Bottom)bridge=Rectangle.FromLTRB(Math.Max(r.Left,Left),Bottom,Math.Min(r.Right,Right),r.Top);
        else if(r.Left>=Right)bridge=Rectangle.FromLTRB(Right,Math.Max(r.Top,Top),r.Left,Math.Min(r.Bottom,Bottom));
        else if(r.Right<=Left)bridge=Rectangle.FromLTRB(r.Right,Math.Max(r.Top,Top),Left,Math.Min(r.Bottom,Bottom));
        else bridge=Rectangle.Empty;
        return r.Contains(p)||(bridge.Width>0&&bridge.Height>0&&bridge.Contains(p));
    }
    private void HidePaletteImmediately()
    {
        paletteAnimating=false;
        if(palette is {IsDisposed:false}){palette.Hide();palette.Opacity=1;}
    }
    private void DismissPaletteKeyboard()
    {
        keyboardReveal=false;dismissedUntilExit=PointerNearPalette();
        if(!IsDisposed){Activate();contentView?.Focus();}
        RefreshChrome(false);
    }
    private void SetPaletteTarget(bool show,bool immediate)
    {
        if(!CanShowPalette){HidePaletteImmediately();return;}
        var panel=palette!;
        if(!show&&!panel.Visible){paletteAnimating=false;return;}
        PlacePalette();
        double target=show?1:0;
        if(show&&!panel.Visible){panel.Opacity=immediate||!SystemInformation.IsMenuAnimationEnabled?1:0;panel.Show(this);}
        if(immediate||!SystemInformation.IsMenuAnimationEnabled){
            paletteAnimating=false;if(show)panel.Opacity=1;else HidePaletteImmediately();return;
        }
        if(paletteAnimating&&Math.Abs(animationTo-target)<0.001)return;
        if(Math.Abs(panel.Opacity-target)<0.001){if(!show)HidePaletteImmediately();return;}
        animationFrom=panel.Opacity;animationTo=target;animationStart=Environment.TickCount64;paletteAnimating=true;
    }
    private void PollChrome()
    {
        if(!CanShowPalette){HidePaletteImmediately();return;}
        bool pointer=PointerNearPalette();
        if(!pointer)dismissedUntilExit=false;
        bool interacting=(!dismissedUntilExit&&pointer)||keyboardReveal||controls.ContainsFocus;
        long now=Environment.TickCount64;
        if(interacting){hideAfter=now+ChromeHideGraceMs;SetPaletteTarget(true,false);}
        else if(now>=hideAfter)SetPaletteTarget(false,false);
        if(paletteAnimating&&palette is {Visible:true} panel){
            double t=Math.Clamp((now-animationStart)/(double)PaletteMotionMs,0,1);
            double eased=t*t*(3-2*t);
            panel.Opacity=animationFrom+(animationTo-animationFrom)*eased;
            if(t>=1){paletteAnimating=false;if(animationTo==0)HidePaletteImmediately();}
        }
        revealTimer.Interval=paletteAnimating?16:75;
    }
    internal bool ChromeShown=>autoHide?palette is {Visible:true}:chrome.Visible;
    internal Rectangle ChromePaletteBounds=>palette?.Bounds??Rectangle.Empty;
    internal void RefreshChrome(bool show)
    {
        if(!autoHide){chrome.Visible=true;Opacity=1;return;}
        SetPaletteTarget(show,true);
    }
    protected void RevealChromeFromKeyboard()
    {
        if(!autoHide)return;
        if(keyboardReveal){DismissPaletteKeyboard();return;}
        keyboardReveal=true;dismissedUntilExit=false;RefreshChrome(true);
        if(palette is {Visible:true}){palette.Activate();controls.Controls.OfType<Button>().FirstOrDefault(btn=>btn.Visible)?.Focus();}
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys keyData)
    {
        if(autoHide&&keyData==Keys.F10){RevealChromeFromKeyboard();return true;}
        return base.ProcessCmdKey(ref msg,keyData);
    }
    protected void AddContent(Control content)
    {
        contentView=content;content.Dock=DockStyle.Fill;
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
    private void ReturnToScreen()
    {
        if(IsDisposed||WindowState!=FormWindowState.Normal)return;
        var target=ReachableLocation(Bounds,Screen.AllScreens.Select(s=>s.WorkingArea).ToArray());
        if(target!=Location)Location=target;
    }
    // Unchanged while every part is on some screen, including a window that spans two of them.
    internal static Point ReachableLocation(Rectangle bounds,Rectangle[] areas)
    {
        static long Area(Rectangle r)=>(long)r.Width*r.Height;
        if(areas.Length==0||areas.Sum(a=>Area(Rectangle.Intersect(a,bounds)))>=Area(bounds))return bounds.Location;
        var centre=new Point(bounds.Left+bounds.Width/2,bounds.Top+bounds.Height/2);
        double Distance(Rectangle a){double x=Math.Clamp(centre.X,a.Left,a.Right)-centre.X,y=Math.Clamp(centre.Y,a.Top,a.Bottom)-centre.Y;return x*x+y*y;}
        var area=areas.OrderByDescending(a=>Area(Rectangle.Intersect(a,bounds))).ThenBy(Distance).First();
        return new(Math.Clamp(bounds.Left,area.Left,Math.Max(area.Left,area.Right-bounds.Width)),
            Math.Clamp(bounds.Top,area.Top,Math.Max(area.Top,area.Bottom-bounds.Height)));
    }
    // A small border is reserved for native resize hit testing.
    protected override void WndProc(ref Message m)
    {
        const int WM_NCHITTEST=0x84,HTCLIENT=1,WM_DISPLAYCHANGE=0x7E;
        base.WndProc(ref m);
        // A monitor was unplugged or its size or arrangement changed. Wait until screens are re-read.
        if(m.Msg==WM_DISPLAYCHANGE&&IsHandleCreated&&!IsDisposed)BeginInvoke(ReturnToScreen);
        if(m.Msg!=WM_NCHITTEST||m.Result!=(IntPtr)HTCLIENT||WindowState!=FormWindowState.Normal)return;
        var p=PointToClient(new Point(unchecked((short)(long)m.LParam),unchecked((short)((long)m.LParam>>16))));
        int edge=Math.Max(4,(int)Math.Round(5*DeviceDpi/96d));
        bool left=p.X<edge,right=p.X>=ClientSize.Width-edge,top=p.Y<edge,bottom=p.Y>=ClientSize.Height-edge;
        int hit=top?(left?13:right?14:12):bottom?(left?16:right?17:15):left?10:right?11:1;
        m.Result=(IntPtr)hit;
    }
}
