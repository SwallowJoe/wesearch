/**
 * 内容检索：并发读取文件 → 逐行匹配 → 按枚举顺序流式产出 FileResult。
 *
 * 设计要点（对应 PRD FR-4 / NFR-1）
 * - 精确进度：每处理完一个文件就推进 scanned/total。
 * - 可取消：每处理文件前、每扫描 N 行都检查取消标记。
 * - 有序输出：并发完成顺序不定，但按「枚举顺序」发射，列表不跳动。
 * - 单文件上限与总上限：命中行数 / 命中次数上限，超出标记 truncated。
 */

import { promises as fs } from 'node:fs';
import type { FileResult, MatchLine, SearchStats, SkipReason, SkippedFile } from '../types';
import type { LineMatcher } from './matcher';

export interface SourceFile {
  uri: string;
  fsPath: string;
  relPath: string;
  name: string;
  dir: string;
}

export interface CancelToken {
  isCancelled(): boolean;
}

export interface ContentSearchOptions {
  /** 0 = 不限 */
  maxMatchesPerFile: number;
  /** 全局命中次数上限（0 = 不限） */
  maxResults: number;
  maxFileSizeKB: number;
  concurrency: number;
}

export interface ContentSearchHandlers {
  /** 按枚举顺序批量产出命中的文件（可能为空批次） */
  onFiles(files: FileResult[]): void;
  onProgress(scanned: number, total: number, found: number): void;
}

export interface ContentSearchResult {
  stats: SearchStats;
  skipped: SkippedFile[];
  cancelled: boolean;
}

/** 扫描到一半被取消时抛出的内部控制流异常 */
class CancelledError extends Error {}

const BINARY_SNIFF_BYTES = 8192;
/** 行内容超过该长度时只保留命中附近窗口（降低长行/压缩文件的传输与内存） */
const FULL_LINE_LIMIT = 600;
const WINDOW_PADDING = 200;
const MAX_WINDOW_CHARS = 1200;
/** 单行最多保留的高亮区间（防止压缩文件里的病态行） */
const MAX_RANGES_PER_LINE = 500;
/** 结果文本总量护栏（UTF-16 字符数），防止极端结果把内存吃光 */
const MAX_RESULT_TEXT_CHARS = 30_000_000;
const CANCELLATION_CHECK_LINES = 500;
const BATCH_MAX_FILES = 20;
const BATCH_MAX_DELAY_MS = 80;

