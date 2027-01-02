# AGENTS.md — working in a Zan project

Rules for any AI agent (ZCode, Cursor, Copilot, Windsurf, Devin, …) that
writes Zan code in this project. They are short on purpose: follow them and the
compiler will agree with you on the first or second try.

## 0. Start with one call, not with a file tour

This SDK ships an MCP server (`zan-mcp`, stdio). If it is connected, call
**`zan_start_here` first**. One call returns the project layout, the entry
point, the build/test commands, the tool catalog and these rules, resolved
against *this* installation. Do not crawl the tree to find out what the project
is.

Not connected? Connect it yourself, no human setup needed: run
`<ZAN_MCP> --init-agent .` from the project root. It writes the client config
files into this project (existing files are kept), and the client then starts
the server automatically the next time the project opens — stdio MCP servers
are spawned by the client, not run by hand. For trusted local development on
macOS/Windows where you also need shell commands (`zsh`/`bash`), loopback HTTP
debugging (`http_request`), and real-window GUI screenshots (`zan_gui_snapshot`),
launch with `--stdio <project> --sdk-root <sdk> --sandbox process`. Until it is
connected, work from `llms.txt` in the SDK root and compile with
`<ZAN_SDK>/toolchain/zanc`.

## 0a. Read once, precisely, then edit

Use search and small source windows to locate the actual implementation. Refresh the relevant lines when concurrent edits or stale indexes may have changed them.

1. `search_text("Foo.Bar")` → `path:line`. Do not open files to look for it.
2. `read_file(path, from_line, max_lines)` → one numbered window around that
   line, wide enough to edit from (say ±40 lines). Not the whole file.
3. `edit_file(path, old, new)` → the *entire* change in one call per site. Not
   one line, re-read, next line.
4. Compile. Only now read again, and only what a diagnostic points at.

Do not re-read a range you already have, do not re-run a search you already ran,
and never read a file just so you can `write_file` it back — `edit_file` needs
only the snippet. If the file is open in the user's editor, its contents are
already in the conversation; use them. `write_file` is for creating a file or
replacing it wholesale, nothing else.

`edit_file` refuses a fuzzy edit instead of guessing: `old` must occur exactly
once (extend it with neighbouring lines until it does, or pass `all=true` on
purpose). A refusal means your snippet does not match the file byte for byte —
re-read that one window rather than switching to a whole-file rewrite.

## 0b. Select skills for the user task

Use `skills_list()` and `skill_read(name)` or the installed `.agents/skills/`.
Combine relevant domain skills with these checks. Read only what applies.

- `product-quality` for a user-facing feature. Start with the existing flow,
  define success and recovery, and distinguish observed market practice from assumptions.
- `interaction-design` for input, lists, editors and game menus. Check real
  actions, feedback, focus and preservation of user work after failure.
- `performance-engineering` for hot paths and performance claims. Compare
  identical workloads on the target platform and check correctness too.
- `quality-assurance` for changed behavior. Verify the affected task after the
  last edit. Report failures and untested paths. A build or zero tests cannot
  establish correct behavior, usability or speed.

Keep project-specific decisions local. Propose transferable lessons with their
scope and evidence for review, and preserve reproducible defects as tests.

## 0c. Make the implementation easy to find

Group paths by domain, feature and responsibility. Give each independent type
its own case-matched `Type.zan` file. For a partial type use `Type.Facet.zan`.
Check build lists, templates, tests and view references when moving code.
Trace a UI event, command or game input to the handler and state it changes.
For an HTTP endpoint use the verb and path with `zan_route_lookup`, verify the
actual method and follow its calls to the entity. Use `zan_orm_lookup` to check
field and column names. If indexes are missing or stale, inspect the source or
refresh them. Preserve published URLs and storage names through explicit mappings.

## 1. Never guess an API or package

Zan is not C#, and looking similar is exactly the trap. Before you write a call
you have not personally verified in this project:

* `zan_api_search("Http.Post")` → exact signature, file, line.
* Check the exact namespace declaration and the project manifest. `pkg_search` searches the local SDK catalog. `pkg_install` only copies a local package. For a locked project use `zan-pm install --frozen` and `zan-pm verify`. For a new dependency verify the author and source, then follow `zan-development` to add it and review `zan.lock`.
* `zan_example("<topic>")` → a shipped, build-verified program to copy from
  (call it with no topic for the catalog).
* Still unsure? `zan_compile` a five-line snippet and read the diagnostic.

Without MCP, check `<ZAN_SDK>/knowledge/symbols.json` or the installed source and compile a small probe.

Inventing a method or package that "should" exist is the single most expensive
mistake in this language: it compiles in your head and nowhere else.

## 2. Compile and verify before you claim

`zan_build_project` (whole project) or `zan_compile` (one snippet) returns
`{ok, exitCode, diagnostics[], raw}` with file/line/column per diagnostic. Fix
diagnostics from the top; a later error is often a consequence of the first.

