using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Atelier3DHost;

internal static class AppLogger
{
    private static readonly object Sync = new();
    private const long MaxLogBytes = 5L * 1024 * 1024;

    public static string LogDir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "LogoView", "logs");

    public static string AppLogPath => Path.Combine(LogDir, "app.log");
    public static string CrashLogPath => Path.Combine(LogDir, "crash.log");

    public static void Info(string message) => WriteLine("INFO", message, null);

    public static void Warn(string message) => WriteLine("WARN", message, null);

    public static void Error(string message, Exception ex = null) => WriteLine("ERROR", message, ex);

    public static void WriteCrash(string context, Exception ex)
    {
        WriteLine("CRASH", context, ex);
        try
        {
            lock (Sync)
            {
                Directory.CreateDirectory(LogDir);
                File.AppendAllText(
                    CrashLogPath,
                    $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff}] {context}\n{ex}\n\n",
                    Encoding.UTF8);
            }
        }
        catch
        {
        }
    }

    private static void WriteLine(string level, string message, Exception ex)
    {
        try
        {
            lock (Sync)
            {
                Directory.CreateDirectory(LogDir);
                if (File.Exists(AppLogPath))
                {
                    var fi = new FileInfo(AppLogPath);
                    if (fi.Length > MaxLogBytes)
                    {
                        string bakPath = AppLogPath + ".bak";
                        File.Move(AppLogPath, bakPath, overwrite: true);
                    }
                }

                var sb = new StringBuilder();
                sb.Append('[').Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff")).Append("] ");
                sb.Append('[').Append(level).Append("] ");
                sb.Append(message ?? "");
                if (ex != null)
                {
                    sb.AppendLine();
                    sb.Append(ex);
                }
                sb.AppendLine();
                File.AppendAllText(AppLogPath, sb.ToString(), Encoding.UTF8);
            }
        }
        catch
        {
        }
    }
}

internal sealed class LocalApiServer : IDisposable
{
    private readonly string _wwwDir;
    private readonly string _samplesDir;
    private readonly int _requestedPort;
    private WebApplication _app;

    public string CurrentInitialFile { get; set; }
    public string BaseUrl { get; private set; } = "";

    public LocalApiServer(string wwwDir, string samplesDir, string initialFile, int port = 0)
    {
        _wwwDir = wwwDir;
        _samplesDir = samplesDir;
        CurrentInitialFile = initialFile;
        _requestedPort = port;
    }

