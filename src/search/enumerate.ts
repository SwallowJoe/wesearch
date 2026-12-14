/**
 * 文件枚举。
 *
 * 为什么自己走目录（而不是 workspace.findFiles）：
 * - 需要**遍历时剪枝**（node_modules / .git / .gitignore 命中目录），避免把几十万文件枚举出来；
 * - 需要同时遵循 files.exclude / search.exclude / .gitignore / 用户 excludeGlobs；
 * - 需要统计“被排除规则忽略的文件数”，用于无结果时的上下文建议。
 *
 * 不支持：虚拟工作区（vscode-vfs 等非 file scheme）、符号链接目录（v1 直接跳过，避免环）。
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import ignore, { type Ignore } from 'ignore';
import * as vscode from 'vscode';
import type { Scope } from '../types';
import type { SourceFile } from './contentSearch';
import {
  compileFolderRegexes,
  matchesExcludeFolder,
  matchesExcludeExtension,
  matchesFolderRegex,
  normalizeFolderPaths,
  normalizeExtensions,
} from './excludeRules';

export interface EnumerateConfig {
  respectExcludeRules: boolean;
  excludeGlobs: string[];
  /** 额外排除的文件后缀（如 `.map`、`.min.js`） */
  excludeExtensions: string[];
  /** 额外排除的文件夹相对路径（如 `src/generated`） */
  excludeFolders: string[];
  /** 匹配文件夹相对路径的正则，命中后整棵目录剪枝 */
  excludeFolderRegex: string[];
  /** 为空表示全部文本文件；非空则只保留这些扩展名 */
  fileExtensions: string[];
  maxFiles: number;
}

export interface EnumerateResult {
  files: SourceFile[];
  /** 因排除规则/忽略规则未纳入的文件与目录数量（用于建议提示） */
  ignoredCount: number;
  /** 达到 maxFiles 上限 */
  hitLimit: boolean;
  cancelled: boolean;
}

const VCS_DIRS = new Set(['.git', '.hg', '.svn', '.bzr']);
const MAX_FILES_HARD_LIMIT = 200_000;

export async function enumerateScope(
  scope: Scope,
  cfg: EnumerateConfig,
  token: vscode.CancellationToken
): Promise<EnumerateResult> {
  const result: EnumerateResult = { files: [], ignoredCount: 0, hitLimit: false, cancelled: false };
  const maxFiles = Math.min(cfg.maxFiles, MAX_FILES_HARD_LIMIT);
  const excludeExtensions = cfg.respectExcludeRules ? normalizeExtensions(cfg.excludeExtensions) : [];
  const excludeFolders = cfg.respectExcludeRules ? normalizeFolderPaths(cfg.excludeFolders) : [];
  const folderRegexes = cfg.respectExcludeRules ? compileFolderRegexes(cfg.excludeFolderRegex) : [];

  if (scope.kind === 'file') {
    const file = toSourceFile(safeUri(scope.uri));
    if (file) result.files.push(file);
    return result;
  }

  if (scope.kind === 'files') {
    for (const uriText of scope.uris) {
      const file = toSourceFile(safeUri(uriText));
      if (file) result.files.push(file);
      if (token.isCancellationRequested) break;
    }
    result.files.sort((a, b) => a.relPath.localeCompare(b.relPath));
    result.cancelled = token.isCancellationRequested;
    return result;
  }

  const roots = scope.kind === 'workspace' ? workspaceRoots() : [safeUri(scope.uri)];
  const excludeMatcher = buildGlobalMatcher(cfg, roots[0]);

  for (const root of roots) {
    if (token.isCancellationRequested) break;
    const rootFsPath = root.fsPath;
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(root);
    const baseForExcludes = workspaceFolder?.uri.fsPath ?? rootFsPath;
    const state: WalkState = {
      cfg: { ...cfg, maxFiles },
      token,
      result,
      excludeMatcher,
      excludeBase: baseForExcludes,
      rootBase: rootFsPath,
      excludeExtensions,
      excludeFolders,
      folderRegexes,
      maxFiles,
    };
    const recursive = scope.kind === 'workspace' ? true : scope.kind === 'directory' ? scope.includeSubdirectories : false;
    await walkDirectory(rootFsPath, state, [], recursive);
  }

  result.files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  result.cancelled = token.isCancellationRequested;
  return result;
}

interface WalkState {
  cfg: EnumerateConfig;
  token: vscode.CancellationToken;
  result: EnumerateResult;
  excludeMatcher: Ignore;
  excludeBase: string;
  rootBase: string;
  excludeExtensions: string[];
  excludeFolders: string[];
  folderRegexes: RegExp[];
  maxFiles: number;
}

interface IgnoreLayer {
  base: string;
  matcher: Ignore;
}

