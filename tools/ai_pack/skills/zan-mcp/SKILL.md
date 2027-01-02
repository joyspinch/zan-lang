---
name: zan-mcp
description: Drive the Zan SDK through its MCP server (stdio or hosted HTTP) — auto-configuration, --sandbox process local dev mode (run_command with zsh, http_request loopback/remote debugging, zan_gui_snapshot real desktop window + PNG screenshot), tool catalog, read/edit without re-reading, skills over MCP, safety flags, shared deployment. Use when connecting or configuring an AI client for Zan, debugging Zan CLI/HTTP/GUI apps via MCP, or when an MCP call misbehaves.
---

# Using the Zan MCP server

## Connect a project

Use `build/zan-mcp` (macOS/Linux) or `build/zan-mcp.exe` (Windows) in a source tree, or `<ZAN_SDK>/tools/zan-mcp[.exe]` in an installed SDK. Substitute the actual executable path for `<ZAN_MCP>` below. Run initialization only when configuring the project.

```text
<ZAN_MCP> --init-agent .
<ZAN_MCP> --stdio .
```

For **trusted local full-dev mode on macOS or Windows** (unlocks `run_command` including `zsh`, `http_request` for `127.0.0.1`/remote HTTP debugging, and `zan_gui_snapshot` real desktop window launch + PNG capture without client sandbox prompts), configure the client with `--sandbox process`:

```text
<ZAN_MCP> --stdio <project> --sdk-root <sdk> --sandbox process
```

The `--init-agent .` command installs project guidance, skills and client configurations. It preserves existing files by default. Review local changes before any `--force` overwrite. Check the generated command path and working directory, then reopen the project. The client starts the stdio process. `--stdio` is also used for a direct probe: send one JSON-RPC object per line and keep logs on stderr.

For HTTP, use `<ZAN_MCP> . --port 18848` and POST to `/`, `/mcp` or `/rpc`. For shared hosting follow the SDK's `ai/docs/MCP_HOSTING.md`. Check the bind address, `--token-env`, `--read-only`, `--no-exec` and `--frozen-tools` before exposing the service. Keep tokens outside project files.

## Handshake

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
```

`initialize` also returns `instructions` telling you to call `zan_start_here`
first. Do that — it is one round trip and it replaces reading the tree.

## Tools, and what each one is for

Ask-the-toolchain tools (use these before file tools):

| Tool | Answers |
|---|---|
| `zan_start_here` | Layout, entry point, build/run/test commands, the Zan coding rules, the tool catalog, resources, and which optional tools this installation actually has (`available`). |
| `zan_api_search` | `{query, limit?}` → exact stdlib signature, file, line. Use it before writing any call you are not certain of. |
| `zan_example` | `{topic?}` → the files of a shipped, build-verified program; no topic → the catalog (GUI, games, console, HTTP/MVC servers, IoT, DLL libraries). |
| `zan_compile` | `{content, filename?}` → compiles that snippet in an isolated directory and returns `{ok, exitCode, diagnostics[], raw}` with file/line/column. The cheapest way to settle a language question. |
| `zan_build_project` | `{entry?}` (defaults to `src/App.zan` / `src/main.zan`) → builds the workspace project, same structured diagnostics. |
| `zan_gui_snapshot` / `zan_gui_preview` | `{entry?, capture_screenshot?, wait_ms?, keep_open?}` → compiles a GUI entry (auto-detecting `--stdlib-path`, host runtime RID across `win-x64`/`macos-arm64`/`macos-x64`/`linux-x64`/`linux-arm64`, and `packages/` or sibling `../zan-packages-split`), launches the real window on the host desktop (Windows / macOS / Linux, outside headless client sandboxes), returns layout tree / lint / logs plus an MCP `image/png` window screenshot (Windows Win32 `PrintWindow`/`CopyFromScreen`, macOS CoreGraphics + `screencapture`, Linux X11 `xdotool`/`wmctrl`+`import`/`scrot`/`gnome-screenshot` or Wayland `grim`). Set `keep_open: true` to leave the real window open for interactive debugging (`GUI_KEEP_OPEN_PID`); defaults `capture_screenshot: true`, `wait_ms: 1200`. |
| `http_request` | `{url, method?, headers?, body?, timeoutMs?, maxResponseBytes?, followRedirects?}` → sends HTTP(S) requests to loopback (`127.0.0.1`/`localhost`), private, or remote endpoints for API debugging. Enabled automatically with `--sandbox process` or `--allow-network` (disabled by `--no-network`). |
| `pkg_list_installed` | `{}` → list installed packages in project's `.zan-packages/`. |
| `pkg_search` | `{query}` searches the local catalog by name, namespace or description. Without a catalog, only local package names are searched. |
| `pkg_install` | `{name}` copies a locally available package to the project’s `.zan-packages/`. Check for local edits first. Use `zan-pm` for GitHub sources, dependency resolution and reproducible locks. |
| `pkg_info` | `{name}` reads available local README and manifest data. |

Workspace tools: `list_dir`, `read_file`, `write_file`, `edit_file`, `mkdir`,
`delete_path`, `move_path`, `copy_path`, `stat_path`, `find_files`,
`search_text`, `run_command` (supports `sh`, `bash`, `zsh`), `http_request`,
`health_check`, `skills_list`, `skill_read`.

### Reading and editing without reading twice

`read_file` has two modes, and for source code you want the first:

| Call | Returns |
|---|---|
| `{path, from_line, max_lines}` | that line window, `412\| code` numbered, plus `lines`, `to_line`, `truncated`. Default `max_lines` 120, `numbered` off with `numbered:false`. |
| `{path, offset, limit}` | raw bytes from an offset; `encoding=base64` for binaries. |
| `{path}` | the whole file, up to the server's `maxReadBytes`. The expensive one. |

So: `search_text` for the line, `read_file` for that window, `edit_file` for the
change, compile. The numbers in the window are there so you can quote
`path:line` later instead of reading it again.

`edit_file` takes `{path, old, new, all?}` and replaces an exact snippet in
place, so a three-line fix costs three lines of payload instead of the file
twice. It refuses rather than guesses:

* `old` missing from the file → your copy is not byte-exact (whitespace,
  indentation). Re-read that window; do not fall back to `write_file`.
* `old` found more than once → extend it with the surrounding lines until it is
  unique, or pass `all=true` if replacing every occurrence is what you mean.
* Success returns `{replacements, line, bytes}` — the line is where it landed,
  no verification read needed.

`write_file` stays the right tool for a new file or a wholesale replacement.

### Skills over MCP

`skills_list` returns each skill's `name`, `summary`, `bytes` and `scope`
(`project` = `.agents/skills` in the workspace, `installed` = shipped with the
SDK or given by `--skills`) — never the bodies. `skill_read({name, file?})`
returns one body, `SKILL.md` by default, or another file inside that skill's
directory. Read the one that matches the task at hand, once.

Resources (whole-project context without walking directories): `repo://map`,
`repo://symbols`, `repo://routes` — the `tools/repomap` output under `.zanmap/`.
Refresh them after you add or move files.