    public async Task StartAsync()
    {
        if (_app != null) return;

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = Array.Empty<string>(),
            ContentRootPath = AppContext.BaseDirectory,
            WebRootPath = _wwwDir
        });
        builder.Logging.ClearProviders();
        builder.WebHost.UseKestrel(options =>
        {
            options.Listen(IPAddress.Loopback, _requestedPort);
            options.Limits.MaxRequestBodySize = 256L * 1024 * 1024;
        });

        var app = builder.Build();
        var fileProvider = new PhysicalFileProvider(_wwwDir);
        var contentTypes = CreateContentTypeProvider();

        app.UseDefaultFiles(new DefaultFilesOptions
        {
            FileProvider = fileProvider
        });

        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = fileProvider,
            ContentTypeProvider = contentTypes,
            ServeUnknownFileTypes = true,
            DefaultContentType = "application/octet-stream",
            OnPrepareResponse = ctx =>
            {
                ctx.Context.Response.Headers["Cache-Control"] = "no-cache";
            }
        });

        MapApiRoutes(app);

        await app.StartAsync();
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>();
        BaseUrl = (addresses?.Addresses.FirstOrDefault() ?? $"http://127.0.0.1:{_requestedPort}").TrimEnd('/');
        _app = app;
        AppLogger.Info($"Kestrel loopback server started at {BaseUrl} (www=\"{_wwwDir}\", samples=\"{_samplesDir}\")");
    }

    public void StartSync() => StartAsync().GetAwaiter().GetResult();

    public void WaitForShutdown() => _app?.WaitForShutdown();

    private void MapApiRoutes(WebApplication app)
    {
        app.MapGet("/api/initial-context", () =>
        {
            var samples = Program.ListSupportedFilesInDir(_samplesDir).Select(p => new
            {
                name = Path.GetFileName(p),
                path = p,
                ext = Path.GetExtension(p).ToLowerInvariant()
            }).ToList();

            AppLogger.Info($"[GET /api/initial-context] samples={samples.Count} initialFile=\"{CurrentInitialFile ?? ""}\"");

            string json = JsonSerializer.Serialize(new
            {
                initialFile = CurrentInitialFile,
                smokeOutDir = (string)null,
                samplesDir = _samplesDir,
                sampleFiles = samples,
                version = "1.0.0"
            });
            return Results.Content(json, "application/json; charset=utf-8");
        });

        app.MapGet("/api/list-siblings", (HttpRequest req) =>
        {
            string reqPath = req.Query["path"].ToString().Trim().Trim('"', '\'');
            string resolved = "";
            if (!string.IsNullOrEmpty(reqPath))
            {
                try { resolved = Path.GetFullPath(reqPath); } catch { resolved = reqPath; }
            }
            string dir = string.IsNullOrEmpty(resolved) ? "" : (Path.GetDirectoryName(resolved) ?? "");
            var files = Program.ListSupportedFilesInDir(dir);
            int idx = files.FindIndex(f => string.Equals(Path.GetFullPath(f), resolved, StringComparison.OrdinalIgnoreCase));
            string json = JsonSerializer.Serialize(new { dir, files, currentIndex = idx });
            return Results.Content(json, "application/json; charset=utf-8");
        });

        app.MapGet("/api/file-meta", (HttpRequest req) =>
        {
            string reqPath = req.Query["path"].ToString().Trim().Trim('"', '\'');
            if (string.IsNullOrEmpty(reqPath))
            {
                return Results.Json(new { ok = false, error = "Missing path" }, statusCode: 400);
            }
            string full;
            try { full = Path.GetFullPath(reqPath); }
            catch (Exception ex)
            {
                return Results.Json(new { ok = false, error = ex.Message }, statusCode: 400);
            }
            if (!File.Exists(full))
            {
                return Results.Json(new { ok = false, error = "File not found", path = full }, statusCode: 404);
            }
            var fi = new FileInfo(full);
            string json = JsonSerializer.Serialize(new
            {
                ok = true,
                path = full,
                dir = Path.GetDirectoryName(full) ?? "",
                name = fi.Name,
                ext = fi.Extension.ToLowerInvariant(),
                size = fi.Length,
                mtimeMs = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds()
            });
            return Results.Content(json, "application/json; charset=utf-8");
        });

        app.MapGet("/api/read-file", (HttpRequest req, HttpResponse resp) =>
        {
            string reqPath = req.Query["path"].ToString().Trim().Trim('"', '\'');
            if (string.IsNullOrEmpty(reqPath))
            {
                AppLogger.Error("[GET /api/read-file] 400 Missing path parameter");
                return Results.Json(new { ok = false, error = "Missing path" }, statusCode: 400);
            }

            string full;
            try { full = Path.GetFullPath(reqPath); }
            catch (Exception ex)
            {
                AppLogger.Error($"[GET /api/read-file] 400 Invalid path \"{reqPath}\"", ex);
                return Results.Json(new { ok = false, error = ex.Message }, statusCode: 400);
            }

            if (!File.Exists(full))
            {
                AppLogger.Error($"[GET /api/read-file] 404 Not Found \"{full}\"");
                return Results.Json(new { ok = false, error = "File not found", path = full }, statusCode: 404);
            }

            try
            {
                var fi = new FileInfo(full);
                string metaJson = JsonSerializer.Serialize(new
                {
                    path = full,
                    dir = Path.GetDirectoryName(full) ?? "",
                    name = fi.Name,
                    ext = fi.Extension.ToLowerInvariant(),
                    size = fi.Length,
                    mtimeMs = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds()
                });

                resp.Headers["Access-Control-Expose-Headers"] = "X-Atelier-Meta";
                resp.Headers["X-Atelier-Meta"] = Uri.EscapeDataString(metaJson);
                resp.Headers["Cache-Control"] = "no-store";

                var stream = new FileStream(
                    full,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.ReadWrite | FileShare.Delete,
                    bufferSize: 65536,
                    options: FileOptions.SequentialScan);

                AppLogger.Info($"[GET /api/read-file] 200 OK path=\"{full}\" ext={fi.Extension.ToLowerInvariant()} size={fi.Length}");
                return Results.Stream(stream, "application/octet-stream");
            }
            catch (Exception ex)
            {
                AppLogger.Error($"[GET /api/read-file] 500 Failed reading \"{full}\"", ex);
                return Results.Json(new { ok = false, error = ex.Message }, statusCode: 500);
            }
        });

        app.MapGet("/api/resolve-resource", (HttpRequest req, HttpResponse resp) =>
        {
            string baseFile = req.Query["base"].ToString().Trim().Trim('"', '\'');
            string refPath = req.Query["ref"].ToString().Trim().Trim('"', '\'');
            var res = Program.ResolveExternalResourcePath(baseFile, refPath);
            if (!res.ok)
            {
                AppLogger.Info($"[GET /api/resolve-resource] 404 Miss base=\"{baseFile}\" ref=\"{refPath}\"");
                return Results.Json(new { ok = false, error = "Resource not found" }, statusCode: 404);
            }

            try
            {
                string metaJson = JsonSerializer.Serialize(new
                {
                    resolvedPath = res.resolvedPath,
                    name = res.name,
                    mime = res.mime
                });

                resp.Headers["Access-Control-Expose-Headers"] = "X-Atelier-Meta";
                resp.Headers["X-Atelier-Meta"] = Uri.EscapeDataString(metaJson);
                resp.Headers["Cache-Control"] = "no-store";

                var stream = new FileStream(
                    res.resolvedPath,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.ReadWrite | FileShare.Delete,
                    bufferSize: 65536,
                    options: FileOptions.SequentialScan);

                AppLogger.Info($"[GET /api/resolve-resource] 200 OK ref=\"{refPath}\" -> \"{res.resolvedPath}\"");
                return Results.Stream(stream, "application/octet-stream");
            }
            catch (Exception ex)
            {
                AppLogger.Error($"[GET /api/resolve-resource] 500 Failed \"{res.resolvedPath}\"", ex);
                return Results.Json(new { ok = false, error = ex.Message }, statusCode: 500);
            }
        });

        app.MapPost("/api/log", async (HttpRequest req) =>
        {
            try
            {
                using var reader = new StreamReader(req.Body, Encoding.UTF8);
                string body = await reader.ReadToEndAsync();
                string level = "info";
                string message = body;
                string detail = "";

                if (!string.IsNullOrWhiteSpace(body))
                {
                    try
                    {
                        var node = JsonNode.Parse(body);
                        level = (node?["level"]?.ToString() ?? "info").Trim().ToLowerInvariant();
                        message = node?["message"]?.ToString() ?? "";
                        detail = node?["detail"]?.ToString() ?? "";
                    }
                    catch
                    {
                    }
                }

                string line = string.IsNullOrEmpty(detail)
                    ? $"[FE:{level}] {message}"
                    : $"[FE:{level}] {message} | {detail}";

                if (level == "error" || level == "err")
                    AppLogger.Error(line);
                else if (level == "warn" || level == "warning")
                    AppLogger.Warn(line);
                else
                    AppLogger.Info(line);

                return Results.Content("{\"ok\":true}", "application/json; charset=utf-8");
            }
            catch (Exception ex)
            {
                AppLogger.Error("[POST /api/log] Error recording frontend log", ex);
                return Results.Content("{\"ok\":false}", "application/json; charset=utf-8");
            }
        });
    }

    private static FileExtensionContentTypeProvider CreateContentTypeProvider()
    {
        var provider = new FileExtensionContentTypeProvider();
        provider.Mappings[".woff2"] = "font/woff2";
        provider.Mappings[".ttf"] = "font/ttf";
        provider.Mappings[".webp"] = "image/webp";
        provider.Mappings[".wasm"] = "application/wasm";
        provider.Mappings[".stl"] = "model/stl";
        provider.Mappings[".obj"] = "text/plain; charset=utf-8";
        provider.Mappings[".mtl"] = "text/plain; charset=utf-8";
        provider.Mappings[".glb"] = "model/gltf-binary";
        provider.Mappings[".gltf"] = "model/gltf+json";
        provider.Mappings[".3mf"] = "model/3mf";
        provider.Mappings[".ply"] = "application/octet-stream";
        provider.Mappings[".fbx"] = "application/octet-stream";
        provider.Mappings[".dae"] = "model/vnd.collada+xml";
        provider.Mappings[".off"] = "text/plain; charset=utf-8";
        provider.Mappings[".js"] = "text/javascript; charset=utf-8";
        provider.Mappings[".mjs"] = "text/javascript; charset=utf-8";
        provider.Mappings[".css"] = "text/css; charset=utf-8";
        return provider;
    }

    public void StopSync()
    {
        if (_app == null) return;
        try
        {
            _app.StopAsync().GetAwaiter().GetResult();
            _app.DisposeAsync().AsTask().GetAwaiter().GetResult();
        }
        catch
        {
        }
        finally
        {
            _app = null;
        }
    }

    public void Dispose() => StopSync();
}