export async function searchContent(
  files: SourceFile[],
  matcher: LineMatcher,
  options: ContentSearchOptions,
  handlers: ContentSearchHandlers,
  token: CancelToken
): Promise<ContentSearchResult> {
  const startedAt = Date.now();
  const total = files.length;
  const maxBytes = Math.max(1, options.maxFileSizeKB) * 1024;

  const skipped: SkippedFile[] = [];
  const results: Array<FileResult | undefined> = new Array(total);
  const finished: boolean[] = new Array(total).fill(false);

  let nextIndex = 0; // 下一个要发射的文件下标（保序）
  let nextToScan = 0; // 下一个要调度的文件下标
  let scanned = 0;
  let found = 0;
  let occ = 0;
  let filesWithMatches = 0;
  let truncated = false;
  let cancelled = false;
  let textChars = 0;

  let pending: FileResult[] = [];
  let flushTimer: NodeJS.Timeout | undefined;

  const flush = (): void => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = undefined;
    }
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    handlers.onFiles(batch);
  };

  const scheduleFlush = (): void => {
    if (pending.length >= BATCH_MAX_FILES) {
      flush();
      return;
    }
    if (!flushTimer) {
      flushTimer = setTimeout(flush, BATCH_MAX_DELAY_MS);
    }
  };

  const emitReady = (): void => {
    while (nextIndex < total && finished[nextIndex]) {
      const result = results[nextIndex];
      if (result) {
        pending.push(result);
        scheduleFlush();
      }
      results[nextIndex] = undefined;
      nextIndex++;
    }
  };

  const processFile = async (index: number): Promise<void> => {
    const file = files[index];
    try {
      const stat = await fs.stat(file.fsPath);
      if (!stat.isFile()) {
        skipped.push({ uri: file.uri, relPath: file.relPath, reason: 'error', detail: '不是普通文件' });
      } else if (stat.size > maxBytes) {
        skipped.push({
          uri: file.uri,
          relPath: file.relPath,
          reason: 'large',
          detail: `${Math.round(stat.size / 1024)}KB`,
        });
      } else {
        const result = await scanFile(file);
        if (result) {
          results[index] = result;
          found += result.occurrences;
          occ += result.occurrences;
          filesWithMatches++;
          for (const match of result.matches) textChars += match.text.length;
          if (textChars >= MAX_RESULT_TEXT_CHARS) truncated = true;
        }
      }
    } catch (error) {
      skipped.push({ uri: file.uri, relPath: file.relPath, reason: skipReasonOf(error), detail: messageOf(error) });
    } finally {
      finished[index] = true;
      scanned++;
      emitReady();
      handlers.onProgress(scanned, total, found);
    }
  };

  const scanFile = async (file: SourceFile): Promise<FileResult | undefined> => {
    const buffer = await fs.readFile(file.fsPath);

    // 二进制嗅探
    const sniffLength = Math.min(buffer.length, BINARY_SNIFF_BYTES);
    for (let i = 0; i < sniffLength; i++) {
      if (buffer[i] === 0) {
        skipped.push({ uri: file.uri, relPath: file.relPath, reason: 'binary' });
        return undefined;
      }
    }

    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      skipped.push({ uri: file.uri, relPath: file.relPath, reason: 'encoding', detail: '不是有效的 UTF-8' });
      return undefined;
    }

    const matches: MatchLine[] = [];
    let occurrences = 0;
    let fileTruncated = false;
    let lineNo = 1;
    let lineStart = 0;

    while (lineStart <= text.length) {
      if (token.isCancelled()) {
        throw new CancelledError();
      }
      let lineEnd = text.indexOf('\n', lineStart);
      if (lineEnd === -1) lineEnd = text.length;
      let line = text.slice(lineStart, lineEnd);
      if (line.endsWith('\r')) line = line.slice(0, -1);

      if (line.length > 0) {
        const ranges = matcher.rangesFor(line);
        if (ranges.length > 0) {
          const windowed = windowLine(line, ranges);
          matches.push({ line: lineNo, text: windowed.text, ranges: windowed.ranges, trimmed: windowed.trimmed });
          occurrences += ranges.length;
          if (options.maxResults > 0 && occurrences >= options.maxResults) {
            truncated = true;
            break;
          }
          if (options.maxMatchesPerFile > 0 && matches.length >= options.maxMatchesPerFile) {
            fileTruncated = true;
            break;
          }
        }
      }

      lineStart = lineEnd + 1;
      lineNo++;
      if (lineNo % CANCELLATION_CHECK_LINES === 0 && token.isCancelled()) {
        throw new CancelledError();
      }
    }

    if (matches.length === 0) return undefined;

    return {
      uri: file.uri,
      relPath: file.relPath,
      name: file.name,
      dir: file.dir,
      matches,
      occurrences,
      truncated: fileTruncated,
    };
  };

  const stopRequested = (): boolean => cancelled || token.isCancelled() || truncated;

  const worker = async (): Promise<void> => {
    while (!stopRequested()) {
      const index = nextToScan++;
      if (index >= total) return;
      try {
        await processFile(index);
      } catch (error) {
        if (error instanceof CancelledError) {
          cancelled = true;
          return;
        }
        // 单个文件失败不中断整体搜索
        skipped.push({ uri: files[index].uri, relPath: files[index].relPath, reason: 'error', detail: messageOf(error) });
        finished[index] = true;
        scanned++;
        emitReady();
        handlers.onProgress(scanned, total, found);
      }
    }
  };

  const concurrency = Math.max(1, Math.min(32, options.concurrency));
  const workers = Array.from({ length: Math.min(concurrency, Math.max(total, 1)) }, () => worker());
  await Promise.all(workers);
  flush();

  if (token.isCancelled()) cancelled = true;

  const stats: SearchStats = {
    occ,
    files: filesWithMatches,
    scanned,
    total,
    skipped: skipped.length,
    elapsedMs: Date.now() - startedAt,
    truncated,
  };

  return { stats, skipped, cancelled };
}

/**
 * 行内容窗口化：
 * - 短行整行返回；
 * - 长行只保留「首个命中前 200 字符 ~ 最后一个命中后 200 字符」，上限 1200 字符；
 * - 单行区间数超过上限时只保留前 N 个（trimmed=true）。
 */
function windowLine(
  line: string,
  ranges: Array<[number, number]>
): { text: string; ranges: Array<[number, number]>; trimmed: boolean } {
  const totalRanges = ranges.length;
  const capped = totalRanges > MAX_RANGES_PER_LINE ? ranges.slice(0, MAX_RANGES_PER_LINE) : ranges;

  if (line.length <= FULL_LINE_LIMIT) {
    return { text: line, ranges: capped, trimmed: totalRanges > MAX_RANGES_PER_LINE };
  }

  const firstStart = capped[0]?.[0] ?? 0;
  const lastEnd = capped[capped.length - 1]?.[1] ?? firstStart;
  let start = Math.max(0, firstStart - WINDOW_PADDING);
  let end = Math.min(line.length, lastEnd + WINDOW_PADDING);
  if (end - start > MAX_WINDOW_CHARS) {
    end = Math.min(line.length, start + MAX_WINDOW_CHARS);
  }
  if (start > 0 && end - start < MAX_WINDOW_CHARS) {
    start = Math.max(0, Math.min(start, end - MAX_WINDOW_CHARS));
  }

  const text = line.slice(start, end);
  const shifted = capped
    .filter(([rangeStart, rangeEnd]) => rangeEnd > start && rangeStart < end)
    .map(([rangeStart, rangeEnd]) => [
      Math.max(0, rangeStart - start),
      Math.min(text.length, rangeEnd - start),
    ] as [number, number]);

  return { text, ranges: shifted, trimmed: true };
}

function skipReasonOf(error: unknown): SkipReason {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'EACCES' || code === 'EPERM') return 'permission';
  return 'error';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
