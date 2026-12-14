# WeSearch

**English** | [简体中文](https://github.com/SwallowJoe/wesearch/blob/main/README.zh-CN.md)

**Set the scope first, then search.** WeSearch is a VS Code extension that keeps scoped, precise searches in the bottom panel. It searches a **workspace, a specific folder (optionally including subdirectories), the current file, or multiple selected files**, groups results by file, and jumps to the matching line when you click a result.

It complements VS Code's built-in search: the built-in search targets the entire workspace and favors broad searches, while WeSearch starts from an explicit scope and is ideal for repeatedly searching a module, a folder, or a handful of files.

> Current version **0.0.3** · Requires VS Code **≥ 1.85** · **MIT License**
>
> The panel and messages default to English. Set `wesearch.language` to `zh-cn` for Chinese.

## Preview

<p align="center">
  <img src="docs/assets/wesearch-demo.gif" alt="WeSearch demo: searching inside code/github/wesearch" width="860">
  <br>
  <sub>Searching the repository: type a query, press Enter, then open a result to jump to the matching line</sub>
</p>

## Features

- **Scope first**: workspace / folder (subdirectories can be toggled inline) / current file (follows the editor) / selected files (snapshot). Searches default to the current file and fall back to the workspace when no searchable file is available.
- **Multiple entry points**: keyboard shortcut, Command Palette, Explorer context menu (folder, single file, multi-selection), and editor context menu "Search Selection".
- **Search options**: case sensitivity, whole-word matching, multi-term AND, and regular expressions (Rust regex subset; lookbehind and backreferences are rejected). Regex is on by default; syntax errors are shown inline and no search is started.
- **Custom exclusions**: manage excluded folders and extra file extensions directly from the scope menu, or use advanced regexes for whole folders; changes re-run the current search immediately.
- **Collapsible result groups**: each search creates a group, newest first; older groups collapse automatically and can be expanded later, up to 8 groups. Results are grouped by file with highlighted matches, virtual scrolling, and no per-file line limit by default.
- **Click to jump**: opens or activates the target file, reveals the line, selects the match, and moves focus to the editor; shows an error if the file has been deleted.
- **Controlled search**: Enter to run; changing the query, options, or scope only marks results as stale until you confirm; live progress (scanned / total), cancel anytime, and a detail view for skipped files.
- **Search history**: the last 20 queries (with their options), opened by focusing an empty input or pressing ↓, persisted across workspaces.
- **Empty-state guidance**: actionable suggestions based on the current scope and options (include subdirectories, disable case sensitivity, include excluded files, broaden the scope, etc.).
- **Local only**: no network access, no telemetry; it only reads files within the scope you specify.

## Installation

Install from the VS Code Marketplace:

```bash
code --install-extension wesearch.wesearch
```

Or build and install a VSIX from source:

```bash
npm install
npm run build        # compile to outputs/
npm run package      # create outputs/wesearch-<version>.vsix
code --install-extension outputs/wesearch-0.0.3.vsix   # adjust to the actual version
```

After installation, press `Cmd+Alt+F` (macOS) or `Ctrl+Alt+F` (Windows / Linux) to open the panel, or run **WeSearch: Open Search Panel** from the Command Palette.

### Debug from source

```bash
npm install
npm run build
```

Open this repository in VS Code and press `F5` (the "Run WeSearch" configuration; the preLaunchTask builds automatically), or run:

```bash
code --extensionDevelopmentPath="$PWD" <a test workspace>
```

## Usage

### Search scope

| Scope | Description |
| --- | --- |
| Workspace | All workspace folders in the current window (multi-root workspaces are traversed folder by folder) |
| Folder | Pick a folder from the scope menu; the "include subdirectories" checkbox sits next to it. The folder scope is remembered |
| Current file | Follows the active editor; only updates the scope and marks it stale, **never starts a search automatically** |
| Selected files | Snapshots the items selected in the Explorer; mixed folder selections are expanded into their files |

> Folder, single-file, and multi-file entry points are in the context menus: right-click a folder in the Explorer → **Search in This Folder…**; right-click one or more files → **Search in Selected Files…**; right-click an editor tab → **Search in This File…**.

### Query syntax and options

- **Normal mode**: splits the query on whitespace; a line must contain all terms (AND), and every occurrence of every term is highlighted.
- **`.*` Regex mode**: the whole query is one regex; only the Rust regex subset is supported — lookbehind `(?<=` / `(?<!`, backreferences `\1`, and `\k<name>` are rejected.
- **`Aa` Match Case** and **`ab` Match Whole Word**: mutually exclusive with regex; clicking `ab` while regex is on turns regex off and enables whole-word matching.
- After the query or options change, results fade and show "press Enter to search again" to avoid accidental broad searches.

### Results panel

- Results are grouped by file; file rows show the path and match count; match rows show line numbers and highlights.
- Each group header shows the query, option badges, scope, match/file counts, and elapsed time; click the header to collapse or expand.
- The context menu supports: open, copy path, copy matched text, reveal in Explorer, rerun this group, copy results, delete this group, collapse/expand all, and clear results.
- Total results default to 100,000; when the limit is reached, "Raise limit (this session)" in the summary row doubles it, up to 4×.
- The per-file line limit is unlimited by default (`wesearch.maxMatchesPerFile = 0`); long lines keep only a window around the matches to reduce memory usage.
- Cancel a running search at any time; skipped files (binary, too large, permission denied, non-UTF-8) are listed under "N files skipped" in the summary row.

### Keyboard shortcuts

| Action | Shortcut / key |
| --- | --- |
| Open the search panel | `Cmd+Alt+F` / `Ctrl+Alt+F` |
| Rerun search | `Cmd+Alt+Shift+F` / `Ctrl+Alt+Shift+F` |
| Start search | `Enter` |
| Toggle case / whole word / regex | `Alt+C` / `Alt+W` / `Alt+R` |
| History | `↑` / `↓` when the input is empty; `Enter` to select; `Esc` to close |
| Result tree navigation | `↑` `↓` `Home` `End` `PageUp` `PageDown`; `←` `→` collapse/expand; `Enter` open |
| Copy match text / copy file path | `Ctrl/Cmd+C` / `Ctrl/Cmd+Shift+C` (group header copies the whole group) |
| Close menu / history | `Esc` |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `wesearch.includeSubdirectories` | `true` | Whether folder scopes include subdirectories by default |
| `wesearch.respectExcludeRules` | `true` | Whether to respect `.gitignore`, `search.exclude`, `files.exclude`, and the custom exclude settings |
| `wesearch.maxResults` | `100000` | Total result limit (minimum 100) |
| `wesearch.maxMatchesPerFile` | `0` | Maximum matching lines shown per file; 0 means unlimited |
| `wesearch.maxFileSizeKB` | `2048` | Files larger than this are skipped (KB) |
| `wesearch.excludeGlobs` | `[]` | Additional exclude globs (relative to the workspace root) |
| `wesearch.excludeFolders` | `[]` | Folders to exclude (relative to the workspace root); managed from the scope menu |
| `wesearch.excludeExtensions` | `[]` | Extra file extensions to exclude (for example `.map`, `.min.js`, or `map`) |
| `wesearch.excludeFolderRegex` | `[]` | Regexes matched against folder paths (for example `(^|/)dist($|/)`); matching folders and their contents are excluded; invalid patterns are ignored |
| `wesearch.fileExtensions` | `[]` | Only include these extensions; leave empty for all text files |
| `wesearch.language` | `en` | Language for the panel and messages: `en` or `zh-cn` |

## Commands

| Command | Title in VS Code | Description |
| --- | --- | --- |
| `wesearch.open` | `WeSearch: Open Search Panel` | Open the search panel |
| `wesearch.searchInFolder` | `WeSearch: Search in This Folder…` | Search in this folder |
| `wesearch.searchInFile` | `WeSearch: Search in This File…` | Search in this file |
| `wesearch.searchInFiles` | `WeSearch: Search in Selected Files…` | Search in the selected files |
| `wesearch.searchSelection` | `WeSearch: Search Selection` | Search the current selection |
| `wesearch.rerun` | `WeSearch: Rerun Search` | Rerun search |
| `wesearch.collapseAll` | `WeSearch: Collapse/Expand All` | Collapse/expand all |
| `wesearch.clearResults` | `WeSearch: Clear Results` | Clear results |
| `wesearch.cancel` | `WeSearch: Cancel Search` | Cancel search |

## Build, test, and release artifacts

**Convention: all build and release artifacts go under `outputs/` at the repository root and are not committed.** The source tree stays clean; `outputs/` is in `.gitignore`, and `.vscodeignore` selects only the files needed at runtime when packaging.

```text
outputs/
├── extension.js              # extension entry (package.json main)
├── extension.js.map
├── testHarness.js            # engine unit test entry
├── testHarness.js.map
├── integration/
│   └── index.js              # VS Code Extension Host integration test entry
└── wesearch-<version>.vsix   # release artifact from npm run package
```

Common commands:

```bash
npm install
npm run typecheck    # tsc --noEmit; writes no files
npm run build        # clean outputs/ and build entries/tests with esbuild
npm run test:engine  # engine unit tests (42 assertions, no VS Code required)
npm run package      # build and package outputs/wesearch-<version>.vsix
npm run clean        # remove outputs/
```

`npm run build` produces `outputs/extension.js`, `outputs/testHarness.js`, and `outputs/integration/index.js` (all CJS, Node 18 target, sourcemaps enabled). Use `npm run watch` during development.

### Integration tests (E2E)

Run in a real VS Code Extension Host on Linux with an X display (39 assertions; screenshots are written to `/tmp/wesearch-e2e/`):

```bash
npm run build
code --no-sandbox --disable-gpu --password-store=basic \
  --user-data-dir=/tmp/wesearch-ud --extensions-dir=/tmp/wesearch-ext \
  --extensionDevelopmentPath="$PWD" \
  --extensionTestsPath="$PWD/outputs/integration/index.js" \
  <a test workspace>
```

Coverage includes scope switching, exclude rules, regex and invalid regex, Chinese/emoji positioning, result jumps, stale state, empty results, and multi-file scopes.

### Publishing to the Marketplace

The repository publishes through GitHub Actions + Marketplace Trusted Publishing (OIDC), with no stored PAT.

Initial setup:

1. Create a Publisher on the [Marketplace management page](https://marketplace.visualstudio.com/manage); its ID must match `publisher` in `package.json` (currently `wesearch`).
2. In Publisher → Trusted Publishing, create a policy: Repository owner `SwallowJoe`, Repository `wesearch`, Workflow `publish.yml`, Environment empty.

Publishing a new version:

1. Bump `version` in `package.json` (it must be higher than the published version).
2. Commit and push.
3. Manually run **Publish Extension** in GitHub Actions.

The workflow is [`.github/workflows/publish.yml`](.github/workflows/publish.yml). For the first release you can also upload `outputs/wesearch-<version>.vsix` on the Marketplace management page.

## Directory structure

```text
.
├── src/
│   ├── extension.ts             activation, command registration, editor/config events
│   ├── controller.ts            search orchestration: scope state, run/cancel, suggestions, jumps, history
│   ├── scope.ts                 scope parsing, descriptions, persistence, and "follow current file"
│   ├── types.ts                 shared types and webview message protocol
│   ├── i18n.ts                  English/Chinese message dictionaries and language selection
│   ├── search/
│   │   ├── enumerate.ts         file enumeration and pruning (.gitignore / exclude rules)
│   │   ├── contentSearch.ts     concurrent reads, line matching, ordered streaming output
│   │   ├── excludeRules.ts      custom exclude extensions and folder regex helpers
│   │   └── matcher.ts           normal/regex matchers and regex-subset validation
│   ├── view/
│   │   ├── provider.ts          WebviewViewProvider, message queue, lifecycle
│   │   └── html.ts              webview HTML and CSP
│   ├── testHarness.ts           engine unit tests
│   └── integration/index.ts     Extension Host integration tests
├── media/
│   ├── main.js                  webview rendering and interaction (virtual scrolling, folding, menus, keyboard)
│   ├── main.css                 uses only --vscode-* theme variables
│   ├── icon.png                 extension icon (256×256)
│   └── search.svg               panel icon
├── docs/
│   ├── assets/wesearch-demo.gif  README demo GIF
│   ├── prd.md                   PRD v1.0: requirements, acceptance cases, release plan
│   └── ux-design.md             UX design v0.2: layout, state machine, interaction, visual specs
├── outputs/                     build/release artifacts (generated, not committed)
├── .github/workflows/publish.yml  Marketplace publishing (OIDC)
├── .vscode/                     debug and task configuration
├── esbuild.mjs                  build script (writes to outputs/)
├── package.json                 extension manifest, commands, settings, scripts
├── tsconfig.json                TypeScript config (tsc --noEmit)
├── .gitignore                   ignores dependencies and outputs/
├── .vscodeignore                controls VSIX contents
├── README.md                    English documentation (default)
├── README.zh-CN.md              Chinese documentation
├── CHANGELOG.md                 version history
└── LICENSE                      MIT
```

## Implementation notes

The PRD originally planned to use bundled ripgrep (`rg --json`) as the search engine. The current implementation uses a **pure Node scanner** (`src/search/contentSearch.ts` + `src/search/enumerate.ts`) because:

1. **Deterministic progress**: processing files one by one is required to report "scanned / total"; ripgrep's streaming output cannot provide that count.
2. **Cancellation**: cancellation is checked per file and per line, so a cancelled search stops immediately.
3. **UTF-16 columns**: Node strings are UTF-16, so jump columns do not need conversion from byte offsets; Chinese/emoji prefixes are safe.
4. **Distribution**: no platform-specific binary is bundled; the VSIX is smaller and behaves the same on all three platforms.

Implementation highlights:

- Directory pruning during enumeration: skip `.git/.hg/.svn/.bzr` and symlinks, read `.gitignore` at each level, merge `files.exclude` / `search.exclude` / `wesearch.excludeGlobs`, and apply custom exclude extensions and folder regexes.
- 12 concurrent readers; results are streamed in enumeration order (batches of 20 files or every 80 ms) so the list does not jump.
- Binary sniffing for the first 8 KB; non-UTF-8 files are counted as skipped; a single file error does not abort the search.
- The webview uses a nonce + CSP to restrict scripts and resources; all styles use VS Code theme variables.
- Virtual scrolling renders only the visible rows, long lines are windowed, and a total result text guard limits memory usage.

## Known limitations

- Web VS Code and virtual workspaces are not supported (only the `file` scheme); symlinked directories are skipped.
- No index: the first search reads from disk; use progress, cancellation, and result limits on very large repositories.
- Non-UTF-8 and binary files are skipped and do not appear in results.
- Regex is limited to the Rust regex subset; lookbehind and backreferences are not supported.
- P1 features are not implemented yet: filtering within results, sorting, per-file collapse memory, `Ctrl+Enter` to open to the side, and exporting skipped-file details.
- Results are discarded when the panel is closed (reopening shows the empty state); search history is kept.

## Documentation

- [Product requirements (PRD, Chinese)](docs/prd.md)
- [UX and UI design (Chinese)](docs/ux-design.md)
- [Changelog](CHANGELOG.md)

## Feedback

Please report issues and suggestions on [GitHub Issues](https://github.com/SwallowJoe/wesearch/issues).

## License

[MIT](LICENSE)
