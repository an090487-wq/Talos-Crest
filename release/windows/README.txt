Talos Crest - Windows x64 (standalone preview)
==============================================

How to run
----------
1. Copy TalosCrest.exe anywhere on your Windows PC.
2. Double-click TalosCrest.exe.

You do not need to keep WebView2Loader.dll beside this EXE. On first launch,
Talos unpacks its runtime into a versioned folder under:

  %LOCALAPPDATA%\TalosCrest\

and caches language grammars plus the offline extension catalogue under:

  %APPDATA%\talos\standalone-assets\

It then starts from the unpacked runtime. Copying only the EXE to another PC
works.

Requirements
------------
- Windows 10 or 11, 64-bit.
- Microsoft Edge WebView2 Runtime. Windows 11 usually includes it. If the app
  reports that WebView2 is missing, install "WebView2 Runtime (Evergreen)"
  from Microsoft and run TalosCrest.exe again.
- Not an ARM Windows build.

Notes
-----
- This build does not need installation or administrator rights.
- Settings and workspaces live under your Windows user profile, not beside the
  EXE.
- The terminal runs a real shell (PowerShell by default on Windows).
