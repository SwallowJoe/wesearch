/** 范围（Scope）的解析、描述与持久化 */

import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Scope, ScopeInfo } from './types';

const PERSIST_KEY = 'wesearch.scope';

interface PersistedScope {
  kind: 'workspace' | 'directory';
  uri?: string;
  includeSubdirectories?: boolean;
}

/** 读取上次持久化的范围；目录不存在时回退工作区并返回提示 */
export async function loadInitialScope(
  context: vscode.ExtensionContext,
  defaultIncludeSubdirectories: boolean
): Promise<{ scope: Scope; notice?: string }> {
  // 启动默认 = 当前页面（跟随活动文件）；只有没有可搜索文件时才考虑持久化范围
  const activeUri = activeSearchableFileUri();
  if (activeUri) return { scope: followScope(activeUri) };

  const persisted = context.workspaceState.get<PersistedScope>(PERSIST_KEY);
  if (persisted?.kind === 'directory' && persisted.uri) {
    try {
      const uri = vscode.Uri.parse(persisted.uri, true);
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.type & vscode.FileType.Directory) {
        return {
          scope: {
            kind: 'directory',
            uri: persisted.uri,
            includeSubdirectories: persisted.includeSubdirectories ?? defaultIncludeSubdirectories,
          },
        };
      }
    } catch {
      return { scope: { kind: 'workspace' }, notice: '上次的目录范围已不存在，已切回工作区。' };
    }
  }
  return { scope: { kind: 'workspace' } };
}

export async function persistScope(context: vscode.ExtensionContext, scope: Scope): Promise<void> {
  if (scope.kind === 'workspace') {
    // 工作区不再作为「默认」持久化：下次启动仍默认当前文件
    await context.workspaceState.update(PERSIST_KEY, undefined);
  } else if (scope.kind === 'directory') {
    await context.workspaceState.update(PERSIST_KEY, {
      kind: 'directory',
      uri: scope.uri,
      includeSubdirectories: scope.includeSubdirectories,
    } satisfies PersistedScope);
  }
}

/** 当前可搜索的活动文件；设置页 / 图片 / diff / untitled 返回 undefined */
export function activeSearchableFileUri(): vscode.Uri | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.isUntitled) return undefined;
  if (editor.document.uri.scheme !== 'file') return undefined;
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (tab?.input instanceof vscode.TabInputTextDiff) return undefined;
  return editor.document.uri;
}

export async function describeScope(scope: Scope): Promise<ScopeInfo> {
  switch (scope.kind) {
    case 'workspace': {
      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length === 0) {
        return { kind: 'workspace', label: '工作区', invalid: '请先打开一个文件夹' };
      }
      if (folders.length === 1) {
        return { kind: 'workspace', label: `工作区 · ${folders[0].name}` };
      }
      return { kind: 'workspace', label: `工作区 · ${folders.length} 个文件夹` };
    }
    case 'directory': {
      const uri = vscode.Uri.parse(scope.uri, true);
      const label = displayPath(uri);
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (!(stat.type & vscode.FileType.Directory)) {
          return { kind: 'directory', label, includeSubdirectories: scope.includeSubdirectories, invalid: '目录已不存在' };
        }
      } catch {
        return { kind: 'directory', label, includeSubdirectories: scope.includeSubdirectories, invalid: '目录已不存在' };
      }
      return {
        kind: 'directory',
        label,
        includeSubdirectories: scope.includeSubdirectories,
        uri: scope.uri,
      };
    }
    case 'file': {
      const uri = vscode.Uri.parse(scope.uri, true);
      try {
        await vscode.workspace.fs.stat(uri);
      } catch {
        return { kind: 'file', label: scope.follow ? `当前文件 · ${basename(uri)}` : `文件 · ${basename(uri)}`, follow: scope.follow, invalid: '文件已关闭' };
      }
      return {
        kind: 'file',
        label: scope.follow ? `当前文件 · ${basename(uri)}` : `文件 · ${basename(uri)}`,
        follow: scope.follow,
      };
    }
    case 'files': {
      const count = scope.uris.length;
      return { kind: 'files', label: `已选 ${count} 个文件`, subLabel: count > 0 ? undefined : '未选择文件', uris: scope.uris };
    }
  }
}

export function followScope(uri: vscode.Uri): Scope {
  return { kind: 'file', uri: uri.toString(), follow: true };
}

export function snapshotFileScope(uri: vscode.Uri): Scope {
  return { kind: 'file', uri: uri.toString(), follow: false };
}

export function directoryScope(uri: vscode.Uri, includeSubdirectories: boolean): Scope {
  return { kind: 'directory', uri: uri.toString(), includeSubdirectories };
}

function displayPath(uri: vscode.Uri): string {
  const multiRoot = (vscode.workspace.workspaceFolders?.length ?? 0) > 1;
  const rel = vscode.workspace.asRelativePath(uri, multiRoot);
  if (rel && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  return basename(uri);
}

function basename(uri: vscode.Uri): string {
  return path.basename(uri.fsPath) || uri.path;
}
