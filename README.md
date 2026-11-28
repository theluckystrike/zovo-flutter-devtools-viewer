# Flutter DevTools Trace Viewer for VS Code

Inspect `.flutter-trace.json`, `.dart-profile.json`, `.devtools.json` and `.vm-profile.json` captures locally with zero network calls. Runs 100% offline in Cursor, Windsurf, VSCodium, Trae, and VS Code.

Flutter DevTools Performance exports, Dart VM CPU profiler dumps and DevTools memory captures serialize frame timings (`flutterFrames`), timeline spans (`traceEvents`), Dart VM `cpuProfile` samples and heap snapshots into dense JSON files. This extension parses them statically in plain JavaScript without launching a Flutter DevTools server or uploading mobile app telemetry to an external viewer.

![Flutter DevTools Trace Viewer showing janky frames, Dart CPU hotspots, memory stats and findings](https://github.com/theluckystrike/zovo-flutter-devtools-viewer/raw/HEAD/images/screenshot.png)

## What it opens

- Flutter DevTools Performance exports (`*.flutter-trace.json`, `*.devtools.json`).
- Dart VM CPU profiler JSON exports (`*.dart-profile.json`, `*.vm-profile.json`).
- Combined DevTools captures containing `flutterFrames`, `traceEvents`, `cpuProfile` and `memory` blocks.

## The free part

- Summary bar shows capture dialect, total frames, janky frame count, CPU sample count, heap/RSS stats and findings.
- Main table lists every parsed Flutter frame, Dart CPU hotspot, timeline span and memory counter with build/raster duration and risk status.
- Hot Frames & Functions view isolates frames exceeding the 16.67ms 60fps budget, shader compilation stalls and top Dart CPU functions.
- Memory & Metadata view shows Dart VM RSS, heap capacity, external allocation counters and device/app metadata.
- Findings view flags 60fps and 30fps UI/Raster jank, shader compilation stalls, expensive `build()` or `paint()` spans, local workstation paths and embedded API tokens or credentials in trace arguments.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps. Generate a Markdown performance and security audit for one Flutter or Dart capture or a folder, compare two `.flutter-trace.json` or `.dart-profile.json` exports in Markdown across frame jank and hot functions, or export Markdown and CSV frame and hotspot inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Exported Flutter DevTools JSON files often contain thousands of frame records, nested timeline events and Dart VM function tables on a single line, alongside local source paths or debug request headers. Opening them in a local table viewer surfaces dropped frames, shader stalls and leaked secrets right away without starting a Dart VM service or uploading captures.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-flutter-devtools-viewer/](https://vscode.zovo.one/extensions/zovo-flutter-devtools-viewer/), browse Open VSX builds at [vscode.zovo.one/open-vsx/](https://vscode.zovo.one/open-vsx/), check team licensing at [vscode.zovo.one/enterprise/](https://vscode.zovo.one/enterprise/), or view [Zovo Pro](https://vscode.zovo.one/pro/).

## Related Offline Zovo Tools

- [Flutter Pubspec Viewer](https://open-vsx.org/extension/zovo/zovo-flutter-pubspec-viewer)
- [Dart Analysis Viewer](https://open-vsx.org/extension/zovo/zovo-dart-analysis-viewer)
- [Chrome Trace & Perf Viewer](https://open-vsx.org/extension/zovo/zovo-chrome-trace-viewer)
