# Zan.Desktop

OS desktop and system integration for Zan, extracted from the standard
library. Namespaces are unchanged, so existing programs compile as-is once
the package is visible to zanc (project `packages/`, `.zan-packages/`, or a
toolchain-relative `packages/` store).

- `Zan.Desktop.Windows` — clipboard (text + CF_HDROP file lists), tray icon,
  screen enumeration, native message box.
- `Zan.Desktop.Input` — global mouse/keyboard state, low-level hooks, hotkeys,
  background input service.
- `Zan.Desktop.Media` — audio device playback; `System.Audio` (a namespace-`System`
  compat entry) delegates to it.
- `Zan.Desktop.Automation` — UI automation over windows and elements.
- `Zan.Desktop.Management` — CPU/memory/storage/display/device/power/registry/
  system info and task scheduling (raw OS APIs, not WMI). Windows is the
  primary target; Linux and macOS cover the query-shaped classes (Cpu,
  Memory, SystemInfo, Storage, Display, Power, TaskScheduler — macOS reads
  sysctl/`mount`/`pmset`/crontab, never throws, and falls back to empty/0
  on unknown hardware such as Apple Silicon), while Device and Registry
  stay Windows-only and throw PlatformNotSupportedException elsewhere.
  Works headless; consumers include Zan.Gui.Browser (cache sizing) and
  Zan.Commercial (device fingerprint).

> 注：基础 2D 图形与几何基元、像素操作、打印（`System.Drawing` / `System.Drawing.Printing`）以及图像解码（`System.Drawing.Imaging`）已独立收敛至专用官方包 `Zan.Drawing`。

Portable clipboard entry points are `Clipboard.SetText/GetText` and
`Clipboard.SetFiles/GetFiles/HasFiles`. Windows file lists use CF_HDROP;
macOS talks to NSPasteboard directly (text and NSURL file lists, no
subprocess). Linux with a reachable X display (including XWayland) owns the
CLIPBOARD selection in-process: a private connection, a hidden window and a
background pump serve `UTF8_STRING`/`STRING`, `text/uri-list` and
`x-special/gnome-copied-files` (INCR for large payloads) without a GUI event
loop; the contents vanish when the process exits unless a clipboard manager
takes them over. Only when no X display can be opened (pure Wayland without
XWayland, headless) does it fall back to wl-clipboard, xclip or xsel.

`Display.Monitors()` on macOS reports CoreGraphics desktop origins, device
pixel dimensions, the actual primary display, color depth and available mode
refresh rate. `Screen.Dpi()` reports logical DPI from the primary screen's
backing scale. On mixed-scale desktops, origins and device pixel dimensions
have different units; multiplying each origin by its screen scale does not
produce a global device-pixel coordinate system. These macOS backends have
cross-compilation coverage; runtime verification requires a macOS desktop.

Everything here talks to the operating system directly (Win32 via
DllImport); server-shaped programs that never reference these namespaces
compile without this package.