For GUI layouts, never tweak manual coordinates (Place/Float) inside auto-layout
containers (Panel.Column, Panel.Row, Flex, Grid). Use `zan_gui_snapshot("src/App.zan")`
to launch the real window on the host desktop and inspect its layout tree, hit
regions, layout-lint warnings, and returned window PNG screenshot (pass
`keep_open: true` to keep the window open for interactive debugging).

Without MCP:

```
<ZAN_SDK>/toolchain/zanc <entry.zan> --auto-stdlib -o build/app      # debug build
<ZAN_SDK>/toolchain/zanc <entry.zan> --auto-stdlib --publish -o app  # release
```

Say what you actually ran. "Should work" is not a result.

## 3. Language facts worth knowing before the first edit

* Static types, C#-like syntax, **ARC** memory management — no GC, no manual
  `free`. Cycles need care, not a collector.
* `async`/`await` with a real scheduler; synchronous methods can also wait with `await`. Keep blocking waits off the UI thread.
* A member is reached through its class: `McpServer.Helper(...)`, not a bare
  `Helper(...)`, for static members of the enclosing class.
* Nullability is checked: calling a member on something that may be null is an
  error. Store it, test it, then use it.
* `#if WINDOWS` / `#else` selects platform code; `[DllImport("crt")]` binds a
  native symbol.
* Use the project's build command for multiple source files. `--auto-stdlib` handles library discovery. Import each required namespace explicitly, including subnamespaces.

## 4. Configuration is not code

Hosts, ports, credentials, limits, prices, feature switches and anything a
deployment may want to change belong in the project's config file (server
projects: `config/app.json`, read at startup), never in a source literal. If
you need a new knob, add it to the config file *and* give it a default.

## 5. GUI code uses the component library

Windows and controls come from the standard library's GUI components (designer
`.html` + code-behind, or the immediate-mode loop — `zan_example("gui-window")`
shows both). Do not hand-draw widgets, do not roll your own event loop.

## 6. Server projects: convention isomorphism and single-source attributes

Server projects project URLs directly from the domain directory/namespace,
controller name (stripping any `Controller` suffix) and action name at compile
time — there is no route wiring table to maintain, and redundant `[Route]`
templates that merely repeat the convention path should be omitted:

```zan
// Namespace/directory projects /api/orders/<action> automatically
[Custom(Authorization = CustomAuthorization.ApiAuth)]   // class-level default
public class OrdersController : ApiController {
    [Api("POST", "下单", Lock = "user", Tx = true)]
    public async void Create() { … }                    // POST /api/orders/create

    [Api("GET", "公开状态", Auth = CustomAuthorization.None)]
    public void Public() { … }                          // GET /api/orders/public
}
```

`[Api(...)]` consolidates HTTP verb, title, menu, RBAC `Perm`, `Auth`, request
`Lock`, `ApiMax` and `Tx` in one declaration (split `[Http*]` + `[Custom]` +
`[Description]` attributes remain supported). `CustomAuthorization` is the auth
gate: `None` (public), `Auth` (optional sign-in), `Login` (signed in), `Grant`
(signed in **and** granted this action), `ApiAuth` (token callers). Never
hardcode route/table guesses — inspect live project structure and verify with
`zan_route_lookup`, `zan_orm_lookup`, `zan_api_search` and `zan_example`.

## 7. Keep the project clean

Probes, scratch builds, logs and one-off scripts go in `_scratch/`. Build output
goes in `build/`. Nothing throwaway in the project root.

## 8. Be honest about what you verified

Report the command you ran and its outcome. Distinguish "compiled" from
"tested" from "assumed". If something is unverified, say so — an unflagged
assumption costs more than an admitted gap.

## 9. High-efficiency encapsulation & porting: keep behavior, strip ceremony

Across GUI, games, 3D modeling, data layers, SDKs and servers, Zan favors
high-efficiency encapsulation — 1-hop directory/type/state isomorphism,
single-source compile-time derivation, base-class safety invariants, flat data
layouts and tiered state placement:

* Look the capability up dynamically (`zan_api_search`, `zan_example`,
  `zan_route_lookup`, `zan_orm_lookup`) rather than hardcoding parallel lists
  or hand-rolling stdlib functionality.
* Strip academic/enterprise ceremony in new code and ports alike: keep external
  wire contracts, field names, error codes and user-visible behavior 1:1, but
  flatten single-implementation `IXxx` / `*Provider` / `*Adapter` wrappers,
  unvalidated `*Builder` / `*Factory` chains, pass-through `Service` /
  `Presenter` / empty repository shells, `DTO` / `Mapper` copy chains,
  in-process command buses, and stuttering codegen wrappers (`*ApisApi*` or 1–2
  field `*Request` / `*Response` shells) into direct Zan calls, scalar
  parameters and narrow typed models.
* Data shapes follow Zan conventions: flat, fixed-width-first typed structures
  with explicit fields and single-pass streaming boundaries, not dynamic
  property bags or multi-layer object copies.
* If a Zan equivalent genuinely does not exist, record the gap — don't bury a
  private imitation of another language's runtime in the codebase.
