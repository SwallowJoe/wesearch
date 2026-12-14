/** 自定义排除规则：额外后缀、文件夹路径与文件夹正则剪枝（纯函数，便于单测） */

/** 单个后缀归一化：`map` / `.map` / `*.map` 都变成 `.map`；非法返回 undefined */
export function normalizeExtension(raw: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let extension = raw.trim().toLowerCase();
  if (!extension) return undefined;
  if (extension.startsWith('*.')) extension = extension.slice(1);
  else if (!extension.startsWith('.')) extension = `.${extension}`;
  if (!/^\.[a-z0-9][a-z0-9._+-]*$/.test(extension)) return undefined;
  return extension;
}

/** 归一化后缀列表（去重、过滤非法项） */
export function normalizeExtensions(extensions: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of extensions) {
    const extension = normalizeExtension(raw);
    if (!extension || seen.has(extension)) continue;
    seen.add(extension);
    result.push(extension);
  }
  return result;
}

/** 归一化文件夹相对路径：统一 POSIX、去首尾斜杠、过滤空路径与 `..` */
export function normalizeFolderPaths(folders: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of folders) {
    if (typeof raw !== 'string') continue;
    let folder = raw.trim().replace(/\\/g, '/');
    folder = folder.replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
    if (!folder || folder === '.' || folder === '..' || folder.startsWith('../')) continue;
    if (seen.has(folder)) continue;
    seen.add(folder);
    result.push(folder);
  }
  return result;
}

/** 相对路径是否位于某个被排除文件夹内 */
export function matchesExcludeFolder(relativePath: string, folders: readonly string[]): boolean {
  if (folders.length === 0) return false;
  const rel = relativePath.replace(/\\/g, '/').replace(/\/+$/g, '');
  return folders.some((folder) => rel === folder || rel.startsWith(`${folder}/`));
}

/** 文件名是否命中任一排除后缀（大小写不敏感，支持 `.min.js` 这类多段后缀） */
export function matchesExcludeExtension(fileName: string, extensions: readonly string[]): boolean {
  if (extensions.length === 0) return false;
  const lower = fileName.toLowerCase();
  return extensions.some((extension) => lower.endsWith(extension));
}

/** 编译文件夹正则；非法表达式直接忽略，避免一个坏配置阻断整次搜索 */
export function compileFolderRegexes(patterns: readonly string[]): RegExp[] {
  const result: RegExp[] = [];
  for (const raw of patterns) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      result.push(new RegExp(raw, 'i'));
    } catch {
      // 非法正则忽略
    }
  }
  return result;
}

/** 相对路径（POSIX）是否命中文件夹正则；同时匹配带尾部 `/` 的形式 */
export function matchesFolderRegex(relativePath: string, regexes: readonly RegExp[]): boolean {
  if (regexes.length === 0) return false;
  const rel = relativePath.replace(/\\/g, '/');
  return regexes.some((regex) => regex.test(rel) || regex.test(`${rel}/`));
}