## Rules the server enforces

* Paths are relative to the workspace root. Absolute paths, drive letters and
  `..` segments are rejected — this is not negotiable, so do not try to reach
  outside; ask for the file to be added to the workspace instead.
* `--read-only` fails every mutating tool (`write_file`, `edit_file`, …);
  `--no-exec` removes `run_command` and GUI preview execution; `--no-network` (or
  `MCP_NO_NETWORK=1`) disables `http_request`, while `--allow-network` (or
  `MCP_ALLOW_NETWORK=1`) or `--sandbox process` enables it. If a call is refused
  for one of these, say so instead of working around it.
* On macOS, if `zan_gui_snapshot` launches the window but `shot.png` is missing,
  grant **Screen Recording** permission in System Settings to the host app
  running `zan-mcp`.
* An optional `zan_*` tool is absent when its backing file is: `knowledge\symbols.json`
  (api search), `knowledge\gallery.json` (examples), `toolchain\zanc.exe`
  (compile/build). Check `available` from `zan_start_here` before blaming the call.
* `--frozen-tools` (what a hosted server runs) advertises the full catalog
  whatever this workspace happens to have, so `tools/list` — and with it the
  cached prefix of your prompt — is identical for every project. A tool that is
  advertised but unbacked still answers with a plain `error:` explaining what is
  missing, so `available` from `zan_start_here` remains the thing to check
  before calling an optional tool, not the catalog.

## Semantic navigation and debugging are separate services

There is **no** MCP wrapper for them; the editor speaks the protocols directly,
both over stdio with `Content-Length` framing:

* `toolchain\zan-lsp.exe` — diagnostics, completion, hover, signature help,
  definition, references, rename, document/workspace symbols, code actions,
  execute command. Language id `zan`.
* `toolchain\zan-dap.exe` — launch/attach, breakpoints (conditional, hit-count,
  logpoints, exception, function), threads, stack traces, scopes, variables,
  `evaluate`, `setVariable`, continue/step/pause/terminate. It drives gdb:
  bundled `toolchain\debugger\bin\gdb.exe`, else `ZAN_GDB`, else system gdb.

If you need a fact that only these can give (a hover signature, a live variable),
either register them in the editor or get it another way — `zan_api_search` for
signatures, a `zan_compile` probe for semantics. Do not claim you queried the LSP
through MCP.

## When something looks wrong

1. `health_check` — is the server the one you think, and which workspace?
2. `zan_start_here` → `available` — is the tool you want even registered?
3. stdio silent? Something wrote non-JSON to stdout, or the request was not a
   single line. Send one compact JSON object per line.
4. HTTP 401 → token missing/mismatched; connection refused → wrong port or the
   server bound to loopback only.
