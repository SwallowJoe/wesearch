/** 生成 Webview HTML（CSP + 外链资源 + 图标 sprite） */

import * as vscode from 'vscode';

export function getWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const mediaUri = (file: string): vscode.Uri =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', file));
  const nonce = getNonce();
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} 'nonce-${nonce}'`,
    `font-src ${webview.cspSource}`,
  ].join('; ');

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${mediaUri('main.css')}">
<title>WeSearch</title>
</head>
<body>
<svg class="sprite" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <symbol id="i-search" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.3"/><path d="M10.3 10.3L14 14"/></symbol>
  <symbol id="i-chevron-down" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4"/></symbol>
  <symbol id="i-folder" viewBox="0 0 16 16"><path d="M2 3.5h4.2l1.3 1.7H14v8.3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/></symbol>
  <symbol id="i-file" viewBox="0 0 16 16"><path d="M9 1.5H4.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5z"/><path d="M9 1.5V5h3.5"/></symbol>
  <symbol id="i-close" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></symbol>
  <symbol id="i-error" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v4.4M8 11.4v.2"/></symbol>
  <symbol id="i-copy" viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="7" height="8" rx="1"/><path d="M10.5 3.5H4a1 1 0 0 0-1 1V11"/></symbol>
  <symbol id="i-open" viewBox="0 0 16 16"><path d="M6 4H3.5v8.5H12V10"/><path d="M9 3h4v4"/><path d="M13 3L7.5 8.5"/></symbol>
  <symbol id="i-reveal" viewBox="0 0 16 16"><path d="M2 3.5h5l1.2 1.5H14v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/></symbol>
  <symbol id="i-collapse" viewBox="0 0 16 16"><path d="M3 3h10M3 6h10"/><path d="M5.5 12.5L8 10l2.5 2.5"/></symbol>
</svg>

<div class="app">
  <div class="search-row">
    <div class="search-box" id="searchBox">
      <svg class="icon" aria-hidden="true"><use href="#i-search"/></svg>
      <input id="query" type="text" placeholder="Search text, press Enter to start…" aria-label="Search text" spellcheck="false" autocomplete="off"
        data-i18n-placeholder="query.placeholder" data-i18n-aria-label="query.aria">
      <button class="clear-btn" id="clearQuery" title="Clear" aria-label="Clear query"
        data-i18n-title="query.clearTitle" data-i18n-aria-label="query.clearAria"><svg class="icon"><use href="#i-close"/></svg></button>
    </div>
    <button class="opt" id="optCase" title="Match case (Alt+C)" aria-pressed="false" data-i18n-title="option.caseTitle">Aa</button>
    <button class="opt ab" id="optWord" title="Match whole word (Alt+W)" aria-pressed="false" data-i18n-title="option.wordTitle">ab</button>
    <button class="opt" id="optRegex" title="Use regular expression (Alt+R)" aria-pressed="false" data-i18n-title="option.regexTitle">.*</button>
  </div>

  <div class="history" id="historyPanel" role="listbox" aria-label="Search history" data-i18n-aria-label="history.aria" hidden></div>

  <div class="scope-row">
    <span class="scope-label" data-i18n="scope.label">Scope</span>
    <button class="scope-chip" id="scopeChip" aria-haspopup="menu" aria-expanded="false" title="Choose search scope"
      data-i18n-title="scope.chipTitle">
      <svg class="icon" id="chipIcon" aria-hidden="true"><use href="#i-folder"/></svg>
      <span class="path" id="chipPath">Workspace</span>
      <span class="sub" id="chipSub"></span>
      <svg class="icon caret" aria-hidden="true"><use href="#i-chevron-down"/></svg>
    </button>
    <label class="inline-check" id="inlineSubdir" hidden>
      <span class="checkbox" id="inlineSubdirBox" aria-hidden="true"></span><span data-i18n="scope.includeSubdirs">Include subdirectories</span>
    </label>
    <span class="spacer"></span>
    <span class="scope-note" id="scopeNote"></span>
  </div>

  <div class="summary-row" id="summaryRow">
    <span id="summaryText"></span>
    <span class="spacer"></span>
    <button class="btn primary" id="searchBtn" hidden data-i18n="action.search">Search</button>
    <button class="btn" id="cancelBtn" hidden data-i18n="action.cancel">Cancel</button>
  </div>

  <div class="progress" id="progress" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
    <div class="bar" id="progressBar"></div>
  </div>

  <div class="error-line" id="errorLine" role="alert" hidden>
    <svg class="icon" aria-hidden="true"><use href="#i-error"/></svg>
    <span id="errorText"></span>
  </div>

  <div class="results-viewport" id="viewport" role="tree" aria-label="Search results" data-i18n-aria-label="results.aria" tabindex="0">
    <div class="results-spacer" id="spacer"></div>
    <div class="results-rows" id="rows"></div>
  </div>

  <div class="empty" id="emptyPanel" hidden></div>

  <div class="sr-only" id="srLive" role="status" aria-live="polite"></div>
</div>

<div class="popover" id="scopePopover" role="menu" aria-label="Search scope" data-i18n-aria-label="scope.menuAria" hidden></div>
<div class="ctxmenu" id="ctxMenu" role="menu" hidden></div>

<script nonce="${nonce}" src="${mediaUri('main.js')}"></script>
</body>
</html>`;
}

function getNonce(): string {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
