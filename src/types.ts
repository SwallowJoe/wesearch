import type { Language } from './i18n';

/** 公共类型：范围、搜索选项、结果、消息协议 */

export type ScopeKind = 'workspace' | 'directory' | 'file' | 'files';

export interface WorkspaceScope {
  kind: 'workspace';
}

export interface DirectoryScope {
  kind: 'directory';
  /** 目录的 uri.toString() */
  uri: string;
  includeSubdirectories: boolean;
}

export interface FileScope {
  kind: 'file';
  uri: string;
  /** true = 跟随当前编辑器；false = 命令指定的快照 */
  follow: boolean;
}

export interface FilesScope {
  kind: 'files';
  uris: string[];
}

export type Scope = WorkspaceScope | DirectoryScope | FileScope | FilesScope;

/** 发给 Webview 的范围描述（已本地化） */
export interface ScopeInfo {
  kind: ScopeKind;
  label: string;
  /** kind=file 时的文件名，供 webview 显示短标签 */
  name?: string;
  subLabel?: string;
  includeSubdirectories?: boolean;
  follow?: boolean;
  invalid?: string;
  /** kind=directory 时的目录 uri，供 webview 记住上次目录 */
  uri?: string;
  /** kind=files 时的文件 uri 列表 */
  uris?: string[];
}

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

/** 搜索历史条目 */
export interface HistoryItem {
  query: string;
  options: SearchOptions;
}

export interface MatchLine {
  /** 1-based 行号 */
  line: number;
  /** 行内容（超长行会被窗口化截取） */
  text: string;
  /** UTF-16 列区间，基于 text */
  ranges: Array<[number, number]>;
  /** 是否发生窗口化截取 */
  trimmed: boolean;
}

export interface FileResult {
  uri: string;
  relPath: string;
  name: string;
  dir: string;
  matches: MatchLine[];
  /** 命中出现次数（可能因单文件上限而偏小） */
  occurrences: number;
  /** 该文件因单文件上限被截断 */
  truncated: boolean;
}

export type SkipReason = 'binary' | 'large' | 'permission' | 'encoding' | 'error';

export interface SkippedFile {
  uri: string;
  relPath: string;
  reason: SkipReason;
  detail?: string;
}

export interface SearchStats {
  occ: number;
  files: number;
  scanned: number;
  total: number;
  skipped: number;
  elapsedMs: number;
  truncated: boolean;
}

export type SearchStatus = 'results' | 'empty' | 'cancelled' | 'truncated';

export interface Suggestion {
  id: string;
  text: string;
  button: string;
}

/** ---------- Webview → 扩展 ---------- */

export interface SettingsState {
  respectExcludeRules: boolean;
  includeSubdirectories: boolean;
  excludeFolders: string[];
  excludeExtensions: string[];
}

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'search'; query: string; options: SearchOptions }
  | { type: 'cancel' }
  | { type: 'open'; uri: string; line: number; column: number; endColumn: number }
  | { type: 'setScope'; kind: ScopeKind; uri?: string; uris?: string[]; includeSubdirectories?: boolean }
  | { type: 'toggleSubdirectories'; value: boolean }
  | { type: 'pickFolder' }
  | { type: 'pickFiles' }
  | { type: 'copy'; text: string }
  | { type: 'revealInExplorer'; uri: string }
  | { type: 'openSettings' }
  | { type: 'setRespectExcludeRules'; value: boolean }
  | { type: 'addExcludeFolder' }
  | { type: 'addExcludeExtension' }
  | { type: 'removeExcludeFolder'; path: string }
  | { type: 'removeExcludeExtension'; extension: string }
  | { type: 'applySuggestion'; id: string }
  | { type: 'showSkipped' }
  | { type: 'rerun' }
  | { type: 'clear' }
  | { type: 'clearHistory' }
  | { type: 'raiseLimit' };

/** ---------- 扩展 → Webview ---------- */

export interface InitPayload {
  scope: ScopeInfo;
  query: string;
  options: SearchOptions;
  settings: SettingsState;
  history: HistoryItem[];
  language: Language;
  i18n: Record<string, string>;
}

export type ExtensionMessage =
  | { type: 'init'; payload: InitPayload }
  | { type: 'scope'; scope: ScopeInfo; reason?: 'follow' | 'user' }
  | {
      type: 'searchStart';
      runId: number;
      query: string;
      options: SearchOptions;
      scopeLabel: string;
      scopeKind: ScopeKind;
    }
  | { type: 'progress'; runId: number; scanned: number; total: number; found: number }
  | { type: 'append'; runId: number; files: FileResult[] }
  | {
      type: 'done';
      runId: number;
      status: SearchStatus;
      stats: SearchStats;
      suggestions?: Suggestion[];
    }
  | { type: 'error'; kind: 'regex' | 'scope' | 'runtime'; message: string }
  | { type: 'clear' }
  | { type: 'focusInput' }
  | { type: 'toggleCollapseAll' }
  | { type: 'options'; options: SearchOptions }
  | { type: 'settings'; settings: SettingsState }
  | { type: 'i18n'; messages: Record<string, string>; language: Language }
  | { type: 'history'; items: HistoryItem[] }
  | { type: 'query'; query: string };
