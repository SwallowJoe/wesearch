/* WeSearch Webview：多组搜索结果（可折叠历史）+ 交互 + 消息协议（无第三方依赖） */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const $ = (selector) => document.querySelector(selector);

  const ROW_HEIGHT = 22;
  const OVERSCAN = 8;
  const MAX_GROUPS = 8;
  const MAX_TOTAL_MATCHES = 60_000;

  // ------------------------------------------------------------------ state
  const state = {
    scope: null,
    options: { caseSensitive: false, wholeWord: false, regex: false },
    settings: {
      respectExcludeRules: true,
      includeSubdirectories: true,
      excludeFolders: [],
      excludeExtensions: [],
    },
    popoverView: 'scope',
    phase: 'idle', // idle | searching | results | empty | cancelled | truncated | error | stale
    preStalePhase: 'results',
    staleText: '',
    query: '',
    language: 'en',
    i18n: {},
    // 每次搜索一个结果组，新的在前
    groups: [],
    groupSeq: 0,
    activeRunId: 0,
    currentGroupId: null,
    rows: [],
    activeRow: -1,
    lastRun: null, // { query, options }
    progress: { scanned: 0, total: 0, found: 0 },
    lastDirectoryUri: undefined,
    lastFilesUris: [],
    history: [],
    historyActive: -1,
    menu: { kind: 'none', groupIndex: -1, rowIndex: -1 },
  };

  const dom = {
    query: $('#query'),
    searchBox: $('#searchBox'),
    clearQuery: $('#clearQuery'),
    optCase: $('#optCase'),
    optWord: $('#optWord'),
    optRegex: $('#optRegex'),
    scopeChip: $('#scopeChip'),
    chipIcon: $('#chipIcon'),
    chipPath: $('#chipPath'),
    chipSub: $('#chipSub'),
    inlineSubdir: $('#inlineSubdir'),
    inlineSubdirBox: $('#inlineSubdirBox'),
    scopeNote: $('#scopeNote'),
    summaryText: $('#summaryText'),
    searchBtn: $('#searchBtn'),
    cancelBtn: $('#cancelBtn'),
    progress: $('#progress'),
    progressBar: $('#progressBar'),
    errorLine: $('#errorLine'),
    errorText: $('#errorText'),
    viewport: $('#viewport'),
    spacer: $('#spacer'),
    rows: $('#rows'),
    empty: $('#emptyPanel'),
    popover: $('#scopePopover'),
    history: $('#historyPanel'),
    ctxMenu: $('#ctxMenu'),
    srLive: $('#srLive'),
  };

  // ------------------------------------------------------------------ utils
  const post = (message) => vscode.postMessage(message);

  function t(key, params = {}) {
    const template = (state.i18n && state.i18n[key]) || key;
    return template.replace(/\{(\w+)\}/g, (_match, name) => {
      const value = params[name];
      return value === undefined ? `{${name}}` : String(value);
    });
  }

  function applyStaticI18n() {
    document.documentElement.lang = state.language === 'zh-cn' ? 'zh-CN' : 'en';
    for (const element of document.querySelectorAll('[data-i18n]')) {
      element.textContent = t(element.getAttribute('data-i18n'));
    }
    for (const element of document.querySelectorAll('[data-i18n-placeholder]')) {
      element.placeholder = t(element.getAttribute('data-i18n-placeholder'));
    }
    for (const element of document.querySelectorAll('[data-i18n-title]')) {
      element.title = t(element.getAttribute('data-i18n-title'));
    }
    for (const element of document.querySelectorAll('[data-i18n-aria-label]')) {
      element.setAttribute('aria-label', t(element.getAttribute('data-i18n-aria-label')));
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const icon = (id, extra = '') => `<svg class="icon" ${extra} aria-hidden="true"><use href="#${id}"></use></svg>`;
  const num = (value) => (typeof value === 'number' ? value.toLocaleString('en-US') : '0');
  const time = (ms) => {
    if (!ms || ms < 0) return '--';
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
  };

  function highlight(text, ranges) {
    let out = '';
    let position = 0;
    for (const [start, end] of ranges) {
      if (start < position || end > text.length) continue;
      out += escapeHtml(text.slice(position, start));
      out += `<mark>${escapeHtml(text.slice(start, end))}</mark>`;
      position = end;
    }
    return out + escapeHtml(text.slice(position));
  }

  function announce(message) {
    dom.srLive.textContent = message;
  }

  function latestGroup() {
    return state.groups[0] ?? null;
  }

  function latestStats() {
    const group = latestGroup();
    return group && group.stats ? group.stats : null;
  }

  // ------------------------------------------------------------------ 范围 chip
  function renderScope() {
    const scope = state.scope;
    if (!scope) return;
    dom.chipIcon.firstElementChild.setAttribute(
      'href',
      scope.kind === 'directory' || scope.kind === 'workspace' ? '#i-folder' : '#i-file'
    );
    dom.chipPath.textContent = scope.label;
    dom.chipSub.textContent = scope.subLabel ? ` · ${scope.subLabel}` : '';
    dom.scopeChip.classList.toggle('invalid', Boolean(scope.invalid));
    dom.scopeChip.title = scope.invalid ? scope.invalid : t('scope.chipTitle');
    dom.inlineSubdir.hidden = scope.kind !== 'directory';
    dom.inlineSubdirBox.classList.toggle('on', Boolean(scope.includeSubdirectories));
    const stats = latestStats();
    dom.scopeNote.textContent = stats ? t('summary.filesCount', { count: num(stats.total) }) : '';
  }

  // ------------------------------------------------------------------ 摘要行
  function renderSummary() {
    const phase = state.phase;
    const group = latestGroup();
    const stats = latestStats();
    dom.cancelBtn.hidden = phase !== 'searching';
    dom.searchBtn.hidden = phase !== 'stale';
    dom.searchBtn.textContent = t('action.search');

    let html = '';
    if (phase === 'searching') {
      const p = state.progress;
      html =
        p.total > 0
          ? t('summary.searching', { scanned: num(p.scanned), total: num(p.total), found: num(p.found) })
          : t('summary.enumerating', { found: num(p.found) });
    } else if (phase === 'stale') {
      html = `<span class="stale">${escapeHtml(state.staleText)}</span>`;
    } else if (phase === 'error') {
      html = `<span class="stale">${escapeHtml(t('summary.invalid'))}</span>`;
    } else if (stats) {
      const dot = '<span class="dot">·</span>';
      if (phase === 'truncated') {
        html = t('summary.truncated', { occ: num(stats.occ) });
      } else if (phase === 'cancelled') {
        html = t('summary.cancelled', { occ: num(stats.occ) });
      } else if (phase === 'empty') {
        html = t('summary.empty', { scanned: num(stats.scanned), time: time(stats.elapsedMs) });
      } else {
        const size = t('summary.size', { occ: num(stats.occ), files: num(stats.files) });
        const isSmallScope = group && (group.scopeKind === 'file' || group.scopeKind === 'files');
        html = isSmallScope
          ? `${size}${dot}${t('summary.elapsed', { time: time(stats.elapsedMs) })}`
          : `${size}${dot}${t('summary.scanned', { count: num(stats.scanned) })}${dot}${t('summary.elapsed', { time: time(stats.elapsedMs) })}`;
      }
      if (stats.skipped > 0) {
        html += `${dot}<button class="link" data-act="show-skipped">${escapeHtml(
          t('summary.skipped', { count: num(stats.skipped) })
        )}</button>`;
      }
      if (state.groups.length > 1) {
        html += `${dot}${escapeHtml(t('summary.groups', { count: state.groups.length }))}`;
      }
    }
    dom.summaryText.innerHTML = html;
  }

  // ------------------------------------------------------------------ 行模型
  function buildRows() {
    const rows = [];
    // 渲染顺序：最新的结果组在最上面并展开，历史结果组依次往下压（默认折叠）
    state.groups.forEach((group, groupIndex) => {
      rows.push({ kind: 'group', group, groupIndex });
      if (group.collapsed) return;
      if (group.status === 'searching' && group.files.length === 0) {
        rows.push({ kind: 'note', group, groupIndex, text: t('group.searching') });
        return;
      }
      if (group.status === 'empty') {
        rows.push({ kind: 'note', group, groupIndex, text: t('group.noResults', { query: group.query }) });
        for (const suggestion of group.suggestions || []) {
          rows.push({ kind: 'suggest', group, groupIndex, suggestion });
        }
        return;
      }
      group.files.forEach((file, fileIndex) => {
        rows.push({ kind: 'file', group, groupIndex, file, fileIndex });
        if (group.collapsedFiles.has(fileIndex)) return;
        file.matches.forEach((match) => rows.push({ kind: 'match', group, groupIndex, file, fileIndex, match }));
        if (file.truncated) rows.push({ kind: 'more', group, groupIndex, file, fileIndex });
      });
    });
    state.rows = rows;
    if (state.activeRow >= rows.length) state.activeRow = rows.length - 1;
  }

  function scrollToCurrentGroup() {
    const index = state.rows.findIndex((row) => row.kind === 'group' && row.group.id === state.currentGroupId);
    if (index >= 0) dom.viewport.scrollTop = Math.max(0, index * ROW_HEIGHT - 2);
  }

  function renderList() {
    buildRows();
    dom.spacer.style.height = `${state.rows.length * ROW_HEIGHT}px`;
    if (state.rows.length === 0) {
      dom.rows.innerHTML = '';
      return;
    }
    renderWindow();
  }

  function renderWindow() {
    const total = state.rows.length;
    if (total === 0) {
      dom.rows.innerHTML = '';
      return;
    }
    const scrollTop = dom.viewport.scrollTop;
    const height = dom.viewport.clientHeight || 220;
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const end = Math.min(total, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
    dom.rows.style.top = `${start * ROW_HEIGHT}px`;
    let html = '';
    for (let index = start; index < end; index++) {
      html += renderRow(state.rows[index], index);
    }
    dom.rows.innerHTML = html;
  }

  function rowDimClass(groupIndex) {
    return state.phase === 'stale' && groupIndex === 0 ? ' dim' : '';
  }

  function renderRow(row, index) {
    const active = index === state.activeRow;
    if (row.kind === 'group') {
      const group = row.group;
      const flags = [
        group.options.caseSensitive ? 'Aa' : '',
        group.options.wholeWord ? 'ab' : '',
        group.options.regex ? '.*' : '',
      ]
        .filter(Boolean)
        .join(' ');
      let meta = '';
      if (group.status === 'searching') {
        meta = state.progress.total
          ? t('group.searchingProgress', {
              scanned: num(state.progress.scanned),
              total: num(state.progress.total),
            })
          : t('group.searching');
      } else if (group.status === 'empty') {
        meta = t('group.emptyMeta', { scanned: num(group.stats?.scanned ?? 0) });
      } else if (group.stats) {
        meta = t('group.meta', { occ: num(group.stats.occ), files: num(group.stats.files) });
        if (group.status === 'cancelled') meta += ` · ${t('group.cancelled')}`;
        if (group.status === 'truncated') meta += ` · ${t('group.truncated')}`;
      }
      return `<div class="row group-row${group.collapsed ? ' collapsed' : ''}${group.id === state.currentGroupId ? ' current' : ''}${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}" role="treeitem" aria-expanded="${!group.collapsed}">
        <span class="twist" data-act="toggle-group" data-group="${row.groupIndex}">${icon('i-chevron-right')}</span>
        <span class="gquery">“${escapeHtml(group.query)}”</span>
        ${flags ? `<span class="gflags">${flags}</span>` : ''}
        <span class="gmeta">${escapeHtml(group.scopeLabel || '')}${meta ? ` · ${meta}` : ''}</span>
        <span class="spacer"></span>
        <span class="gtime">${group.status === 'searching' ? '' : time(group.stats?.elapsedMs)}</span>
      </div>`;
    }
    if (row.kind === 'note') {
      return `<div class="row note-row${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}">${escapeHtml(row.text)}</div>`;
    }
    if (row.kind === 'suggest') {
      const suggestion = row.suggestion;
      return `<div class="row suggest-row${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}">
        <span class="txt">${escapeHtml(suggestion.text)}</span>
        <button data-act="suggest" data-id="${escapeHtml(suggestion.id)}">${escapeHtml(suggestion.button)}</button>
      </div>`;
    }
    if (row.kind === 'file') {
      const file = row.file;
      const collapsed = row.group.collapsedFiles.has(row.fileIndex);
      return `<div class="row file-row${collapsed ? ' collapsed' : ''}${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}" data-file="${row.fileIndex}" role="treeitem" aria-expanded="${!collapsed}">
        <span class="twist" data-act="toggle-file" data-group="${row.groupIndex}" data-file="${row.fileIndex}">${icon('i-chevron-right')}</span>
        ${icon('i-file')}
        <span class="fname">${escapeHtml(file.name)}</span>
        <span class="dirname">${escapeHtml(file.dir)}</span>
        <span class="spacer"></span>
        <span class="count" title="${escapeHtml(
          t('row.matchesTitle', { count: num(file.occurrences) })
        )}">${num(file.occurrences)}</span>
        <span class="row-actions">
          <button data-act="open-file" data-group="${row.groupIndex}" data-file="${row.fileIndex}" title="${escapeHtml(
            t('row.openTitle')
          )}">${icon('i-open')}</button>
          <button data-act="copy-path" data-group="${row.groupIndex}" data-file="${row.fileIndex}" title="${escapeHtml(
            t('row.copyPathTitle')
          )}">${icon('i-copy')}</button>
        </span>
      </div>`;
    }
    if (row.kind === 'more') {
      return `<div class="row more-row${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}" data-file="${row.fileIndex}" data-act="open-file">${escapeHtml(
        t('row.more')
      )}</div>`;
    }
    const match = row.match;
    const ranges = match.ranges && match.ranges.length ? match.ranges : [[0, 0]];
    return `<div class="row match-row${active ? ' active' : ''}${rowDimClass(row.groupIndex)}" data-row="${index}" data-group="${row.groupIndex}" data-file="${row.fileIndex}" role="treeitem">
      <span class="ln">${match.line}</span>
      <span class="txt">${match.trimmed ? '…' : ''}${highlight(match.text, ranges)}</span>
    </div>`;
  }

  // ------------------------------------------------------------------ 空态
  function renderEmpty() {
    const panel = dom.empty;
    if (state.groups.length > 0) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const scope = state.scope;
    if (state.phase === 'idle') {
      if (scope && scope.invalid) {
        panel.innerHTML = `<div class="glyph">${icon('i-search')}</div>
          <h3>${escapeHtml(t('empty.invalidTitle'))}</h3>
          <p>${escapeHtml(scope.invalid)}</p>
          <button class="primary-btn" data-act="change-scope">${escapeHtml(t('empty.changeScope'))}</button>`;
        return;
      }
      panel.innerHTML = `<div class="glyph">${icon('i-search')}</div>
        <h3>${escapeHtml(t('empty.idleTitle'))}</h3>
        <p>${t('empty.idleHint')}</p>
        <div class="hint-block">
          <div>${t('empty.currentScope', { scope: escapeHtml(scope ? scope.label : t('scope.workspace')) })}</div>
          <div>${escapeHtml(t('empty.contextHint'))}</div>
          <div>${t('empty.selectionHint')}</div>
        </div>
        <button class="primary-btn" data-act="change-scope">${escapeHtml(t('empty.changeScope'))}</button>
        ${renderIdleHistory()}`;
      return;
    }
    if (state.phase === 'error') {
      panel.innerHTML = `<div class="glyph">${icon('i-error')}</div>
        <h3>${escapeHtml(t('empty.errorTitle'))}</h3>
        <p>${escapeHtml(dom.errorText.textContent || t('empty.errorHint'))}</p>`;
      return;
    }
    panel.hidden = true;
  }

  function renderIdleHistory() {
    if (state.history.length === 0) return '';
    const rows = state.history
      .slice(0, 5)
      .map(
        (item, index) =>
          `<div class="suggest-row"><span class="txt">${escapeHtml(item.query)}</span><button data-act="history-item" data-index="${index}">${escapeHtml(
            t('action.search')
          )}</button></div>`
      )
      .join('');
    return `<div class="suggest" style="margin-top:12px"><div class="h-head" style="padding:0 0 4px">${escapeHtml(
      t('empty.recentSearches')
    )}</div>${rows}</div>`;
  }

  function renderProgress() {
    const searching = state.phase === 'searching';
    dom.progress.hidden = !searching;
    if (!searching) return;
    const { scanned, total } = state.progress;
    if (total > 0) {
      dom.progressBar.classList.remove('indeterminate');
      const percent = Math.max(2, Math.min(100, Math.round((scanned / total) * 100)));
      dom.progressBar.style.width = `${percent}%`;
      dom.progress.setAttribute('aria-valuenow', String(percent));
    } else {
      dom.progressBar.style.width = '100%';
      dom.progressBar.classList.add('indeterminate');
    }
  }

  function renderOptions() {
    dom.optCase.classList.toggle('on', state.options.caseSensitive);
    dom.optCase.setAttribute('aria-pressed', String(state.options.caseSensitive));
    dom.optWord.classList.toggle('on', state.options.wholeWord);
    dom.optWord.setAttribute('aria-pressed', String(state.options.wholeWord));
    dom.optWord.title = state.options.regex ? t('option.wordRegexTitle') : t('option.wordTitle');
    dom.optRegex.classList.toggle('on', state.options.regex);
    dom.optRegex.setAttribute('aria-pressed', String(state.options.regex));
  }

  function renderError() {
    const visible = state.phase === 'error' && Boolean(state.errorText);
    dom.errorLine.hidden = !visible;
    dom.searchBox.classList.toggle('invalid', visible);
  }

  function render() {
    renderScope();
    renderSummary();
    // 关键：没有结果组时隐藏结果视口，否则 flex:1 的视口会与空态各占一半高度，
    // 空态内容被挤到下半区并上下裁切
    dom.viewport.hidden = state.groups.length === 0;
    renderList();
    renderEmpty();
    renderProgress();
    renderOptions();
    renderError();
  }

  // ------------------------------------------------------------------ 搜索动作
  function isDirty() {
    if (!state.lastRun) return Boolean(state.query.trim());
    const run = state.lastRun;
    return (
      run.query !== state.query.trim() ||
      run.options.caseSensitive !== state.options.caseSensitive ||
      run.options.wholeWord !== state.options.wholeWord ||
      run.options.regex !== state.options.regex
    );
  }

  function markStale(reason) {
    if (!['results', 'truncated', 'cancelled'].includes(state.phase)) return;
    if (reason !== 'scope') {
      if (!isDirty()) return;
      state.staleText = t('stale.query');
    } else {
      state.staleText = t('stale.scope');
    }
    state.preStalePhase = state.phase;
    state.phase = 'stale';
    closeHistory();
    render();
  }

  function submitSearch() {
    const query = state.query.trim();
    if (!query) {
      resetIdle();
      post({ type: 'clear' });
      return;
    }
    closePopover();
    closeHistory();
    closeContextMenu();
    state.phase = 'searching';
    state.progress = { scanned: 0, total: 0, found: 0 };
    render();
    post({ type: 'search', query: state.query, options: { ...state.options } });
  }

  function resetIdle() {
    state.phase = 'idle';
    state.groups = [];
    state.currentGroupId = null;
    state.rows = [];
    state.activeRow = -1;
    state.progress = { scanned: 0, total: 0, found: 0 };
    render();
  }

  function ensureGroupLimits() {
    while (state.groups.length > MAX_GROUPS) state.groups.pop();
    let total = state.groups.reduce(
      (sum, group) => sum + group.files.reduce((n, file) => n + file.matches.length, 0),
      0
    );
    while (total > MAX_TOTAL_MATCHES && state.groups.length > 1) {
      const removed = state.groups.pop();
      total -= removed.files.reduce((n, file) => n + file.matches.length, 0);
    }
  }

  function openRow(row) {
    if (!row) return;
    if (row.kind === 'group') {
      toggleGroup(row.groupIndex);
      return;
    }
    if (row.kind === 'match') {
      openMatch(row.file, row.match);
      return;
    }
    if (row.kind === 'more') {
      const first = row.file.matches[0];
      if (first) openMatch(row.file, first);
      return;
    }
    if (row.kind === 'file') {
      const first = row.file.matches[0];
      if (first) openMatch(row.file, first);
      return;
    }
    if (row.kind === 'suggest') {
      post({ type: 'applySuggestion', id: row.suggestion.id });
    }
  }

  function openMatch(file, match) {
    const range = match.ranges && match.ranges.length ? match.ranges[0] : [0, 0];
    post({
      type: 'open',
      uri: file.uri,
      line: match.line,
      column: range[0] + 1,
      endColumn: Math.max(range[1], range[0] + 1) + 1,
    });
  }

  function moveActive(delta) {
    if (state.rows.length === 0) return;
    const next = Math.max(0, Math.min(state.rows.length - 1, (state.activeRow < 0 ? 0 : state.activeRow) + delta));
    state.activeRow = next;
    renderWindow();
    ensureActiveVisible();
  }

  function ensureActiveVisible() {
    const index = state.activeRow;
    if (index < 0) return;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    const viewTop = dom.viewport.scrollTop;
    const viewBottom = viewTop + dom.viewport.clientHeight;
    if (top < viewTop) dom.viewport.scrollTop = top;
    else if (bottom > viewBottom) dom.viewport.scrollTop = bottom - dom.viewport.clientHeight;
  }

  function toggleGroup(groupIndex) {
    const group = state.groups[groupIndex];
    if (!group) return;
    if (group.status === 'searching') return;
    group.collapsed = !group.collapsed;
    renderList();
  }

  function toggleFile(groupIndex, fileIndex) {
    const group = state.groups[groupIndex];
    if (!group) return;
    if (group.collapsedFiles.has(fileIndex)) group.collapsedFiles.delete(fileIndex);
    else group.collapsedFiles.add(fileIndex);
    renderList();
  }

  function toggleAllFolds() {
    const allCollapsed = state.groups.length > 0 && state.groups.every((group) => group.collapsed);
    state.groups.forEach((group) => {
      group.collapsed = !allCollapsed;
    });
    renderList();
  }

  function copyText(text) {
    post({ type: 'copy', text });
  }

  function groupAsText(group) {
    const lines = [];
    for (const file of group.files) {
      for (const match of file.matches) lines.push(`${file.relPath}:${match.line}: ${match.text}`);
    }
    return lines.join('\n');
  }

  function removeGroup(groupIndex) {
    const group = state.groups[groupIndex];
    if (!group) return;
    if (group.status === 'searching') post({ type: 'cancel' });
    state.groups.splice(groupIndex, 1);
    if (state.groups.length === 0) {
      resetIdle();
      post({ type: 'clear' });
      return;
    }
    const newest = latestGroup();
    state.currentGroupId = newest ? newest.id : null;
    state.phase = newest ? newest.status : 'idle';
    render();
  }

  function clearAllResults() {
    resetIdle();
    post({ type: 'clear' });
  }

  // ------------------------------------------------------------------ 右键菜单
  function positionMenu(event, html) {
    dom.ctxMenu.innerHTML = html;
    dom.ctxMenu.hidden = false;
    const rect = dom.ctxMenu.getBoundingClientRect();
    dom.ctxMenu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
    dom.ctxMenu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
  }

  function openRowMenu(event, row) {
    state.menu = { kind: 'row', groupIndex: row.groupIndex, rowIndex: state.rows.indexOf(row) };
    positionMenu(
      event,
      `<div class="mi" data-act="menu-open">${escapeHtml(t('menu.open'))}<span class="k">Enter</span></div>
      <div class="mi" data-act="menu-copy-path">${escapeHtml(t('menu.copyPath'))}</div>
      <div class="mi" data-act="menu-copy-content">${escapeHtml(t('menu.copyContent'))}</div>
      <div class="sep"></div>
      <div class="mi" data-act="menu-reveal">${escapeHtml(t('menu.reveal'))}</div>
      <div class="sep"></div>
      <div class="mi" data-act="menu-clear-all">${escapeHtml(t('menu.clearAll'))}</div>`
    );
  }

  function openGroupMenu(event, groupIndex) {
    const group = state.groups[groupIndex];
    if (!group) return;
    state.menu = { kind: 'group', groupIndex, rowIndex: -1 };
    positionMenu(
      event,
      `<div class="mi" data-act="menu-rerun">${escapeHtml(t('menu.rerun'))}</div>
      <div class="mi" data-act="menu-copy-group">${escapeHtml(t('menu.copyGroup'))}</div>
      <div class="mi" data-act="menu-toggle-group">${escapeHtml(
        group.collapsed ? t('menu.expandGroup') : t('menu.collapseGroup')
      )}</div>
      <div class="sep"></div>
      <div class="mi" data-act="menu-remove-group">${escapeHtml(t('menu.removeGroup'))}</div>
      <div class="mi" data-act="menu-clear-all">${escapeHtml(t('menu.clearAll'))}</div>`
    );
  }

  function openPanelMenu(event) {
    state.menu = { kind: 'panel', groupIndex: -1, rowIndex: -1 };
    const hasGroups = state.groups.length > 0;
    const allCollapsed = hasGroups && state.groups.every((group) => group.collapsed);
    positionMenu(
      event,
      `<div class="mi" data-act="menu-copy-latest"${hasGroups ? '' : ' aria-disabled="true" style="opacity:.45;pointer-events:none"'}>${escapeHtml(
        t('menu.copyLatest')
      )}</div>
      <div class="mi" data-act="menu-copy-all"${hasGroups ? '' : ' aria-disabled="true" style="opacity:.45;pointer-events:none"'}>${escapeHtml(
        t('menu.copyAll')
      )}</div>
      <div class="sep"></div>
      <div class="mi" data-act="menu-collapse-all"${hasGroups ? '' : ' aria-disabled="true" style="opacity:.45;pointer-events:none"'}>${escapeHtml(
        t('menu.collapseAll')
      )}</div>
      <div class="mi" data-act="menu-expand-all"${hasGroups ? '' : ' aria-disabled="true" style="opacity:.45;pointer-events:none"'}>${escapeHtml(
        t('menu.expandAll')
      )}</div>
      <div class="sep"></div>
      <div class="mi" data-act="menu-clear-all">${escapeHtml(t('menu.clearAll'))}</div>`
    );
    void allCollapsed;
  }

  function closeContextMenu() {
    dom.ctxMenu.hidden = true;
    state.menu = { kind: 'none', groupIndex: -1, rowIndex: -1 };
  }

  // ------------------------------------------------------------------ 历史下拉
  function positionHistory() {
    const box = dom.searchBox.getBoundingClientRect();
    dom.history.style.left = `${Math.max(8, box.left)}px`;
    dom.history.style.top = `${box.bottom + 4}px`;
    dom.history.style.minWidth = `${Math.max(260, Math.min(520, box.width))}px`;
  }

  function renderHistory() {
    const items = state.history
      .map((item, index) => {
        const flags = [
          item.options.caseSensitive ? 'Aa' : null,
          item.options.wholeWord ? 'ab' : null,
          item.options.regex ? '.*' : null,
        ]
          .filter(Boolean)
          .join(' ');
        return `<div class="h-item${index === state.historyActive ? ' active' : ''}" data-act="history-item" data-index="${index}">
          <span class="q">${escapeHtml(item.query)}</span>${flags ? `<span class="flags">${flags}</span>` : ''}
        </div>`;
      })
      .join('');
    dom.history.innerHTML = `<div class="h-head">${escapeHtml(
      t('history.head', { count: state.history.length })
    )}</div>${items}
      <div class="h-foot"><span>${escapeHtml(t('history.footer'))}</span><button data-act="history-clear">${escapeHtml(
        t('history.clear')
      )}</button></div>`;
  }

  function openHistory() {
    if (state.history.length === 0) return;
    state.historyActive = -1;
    renderHistory();
    dom.history.hidden = false;
    positionHistory();
  }

  function closeHistory() {
    dom.history.hidden = true;
    state.historyActive = -1;
  }

  function moveHistory(delta) {
    if (state.history.length === 0) return;
    const next = state.historyActive + delta;
    state.historyActive = Math.max(0, Math.min(state.history.length - 1, next < 0 ? 0 : next));
    renderHistory();
  }

  function applyHistory(index) {
    const item = state.history[index];
    if (!item) return;
    state.query = item.query;
    dom.query.value = item.query;
    state.options = { ...item.options };
    renderOptions();
    closeHistory();
    submitSearch();
  }

  // ------------------------------------------------------------------ 范围菜单
  function positionPopover() {
    const chip = dom.scopeChip.getBoundingClientRect();
    const width = dom.popover.offsetWidth || 348;
    const height = dom.popover.offsetHeight || 240;
    dom.popover.style.left = `${Math.max(8, Math.min(chip.left, window.innerWidth - width - 8))}px`;
    let top = chip.bottom + 4;
    if (top + height > window.innerHeight - 8) top = Math.max(8, chip.top - height - 4);
    dom.popover.style.top = `${top}px`;
  }

  function exclusionCounts() {
    const folders = Array.isArray(state.settings.excludeFolders) ? state.settings.excludeFolders.length : 0;
    const extensions = Array.isArray(state.settings.excludeExtensions) ? state.settings.excludeExtensions.length : 0;
    return { folders, extensions };
  }

  function renderExclusions() {
    const folders = Array.isArray(state.settings.excludeFolders) ? state.settings.excludeFolders : [];
    const extensions = Array.isArray(state.settings.excludeExtensions) ? state.settings.excludeExtensions : [];
    const folderRows = folders.length
      ? folders
          .map(
            (folder) =>
              `<div class="excl-item">${icon('i-folder')}<span class="excl-path" title="${escapeHtml(
                folder
              )}">${escapeHtml(folder)}</span><button class="excl-remove" data-act="remove-exclude-folder" data-path="${escapeHtml(
                folder
              )}" title="${escapeHtml(t('scope.removeExclusion'))}">×</button></div>`
          )
          .join('')
      : `<div class="excl-empty">${escapeHtml(t('scope.noFoldersExcluded'))}</div>`;
    const extensionChips = extensions.length
      ? extensions
          .map(
            (extension) =>
              `<span class="chip"><span>${escapeHtml(
                extension
              )}</span><button data-act="remove-exclude-extension" data-extension="${escapeHtml(
                extension
              )}" title="${escapeHtml(t('scope.removeExclusion'))}">×</button></span>`
          )
          .join('')
      : `<div class="excl-empty">${escapeHtml(t('scope.noExtensionsExcluded'))}</div>`;
    return `
      <div class="excl-panel">
        <div class="excl-section">
          <div class="excl-head"><span>${escapeHtml(t('scope.excludeFolders'))}</span><button data-act="add-exclude-folder">+ ${escapeHtml(
            t('scope.addExcludeFolder')
          )}</button></div>
          <div class="excl-list">${folderRows}</div>
        </div>
        <div class="excl-section">
          <div class="excl-head"><span>${escapeHtml(t('scope.excludeExtensions'))}</span><button data-act="add-exclude-extension">+ ${escapeHtml(
            t('scope.addExcludeExtension')
          )}</button></div>
          <div class="chips excl-chips">${extensionChips}</div>
        </div>
        <button class="excl-advanced" data-act="open-settings">${escapeHtml(t('scope.advancedRegex'))}</button>
      </div>`;
  }

  function renderPopover() {
    if (state.popoverView === 'exclusions') {
      const applies = state.scope && (state.scope.kind === 'workspace' || state.scope.kind === 'directory');
      dom.popover.innerHTML = `
        <div class="excl-view-head">
          <button class="excl-back" data-act="exclusions-back" title="${escapeHtml(t('scope.back'))}">←</button>
          <span>${escapeHtml(t('scope.exclusions'))}</span>
        </div>
        <div class="excl-view">${renderExclusions()}</div>
        <div class="pop-foot">${icon('i-search')}${escapeHtml(
          t(applies ? 'scope.exclusionsFooter' : 'scope.exclusionsFooterExplicit')
        )}</div>`;
      return;
    }
    const scope = state.scope || { kind: 'workspace', label: t('scope.workspace') };
    const isDir = scope.kind === 'directory';
    const dirPath = isDir
      ? scope.label
      : state.lastDirectoryUri
        ? t('scope.directoryLast')
        : t('scope.directoryNone');
    const filesCount = state.lastFilesUris.length;
    const fileLabel = scope.kind === 'file' ? scope.name || scope.label : t('scope.currentEditorFile');
    const counts = exclusionCounts();
    dom.popover.innerHTML = `
      <div class="pop-head">${escapeHtml(t('scope.head'))}</div>
      <div class="pop-item ${scope.kind === 'workspace' ? 'selected' : ''}" data-act="scope-mode" data-mode="workspace" role="menuitemradio" aria-checked="${scope.kind === 'workspace'}">
        <span class="radio"></span><span class="label">${escapeHtml(t('scope.workspaceEntire'))}</span>
      </div>
      <div class="pop-item ${isDir ? 'selected' : ''}" data-act="scope-mode" data-mode="directory" role="menuitemradio" aria-checked="${isDir}">
        <span class="radio"></span><span class="label">${escapeHtml(t('scope.directory'))}</span>
      </div>
      <div class="pop-sub">
        <div class="pathline">${icon('i-folder')}<span>${escapeHtml(dirPath)}</span><button class="change" data-act="pick-folder">${escapeHtml(
          t('scope.changeDir')
        )}</button></div>
        <div class="check-row" data-act="toggle-subdir"><span class="checkbox ${state.settings.includeSubdirectories === false || (isDir && !scope.includeSubdirectories) ? '' : 'on'}"></span><span>${escapeHtml(
          t('scope.includeSubdirs')
        )}</span></div>
      </div>
      <div class="pop-item ${scope.kind === 'file' ? 'selected' : ''}" data-act="scope-mode" data-mode="file" role="menuitemradio" aria-checked="${scope.kind === 'file'}">
        <span class="radio"></span><span class="label">${escapeHtml(t('scope.currentFile'))}</span><span class="meta">${escapeHtml(
          fileLabel
        )}</span>
      </div>
      <div class="pop-item ${scope.kind === 'files' ? 'selected' : ''}" data-act="scope-mode" data-mode="files" role="menuitemradio" aria-checked="${scope.kind === 'files'}">
        <span class="radio"></span><span class="label">${escapeHtml(t('scope.selectedFiles'))}</span><span class="meta">${escapeHtml(
          t('scope.filesCount', { count: filesCount })
        )}</span>
      </div>
      <div class="pop-sub">
        <div class="chips">${state.lastFilesUris
          .slice(0, 6)
          .map(
            (uri) =>
              `<span class="chip"><span>${escapeHtml(shortName(uri))}</span><button data-act="remove-file" data-uri="${escapeHtml(
                uri
              )}" title="${escapeHtml(t('scope.removeFile'))}">×</button></span>`
          )
          .join('')}${filesCount > 6 ? `<span class="chip"><span>+${filesCount - 6}</span></span>` : ''}</div>
        <div class="check-row" data-act="pick-files"><span style="color:var(--vscode-textLink-foreground)">${escapeHtml(
          t('scope.manageFiles')
        )}</span></div>
      </div>
      <div class="pop-sep"></div>
      <div style="padding:2px 12px 2px">
        <div class="check-row" data-act="toggle-exclude"><span class="checkbox ${state.settings.respectExcludeRules ? 'on' : ''}"></span><span>${escapeHtml(
          t('scope.respectExclude')
        )}</span></div>
        <div class="check-row excl-entry" data-act="open-exclusions">
          <span class="excl-chevron">›</span>
          <span>${escapeHtml(t('scope.exclusions'))}</span>
          <span class="meta">${escapeHtml(
            t('scope.exclusionsSummary', { folders: counts.folders, extensions: counts.extensions })
          )}</span>
        </div>
      </div>
      <div class="pop-foot">${icon('i-search')}${escapeHtml(t('scope.footer'))}</div>`;
  }

  function shortName(uriText) {
    const parts = String(uriText).split('/');
    return decodeURIComponent(parts[parts.length - 1] || uriText);
  }

  function openPopover() {
    state.popoverView = 'scope';
    renderPopover();
    dom.popover.hidden = false;
    dom.scopeChip.setAttribute('aria-expanded', 'true');
    positionPopover();
  }

  function closePopover() {
    dom.popover.hidden = true;
    dom.scopeChip.setAttribute('aria-expanded', 'false');
    state.popoverView = 'scope';
  }

  function applySettings(settings) {
    const value = settings || {};
    state.settings = {
      respectExcludeRules: value.respectExcludeRules !== false,
      includeSubdirectories: value.includeSubdirectories !== false,
      excludeFolders: Array.isArray(value.excludeFolders) ? value.excludeFolders : [],
      excludeExtensions: Array.isArray(value.excludeExtensions) ? value.excludeExtensions : [],
    };
  }

  // ------------------------------------------------------------------ 消息
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (!message || typeof message.type !== 'string') return;
    switch (message.type) {
      case 'init':
        state.scope = message.payload.scope;
        state.language = message.payload.language || 'en';
        state.i18n = message.payload.i18n || {};
        applyStaticI18n();
        if (message.payload.scope.kind === 'directory' && message.payload.scope.uri) {
          state.lastDirectoryUri = message.payload.scope.uri;
        }
        if (Array.isArray(message.payload.scope.uris)) state.lastFilesUris = message.payload.scope.uris;
        state.options = message.payload.options;
        applySettings(message.payload.settings);
        if (message.payload.query) {
          state.query = message.payload.query;
          dom.query.value = message.payload.query;
        }
        state.history = Array.isArray(message.payload.history) ? message.payload.history : [];
        state.phase = 'idle';
        render();
        break;

      case 'scope':
        state.scope = message.scope;
        if (message.scope.kind === 'directory' && message.scope.uri) state.lastDirectoryUri = message.scope.uri;
        if (message.scope.kind === 'files' && Array.isArray(message.scope.uris)) state.lastFilesUris = message.scope.uris;
        if (state.phase === 'searching') {
          renderScope();
          break;
        }
        if (['results', 'truncated', 'cancelled'].includes(state.phase) || state.phase === 'stale') {
          state.preStalePhase = 'results';
          state.phase = 'stale';
          state.staleText = t('stale.scope');
        }
        render();
        break;

      case 'searchStart': {
        const group = {
          id: ++state.groupSeq,
          runId: message.runId,
          query: message.query,
          options: { ...message.options },
          scopeLabel: message.scopeLabel,
          scopeKind: message.scopeKind,
          status: 'searching',
          files: [],
          collapsedFiles: new Set(),
          collapsed: false,
          suggestions: [],
          stats: null,
        };
        for (const old of state.groups) old.collapsed = true;
        state.groups.unshift(group);
        ensureGroupLimits();
        state.currentGroupId = group.id;
        state.activeRunId = message.runId;
        state.phase = 'searching';
        state.progress = { scanned: 0, total: 0, found: 0 };
        closeHistory();
        render();
        window.requestAnimationFrame(scrollToCurrentGroup);
        break;
      }

      case 'progress':
        if (message.runId !== state.activeRunId) break;
        state.progress = { scanned: message.scanned, total: message.total, found: message.found };
        if (state.phase === 'searching') {
          renderSummary();
          renderProgress();
          renderWindow();
        }
        break;

      case 'append': {
        const group = state.groups.find((item) => item.runId === message.runId);
        if (!group) break;
        group.files.push(...message.files);
        renderList();
        if (state.phase === 'searching') renderSummary();
        break;
      }

      case 'done': {
        const group = state.groups.find((item) => item.runId === message.runId);
        if (message.runId === state.activeRunId) state.activeRunId = 0;
        if (group) {
          group.status = message.status;
          group.stats = message.stats;
          group.suggestions = message.suggestions || [];
        }
        state.phase = message.status;
        state.lastRun = { query: state.query.trim(), options: { ...state.options } };
        ensureGroupLimits();
        render();
        announce(
          message.status === 'empty'
            ? t('announce.empty')
            : t('announce.done', { occ: message.stats.occ, files: message.stats.files })
        );
        break;
      }

      case 'error':
        state.phase = 'error';
        state.errorText = message.message;
        dom.errorText.textContent = message.message;
        render();
        announce(t('announce.error', { message: message.message }));
        break;

      case 'clear':
        resetIdle();
        break;

      case 'focusInput':
        dom.query.focus();
        dom.query.select();
        break;

      case 'toggleCollapseAll':
        toggleAllFolds();
        break;

      case 'options':
        state.options = message.options;
        renderOptions();
        markStale('query');
        break;

      case 'settings':
        applySettings(message.settings);
        renderScope();
        if (!dom.popover.hidden) {
          renderPopover();
          positionPopover();
        }
        break;

      case 'query':
        state.query = message.query;
        dom.query.value = message.query;
        markStale('query');
        break;

      case 'history':
        state.history = Array.isArray(message.items) ? message.items : [];
        if (!dom.history.hidden) renderHistory();
        break;

      case 'i18n':
        state.language = message.language || 'en';
        state.i18n = message.messages || {};
        applyStaticI18n();
        render();
        break;
    }
  });

  // ------------------------------------------------------------------ 输入
  dom.query.addEventListener('focus', () => {
    if (!state.query.trim() && state.history.length > 0) openHistory();
  });
  dom.query.addEventListener('blur', () => {
    window.setTimeout(closeHistory, 150);
  });
  dom.history.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });

  dom.query.addEventListener('input', () => {
    state.query = dom.query.value;
    dom.clearQuery.hidden = !state.query;
    if (state.phase === 'stale' && !isDirty()) {
      state.phase = state.preStalePhase;
      render();
      return;
    }
    markStale('query');
  });

  dom.query.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && !dom.history.hidden && state.historyActive >= 0) {
      event.preventDefault();
      applyHistory(state.historyActive);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      submitSearch();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!dom.history.hidden) return closeHistory();
      if (!dom.popover.hidden) return closePopover();
      if (state.phase === 'searching') {
        post({ type: 'cancel' });
        return;
      }
      dom.query.value = '';
      state.query = '';
      resetIdle();
      return;
    }
    if (event.key === 'ArrowDown' && !dom.history.hidden) {
      event.preventDefault();
      moveHistory(1);
      return;
    }
    if (event.key === 'ArrowUp' && !dom.history.hidden) {
      event.preventDefault();
      moveHistory(-1);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!state.query.trim() && state.history.length > 0) {
        openHistory();
        return;
      }
      dom.viewport.focus();
      moveActive(state.activeRow < 0 ? 0 : 1);
      return;
    }
    const alt = event.altKey && !event.ctrlKey && !event.metaKey;
    if (alt && (event.key === 'c' || event.key === 'C')) {
      event.preventDefault();
      toggleOption('caseSensitive');
    } else if (alt && (event.key === 'w' || event.key === 'W')) {
      event.preventDefault();
      toggleOption('wholeWord');
    } else if (alt && (event.key === 'r' || event.key === 'R')) {
      event.preventDefault();
      toggleOption('regex');
    }
  });

  function toggleOption(key) {
    let next = { ...state.options, [key]: !state.options[key] };
    if (key === 'wholeWord' && state.options.regex) {
      // 正则模式下点击全词：自动退出正则并启用全词
      next = { ...state.options, regex: false, wholeWord: true };
    } else if (key === 'regex' && next.regex) {
      // 进入正则时清除全词，避免留下不可见的互斥状态
      next.wholeWord = false;
    }
    state.options = next;
    renderOptions();
    if (state.phase === 'stale' && !isDirty()) {
      state.phase = state.preStalePhase;
      render();
    } else {
      markStale('query');
    }
  }

  dom.clearQuery.addEventListener('click', () => {
    dom.query.value = '';
    state.query = '';
    dom.query.focus();
    resetIdle();
    post({ type: 'clear' });
  });

  dom.scopeChip.addEventListener('click', (event) => {
    event.stopPropagation();
    if (dom.popover.hidden) openPopover();
    else closePopover();
  });

  dom.inlineSubdir.addEventListener('click', () => {
    const current = Boolean(state.scope && state.scope.includeSubdirectories);
    post({ type: 'toggleSubdirectories', value: !current });
  });

  // 工具栏选项按钮：点击切换；mousedown 阻止抢走输入框焦点，便于继续输入或 Enter 搜索
  for (const [element, option] of [
    [dom.optCase, 'caseSensitive'],
    [dom.optWord, 'wholeWord'],
    [dom.optRegex, 'regex'],
  ]) {
    element.addEventListener('mousedown', (event) => event.preventDefault());
    element.addEventListener('click', () => toggleOption(option));
  }

  dom.searchBtn.addEventListener('click', submitSearch);
  dom.cancelBtn.addEventListener('click', () => post({ type: 'cancel' }));

  // ------------------------------------------------------------------ 结果区交互
  dom.viewport.addEventListener('scroll', () => {
    window.requestAnimationFrame(renderWindow);
  });

  dom.rows.addEventListener('click', (event) => {
    const target = event.target;
    const action = target.closest('[data-act]');
    if (action) {
      const groupIndex = Number(action.dataset.group ?? -1);
      const fileIndex = Number(action.dataset.file ?? -1);
      switch (action.dataset.act) {
        case 'toggle-group':
          toggleGroup(groupIndex);
          return;
        case 'toggle-file':
          toggleFile(groupIndex, fileIndex);
          return;
        case 'open-file': {
          const group = state.groups[groupIndex];
          const file = group?.files[fileIndex];
          if (file) openRow({ kind: 'file', file, groupIndex });
          return;
        }
        case 'copy-path': {
          const group = state.groups[groupIndex];
          const file = group?.files[fileIndex];
          if (file) copyText(file.relPath);
          return;
        }
        case 'suggest':
          post({ type: 'applySuggestion', id: action.dataset.id });
          return;
        default:
          break;
      }
    }

    const rowEl = target.closest('.row');
    if (!rowEl) return;
    const index = Number(rowEl.dataset.row);
    const row = state.rows[index];
    if (!row) return;
    state.activeRow = index;
    if (row.kind === 'group') {
      toggleGroup(row.groupIndex);
      return;
    }
    if (row.kind === 'file') {
      openRow(row);
      return;
    }
    openRow(row);
  });

  dom.rows.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const rowEl = event.target.closest('.row');
    if (!rowEl) {
      openPanelMenu(event);
      return;
    }
    const row = state.rows[Number(rowEl.dataset.row)];
    if (!row) {
      openPanelMenu(event);
      return;
    }
    if (row.kind === 'group') openGroupMenu(event, row.groupIndex);
    else if (row.kind === 'note' || row.kind === 'suggest') openPanelMenu(event);
    else openRowMenu(event, row);
  });

  dom.viewport.addEventListener('contextmenu', (event) => {
    if (event.target.closest('.row')) return;
    event.preventDefault();
    openPanelMenu(event);
  });

  dom.viewport.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (state.activeRow > 0) moveActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      state.activeRow = -1;
      moveActive(1);
    } else if (event.key === 'End') {
      event.preventDefault();
      state.activeRow = state.rows.length;
      moveActive(-1);
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      const step = Math.max(1, Math.round(dom.viewport.clientHeight / ROW_HEIGHT) - 2);
      moveActive(event.key === 'PageDown' ? step : -step);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openRow(state.rows[state.activeRow]);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const row = state.rows[state.activeRow];
      if (row && row.kind === 'group' && !state.groups[row.groupIndex]?.collapsed) toggleGroup(row.groupIndex);
      else if (row && row.kind === 'file' && !state.groups[row.groupIndex]?.collapsedFiles.has(row.fileIndex)) {
        toggleFile(row.groupIndex, row.fileIndex);
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      const row = state.rows[state.activeRow];
      if (row && row.kind === 'group' && state.groups[row.groupIndex]?.collapsed) toggleGroup(row.groupIndex);
      else if (row && row.kind === 'file' && state.groups[row.groupIndex]?.collapsedFiles.has(row.fileIndex)) {
        toggleFile(row.groupIndex, row.fileIndex);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      dom.query.focus();
    } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'c' || event.key === 'C')) {
      event.preventDefault();
      const row = state.rows[state.activeRow];
      if (row && row.file) copyText(row.file.relPath);
      else if (row && row.kind === 'group') copyText(groupAsText(row.group));
    } else if ((event.ctrlKey || event.metaKey) && (event.key === 'c' || event.key === 'C')) {
      event.preventDefault();
      const row = state.rows[state.activeRow];
      if (row && row.kind === 'match') copyText(row.match.text);
    }
  });

  // ------------------------------------------------------------------ 全局动作
  document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-act]');
    if (!action) {
      if (!event.target.closest('#scopePopover') && !event.target.closest('#scopeChip')) closePopover();
      if (!event.target.closest('#ctxMenu')) closeContextMenu();
      if (!event.target.closest('#historyPanel') && !event.target.closest('#searchBox')) closeHistory();
      return;
    }

    const act = action.dataset.act;
    const groupIndex = Number(action.dataset.group ?? -1);
    switch (act) {
      case 'change-scope':
        openPopover();
        return;
      case 'show-skipped':
        post({ type: 'showSkipped' });
        return;
      case 'raise-limit':
        post({ type: 'raiseLimit' });
        return;
      case 'history-item':
        applyHistory(Number(action.dataset.index));
        return;
      case 'history-clear':
        state.history = [];
        post({ type: 'clearHistory' });
        closeHistory();
        return;
      case 'scope-mode': {
        const mode = action.dataset.mode;
        if (mode === 'workspace') post({ type: 'setScope', kind: 'workspace' });
        else if (mode === 'directory') {
          if (state.lastDirectoryUri) post({ type: 'setScope', kind: 'directory', uri: state.lastDirectoryUri });
          else post({ type: 'pickFolder' });
        } else if (mode === 'file') post({ type: 'setScope', kind: 'file' });
        else if (mode === 'files') post({ type: 'setScope', kind: 'files', uris: state.lastFilesUris });
        closePopover();
        return;
      }
      case 'pick-folder':
        post({ type: 'pickFolder' });
        closePopover();
        return;
      case 'pick-files':
        post({ type: 'pickFiles' });
        closePopover();
        return;
      case 'toggle-subdir': {
        const current = Boolean(state.scope && state.scope.includeSubdirectories);
        post({ type: 'toggleSubdirectories', value: !current });
        closePopover();
        return;
      }
      case 'toggle-exclude':
        post({ type: 'setRespectExcludeRules', value: !state.settings.respectExcludeRules });
        closePopover();
        return;
      case 'open-exclusions':
        state.popoverView = 'exclusions';
        renderPopover();
        positionPopover();
        return;
      case 'exclusions-back':
        state.popoverView = 'scope';
        renderPopover();
        positionPopover();
        return;
      case 'add-exclude-folder':
        post({ type: 'addExcludeFolder' });
        return;
      case 'add-exclude-extension':
        post({ type: 'addExcludeExtension' });
        return;
      case 'remove-exclude-folder': {
        const folder = action.dataset.path;
        if (folder) post({ type: 'removeExcludeFolder', path: folder });
        return;
      }
      case 'remove-exclude-extension': {
        const extension = action.dataset.extension;
        if (extension) post({ type: 'removeExcludeExtension', extension });
        return;
      }
      case 'open-settings':
        post({ type: 'openSettings' });
        closePopover();
        return;
      case 'remove-file': {
        const uri = action.dataset.uri;
        const remaining = state.lastFilesUris.filter((item) => item !== uri);
        state.lastFilesUris = remaining;
        post({ type: 'setScope', kind: 'files', uris: remaining });
        closePopover();
        return;
      }
      case 'menu-open': {
        const row = state.rows[state.menu.rowIndex];
        if (row) openRow(row);
        closeContextMenu();
        return;
      }
      case 'menu-copy-path': {
        const row = state.rows[state.menu.rowIndex];
        if (row && row.file) copyText(row.file.relPath);
        closeContextMenu();
        return;
      }
      case 'menu-copy-content': {
        const row = state.rows[state.menu.rowIndex];
        if (row && row.kind === 'match') copyText(row.match.text);
        else if (row && row.file && row.file.matches[0]) copyText(row.file.matches[0].text);
        closeContextMenu();
        return;
      }
      case 'menu-reveal': {
        const row = state.rows[state.menu.rowIndex];
        if (row && row.file) post({ type: 'revealInExplorer', uri: row.file.uri });
        closeContextMenu();
        return;
      }
      case 'menu-rerun': {
        const group = state.groups[state.menu.groupIndex];
        closeContextMenu();
        if (group) post({ type: 'search', query: group.query, options: group.options });
        return;
      }
      case 'menu-copy-group': {
        const group = state.groups[state.menu.groupIndex];
        if (group) copyText(groupAsText(group));
        closeContextMenu();
        return;
      }
      case 'menu-toggle-group':
        toggleGroup(state.menu.groupIndex);
        closeContextMenu();
        return;
      case 'menu-remove-group':
        removeGroup(state.menu.groupIndex);
        closeContextMenu();
        return;
      case 'menu-collapse-all':
        state.groups.forEach((group) => {
          group.collapsed = true;
        });
        renderList();
        closeContextMenu();
        return;
      case 'menu-expand-all':
        state.groups.forEach((group) => {
          group.collapsed = false;
        });
        renderList();
        closeContextMenu();
        return;
      case 'menu-copy-latest': {
        const group = latestGroup();
        if (group) copyText(groupAsText(group));
        closeContextMenu();
        return;
      }
      case 'menu-copy-all': {
        const text = state.groups.map((group) => groupAsText(group)).filter(Boolean).join('\n');
        if (text) copyText(text);
        closeContextMenu();
        return;
      }
      case 'menu-clear-all':
        closeContextMenu();
        clearAllResults();
        return;
      default:
        return;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!dom.ctxMenu.hidden) {
        event.preventDefault();
        closeContextMenu();
      } else if (!dom.popover.hidden) {
        event.preventDefault();
        closePopover();
      } else if (!dom.history.hidden) {
        event.preventDefault();
        closeHistory();
      }
    }
  });

  window.addEventListener('resize', () => {
    renderWindow();
    if (!dom.popover.hidden) closePopover();
    if (!dom.history.hidden) positionHistory();
    if (!dom.ctxMenu.hidden) closeContextMenu();
  });

  post({ type: 'ready' });
})();
