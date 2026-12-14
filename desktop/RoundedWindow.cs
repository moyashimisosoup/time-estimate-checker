using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace TimeEstimateChecker;

// Native frameless shell. The drag surface is separate from the WebView,
// so typing, selecting, scrolling and the timer's controls are unaffected.
internal class RoundedWindow : Form
{
    private readonly Panel chrome = new() { Dock = DockStyle.Top, Height = 32 };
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
        BackColor = Color.FromArgb(246,247,248);
        ForeColor = Color.FromArgb(47,74,99);
        Padding = new Padding(5);
        chrome.BackColor = BackColor;
        title.Text = caption;
        title.Font = new Font("Yu Gothic UI",9,FontStyle.Regular);
        title.MouseDown += Drag;
        chrome.MouseDown += Drag;
        chrome.Controls.Add(title);
        chrome.Controls.Add(controls);
        Controls.Add(chrome);
        AddChrome("×","閉じる",()=>Close());
        if(allowMinimize) AddChrome("−","最小化",()=>WindowState=FormWindowState.Minimized);
    }

    protected Button AddChrome(string text,string description,Action action)
    {
        var button = new Button { Text = text, AccessibleName = description, AccessibleDescription = description,
            AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, MinimumSize = new Size(34,30),
            FlatStyle = FlatStyle.Flat, Font = new Font("Yu Gothic UI",9,FontStyle.Regular), ForeColor=ForeColor,
            BackColor=BackColor, Margin=new Padding(1,0,1,0), Padding=new Padding(5,0,5,0), TabStop=true };
        button.FlatAppearance.BorderSize=0;
        button.FlatAppearance.MouseOverBackColor=Color.FromArgb(226,236,238);
        button.Click += (_,_)=>action();
        controls.Controls.Add(button);
        return button;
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