async function walkDirectory(
  dir: string,
  state: WalkState,
  layers: IgnoreLayer[],
  recursive: boolean
): Promise<void> {
  if (state.token.isCancellationRequested || state.result.hitLimit) return;

  let nextLayers = layers;
  if (state.cfg.respectExcludeRules) {
    const gitignoreContent = await readTextFile(path.join(dir, '.gitignore'));
    if (gitignoreContent) {
      nextLayers = [...layers, { base: dir, matcher: ignore().add(gitignoreContent) }];
    }
  }

  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    state.result.ignoredCount++;
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (state.token.isCancellationRequested || state.result.hitLimit) return;
    const fullPath = path.join(dir, entry.name);
    const isDir = entry.isDirectory();

    if (entry.isSymbolicLink()) continue;
    if (VCS_DIRS.has(entry.name)) {
      state.result.ignoredCount++;
      continue;
    }
    if (isExcluded(fullPath, isDir, nextLayers, state)) {
      state.result.ignoredCount++;
      continue;
    }

    if (isDir) {
      if (!recursive) continue;
      await walkDirectory(fullPath, state, nextLayers, recursive);
      continue;
    }
    if (!entry.isFile()) continue;
    if (matchesExcludeExtension(entry.name, state.excludeExtensions)) {
      state.result.ignoredCount++;
      continue;
    }
    if (!matchesExtension(entry.name, state.cfg.fileExtensions)) continue;

    if (state.result.files.length >= state.maxFiles) {
      state.result.hitLimit = true;
      return;
    }
    const file = toSourceFile(vscode.Uri.file(fullPath));
    if (file) state.result.files.push(file);
  }
}

function isExcluded(fullPath: string, isDir: boolean, layers: IgnoreLayer[], state: WalkState): boolean {
  if (isDir && state.folderRegexes.length > 0) {
    const relativeCandidates: string[] = [];
    const fromBase = toPosix(path.relative(state.excludeBase, fullPath));
    if (fromBase && !fromBase.startsWith('..')) relativeCandidates.push(fromBase);
    const fromRoot = toPosix(path.relative(state.rootBase, fullPath));
    if (fromRoot && !fromRoot.startsWith('..') && !relativeCandidates.includes(fromRoot)) {
      relativeCandidates.push(fromRoot);
    }
    if (relativeCandidates.some((relative) => matchesFolderRegex(relative, state.folderRegexes))) {
      return true;
    }
    if (relativeCandidates.some((relative) => matchesExcludeFolder(relative, state.excludeFolders))) {
      return true;
    }
  }
  // 全局排除（files.exclude / search.exclude / excludeGlobs），相对工作区根
  const globalRel = toPosix(path.relative(state.excludeBase, fullPath));
  if (globalRel && !globalRel.startsWith('..') && matchIgnore(state.excludeMatcher, globalRel, isDir)) {
    return true;
  }
  // 各级 .gitignore
  for (const layer of layers) {
    const rel = toPosix(path.relative(layer.base, fullPath));
    if (!rel || rel.startsWith('..')) continue;
    if (matchIgnore(layer.matcher, rel, isDir)) return true;
  }
  return false;
}

function matchIgnore(matcher: Ignore, rel: string, isDir: boolean): boolean {
  const candidates = isDir ? [`${rel}/`, rel] : [rel];
  for (const candidate of candidates) {
    try {
      if (matcher.ignores(candidate)) return true;
    } catch {
      // ignore 包对异常路径会抛错，忽略该候选
    }
  }
  // `foo/**` 这类模式只匹配内容，不匹配 foo 本身：目录场景额外尝试补 /**
  if (isDir) {
    try {
      if (matcher.ignores(`${rel}/**`)) return true;
    } catch {
      /* noop */
    }
  }
  return false;
}

function buildGlobalMatcher(cfg: EnumerateConfig, resource?: vscode.Uri): Ignore {
  const patterns: string[] = [];
  if (cfg.respectExcludeRules) {
    const filesExclude = readExcludeSetting('files', resource, {
      '**/.git': true,
      '**/.svn': true,
      '**/.hg': true,
      '**/CVS': true,
      '**/.DS_Store': true,
      '**/Thumbs.db': true,
    });
    const searchExclude = readExcludeSetting('search', resource, {
      '**/node_modules': true,
      '**/bower_components': true,
      '**/*.code-search': true,
    });
    patterns.push(...enabledPatterns(filesExclude), ...enabledPatterns(searchExclude));
    patterns.push(...cfg.excludeGlobs);
  }
  return ignore().add(patterns);
}

function readExcludeSetting(
  section: 'files' | 'search',
  resource: vscode.Uri | undefined,
  defaults: Record<string, boolean>
): Record<string, boolean> {
  const configured = vscode.workspace.getConfiguration(section, resource).get<Record<string, boolean>>('exclude');
  return { ...defaults, ...(configured ?? {}) };
}

function enabledPatterns(setting: Record<string, boolean>): string[] {
  return Object.entries(setting)
    .filter(([, enabled]) => enabled === true)
    .map(([pattern]) => pattern);
}

function matchesExtension(name: string, extensions: string[]): boolean {
  if (extensions.length === 0) return true;
  const lower = name.toLowerCase();
  return extensions.some((ext) => {
    const normalized = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    return lower.endsWith(normalized);
  });
}

function workspaceRoots(): vscode.Uri[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri).filter((uri) => uri.scheme === 'file');
}

function safeUri(text: string): vscode.Uri {
  try {
    return vscode.Uri.parse(text, true);
  } catch {
    return vscode.Uri.file(text);
  }
}

export function toSourceFile(uri: vscode.Uri): SourceFile | undefined {
  if (uri.scheme !== 'file') return undefined;
  const fsPath = uri.fsPath;
  const multiRoot = (vscode.workspace.workspaceFolders?.length ?? 0) > 1;
  const rawRel = vscode.workspace.asRelativePath(uri, multiRoot);
  const relPath = rawRel.split(path.sep).join('/');
  const name = path.basename(fsPath);
  const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
  return { uri: uri.toString(), fsPath, relPath, name, dir };
}

function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}

async function readTextFile(filePath: string): Promise<string | undefined> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return undefined;
  }
}
