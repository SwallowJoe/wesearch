/**
 * 扩展内文案（英文默认 / 中文可切换）。
 *
 * 这里的 key 同时用于扩展宿主与 Webview：宿主通过 init / i18n 消息把当前语言的
 * 字典发给 webview，webview 用 `t(key, params)` 取文案。
 */

import * as vscode from 'vscode';

export type Language = 'en' | 'zh-cn';

const en = {
  'action.search': 'Search',
  'action.cancel': 'Cancel',

  'query.placeholder': 'Search text, press Enter to start…',
  'query.aria': 'Search text',
  'query.clearTitle': 'Clear',
  'query.clearAria': 'Clear query',

  'option.caseTitle': 'Match case (Alt+C)',
  'option.wordTitle': 'Match whole word (Alt+W)',
  'option.wordRegexTitle': 'Match whole word (turns off regex)',
  'option.regexTitle': 'Use regular expression (Alt+R)',

  'history.aria': 'Search history',
  'scope.label': 'Scope',
  'scope.chipTitle': 'Choose search scope',
  'scope.includeSubdirs': 'Include subdirectories',
  'results.aria': 'Search results',
  'scope.menuAria': 'Search scope',

  'scope.workspace': 'Workspace',
  'scope.workspaceEntire': 'Entire workspace',
  'scope.head': 'Search scope',
  'scope.directory': 'Specific folder',
  'scope.directoryLast': 'Last used folder',
  'scope.directoryNone': 'No folder selected',
  'scope.changeDir': 'Change…',
  'scope.currentFile': 'Current file',
  'scope.currentEditorFile': 'Current editor file',
  'scope.selectedFiles': 'Selected files',
  'scope.filesCount': '{count} files',
  'scope.manageFiles': '+ Manage files…',
  'scope.respectExclude': 'Respect .gitignore and exclude rules',
  'scope.manageExcludes': 'Manage exclude extensions and folder patterns…',
  'scope.exclusions': 'Exclusions',
  'scope.back': 'Back',
  'scope.exclusionsSummary': '{folders} folders · {extensions} extensions',
  'scope.excludeFolders': 'Folders',
  'scope.addExcludeFolder': 'Add folder…',
  'scope.noFoldersExcluded': 'No folder exclusions',
  'scope.excludeExtensions': 'Extensions',
  'scope.addExcludeExtension': 'Add…',
  'scope.noExtensionsExcluded': 'No extension exclusions',
  'scope.advancedRegex': 'Advanced regex…',
  'scope.exclusionsFooter': 'Changes are saved and applied to the current search immediately.',
  'scope.exclusionsFooterExplicit':
    'Exclusions apply to workspace and folder searches; current-file and selected-file scopes are searched as-is.',
  'scope.removeExclusion': 'Remove',
  'scope.excludeFolderDialog': 'Exclude Folder',
  'scope.excludeFolderOutside': 'Only folders inside the workspace can be excluded.',
  'scope.excludeFolderScopeRoot': 'The current scope root or one of its parents cannot be excluded.',
  'scope.excludeExtensionTitle': 'Exclude file extension',
  'scope.excludeExtensionPrompt': 'Enter one extension to exclude, for example .map or *.min.js.',
  'scope.excludeExtensionPlaceholder': '.map, .min.js, *.map',
  'scope.excludeExtensionInvalid': 'Use a format like .map or *.min.js.',
  'scope.excludeExtensionDuplicate': 'This extension is already excluded.',
  'scope.footer': 'Right-click a folder or multi-select files in the Explorer to search directly',
  'scope.removeFile': 'Remove',

  'scope.workspaceLabel': 'Workspace',
  'scope.workspaceLabelName': 'Workspace · {name}',
  'scope.workspaceLabelFolders': 'Workspace · {count} folders',
  'scope.invalidNoFolder': 'Open a folder first',
  'scope.invalidFolderGone': 'Folder no longer exists',
  'scope.invalidFileClosed': 'File was closed',
  'scope.currentFileLabel': 'Current file · {name}',
  'scope.fileLabel': 'File · {name}',
  'scope.filesLabel': '{count} selected files',
  'scope.noFilesSelected': 'No files selected',
  'scope.lastFolderGoneNotice': 'The last folder no longer exists; switched back to the workspace.',

  'summary.searching':
    'Searching <span class="strong">{scanned} / {total}</span> files<span class="dot">·</span>Found <span class="strong">{found}</span> results',
  'summary.enumerating':
    'Enumerating files…<span class="dot">·</span>Found <span class="strong">{found}</span> results',
  'summary.invalid': 'Invalid query; results were not updated',
  'summary.truncated':
    '<span class="warn">Too many results; truncated</span><span class="dot">·</span>Showing <span class="strong">{occ}</span> results<span class="dot">·</span><button class="link" data-act="raise-limit">Raise limit (this session)</button>',
  'summary.cancelled':
    'Cancelled<span class="dot">·</span>Found <span class="strong">{occ}</span> results (incomplete)',
  'summary.empty':
    '<span class="strong">0</span> results<span class="dot">·</span>{scanned} files scanned<span class="dot">·</span>{time}',
  'summary.size':
    '<span class="strong">{occ}</span> results<span class="dot">·</span><span class="strong">{files}</span> files',
  'summary.elapsed': 'elapsed {time}',
  'summary.scanned': '{count} files scanned',
  'summary.skipped': '{count} files skipped',
  'summary.groups': '{count} groups in history',
  'summary.filesCount': '{count} files',

  'group.searching': 'Searching…',
  'group.searchingProgress': 'Searching… {scanned} / {total}',
  'group.emptyMeta': '0 results · {scanned} files scanned',
  'group.meta': '{occ} results · {files} files',
  'group.cancelled': 'cancelled',
  'group.truncated': 'truncated',
  'group.noResults': 'No results for “{query}”',

  'row.matchesTitle': '{count} matches',
  'row.openTitle': 'Open',
  'row.copyPathTitle': 'Copy path',
  'row.more': 'More matches; open the file to view all',

  'empty.invalidTitle': 'Cannot search the current scope',
  'empty.idleTitle': 'Search file contents',
  'empty.idleHint':
    'Type a query and press <span class="kbd">Enter</span> to start; every search is kept as a collapsible result group',
  'empty.currentScope': 'Current scope: <span class="k">{scope}</span>',
  'empty.contextHint': 'Right-click a file or folder in the Explorer to search directly',
  'empty.selectionHint':
    'Select text, then press <span class="kbd">Ctrl</span>+<span class="kbd">Alt</span>+<span class="kbd">F</span>',
  'empty.changeScope': 'Change scope',
  'empty.errorTitle': 'Unable to run search',
  'empty.errorHint': 'Fix the query and try again',
  'empty.recentSearches': 'Recent searches',

  'menu.open': 'Open',
  'menu.copyPath': 'Copy path',
  'menu.copyContent': 'Copy match text',
  'menu.reveal': 'Reveal in Explorer',
  'menu.clearAll': 'Clear search results',
  'menu.rerun': 'Rerun this query',
  'menu.copyGroup': "Copy this group's results",
  'menu.expandGroup': 'Expand this group',
  'menu.collapseGroup': 'Collapse this group',
  'menu.removeGroup': "Delete this group's results",
  'menu.copyLatest': 'Copy the latest results',
  'menu.copyAll': 'Copy all results',
  'menu.collapseAll': 'Collapse all results',
  'menu.expandAll': 'Expand all results',

  'history.head': 'Recent searches ({count})',
  'history.footer': 'Enter to search · Esc to close',
  'history.clear': 'Clear history',

  'stale.query': 'Query changed; press Enter to search again',
  'stale.scope': 'Scope changed; press Enter to search again',

  'announce.empty': 'No results found',
  'announce.done': 'Found {occ} results in {files} files',
  'announce.error': 'Search error: {message}',

  'dialog.searchFolder': 'Search this folder',
  'dialog.searchFiles': 'Search these files',
  'info.foldersExpanded': '{folders} folders were expanded to {files} files (max 5000 per folder).',
  'error.openFile': 'WeSearch: Unable to open file ({message})',
  'info.noSkipped': 'No files were skipped.',
  'quickPick.skippedTitle': '{count} files skipped',

  'suggest.includeSubdirs.text': 'Folder scope does not include subdirectories',
  'suggest.includeSubdirs.button': 'Include subdirectories',
  'suggest.case.text': 'Match case is enabled',
  'suggest.case.button': 'Turn off',
  'suggest.word.text': 'Match whole word is enabled',
  'suggest.word.button': 'Turn off',
  'suggest.exclude.text': '{count} files/folders are ignored by exclude rules',
  'suggest.exclude.button': 'Include excluded files',
  'suggest.workspace.textFile': 'Only searching the current file',
  'suggest.workspace.textSmall': 'Scope is too small',
  'suggest.workspace.button': 'Search the whole workspace',

  'confirm.largeFiles': '{count} files exceed {size} KB. Search anyway?',
  'confirm.searchAnyway': 'Search anyway',

  'reason.binary': 'Binary file',
  'reason.large': 'Exceeds size limit',
  'reason.permission': 'Permission denied',
  'reason.encoding': 'Unsupported encoding',
  'reason.error': 'Read failed',

  'regex.lookbehind': 'Lookbehind assertions (?<= / (?<!) are not supported.',
  'regex.backreference': 'Backreferences (\\1, etc.) are not supported.',
  'regex.namedBackreference': 'Named backreferences (\\k<name>) are not supported.',
  'regex.syntax': 'Invalid regular expression: {message}',
} as const;