internal static class Program
{
    private static readonly HashSet<string> SupportedExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".stl", ".obj", ".3mf", ".glb", ".gltf", ".ply", ".fbx", ".dae", ".off"
    };

    private static readonly Dictionary<string, string> MimeMap = new(StringComparer.OrdinalIgnoreCase)
    {
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".webp"] = "image/webp",
        [".bmp"] = "image/bmp",
        [".tga"] = "application/octet-stream",
        [".gif"] = "image/gif",
        [".svg"] = "image/svg+xml",
        [".bin"] = "application/octet-stream",
        [".mtl"] = "text/plain; charset=utf-8",
    };

    private static string ExtractModelPathFromArgs(string[] args, int skipIndex = -1)
    {
        if (args == null) return null;
        for (int i = 0; i < args.Length; i++)
        {
            if (i == skipIndex) continue;
            string raw = args[i];
            if (string.IsNullOrWhiteSpace(raw) || raw.StartsWith('-')) continue;
            string cleaned = raw.Trim().Trim('"', '\'');
            try
            {
                string resolved = Path.GetFullPath(cleaned);
                string ext = Path.GetExtension(resolved);
                if (SupportedExts.Contains(ext) && File.Exists(resolved))
                {
                    return resolved;
                }
            }
            catch
            {
            }
        }
        return null;
    }

    internal static (string wwwDir, string samplesDir) ResolveContentDirs()
    {
        string baseDir = AppContext.BaseDirectory;
        string packagedWww = Path.Combine(baseDir, "www");
        string packagedSamples = Path.Combine(baseDir, "samples");
        if (Directory.Exists(packagedWww) && File.Exists(Path.Combine(packagedWww, "index.html")))
        {
            return (packagedWww, Directory.Exists(packagedSamples) ? packagedSamples : Path.Combine(packagedWww, "samples"));
        }

        DirectoryInfo cur = new(baseDir);
        while (cur != null)
        {
            if (File.Exists(Path.Combine(cur.FullName, "index.html")) && Directory.Exists(Path.Combine(cur.FullName, "samples")))
            {
                return (cur.FullName, Path.Combine(cur.FullName, "samples"));
            }
            cur = cur.Parent;
        }

        return (baseDir, Path.Combine(baseDir, "samples"));
    }

    [STAThread]
    private static void Main(string[] args)
    {
        string safeArgs = args == null ? "" : string.Join(" ", args.Select(a => $"\"{a}\""));
        var (wwwDir, samplesDir) = ResolveContentDirs();

        int serveIdx = Array.FindIndex(args ?? Array.Empty<string>(), a => string.Equals(a, "--serve-only", StringComparison.OrdinalIgnoreCase));
        if (serveIdx >= 0)
        {
            int port = 8789;
            int skipIdx = -1;
            if (serveIdx + 1 < args.Length && int.TryParse(args[serveIdx + 1], out int parsedPort) && parsedPort >= 0)
            {
                port = parsedPort;
                skipIdx = serveIdx + 1;
            }
            string initialServeFile = ExtractModelPathFromArgs(args, skipIdx);
            AppLogger.Info($"=== LogoView III Startup (--serve-only) args=[{safeArgs}] baseDir=\"{AppContext.BaseDirectory}\" wwwDir=\"{wwwDir}\" samplesDir=\"{samplesDir}\" initialFile=\"{initialServeFile ?? ""}\" ===");

            using var server = new LocalApiServer(wwwDir, samplesDir, initialServeFile, port);
            server.StartSync();
            Console.WriteLine($"READY {server.BaseUrl}");
            server.WaitForShutdown();
            AppLogger.Info("LogoView III headless server stopped.");
            return;
        }

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        Application.ThreadException += (_, e) =>
        {
            AppLogger.WriteCrash("ThreadException", e.Exception);
            MessageBox.Show($"LogoView · III 运行异常：{e.Exception.Message}\n详情已写入：{AppLogger.AppLogPath}",
                "LogoView · III", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        };
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            if (e.ExceptionObject is Exception ex) AppLogger.WriteCrash("UnhandledException", ex);
        };

        string initialFile = ExtractModelPathFromArgs(args);
        AppLogger.Info($"=== LogoView III Startup (GUI) args=[{safeArgs}] baseDir=\"{AppContext.BaseDirectory}\" wwwDir=\"{wwwDir}\" samplesDir=\"{samplesDir}\" initialFile=\"{initialFile ?? ""}\" ===");

        string safeUser = new string((Environment.UserName ?? "user").Where(char.IsLetterOrDigit).ToArray());
        if (string.IsNullOrEmpty(safeUser)) safeUser = "user";

        string mutexName = $"Local\\LogoView_SingleInstance_{safeUser}";
        string pipeName = $"LogoView_Pipe_{safeUser}";

        var mutex = new Mutex(true, mutexName, out bool isFirstInstance);
        bool ownsMutex = isFirstInstance;
        if (!isFirstInstance)
        {
            AppLogger.Info($"Secondary instance contacting primary over pipe {pipeName} payload=\"{initialFile ?? "__FOCUS__"}\"");
            bool handedOff = false;
            try
            {
                using var client = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                client.Connect(1200);
                using var writer = new StreamWriter(client, Encoding.UTF8, leaveOpen: true);
                using var reader = new StreamReader(client, Encoding.UTF8, leaveOpen: true);
                writer.WriteLine(initialFile ?? "__FOCUS__");
                writer.Flush();
                var ackTask = reader.ReadLineAsync();
                if (ackTask.Wait(1200) && string.Equals(ackTask.Result?.Trim(), "OK", StringComparison.Ordinal))
                {
                    handedOff = true;
                }
            }
            catch (Exception ex)
            {
                AppLogger.Warn($"Secondary instance pipe relay failed ({ex.Message})");
            }

            if (handedOff)
            {
                mutex.Dispose();
                return;
            }

            AppLogger.Warn("Stale/unresponsive LogoView instance detected; terminating and taking over");
            foreach (var proc in Process.GetProcessesByName("LogoView"))
            {
                try
                {
                    if (proc.Id != Environment.ProcessId)
                    {
                        proc.Kill(true);
                        proc.WaitForExit(1500);
                    }
                }
                catch
                {
                }
            }

            try
            {
                ownsMutex = mutex.WaitOne(2000);
            }
            catch (AbandonedMutexException)
            {
                ownsMutex = true;
            }
        }

        try
        {
            using var form = new MainForm(initialFile, pipeName, wwwDir, samplesDir);
            Application.Run(form);
        }
        finally
        {
            if (ownsMutex)
            {
                try { mutex.ReleaseMutex(); } catch { }
            }
            mutex.Dispose();
        }

        AppLogger.Info("=== LogoView III Exit (GUI) ===");
        Environment.Exit(0);
    }

    internal static string GetMimeType(string filePath)
    {
        string ext = Path.GetExtension(filePath) ?? "";
        return MimeMap.TryGetValue(ext, out string mime) ? mime : "application/octet-stream";
    }

    internal static List<string> ListSupportedFilesInDir(string dirPath)
    {
        try
        {
            if (string.IsNullOrEmpty(dirPath) || !Directory.Exists(dirPath)) return new List<string>();
            return Directory.EnumerateFiles(dirPath)
                .Where(f => SupportedExts.Contains(Path.GetExtension(f)))
                .OrderBy(f => Path.GetFileName(f), StringComparer.CurrentCultureIgnoreCase)
                .ToList();
        }
        catch
        {
            return new List<string>();
        }
    }

    internal static (bool ok, string resolvedPath, string name, string mime) ResolveExternalResourcePath(string baseFilePath, string rawRef)
    {
        if (string.IsNullOrWhiteSpace(baseFilePath) || string.IsNullOrWhiteSpace(rawRef))
            return (false, null, null, null);

        string baseDir;
        try { baseDir = Path.GetDirectoryName(Path.GetFullPath(baseFilePath)); }
        catch { return (false, null, null, null); }
        if (string.IsNullOrEmpty(baseDir) || !Directory.Exists(baseDir))
            return (false, null, null, null);

        string refStr = rawRef.Trim().Trim('"', '\'');
        if (string.IsNullOrEmpty(refStr) || refStr.StartsWith("data:", StringComparison.OrdinalIgnoreCase) || refStr.StartsWith("blob:", StringComparison.OrdinalIgnoreCase))
            return (false, null, null, null);

        try { refStr = Uri.UnescapeDataString(refStr); } catch { }

        string normSlash = refStr.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
        string baseName = Path.GetFileName(normSlash);

        // 第 1–3 层：相对路径、正反斜杠归一化、同目录文件名、常见子目录
        var candidates = new List<string>();
        if (!Path.IsPathRooted(normSlash))
        {
            try { candidates.Add(Path.GetFullPath(Path.Combine(baseDir, normSlash))); } catch { }
        }
        else if (File.Exists(normSlash))
        {
            candidates.Add(normSlash);
        }

        string[] texSubDirs = { "textures", "Textures", "maps", "materials" };
        if (!string.IsNullOrEmpty(baseName))
        {
            candidates.Add(Path.Combine(baseDir, baseName));
            foreach (string sub in texSubDirs)
            {
                candidates.Add(Path.Combine(baseDir, sub, baseName));
            }
        }

        foreach (string cand in candidates)
        {
            try
            {
                if (File.Exists(cand))
                {
                    return (true, cand, Path.GetFileName(cand), GetMimeType(cand));
                }
            }
            catch
            {
            }
        }

        // 第 4 层：同目录及纹理子目录忽略大小写扫描文件名匹配
        if (!string.IsNullOrEmpty(baseName))
        {
            var scanDirs = new List<string> { baseDir };
            foreach (string sub in texSubDirs)
            {
                string subPath = Path.Combine(baseDir, sub);
                if (Directory.Exists(subPath)) scanDirs.Add(subPath);
            }

            foreach (string dir in scanDirs)
            {
                try
                {
                    foreach (string file in Directory.EnumerateFiles(dir))
                    {
                        if (string.Equals(Path.GetFileName(file), baseName, StringComparison.OrdinalIgnoreCase))
                        {
                            return (true, file, Path.GetFileName(file), GetMimeType(file));
                        }
                    }
                }
                catch
                {
                }
            }
        }

        return (false, null, null, null);
    }

    private sealed class MainForm : Form
    {
        private readonly string _initialFile;
        private readonly string _pipeName;
        private readonly string _wwwDir;
        private readonly string _samplesDir;
        private readonly WebView2 _webView;
        private readonly CancellationTokenSource _cts = new();
        private LocalApiServer _apiServer;
        private bool _webReady;
        private string _pendingExternalFile;

        public MainForm(string initialFile, string pipeName, string wwwDir, string samplesDir)
        {
            _initialFile = initialFile;
            _pipeName = pipeName;
            _wwwDir = wwwDir;
            _samplesDir = samplesDir;

            Text = "LogoView · III";
            Width = 1440;
            Height = 900;
            MinimumSize = new Size(1080, 700);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = ColorTranslator.FromHtml("#141517");

            string iconFile = Path.Combine(_wwwDir, "assets", "icon.ico");
            if (File.Exists(iconFile))
            {
                try { Icon = new Icon(iconFile); } catch { }
            }

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = ColorTranslator.FromHtml("#141517")
            };
            Controls.Add(_webView);

            Shown += async (_, _) => await InitWebViewAsync();
            FormClosing += (_, _) =>
            {
                AppLogger.Info("MainForm FormClosing");
                _cts.Cancel();
            };

            StartPipeListener();
        }

        private void StartPipeListener()
        {
            var th = new Thread(async () =>
            {
                while (!_cts.IsCancellationRequested)
                {
                    try
                    {
                        using var server = new NamedPipeServerStream(
                            _pipeName,
                            PipeDirection.InOut,
                            1,
                            PipeTransmissionMode.Byte,
                            PipeOptions.Asynchronous);
                        await server.WaitForConnectionAsync(_cts.Token);
                        using var reader = new StreamReader(server, Encoding.UTF8, leaveOpen: true);
                        using var writer = new StreamWriter(server, Encoding.UTF8, leaveOpen: true);
                        string msg = await reader.ReadLineAsync();
                        if (!IsDisposed && IsHandleCreated)
                        {
                            await writer.WriteLineAsync("OK");
                            await writer.FlushAsync();
                            if (!string.IsNullOrWhiteSpace(msg))
                            {
                                BeginInvoke(new Action(() => HandleExternalOpen(msg.Trim())));
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                        break;
                    }
                    catch
                    {
                        if (_cts.IsCancellationRequested) break;
                        Thread.Sleep(200);
                    }
                }
            })
            { IsBackground = true };
            th.Start();
        }

        private void HandleExternalOpen(string msg)
        {
            AppLogger.Info($"HandleExternalOpen msg=\"{msg}\" webReady={_webReady}");
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            if (msg == "__FOCUS__") return;

            if (_webReady && _webView.CoreWebView2 != null)
            {
                string payload = JsonSerializer.Serialize(new { type = "open-external-file", path = msg });
                _webView.CoreWebView2.PostWebMessageAsJson(payload);
            }
            else
            {
                _pendingExternalFile = msg;
                if (_apiServer != null) _apiServer.CurrentInitialFile = msg;
            }
        }

        private async Task InitWebViewAsync()
        {
            try
            {
                _apiServer = new LocalApiServer(_wwwDir, _samplesDir, _initialFile, 0);
                await _apiServer.StartAsync();

                string userDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "LogoView", "WebView2Data");
                Directory.CreateDirectory(userDataDir);

                var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
                await _webView.EnsureCoreWebView2Async(env);

                var core = _webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = true;

                core.WebMessageReceived += OnWebMessageReceived;
                core.ProcessFailed += (_, e) =>
                {
                    AppLogger.Error($"WebView2 ProcessFailed kind={e.ProcessFailedKind} reason={e.Reason} exitCode={e.ExitCode}");
                };
                core.NavigationCompleted += (_, e) =>
                {
                    if (e.IsSuccess)
                    {
                        AppLogger.Info($"WebView2 NavigationCompleted OK url={_webView.Source}");
                        _webReady = true;
                        if (!string.IsNullOrEmpty(_pendingExternalFile))
                        {
                            string fp = _pendingExternalFile;
                            _pendingExternalFile = null;
                            HandleExternalOpen(fp);
                        }
                    }
                    else
                    {
                        AppLogger.Error($"WebView2 NavigationCompleted FAILED status={e.WebErrorStatus} navId={e.NavigationId}");
                    }
                };

                string entryUrl = $"{_apiServer.BaseUrl}/index.html";
                AppLogger.Info($"Navigating WebView2 to {entryUrl}");
                _webView.Source = new Uri(entryUrl);
            }
            catch (Exception ex)
            {
                AppLogger.WriteCrash("InitWebViewAsync", ex);
                MessageBox.Show(
                    $"初始化 WebView2 运行时失败：{ex.Message}\n详情已写入：{AppLogger.AppLogPath}",
                    "LogoView · III",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string raw = null;
            try { raw = e.TryGetWebMessageAsString(); } catch { return; }
            if (string.IsNullOrWhiteSpace(raw)) return;

            JsonNode doc;
            try { doc = JsonNode.Parse(raw); } catch { return; }
            long id = doc?["id"]?.GetValue<long>() ?? 0;
            string action = doc?["action"]?.GetValue<string>() ?? "";
            JsonNode payload = doc?["payload"];

            AppLogger.Info($"[RPC] action={action} id={id}");

            if (action == "resolve-dropped-file")
            {
                string droppedPath = "";
                try
                {
                    if (e.AdditionalObjects != null && e.AdditionalObjects.Count > 0 && e.AdditionalObjects[0] is CoreWebView2File wvFile)
                    {
                        droppedPath = wvFile.Path ?? "";
                    }
                }
                catch (Exception ex)
                {
                    AppLogger.Error("[RPC resolve-dropped-file] failed", ex);
                }
                AppLogger.Info($"[RPC resolve-dropped-file] resolved=\"{droppedPath}\"");
                ReplyRpc(id, true, droppedPath, null);
                return;
            }

            if (action == "open-model-dialog")
            {
                BeginInvoke(new Action(() =>
                {
                    using var dlg = new OpenFileDialog
                    {
                        Title = "打开 3D 模型文件",
                        Filter = "全部支持的 3D 格式|*.stl;*.obj;*.3mf;*.glb;*.gltf;*.ply;*.fbx;*.dae;*.off|3D 打印网格 (*.stl;*.3mf;*.ply;*.off)|*.stl;*.3mf;*.ply;*.off|通用交换格式 (*.obj;*.glb;*.gltf;*.fbx;*.dae)|*.obj;*.glb;*.gltf;*.fbx;*.dae"
                    };
                    string chosen = dlg.ShowDialog(this) == DialogResult.OK ? dlg.FileName : null;
                    AppLogger.Info($"[RPC open-model-dialog] chosen=\"{chosen ?? "(canceled)"}\"");
                    ReplyRpc(id, true, chosen, null);
                }));
                return;
            }

            if (action == "save-export-dialog")
            {
                string defaultName = payload?["defaultName"]?.GetValue<string>() ?? "export.stl";
                string filterStr = BuildWinFormsFilter(payload?["filters"]?.AsArray());
                BeginInvoke(new Action(() =>
                {
                    using var dlg = new SaveFileDialog
                    {
                        Title = "导出模型或渲染图",
                        FileName = defaultName,
                        Filter = filterStr
                    };
                    if (dlg.ShowDialog(this) == DialogResult.OK)
                    {
                        AppLogger.Info($"[RPC save-export-dialog] target=\"{dlg.FileName}\"");
                        ReplyRpc(id, true, new { canceled = false, filePath = dlg.FileName }, null);
                    }
                    else
                    {
                        AppLogger.Info("[RPC save-export-dialog] canceled");
                        ReplyRpc(id, true, new { canceled = true }, null);
                    }
                }));
                return;
            }

            if (action == "write-exported-file")
            {
                try
                {
                    string targetPath = payload?["path"]?.GetValue<string>() ?? "";
                    string b64 = payload?["base64"]?.GetValue<string>() ?? "";
                    byte[] bytes = Convert.FromBase64String(b64);
                    File.WriteAllBytes(targetPath, bytes);
                    AppLogger.Info($"[RPC write-exported-file] wrote {bytes.Length} bytes to \"{targetPath}\"");
                    ReplyRpc(id, true, new { ok = true, filePath = targetPath, size = bytes.Length }, null);
                }
                catch (Exception ex)
                {
                    AppLogger.Error("[RPC write-exported-file] failed", ex);
                    ReplyRpc(id, false, null, ex.Message);
                }
                return;
            }
        }

        private static string BuildWinFormsFilter(JsonArray filters)
        {
            if (filters == null || filters.Count == 0) return "All Files|*.*";
            var parts = new List<string>();
            foreach (var item in filters)
            {
                string name = item?["name"]?.GetValue<string>() ?? "Files";
                var exts = item?["extensions"]?.AsArray()?.Select(x => "*." + x.GetValue<string>())?.ToArray();
                string pat = exts != null && exts.Length > 0 ? string.Join(";", exts) : "*.*";
                parts.Add($"{name} ({pat})|{pat}");
            }
            return string.Join("|", parts);
        }

        private void ReplyRpc(long id, bool ok, object result, string error)
        {
            if (_webView.CoreWebView2 == null || IsDisposed) return;
            string json = JsonSerializer.Serialize(new { type = "rpc-reply", id, ok, result, error });
            _webView.CoreWebView2.PostWebMessageAsJson(json);
        }
    }
}
