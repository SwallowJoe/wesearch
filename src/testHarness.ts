/**
 * 引擎冒烟测试（不依赖 vscode）：`npm run build && npm run test:engine`
 * 覆盖：匹配语义、正则子集校验、UTF-16 列号、单文件/总上限、跳过规则、取消。
 */

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMatcher, validateRegex } from './search/matcher';
import { searchContent, type SourceFile } from './search/contentSearch';
import {
  compileFolderRegexes,
  matchesExcludeFolder,
  matchesExcludeExtension,
  matchesFolderRegex,
  normalizeFolderPaths,
  normalizeExtensions,
} from './search/excludeRules';
import type { ContentSearchHandlers } from './search/contentSearch';
import type { FileResult, SearchOptions } from './types';

let failures = 0;
function check(name: string, condition: boolean, extra?: unknown): void {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.log(`  ✗ ${name}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

type Entry = string | Buffer;

function makeFiles(root: string, entries: Record<string, Entry>): SourceFile[] {
  return Object.keys(entries).map((relPath) => {
    const fsPath = join(root, relPath);
    const name = relPath.split('/').pop() ?? relPath;
    const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';
    return { uri: `file://${fsPath}`, fsPath, relPath, name, dir };
  });
}

async function writeFiles(root: string, entries: Record<string, Entry>): Promise<void> {
  for (const [rel, content] of Object.entries(entries)) {
    const target = join(root, rel);
    await fs.mkdir(join(target, '..'), { recursive: true });
    if (typeof content === 'string') {
      await fs.writeFile(target, content, 'utf8');
    } else {
      await fs.writeFile(target, content);
    }
  }
}

interface RunResult {
  files: FileResult[];
  stats: Awaited<ReturnType<typeof searchContent>>['stats'];
  skipped: Awaited<ReturnType<typeof searchContent>>['skipped'];
}

async function run(
  root: string,
  entries: Record<string, Entry>,
  query: string,
  options: SearchOptions,
  overrides: Partial<{ maxMatchesPerFile: number; maxResults: number; maxFileSizeKB: number; concurrency: number }> = {}
): Promise<RunResult> {
  await fs.rm(root, { recursive: true, force: true });
  await fs.mkdir(root, { recursive: true });
  await writeFiles(root, entries);
  const source = makeFiles(root, entries);
  const collected: FileResult[] = [];
  const handlers: ContentSearchHandlers = {
    onFiles: (files) => collected.push(...files),
    onProgress: () => undefined,
  };
  const result = await searchContent(
    source,
    buildMatcher(query, options),
    {
      maxMatchesPerFile: overrides.maxMatchesPerFile ?? 0,
      maxResults: overrides.maxResults ?? 10000,
      maxFileSizeKB: overrides.maxFileSizeKB ?? 2048,
      concurrency: overrides.concurrency ?? 4,
    },
    handlers,
    { isCancelled: () => false }
  );
  return { files: collected, stats: result.stats, skipped: result.skipped };
}

const opts = (patch: Partial<SearchOptions> = {}): SearchOptions => ({
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  ...patch,
});

