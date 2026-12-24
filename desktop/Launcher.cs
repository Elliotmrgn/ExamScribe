using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Launcher {
    static int Port = 8123;
    const string Home = "http://127.0.0.1:8123/web/index.html";
    static readonly Dictionary<string,byte[]> Files = new Dictionary<string,byte[]>();
    static readonly Dictionary<string,string> Types = new Dictionary<string,string> {
        {".html","text/html; charset=utf-8"}, {".css","text/css"}, {".js","text/javascript"},
        {".mjs","text/javascript"}, {".ttf","font/ttf"}, {".png","image/png"}, {".gz","application/gzip"},
        {".webmanifest","application/manifest+json"}
    };

    static void LoadSite() {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("web.zip"))
        using (var zip = new ZipArchive(resource)) {
            foreach (var entry in zip.Entries) {
                using (var input = entry.Open())
                using (var output = new MemoryStream()) {
                    input.CopyTo(output);
                    Files.Add("/"+entry.FullName,output.ToArray());
                }
            }
        }
    }

    // Only serve fixed assets from the embedded archive, never the user's disk.
    static void Serve(object state) {
        using (var client = (TcpClient)state) {
            try {
                client.ReceiveTimeout = 5000;
                client.SendTimeout = 10000;
                using (var stream = client.GetStream()) {
                    var buffer = new byte[16384];
                    int length = 0;
                    string request;
                    do {
                        int count = stream.Read(buffer,length,buffer.Length-length);
                        if (count == 0) return;
                        length += count;
                        request = Encoding.ASCII.GetString(buffer,0,length);
                    } while (!request.Contains("\r\n\r\n"));
                    string[] lines = request.Split(new[]{"\r\n"},StringSplitOptions.None);
                    string[] first = lines[0].Split(' ');
                    if (first.Length != 3 || (first[0] != "GET" && first[0] != "HEAD")) return;
                    bool local = false;
                    foreach (string line in lines) {
                        if (line.Length == 0) break;
                        if (line.Equals("Host: 127.0.0.1:"+Port,StringComparison.OrdinalIgnoreCase)) local = true;
                    }
                    if (!local) return;
                    string path = first[1].Split('?')[0];
                    if (path == "/" || path == "/web/") path = "/web/index.html";
                    byte[] body;
                    bool found = Files.TryGetValue(path,out body);
                    if (!found) body = new byte[0];
                    string mime;
                    if (!found || !Types.TryGetValue(Path.GetExtension(path),out mime)) mime = "text/plain";
                    string header = "HTTP/1.1 " + (found ? "200 OK" : "404 Not Found") +
                        "\r\nConnection: close\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff" +
                        "\r\nContent-Type: " + mime + "\r\nContent-Length: " + body.Length + "\r\n\r\n";
                    byte[] bytes = Encoding.ASCII.GetBytes(header);
                    stream.Write(bytes,0,bytes.Length);
                    if (first[0]=="GET") stream.Write(body,0,body.Length);
                }
            } catch (IOException) { } catch (SocketException) { } catch (ArgumentException) { }
        }
    }

    static bool MatchingServer() {
        try {
            var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8123/web/assets.js");
            request.Proxy = null;
            request.AllowAutoRedirect = false;
            request.ReadWriteTimeout = request.Timeout = 1800;
            using (var response = request.GetResponse())
            using (var stream = response.GetResponseStream()) {
                foreach (byte expected in Files["/web/assets.js"]) {
                    if (stream.ReadByte() != expected) return false;
                }
                return stream.ReadByte() == -1;
            }
        } catch (WebException) { return false; } catch (IOException) { return false; }
    }

    static void Open() {
        string edge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            @"Microsoft\Edge\Application\msedge.exe");
        if (File.Exists(edge)) Process.Start(edge,"--app="+Home);
        else Process.Start(Home);
    }

    [STAThread]
    static int Main(string[] args) {
        bool headless = Array.IndexOf(args,"--serve-only") >= 0;
        if (headless && args.Length == 2 && (!Int32.TryParse(args[1],out Port) || Port < 1024 || Port > 65535)) return 2;
        var server = new TcpListener(IPAddress.Loopback,Port);
        try {
            LoadSite();
            server.ExclusiveAddressUse = true;
            server.Start();
        } catch (Exception e) {
            if (!headless && e is SocketException && MatchingServer()) { Open(); return 0; }
            if (!headless) MessageBox.Show("Cannot start ExamScribe. Check the system tray or stop any server on port 8123.\n"+e.Message,"ExamScribe");
            return 1;
        }
        var thread = new Thread(delegate() {
            try {
                while (true) ThreadPool.QueueUserWorkItem(Serve,server.AcceptTcpClient());
            } catch (SocketException) { } catch (ObjectDisposedException) { }
        });
        thread.IsBackground = true;
        thread.Start();
        if (headless) { thread.Join(); return 0; }
        Application.EnableVisualStyles();
        using (var icon = new NotifyIcon()) {
            icon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            icon.Text = "ExamScribe";
            var menu = new ContextMenuStrip();
            menu.Items.Add("Open ExamScribe",null,delegate { Open(); });
            menu.Items.Add("Exit",null,delegate { Application.Exit(); });
            icon.ContextMenuStrip = menu;
            icon.DoubleClick += delegate { Open(); };
            icon.Visible = true;
            Open();
            Application.Run();
            icon.Visible = false;
        }
        server.Stop();
        return 0;
    }
}
