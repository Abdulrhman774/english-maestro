using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using EnglishDesktop.Services;
using Microsoft.Web.WebView2.Core;

namespace EnglishDesktop;

public partial class MainWindow : Window
{
    private const string AppVirtualHost = "app.englishstudio.local";

    private HostBridge? _bridge;
    private bool _isWindowFullscreen;
    private WindowStyle _prevWindowStyle;
    private WindowState _prevWindowState;
    private ResizeMode _prevResizeMode;

    public MainWindow()
    {
        InitializeComponent();
        SourceInitialized += (_, _) => EnableDarkTitleBar();
        PreviewKeyDown += MainWindow_PreviewKeyDown;
        Loaded += MainWindow_Loaded;
        Closed += (_, _) => _bridge?.Shutdown();
    }

    private void MainWindow_PreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.F11)
        {
            e.Handled = true;
            ToggleWindowFullscreen();
        }
    }

    public void ToggleWindowFullscreen()
    {
        if (!_isWindowFullscreen)
        {
            _prevWindowStyle = WindowStyle;
            _prevWindowState = WindowState;
            _prevResizeMode = ResizeMode;

            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Normal;
            WindowState = WindowState.Maximized;
            _isWindowFullscreen = true;
        }
        else
        {
            WindowStyle = _prevWindowStyle;
            ResizeMode = _prevResizeMode;
            WindowState = _prevWindowState;
            _isWindowFullscreen = false;
        }
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "EnglishDesktop",
                "WebView2Data");
            Directory.CreateDirectory(userDataDir);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await WebView.EnsureCoreWebView2Async(env);

            var core = WebView.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;

            var allowedMenuNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                "cut", "copy", "copyImage", "paste", "pasteAndMatchStyle", "delete",
                "selectAll", "undo", "redo", "emoji"
            };
            core.ContextMenuRequested += (_, args) =>
            {
                for (int i = args.MenuItems.Count - 1; i >= 0; i--)
                {
                    var item = args.MenuItems[i];
                    if (item.Kind == CoreWebView2ContextMenuItemKind.Separator) continue;
                    if (!allowedMenuNames.Contains(item.Name))
                    {
                        args.MenuItems.RemoveAt(i);
                    }
                }
                while (args.MenuItems.Count > 0 && args.MenuItems[0].Kind == CoreWebView2ContextMenuItemKind.Separator)
                    args.MenuItems.RemoveAt(0);
                while (args.MenuItems.Count > 0 && args.MenuItems[^1].Kind == CoreWebView2ContextMenuItemKind.Separator)
                    args.MenuItems.RemoveAt(args.MenuItems.Count - 1);
                if (args.MenuItems.Count == 0)
                {
                    args.Handled = true;
                }
            };

            WebView.CoreWebView2.ContainsFullScreenElementChanged += (_, _) =>
            {
                Dispatcher.Invoke(() =>
                {
                    if (core.ContainsFullScreenElement && !_isWindowFullscreen)
                    {
                        ToggleWindowFullscreen();
                    }
                    else if (!core.ContainsFullScreenElement && _isWindowFullscreen)
                    {
                        ToggleWindowFullscreen();
                    }
                });
            };

            WebView.KeyDown += (_, args) =>
            {
                if (args.Key == Key.F11)
                {
                    args.Handled = true;
                    ToggleWindowFullscreen();
                }
            };

            // Expose native C# HostBridge to Angular as window.chrome.webview.hostObjects.englishHost
            _bridge = new HostBridge(this, core);
            core.AddHostObjectToScript("englishHost", _bridge);

            var wwwroot = ResolveWwwRoot();
            if (wwwroot is null)
            {
                MessageBox.Show(
                    "Could not locate Angular dist files (wwwroot/index.html).\nRun 'npm run build' in english-player first.",
                    "English Maestro",
                    MessageBoxButton.OK,
                    MessageBoxImage.Warning);
                return;
            }

            core.SetVirtualHostNameToFolderMapping(
                AppVirtualHost,
                wwwroot,
                CoreWebView2HostResourceAccessKind.Allow);

            core.Navigate($"https://{AppVirtualHost}/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"Failed to initialize WebView2:\n{ex.Message}",
                "English Maestro Error",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
        }
    }

    private static string? ResolveWwwRoot()
    {
        var localWwwRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (File.Exists(Path.Combine(localWwwRoot, "index.html")))
        {
            return localWwwRoot;
        }

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (var i = 0; i < 6 && dir is not null; i++, dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "english-player", "dist", "english-player", "browser");
            if (File.Exists(Path.Combine(candidate, "index.html")))
            {
                return candidate;
            }
        }
        return null;
    }

    private void EnableDarkTitleBar()
    {
        try
        {
            var hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd == IntPtr.Zero) return;
            int dark = 1;
            if (DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int)) != 0)
            {
                DwmSetWindowAttribute(hwnd, 19, ref dark, sizeof(int));
            }
        }
        catch
        {
            // ignore on older Windows
        }
    }

    [DllImport("dwmapi.dll", PreserveSig = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
}
