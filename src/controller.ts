/**
 * 搜索控制器：范围状态、搜索执行、取消、上下文建议、结果跳转。
 * 只依赖 vscode 与纯 Node 引擎，UI 通过 deps.post 发消息。
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { getLanguage, getMessages, t, type Language } from './i18n';
import { enumerateScope, type EnumerateConfig } from './search/enumerate';
import { searchContent, type CancelToken, type ContentSearchHandlers } from './search/contentSearch';
import { buildMatcher, validateRegex } from './search/matcher';
import { normalizeExtension, normalizeExtensions, normalizeFolderPaths } from './search/excludeRules';
import {
  activeSearchableFileUri,
  describeScope,
  directoryScope,
  followScope,
  loadInitialScope,
  persistScope,
  snapshotFileScope,
} from './scope';
import type {
  ExtensionMessage,
  FileResult,
  HistoryItem,
  Scope,
  ScopeInfo,
  SearchOptions,
  SearchStats,
  SearchStatus,
  SettingsState,
  SkippedFile,
  Suggestion,
  WebviewMessage,
} from './types';

export interface SearchRunResult {
  stats: SearchStats;
  files: FileResult[];
}

export interface ControllerDeps {
  post(message: ExtensionMessage): void;
  showPanel(focusInput: boolean): void;
}

const MAX_ENUMERATED_FILES = 200_000;
const CONCURRENCY = 12;
const PROGRESS_THROTTLE_MS = 100;
const EXPLICIT_LARGE_CONFIRM_KB = 51200;

export class SearchController {
  private scope: Scope = { kind: 'workspace' };
  private query = '';
  private options: SearchOptions = { caseSensitive: false, wholeWord: false, regex: true };
  private language: Language = 'en';
  private searchCount = 0;
  private respectExcludeRules = true;
  private includeSubdirectoriesDefault = true;
  private searching = false;
  private runId = 0;
  /** 最近一次可搜索的活动文件（面板/终端获得焦点时 activeTextEditor 可能为空） */
  private lastActiveFileUri?: vscode.Uri;
  /** 结果跳转等「程序化切换编辑器」不触发跟随 */
  private suppressFollow = 0;
  /** 「提高上限（本次）」的倍数 */
  private limitMultiplier = 1;
  private history: HistoryItem[] = [];
  private sequence = 0;
  private cancellation?: vscode.CancellationTokenSource;
  private lastSkipped: SkippedFile[] = [];
  /** 结果面板当前是否展示过一次搜索（用于设置变更后即时重跑） */
  private hasSearchResults = false;
  private rerunTimer?: NodeJS.Timeout;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly deps: ControllerDeps
  ) {}

  async initialize(): Promise<void> {
    this.readSettings();
    this.lastActiveFileUri = activeSearchableFileUri();
    this.history = this.loadHistory();
    const { scope, notice } = await loadInitialScope(this.context, this.includeSubdirectoriesDefault);
    this.scope = scope;
    if (notice) void vscode.window.showInformationMessage(notice);
  }

  getScope(): Scope {
    return this.scope;
  }

  getQuery(): string {
    return this.query;
  }

  getOptions(): SearchOptions {
    return this.options;
  }

  isSearching(): boolean {
    return this.searching;
  }

  async currentScopeInfo(): Promise<ScopeInfo> {
    return describeScope(this.scope);
  }

  async buildInitMessage(): Promise<ExtensionMessage> {
    return {
      type: 'init',
      payload: {
        scope: await describeScope(this.scope),
        query: this.query,
        options: this.options,
        settings: this.settingsPayload(),
        history: this.history,
        language: this.language,
        i18n: getMessages(this.language),
      },
    };
  }

  async handleMessage(message: WebviewMessage): Promise<void> {
    try {
      switch (message.type) {
        case 'ready':
          this.deps.post(await this.buildInitMessage());
          break;
        case 'search':
          await this.search(message.query, message.options);
          break;
        case 'cancel':
          this.cancel();
          break;
        case 'open':
          await this.openResult(message.uri, message.line, message.column, message.endColumn);
          break;
        case 'setScope':
          await this.applyScopeFromWebview(message);
          break;
        case 'toggleSubdirectories':
          await this.toggleSubdirectories(message.value);
          break;
        case 'pickFolder':
          await this.pickFolder();
          break;
        case 'pickFiles':
          await this.pickFiles();
          break;
        case 'copy':
          await vscode.env.clipboard.writeText(message.text);
          break;
        case 'revealInExplorer':
          await this.revealInExplorer(message.uri);
          break;
        case 'openSettings':
          await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:wesearch');
          break;
        case 'setRespectExcludeRules':
          await this.setRespectExcludeRules(message.value);
          break;
        case 'addExcludeFolder':
          await this.addExcludeFolder();
          break;
        case 'addExcludeExtension':
          await this.addExcludeExtension();
          break;
        case 'removeExcludeFolder':
          await this.removeExcludeFolder(message.path);
          break;
        case 'removeExcludeExtension':
          await this.removeExcludeExtension(message.extension);
          break;
        case 'applySuggestion':
          await this.applySuggestion(message.id);
          break;
        case 'showSkipped':
          await this.showSkipped();
          break;
        case 'rerun':
          await this.search(this.query, this.options);
          break;
        case 'clear':
          this.clearResults();
          break;
        case 'clearHistory':
          await this.clearHistory();
          break;
        case 'raiseLimit':
          await this.raiseLimit();
          break;
      }
    } catch (error) {
      this.deps.post({ type: 'error', kind: 'runtime', message: messageOf(error) });
    }
  }

  // ---------------------------------------------------------------- 搜索

  async search(query: string, options: SearchOptions): Promise<SearchRunResult | undefined> {
    const trimmed = query.trim();
    if (!trimmed) {
      this.clearResults();
      return undefined;
    }

    const sequence = ++this.sequence;
    this.searchCount++;
    this.cancelActiveSearch();
    this.query = query;
    this.options = { ...options };
    // 让 UI 与「这次真正执行的条件」一致（命令/测试/程序化调用也会同步）
    this.deps.post({ type: 'query', query });

    if (options.regex) {
      const invalid = validateRegex(trimmed);
      if (invalid) {
        const message =
          invalid.key === 'regex.syntax'
            ? t('regex.syntax', { message: invalid.message ?? '' })
            : t(invalid.key);
        this.deps.post({ type: 'error', kind: 'regex', message });
        return undefined;
      }
    }

    this.hasSearchResults = true;
    const source = new vscode.CancellationTokenSource();
    this.cancellation = source;
    this.searching = true;
    const startedAt = Date.now();
    await this.recordHistory(query, options);
    const scopeLabel = (await describeScope(this.scope)).label;
    const runId = ++this.runId;
    this.deps.post({ type: 'searchStart', runId, query, options, scopeLabel, scopeKind: this.scope.kind });

    try {
      const enumeration = await enumerateScope(this.scope, this.enumerateConfig(), source.token);
      if (sequence !== this.sequence || source.token.isCancellationRequested) return undefined;

      if (enumeration.files.length === 0) {
        const stats: SearchStats = {
          occ: 0,
          files: 0,
          scanned: 0,
          total: 0,
          skipped: enumeration.ignoredCount,
          elapsedMs: Date.now() - startedAt,
          truncated: false,
        };
        this.lastSkipped = [];
        this.deps.post({
          type: 'done',
          runId,
          status: 'empty',
          stats,
          suggestions: this.buildSuggestions(enumeration.ignoredCount),
        });
        return { stats, files: [] };
      }

      const explicitLarge = await this.confirmExplicitLargeFiles(enumeration.files.map((f) => f.fsPath));
      if (sequence !== this.sequence || source.token.isCancellationRequested) return undefined;

      const maxFileSizeKB = explicitLarge ? EXPLICIT_LARGE_CONFIRM_KB : this.maxFileSizeKB();
      const matcher = buildMatcher(trimmed, options);
      let lastPost = 0;
      const collected: FileResult[] = [];
      const handlers: ContentSearchHandlers = {
        onFiles: (files: FileResult[]) => {
          collected.push(...files);
          this.deps.post({ type: 'append', runId, files });
        },
        onProgress: (scanned, total, found) => {
          const now = Date.now();
          if (now - lastPost >= PROGRESS_THROTTLE_MS || scanned === total) {
            lastPost = now;
            this.deps.post({ type: 'progress', runId, scanned, total, found });
          }
        },
      };
      const cancelToken: CancelToken = {
        isCancelled: () => source.token.isCancellationRequested || sequence !== this.sequence,
      };

      const result = await searchContent(
        enumeration.files,
        matcher,
        {
          maxMatchesPerFile: this.maxMatchesPerFile(),
          maxResults: this.effectiveMaxResults(),
          maxFileSizeKB,
          concurrency: CONCURRENCY,
        },
        handlers,
        cancelToken
      );
      if (sequence !== this.sequence) return undefined;

      const stats: SearchStats = {
        ...result.stats,
        elapsedMs: Date.now() - startedAt,
        total: enumeration.files.length,
        truncated: result.stats.truncated || enumeration.hitLimit,
      };
      this.lastSkipped = result.skipped;

      const cancelled = result.cancelled || source.token.isCancellationRequested;
      const status: SearchStatus = cancelled
        ? 'cancelled'
        : stats.truncated
          ? 'truncated'
          : stats.occ === 0
            ? 'empty'
            : 'results';

      this.deps.post({
        type: 'done',
        runId,
        status,
        stats,
        suggestions: status === 'empty' ? this.buildSuggestions(enumeration.ignoredCount) : undefined,
      });
      return { stats, files: collected };
    } catch (error) {
      if (sequence === this.sequence && !source.token.isCancellationRequested) {
        this.deps.post({ type: 'error', kind: 'runtime', message: messageOf(error) });
      }
      return undefined;
    } finally {
      if (sequence === this.sequence) {
        this.searching = false;
        source.dispose();
        if (this.cancellation === source) this.cancellation = undefined;
      }
    }
  }

  cancel(): void {
    this.cancelActiveSearch();
  }

  rerun(): Promise<SearchRunResult | undefined> {
    return this.search(this.query, this.options);
  }

  clearResults(): void {
    this.sequence++;
    this.cancelActiveSearch();
    this.searching = false;
    this.lastSkipped = [];
    this.hasSearchResults = false;
    this.cancelRerun();
    this.deps.post({ type: 'clear' });
  }

  // ---------------------------------------------------------------- 历史记录 / 上限

  private loadHistory(): HistoryItem[] {
    const stored = this.context.globalState.get<HistoryItem[]>('wesearch.history', []);
    if (!Array.isArray(stored)) return [];
    return stored
      .filter((item) => item && typeof item.query === 'string' && item.query.trim().length > 0)
      .slice(0, 20)
      .map((item) => ({
        query: item.query,
        options: {
          caseSensitive: Boolean(item.options?.caseSensitive),
          wholeWord: Boolean(item.options?.wholeWord),
          regex: Boolean(item.options?.regex),
        },
      }));
  }

  /** 供集成测试断言「没有触发搜索」 */
  getSearchCount(): number {
    return this.searchCount;
  }

  getHistory(): HistoryItem[] {
    return this.history.map((item) => ({ ...item, options: { ...item.options } }));
  }

  private async recordHistory(query: string, options: SearchOptions): Promise<void> {
    const trimmed = query.trim();
    if (!trimmed) return;
    const entry: HistoryItem = { query: trimmed, options: { ...options } };
    this.history = [entry, ...this.history.filter((item) => item.query !== trimmed)].slice(0, 20);
    this.deps.post({ type: 'history', items: this.history });
    await this.context.globalState.update('wesearch.history', this.history);
  }

  private async clearHistory(): Promise<void> {
    this.history = [];
    this.deps.post({ type: 'history', items: [] });
    await this.context.globalState.update('wesearch.history', []);
  }

  private async raiseLimit(): Promise<void> {
    if (this.limitMultiplier >= 4) return;
    this.limitMultiplier = Math.min(4, this.limitMultiplier * 2);
    if (this.query.trim()) await this.search(this.query, this.options);
  }

  private cancelActiveSearch(): void {
    if (this.cancellation) {
      this.cancellation.cancel();
      this.cancellation.dispose();
      this.cancellation = undefined;
    }
  }

  // ---------------------------------------------------------------- 范围

  async setScope(
    scope: Scope,
    options: { persist?: boolean; announce?: boolean; reason?: 'follow' | 'user' } = {}
  ): Promise<void> {
    this.scope = scope;
    if (options.persist) await persistScope(this.context, scope);
    if (options.announce !== false) {
      this.deps.post({ type: 'scope', scope: await describeScope(scope), reason: options.reason ?? 'user' });
    }
  }

  async toggleSubdirectories(value: boolean): Promise<void> {
    if (this.scope.kind !== 'directory') return;
    await this.setScope({ ...this.scope, includeSubdirectories: value }, { persist: true });
  }

  private async applyScopeFromWebview(message: Extract<WebviewMessage, { type: 'setScope' }>): Promise<void> {
    if (message.kind === 'workspace') {
      await this.setScope({ kind: 'workspace' }, { persist: true });
      return;
    }
    if (message.kind === 'directory' && message.uri) {
      const uri = vscode.Uri.parse(message.uri, true);
      await this.setScope(directoryScope(uri, message.includeSubdirectories ?? this.includeSubdirectoriesDefault), {
        persist: true,
      });
      return;
    }
    if (message.kind === 'file') {
      const uri = activeSearchableFileUri() ?? this.lastActiveFileUri;
      if (uri) await this.setScope(followScope(uri));
      return;
    }
    if (message.kind === 'files') {
      const uris = (message.uris ?? []).filter(Boolean);
      await this.setScope({ kind: 'files', uris });
    }
  }

  async pickFolder(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: t('dialog.searchFolder'),
    });
    if (!picked?.length) return;
    await this.setScope(
      directoryScope(picked[0], this.scope.kind === 'directory' ? this.scope.includeSubdirectories : this.includeSubdirectoriesDefault),
      { persist: true }
    );
  }

  async pickFiles(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: true,
      openLabel: t('dialog.searchFiles'),
    });
    if (!picked?.length) return;
    const uris = picked.filter((uri) => uri.scheme === 'file').map((uri) => uri.toString());
    await this.setScope({ kind: 'files', uris });
  }

  /** 右键命令：目录 / 单文件 / 多选文件 */
  async commandSearchInFolder(uri: vscode.Uri): Promise<void> {
    await this.setScope(directoryScope(uri, this.includeSubdirectoriesDefault), { persist: true });
    this.deps.showPanel(false);
    await this.runAfterEntry();
  }

  async commandSearchInFile(uri: vscode.Uri): Promise<void> {
    await this.setScope(snapshotFileScope(uri));
    this.deps.showPanel(false);
    await this.runAfterEntry();
  }

  async commandSearchInFiles(primary: vscode.Uri | undefined, selected: vscode.Uri[] | undefined): Promise<void> {
    const uris = (selected ?? (primary ? [primary] : [])).filter((uri) => uri.scheme === 'file');
    if (uris.length === 0) return;

    const folders: vscode.Uri[] = [];
    const files: vscode.Uri[] = [];
    for (const uri of uris) {
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.type & vscode.FileType.Directory) folders.push(uri);
        else files.push(uri);
      } catch {
        files.push(uri);
      }
    }

    if (folders.length > 0) {
      // 混选：文件夹展开为文件集合
      const expanded: vscode.Uri[] = [...files];
      for (const folder of folders) {
        const pattern = new vscode.RelativePattern(folder, '**/*');
        const found = await vscode.workspace.findFiles(pattern, undefined, 5000);
        expanded.push(...found.filter((uri) => uri.scheme === 'file'));
      }
      await this.setScope({ kind: 'files', uris: unique(expanded.map((uri) => uri.toString())) });
      if (folders.length > 0) {
        void vscode.window.showInformationMessage(
          t('info.foldersExpanded', { folders: folders.length, files: expanded.length })
        );
      }
    } else if (files.length === 1) {
      await this.setScope(snapshotFileScope(files[0]));
    } else {
      await this.setScope({ kind: 'files', uris: files.map((uri) => uri.toString()) });
    }

    this.deps.showPanel(false);
    await this.runAfterEntry();
  }

  async commandSearchSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const selected = editor.document.getText(editor.selection).replace(/\s+/g, ' ').trim();
    if (selected) this.setQuery(selected);
    this.deps.showPanel(true);
  }

  setQuery(query: string): void {
    this.query = query;
    this.deps.post({ type: 'query', query });
  }

  setOptions(options: SearchOptions): void {
    this.options = { ...options };
    this.deps.post({ type: 'options', options: this.options });
  }

  /** 右键入口：有关键词就直接搜，否则聚焦输入框让用户输入 */
  private async runAfterEntry(): Promise<void> {
    if (this.query.trim()) {
      await this.search(this.query, this.options);
    } else {
      this.deps.post({ type: 'focusInput' });
    }
  }

  noteActiveEditorChanged(): void {
    const uri = activeSearchableFileUri();
    if (uri) this.lastActiveFileUri = uri;
    if (this.suppressFollow > 0) return;
    if (this.scope.kind !== 'file' || !this.scope.follow) return;
    if (!uri) return;
    if (uri.toString() === this.scope.uri) return;
    // 只跟随范围并标记过期；真正开始搜索必须由用户主动按 Enter（或点「搜索」）
    this.scope = followScope(uri);
    void this.setScope(this.scope, { reason: 'follow' });
  }

  // ---------------------------------------------------------------- 结果操作

  async openResult(uriText: string, line: number, column: number, endColumn: number): Promise<void> {
    this.suppressFollow++;
    try {
      const uri = vscode.Uri.parse(uriText, true);
      this.lastActiveFileUri = uri;
      const document = await vscode.workspace.openTextDocument(uri);
      const start = new vscode.Position(Math.max(0, line - 1), Math.max(0, column - 1));
      const end = new vscode.Position(Math.max(0, line - 1), Math.max(Math.max(0, endColumn - 1), Math.max(0, column)));
      const selection = new vscode.Range(start, end);
      const columnIndex = this.findVisibleColumn(uri) ?? vscode.ViewColumn.Active;
      const editor = await vscode.window.showTextDocument(document, {
        viewColumn: columnIndex,
        preview: false,
        preserveFocus: false,
        selection,
      });
      editor.revealRange(selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } catch (error) {
      void vscode.window.showErrorMessage(t('error.openFile', { message: messageOf(error) }));
    } finally {
      this.suppressFollow = Math.max(0, this.suppressFollow - 1);
    }
  }

  private findVisibleColumn(uri: vscode.Uri): vscode.ViewColumn | undefined {
    const target = uri.toString();
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (input instanceof vscode.TabInputText && input.uri.toString() === target) {
          return group.viewColumn;
        }
      }
    }
    return undefined;
  }

  private async revealInExplorer(uriText: string): Promise<void> {
    try {
      await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.parse(uriText, true));
    } catch {
      /* 非工作区文件不支持，忽略 */
    }
  }

  private async showSkipped(): Promise<void> {
    if (this.lastSkipped.length === 0) {
      void vscode.window.showInformationMessage(t('info.noSkipped'));
      return;
    }
    const items = this.lastSkipped.slice(0, 300).map((item) => ({
      label: item.relPath,
      description: reasonLabel(item.reason),
      detail: item.detail,
    }));
    await vscode.window.showQuickPick(items, {
      title: t('quickPick.skippedTitle', { count: this.lastSkipped.length }),
      matchOnDescription: true,
    });
  }

  private async setRespectExcludeRules(value: boolean): Promise<void> {
    this.respectExcludeRules = value;
    this.postSettings();
    this.scheduleRerun();
  }

  private settingsPayload(): SettingsState {
    const config = vscode.workspace.getConfiguration('wesearch');
    return {
      respectExcludeRules: this.respectExcludeRules,
      includeSubdirectories: this.includeSubdirectoriesDefault,
      excludeFolders: normalizeFolderPaths(config.get<string[]>('excludeFolders', [])),
      excludeExtensions: normalizeExtensions(config.get<string[]>('excludeExtensions', [])),
    };
  }

  private postSettings(): void {
    this.deps.post({ type: 'settings', settings: this.settingsPayload() });
  }

  private async addExcludeFolder(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: true,
      openLabel: t('scope.excludeFolderDialog'),
    });
    if (!picked?.length) return;

    const current = this.settingsPayload().excludeFolders;
    const additions: string[] = [];
    let outside = false;
    let blocked = false;
    for (const uri of picked) {
      const relative = this.workspaceRelativeFolder(uri);
      if (relative === undefined) {
        outside = true;
        continue;
      }
      if (!relative || this.isScopeRootOrParent(relative)) {
        blocked = true;
        continue;
      }
      if (!current.includes(relative) && !additions.includes(relative)) additions.push(relative);
    }
    if (outside) void vscode.window.showWarningMessage(t('scope.excludeFolderOutside'));
    if (blocked) void vscode.window.showWarningMessage(t('scope.excludeFolderScopeRoot'));
    if (additions.length > 0) {
      await this.updateExclusionSetting('excludeFolders', [...current, ...additions]);
    }
  }

  private async addExcludeExtension(): Promise<void> {
    const current = this.settingsPayload().excludeExtensions;
    const value = await vscode.window.showInputBox({
      title: t('scope.excludeExtensionTitle'),
      prompt: t('scope.excludeExtensionPrompt'),
      placeHolder: t('scope.excludeExtensionPlaceholder'),
      validateInput: (input) => {
        const normalized = normalizeExtension(input);
        if (!normalized) return t('scope.excludeExtensionInvalid');
        if (current.includes(normalized)) return t('scope.excludeExtensionDuplicate');
        return undefined;
      },
    });
    if (!value) return;
    const normalized = normalizeExtension(value);
    if (!normalized) return;
    await this.updateExclusionSetting('excludeExtensions', [...current, normalized]);
  }

  private async removeExcludeFolder(folder: string): Promise<void> {
    const current = this.settingsPayload().excludeFolders;
    const next = current.filter((item) => item !== folder);
    if (next.length !== current.length) await this.updateExclusionSetting('excludeFolders', next);
  }

  private async removeExcludeExtension(extension: string): Promise<void> {
    const current = this.settingsPayload().excludeExtensions;
    const normalized = normalizeExtension(extension);
    if (!normalized) return;
    const next = current.filter((item) => item !== normalized);
    if (next.length !== current.length) await this.updateExclusionSetting('excludeExtensions', next);
  }

  private workspaceRelativeFolder(uri: vscode.Uri): string | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) return undefined;
    const relative = path.relative(folder.uri.fsPath, uri.fsPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return undefined;
    return relative.split(path.sep).join('/');
  }

  private isScopeRootOrParent(relative: string): boolean {
    if (this.scope.kind !== 'directory' || !this.scope.uri) return false;
    const scopeUri = vscode.Uri.parse(this.scope.uri, true);
    const folder = vscode.workspace.getWorkspaceFolder(scopeUri);
    if (!folder) return false;
    const scopeRelative = path
      .relative(folder.uri.fsPath, scopeUri.fsPath)
      .split(path.sep)
      .join('/');
    return scopeRelative === relative || scopeRelative.startsWith(`${relative}/`);
  }

  private async updateExclusionSetting(
    key: 'excludeFolders' | 'excludeExtensions',
    value: string[]
  ): Promise<void> {
    const config = vscode.workspace.getConfiguration('wesearch');
    try {
      await config.update(key, value, vscode.ConfigurationTarget.Workspace);
    } catch {
      await config.update(key, value, vscode.ConfigurationTarget.Global);
    }
    this.postSettings();
    this.scheduleRerun();
  }

  private buildSuggestions(ignoredCount: number): Suggestion[] {
    const suggestions: Suggestion[] = [];
    if (this.scope.kind === 'directory' && !this.scope.includeSubdirectories) {
      suggestions.push({
        id: 'include-subdirs',
        text: t('suggest.includeSubdirs.text'),
        button: t('suggest.includeSubdirs.button'),
      });
    }
    if (this.options.caseSensitive) {
      suggestions.push({ id: 'case', text: t('suggest.case.text'), button: t('suggest.case.button') });
    }
    if (this.options.wholeWord) {
      suggestions.push({ id: 'word', text: t('suggest.word.text'), button: t('suggest.word.button') });
    }
    if (this.respectExcludeRules && ignoredCount > 0) {
      suggestions.push({
        id: 'exclude',
        text: t('suggest.exclude.text', { count: ignoredCount }),
        button: t('suggest.exclude.button'),
      });
    }
    if (this.scope.kind !== 'workspace') {
      suggestions.push({
        id: 'workspace',
        text: this.scope.kind === 'file' ? t('suggest.workspace.textFile') : t('suggest.workspace.textSmall'),
        button: t('suggest.workspace.button'),
      });
    }
    return suggestions.slice(0, 3);
  }

  private async applySuggestion(id: string): Promise<void> {
    switch (id) {
      case 'case':
        this.options = { ...this.options, caseSensitive: false };
        this.postOptions();
        break;
      case 'word':
        this.options = { ...this.options, wholeWord: false };
        this.postOptions();
        break;
      case 'include-subdirs':
        if (this.scope.kind === 'directory') {
          await this.setScope({ ...this.scope, includeSubdirectories: true }, { persist: true });
        }
        break;
      case 'exclude':
        this.respectExcludeRules = false;
        this.postSettings();
        break;
      case 'workspace':
        await this.setScope({ kind: 'workspace' }, { persist: true });
        break;
      default:
        return;
    }
    if (this.query.trim()) await this.search(this.query, this.options);
  }

  private postOptions(): void {
    this.deps.post({ type: 'options', options: this.options });
  }

  // ---------------------------------------------------------------- 设置

  private readSettings(): void {
    const config = vscode.workspace.getConfiguration('wesearch');
    this.respectExcludeRules = config.get<boolean>('respectExcludeRules', true);
    this.includeSubdirectoriesDefault = config.get<boolean>('includeSubdirectories', true);
    this.language = getLanguage();
  }

  onConfigurationChanged(): void {
    const previousLanguage = this.language;
    this.readSettings();
    if (previousLanguage !== this.language) {
      this.deps.post({ type: 'i18n', messages: getMessages(this.language), language: this.language });
      this.clearResults();
      void this.setScope(this.scope, { announce: true });
      this.postSettings();
      return;
    }
    this.postSettings();
    this.scheduleRerun();
  }

  private enumerateConfig(): EnumerateConfig {
    const config = vscode.workspace.getConfiguration('wesearch');
    return {
      respectExcludeRules: this.respectExcludeRules,
      excludeGlobs: config.get<string[]>('excludeGlobs', []),
      excludeExtensions: config.get<string[]>('excludeExtensions', []),
      excludeFolders: config.get<string[]>('excludeFolders', []),
      excludeFolderRegex: config.get<string[]>('excludeFolderRegex', []),
      fileExtensions: config.get<string[]>('fileExtensions', []),
      maxFiles: MAX_ENUMERATED_FILES,
    };
  }

  private maxResults(): number {
    return Math.max(100, vscode.workspace.getConfiguration('wesearch').get<number>('maxResults', 100_000));
  }

  /** 「提高上限（本次）」后的有效上限（最多放大到 4 倍） */
  private effectiveMaxResults(): number {
    return this.maxResults() * this.limitMultiplier;
  }

  /** 0 = 不限制 */
  private maxMatchesPerFile(): number {
    return Math.max(0, vscode.workspace.getConfiguration('wesearch').get<number>('maxMatchesPerFile', 0));
  }

  private maxFileSizeKB(): number {
    return Math.max(1, vscode.workspace.getConfiguration('wesearch').get<number>('maxFileSizeKB', 2048));
  }

  /** 显式选中的超大文件：确认一次后放宽上限（PRD FR-4.6） */
  private async confirmExplicitLargeFiles(paths: string[]): Promise<boolean> {
    if (this.scope.kind !== 'files' || paths.length === 0) return false;
    const limit = this.maxFileSizeKB() * 1024;
    const oversized: string[] = [];
    for (const fsPath of paths) {
      try {
        const stat = await fs.stat(fsPath);
        if (stat.size > limit) oversized.push(fsPath);
      } catch {
        /* 不存在时交给引擎跳过 */
      }
    }
    if (oversized.length === 0) return false;
    const searchAnyway = t('confirm.searchAnyway');
    const choice = await vscode.window.showWarningMessage(
      t('confirm.largeFiles', { count: oversized.length, size: this.maxFileSizeKB() }),
      { modal: false },
      searchAnyway
    );
    return choice === searchAnyway;
  }

  // ---------------------------------------------------------------- 生命周期

  dispose(): void {
    this.cancelActiveSearch();
    this.cancelRerun();
    this.sequence++;
  }

  /** 面板被关闭：丢弃当前结果（PRD FR-9.2） */
  resetForDisposedView(): void {
    this.cancelActiveSearch();
    this.cancelRerun();
    this.sequence++;
    this.searching = false;
    this.lastSkipped = [];
    this.hasSearchResults = false;
  }

  private cancelRerun(): void {
    if (this.rerunTimer) {
      clearTimeout(this.rerunTimer);
      this.rerunTimer = undefined;
    }
  }

  /** 设置变化后短暂防抖，避免在设置面板里连续编辑时反复搜索 */
  private scheduleRerun(): void {
    if (!this.hasSearchResults || !this.query.trim()) return;
    this.cancelRerun();
    this.rerunTimer = setTimeout(() => {
      this.rerunTimer = undefined;
      if (this.query.trim()) void this.search(this.query, this.options);
    }, 250);
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reasonLabel(reason: SkippedFile['reason']): string {
  switch (reason) {
    case 'binary':
      return t('reason.binary');
    case 'large':
      return t('reason.large');
    case 'permission':
      return t('reason.permission');
    case 'encoding':
      return t('reason.encoding');
    default:
      return t('reason.error');
  }
}