async function main(): Promise<void> {
  const root = join(tmpdir(), `wesearch-engine-${process.pid}`);

  console.log('\n[1] 普通模式：大小写不敏感 / 命中次数');
  {
    const r = await run(root, { 'a.ts': 'foo Foo FOO\nbar\n' }, 'foo', opts());
    check('命中 1 个文件', r.files.length === 1);
    check('出现次数 = 3', r.stats.occ === 3, r.stats);
    check('单行 ranges 合并为 3 段', r.files[0].matches[0].ranges.length === 3, r.files[0].matches[0]);
  }

  console.log('\n[2] 大小写敏感');
  {
    const r = await run(root, { 'a.ts': 'foo Foo FOO\n' }, 'foo', opts({ caseSensitive: true }));
    check('只命中 1 处', r.stats.occ === 1, r.stats);
  }

  console.log('\n[3] 全词匹配');
  {
    const r = await run(root, { 'a.ts': 'foo foobar foo_bar\n' }, 'foo', opts({ wholeWord: true }));
    check('只命中独立 foo', r.stats.occ === 1, r.stats);
    check('区间长度 3', r.files[0].matches[0].ranges[0][1] - r.files[0].matches[0].ranges[0][0] === 3);
  }

  console.log('\n[4] 多词 AND（同一行）');
  {
    const r = await run(root, { 'a.ts': 'order total\norder\n total\n' }, 'order total', opts());
    check('只命中同一行的 1 行', r.files.length === 1 && r.files[0].matches.length === 1, r.files);
    check('两个词都被高亮', r.files[0].matches[0].ranges.length === 2);
  }

  console.log('\n[5] 正则模式与分组');
  {
    const r = await run(root, { 'a.ts': 'orderId\nOrderStatus\norders\n' }, 'order(Id|Status)', opts({ regex: true }));
    check('只命中两行', r.files[0].matches.length === 2, r.files[0]);
    check('高亮 orderId', r.files[0].matches[0].text.slice(...r.files[0].matches[0].ranges[0]) === 'orderId');
  }

  console.log('\n[6] 正则子集校验');
  {
    check('lookbehind 被拒绝', validateRegex('(?<=a)b') !== null);
    check('反向引用被拒绝', validateRegex('(a)\\1') !== null);
    check('正常正则通过', validateRegex('order(Id|Status)') === null);
    check('非法语法被拒绝', validateRegex('(order') !== null);
  }

  console.log('\n[7] UTF-16 列号（中文 / emoji 前缀）');
  {
    const r = await run(root, { 'a.ts': '中文前缀 order，😀😀 order 结尾\n' }, 'order', opts());
    const ranges = r.files[0].matches[0].ranges;
    const line = r.files[0].matches[0].text;
    check('两处命中', ranges.length === 2);
    check('第一处列号按 UTF-16 计', line.slice(ranges[0][0], ranges[0][1]) === 'order');
    check('第二处列号按 UTF-16 计', line.slice(ranges[1][0], ranges[1][1]) === 'order');
  }

  console.log('\n[8] 跳过：二进制 / 超大 / 非 UTF-8');
  {
    const r = await run(root, {
      'bin.dat': 'abc\u0000def',
      'big.ts': 'x'.repeat(20000),
      'gbk.ts': Buffer.from([0xd6, 0xd0, 0xce, 0xc4]),
      'ok.ts': 'order here',
    }, 'order', opts(), { maxFileSizeKB: 10 });
    const reasons = r.skipped.map((s) => `${s.relPath}:${s.reason}`).sort();
    check('二进制被跳过', reasons.includes('bin.dat:binary'), reasons);
    check('超大文件被跳过', reasons.includes('big.ts:large'), reasons);
    check('非 UTF-8 被跳过', reasons.includes('gbk.ts:encoding'), reasons);
    check('正常文件仍命中', r.files.length === 1 && r.files[0].relPath === 'ok.ts');
  }

  console.log('\n[9] 单文件上限（100 行 → 这里有 150 行命中）');
  {
    const content = Array.from({ length: 150 }, (_, i) => `order ${i}`).join('\n');
    const r = await run(root, { 'a.ts': content }, 'order', opts(), { maxMatchesPerFile: 100 });
    check('展示行数被截到 100', r.files[0].matches.length === 100, r.files[0].matches.length);
    check('文件标记 truncated', r.files[0].truncated);
  }

  console.log('\n[10] 总上限（maxResults=5）');
  {
    const content = Array.from({ length: 50 }, (_, i) => `order ${i}`).join('\n');
    const r = await run(root, { 'a.ts': content }, 'order', opts(), { maxResults: 5 });
    check('命中数不超过上限', r.stats.occ <= 5, r.stats.occ);
    check('整体标记 truncated', r.stats.truncated);
  }

  console.log('\n[11] 保序输出');
  {
    const entries: Record<string, string> = {};
    for (let i = 0; i < 30; i++) entries[`f${String(i).padStart(2, '0')}.ts`] = 'order line';
    const r = await run(root, entries, 'order', opts(), { concurrency: 8 });
    const order = r.files.map((f) => f.relPath);
    check('按枚举顺序输出', order.join(',') === Object.keys(entries).join(','), order.slice(0, 5));
  }

  console.log('\n[13] 单文件不限制（maxMatchesPerFile = 0）');
  {
    const content = Array.from({ length: 150 }, (_, i) => `order ${i}`).join('\n');
    const r = await run(root, { 'a.ts': content }, 'order', opts(), { maxMatchesPerFile: 0 });
    check('全部 150 行都返回', r.files[0].matches.length === 150, r.files[0].matches.length);
    check('文件未标记 truncated', r.files[0].truncated === false);
  }

  console.log('\n[14] 超长行窗口化（内存优化）');
  {
    const padding = 'x'.repeat(2500);
    const line = padding + ' order ' + padding;
    const r = await run(root, { 'a.ts': line }, 'order', opts());
    const match = r.files[0].matches[0];
    check('长行被裁剪到 1200 字符内', match.text.length <= 1200, match.text.length);
    check('标记 trimmed', match.trimmed === true);
    check('裁剪后仍能正确高亮', match.text.slice(match.ranges[0][0], match.ranges[0][1]) === 'order', match.ranges[0]);
  }

  console.log('\n[15] 自定义排除：后缀与文件夹正则');
  {
    const extensions = normalizeExtensions(['map', '*.min.js', '.LOG', '', '.map']);
    check('后缀归一化并去重', extensions.join(',') === '.map,.min.js,.log', extensions);
    check('多段后缀命中', matchesExcludeExtension('app.MIN.js', extensions));
    check('普通文件不命中', !matchesExcludeExtension('app.ts', extensions));

    const folderRegexes = compileFolderRegexes(['(^|/)dist($|/)', '(^|/)generated($|/)', '(invalid']);
    check('非法正则被忽略', folderRegexes.length === 2, folderRegexes.length);
    check('dist 文件夹命中', matchesFolderRegex('src/dist', folderRegexes));
    check('dist2 不误伤', !matchesFolderRegex('src/dist2', folderRegexes));

    const excludeFolders = normalizeFolderPaths(['src/dist/', './packages/foo', '..', '']);
    check('文件夹路径归一化', excludeFolders.join(',') === 'src/dist,packages/foo', excludeFolders);
    check('文件夹排除命中子目录', matchesExcludeFolder('src/dist/sub', excludeFolders));
    check('相似路径不误伤', !matchesExcludeFolder('src/dist2', excludeFolders));
  }

  console.log('\n[12] 取消');
  {
    await fs.rm(root, { recursive: true, force: true });
    await fs.mkdir(root, { recursive: true });
    const entries: Record<string, string> = {};
    for (let i = 0; i < 200; i++) entries[`f${i}.ts`] = ('order '.repeat(50) + '\n').repeat(20);
    await writeFiles(root, entries);
    const source = makeFiles(root, entries);
    let cancelledFlag = false;
    const started = await searchContent(
      source,
      buildMatcher('order', opts()),
      { maxMatchesPerFile: 100, maxResults: 10000, maxFileSizeKB: 2048, concurrency: 4 },
      { onFiles: () => { cancelledFlag = true; }, onProgress: () => undefined },
      { isCancelled: () => cancelledFlag }
    );
    check('取消后返回 cancelled', started.cancelled === true, started.cancelled);
    check('取消后 scanned < total', started.stats.scanned < started.stats.total, started.stats);
  }

  await fs.rm(root, { recursive: true, force: true });

  console.log(`\n${failures === 0 ? '全部通过 ✅' : `失败 ${failures} 项 ❌`}`);
  if (failures > 0) process.exitCode = 1;
}

void main();