export type MessageKey = keyof typeof en;

const zh: Record<MessageKey, string> = {
  'action.search': '搜索',
  'action.cancel': '取消',

  'query.placeholder': '搜索内容，Enter 开始…',
  'query.aria': '搜索内容',
  'query.clearTitle': '清除',
  'query.clearAria': '清除关键词',

  'option.caseTitle': '区分大小写 (Alt+C)',
  'option.wordTitle': '全词匹配 (Alt+W)',
  'option.wordRegexTitle': '全词匹配（点击后关闭正则）',
  'option.regexTitle': '使用正则表达式 (Alt+R)',

  'history.aria': '搜索历史',
  'scope.label': '范围',
  'scope.chipTitle': '选择搜索范围',
  'scope.includeSubdirs': '含子目录',
  'results.aria': '搜索结果',
  'scope.menuAria': '搜索范围',

  'scope.workspace': '工作区',
  'scope.workspaceEntire': '整个工作区',
  'scope.head': '搜索范围',
  'scope.directory': '指定目录',
  'scope.directoryLast': '上次使用的目录',
  'scope.directoryNone': '未选择目录',
  'scope.changeDir': '更换…',
  'scope.currentFile': '当前文件',
  'scope.currentEditorFile': '当前编辑器文件',
  'scope.selectedFiles': '已选文件',
  'scope.filesCount': '{count} 个文件',
  'scope.manageFiles': '+ 管理文件…',
  'scope.respectExclude': '遵循 .gitignore 与排除规则',
  'scope.manageExcludes': '管理排除后缀与文件夹正则…',
  'scope.exclusions': '排除规则',
  'scope.back': '返回',
  'scope.exclusionsSummary': '{folders} 个文件夹 · {extensions} 个后缀',
  'scope.excludeFolders': '文件夹',
  'scope.addExcludeFolder': '添加文件夹…',
  'scope.noFoldersExcluded': '暂无文件夹排除',
  'scope.excludeExtensions': '后缀',
  'scope.addExcludeExtension': '添加…',
  'scope.noExtensionsExcluded': '暂无后缀排除',
  'scope.advancedRegex': '高级正则…',
  'scope.exclusionsFooter': '修改会立即保存并应用到当前搜索。',
  'scope.exclusionsFooterExplicit': '排除规则用于工作区/文件夹搜索；当前文件与已选文件会按原样搜索。',
  'scope.removeExclusion': '移除',
  'scope.excludeFolderDialog': '排除文件夹',
  'scope.excludeFolderOutside': '只能排除工作区内的文件夹。',
  'scope.excludeFolderScopeRoot': '不能排除当前范围的根目录或其上级目录。',
  'scope.excludeExtensionTitle': '排除文件后缀',
  'scope.excludeExtensionPrompt': '输入要排除的一个后缀，例如 .map 或 *.min.js。',
  'scope.excludeExtensionPlaceholder': '.map, .min.js, *.map',
  'scope.excludeExtensionInvalid': '格式示例：.map 或 *.min.js。',
  'scope.excludeExtensionDuplicate': '该后缀已在排除列表中。',
  'scope.footer': '在资源管理器右键文件夹或多选文件，可直接开始搜索',
  'scope.removeFile': '移除',

  'scope.workspaceLabel': '工作区',
  'scope.workspaceLabelName': '工作区 · {name}',
  'scope.workspaceLabelFolders': '工作区 · {count} 个文件夹',
  'scope.invalidNoFolder': '请先打开一个文件夹',
  'scope.invalidFolderGone': '目录已不存在',
  'scope.invalidFileClosed': '文件已关闭',
  'scope.currentFileLabel': '当前文件 · {name}',
  'scope.fileLabel': '文件 · {name}',
  'scope.filesLabel': '已选 {count} 个文件',
  'scope.noFilesSelected': '未选择文件',
  'scope.lastFolderGoneNotice': '上次的目录范围已不存在，已切回工作区。',

  'summary.searching':
    '正在搜索 <span class="strong">{scanned} / {total}</span> 个文件<span class="dot">·</span>已找到 <span class="strong">{found}</span> 个结果',
  'summary.enumerating':
    '正在枚举文件…<span class="dot">·</span>已找到 <span class="strong">{found}</span> 个结果',
  'summary.invalid': '关键词无效，结果未更新',
  'summary.truncated':
    '<span class="warn">结果过多，已截断</span><span class="dot">·</span>显示 <span class="strong">{occ}</span> 个结果<span class="dot">·</span><button class="link" data-act="raise-limit">提高上限（本次）</button>',
  'summary.cancelled':
    '已取消<span class="dot">·</span>已找到 <span class="strong">{occ}</span> 个结果（未完成）',
  'summary.empty':
    '<span class="strong">0</span> 个结果<span class="dot">·</span>{scanned} 个文件已扫描<span class="dot">·</span>{time}',
  'summary.size':
    '<span class="strong">{occ}</span> 个结果<span class="dot">·</span><span class="strong">{files}</span> 个文件',
  'summary.elapsed': '耗时 {time}',
  'summary.scanned': '{count} 个文件已扫描',
  'summary.skipped': '{count} 个文件已跳过',
  'summary.groups': '历史 {count} 组',
  'summary.filesCount': '{count} 个文件',

  'group.searching': '正在搜索…',
  'group.searchingProgress': '正在搜索… {scanned} / {total}',
  'group.emptyMeta': '0 个结果 · 已扫描 {scanned} 个文件',
  'group.meta': '{occ} 个结果 · {files} 个文件',
  'group.cancelled': '已取消',
  'group.truncated': '已截断',
  'group.noResults': '没有找到 “{query}”',

  'row.matchesTitle': '{count} 处匹配',
  'row.openTitle': '打开',
  'row.copyPathTitle': '复制路径',
  'row.more': '还有更多匹配，在文件中查看',

  'empty.invalidTitle': '无法搜索当前范围',
  'empty.idleTitle': '搜索文件内容',
  'empty.idleHint':
    '输入关键词后按 <span class="kbd">Enter</span> 开始；每次搜索的结果都会保留为可折叠的结果组',
  'empty.currentScope': '当前范围：<span class="k">{scope}</span>',
  'empty.contextHint': '在资源管理器右键文件 / 文件夹可直接搜索',
  'empty.selectionHint':
    '选中文本后按 <span class="kbd">Ctrl</span>+<span class="kbd">Alt</span>+<span class="kbd">F</span>',
  'empty.changeScope': '更改范围',
  'empty.errorTitle': '无法执行搜索',
  'empty.errorHint': '请修正关键词后重试',
  'empty.recentSearches': '最近搜索',

  'menu.open': '打开',
  'menu.copyPath': '复制路径',
  'menu.copyContent': '复制匹配内容',
  'menu.reveal': '在资源管理器中显示',
  'menu.clearAll': '清空搜索结果',
  'menu.rerun': '重新搜索该关键词',
  'menu.copyGroup': '复制该组结果',
  'menu.expandGroup': '展开该组',
  'menu.collapseGroup': '折叠该组',
  'menu.removeGroup': '删除该组结果',
  'menu.copyLatest': '复制本次结果',
  'menu.copyAll': '复制全部结果',
  'menu.collapseAll': '折叠全部结果',
  'menu.expandAll': '展开全部结果',

  'history.head': '最近搜索（{count}）',
  'history.footer': 'Enter 搜索 · Esc 关闭',
  'history.clear': '清除历史',

  'stale.query': '关键词已修改，按 Enter 重新搜索',
  'stale.scope': '搜索范围已变更，按 Enter 重新搜索',

  'announce.empty': '没有找到结果',
  'announce.done': '找到 {occ} 个结果，共 {files} 个文件',
  'announce.error': '搜索错误：{message}',

  'dialog.searchFolder': '搜索此目录',
  'dialog.searchFiles': '搜索这些文件',
  'info.foldersExpanded': '{folders} 个文件夹已展开为 {files} 个文件（最多 5000 个/文件夹）。',
  'error.openFile': 'WeSearch: 无法打开文件（{message}）',
  'info.noSkipped': '没有跳过任何文件。',
  'quickPick.skippedTitle': '已跳过 {count} 个文件',

  'suggest.includeSubdirs.text': '目录范围未包含子目录',
  'suggest.includeSubdirs.button': '含子目录',
  'suggest.case.text': '当前开启了「区分大小写」',
  'suggest.case.button': '关闭',
  'suggest.word.text': '当前开启了「全词匹配」',
  'suggest.word.button': '关闭',
  'suggest.exclude.text': '有 {count} 个文件/目录被排除规则忽略',
  'suggest.exclude.button': '纳入被排除文件',
  'suggest.workspace.textFile': '只在当前文件中搜索',
  'suggest.workspace.textSmall': '范围太小',
  'suggest.workspace.button': '搜索整个工作区',

  'confirm.largeFiles': '{count} 个文件超过 {size}KB，仍要搜索？',
  'confirm.searchAnyway': '仍然搜索',

  'reason.binary': '二进制文件',
  'reason.large': '超过大小上限',
  'reason.permission': '无读取权限',
  'reason.encoding': '编码不支持',
  'reason.error': '读取失败',

  'regex.lookbehind': '不支持后行断言 (?<= / (?<!)；请改用其他写法。',
  'regex.backreference': '不支持反向引用（\\1 等）；请改用捕获组以外的写法。',
  'regex.namedBackreference': '不支持命名反向引用（\\k<name>）。',
  'regex.syntax': '正则表达式无效：{message}',
};

const dictionaries: Record<Language, Record<MessageKey, string>> = { en, 'zh-cn': zh };

export function normalizeLanguage(value: unknown): Language {
  return value === 'zh-cn' ? 'zh-cn' : 'en';
}

export function getLanguage(): Language {
  return normalizeLanguage(vscode.workspace.getConfiguration('wesearch').get<string>('language', 'en'));
}

export function getMessages(language: Language = getLanguage()): Record<string, string> {
  return dictionaries[language];
}

export function t(
  key: MessageKey,
  params: Record<string, string | number> = {},
  language: Language = getLanguage()
): string {
  const template = dictionaries[language][key] ?? en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params[name];
    return value === undefined ? `{${name}}` : String(value);
  });
}
