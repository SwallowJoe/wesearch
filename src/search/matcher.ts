/**
 * 关键词匹配器。
 *
 * 普通模式：按空白切词，要求同一行同时包含全部词（AND），高亮各词所有出现位置。
 * 正则模式：整串作为一个正则；为与后端语义保持一致，只允许 Rust regex 子集
 *          （不支持 lookbehind / backreference）。
 */

import type { SearchOptions } from '../types';

const WORD_CHAR = /[A-Za-z0-9_]/;

export interface LineMatcher {
  /** 返回该行的命中区间（UTF-16 偏移，已排序合并）；无命中返回空数组 */
  rangesFor(line: string): Array<[number, number]>;
}

export interface RegexValidationError {
  key: 'regex.lookbehind' | 'regex.backreference' | 'regex.namedBackreference' | 'regex.syntax';
  message?: string;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 校验正则是否落在 Rust regex 子集内；返回错误标识，合法返回 null */
export function validateRegex(source: string): RegexValidationError | null {
  if (/\(\?<[=!]/.test(source)) {
    return { key: 'regex.lookbehind' };
  }
  if (/\\[1-9]/.test(source)) {
    return { key: 'regex.backreference' };
  }
  if (/\\k</.test(source)) {
    return { key: 'regex.namedBackreference' };
  }
  try {
    // 与 JS 引擎做一次语法校验；语义限制已在上方拦截
    new RegExp(source, 'u');
    return null;
  } catch (error) {
    return { key: 'regex.syntax', message: messageOf(error) };
  }
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .replace(/^Invalid regular expression:\s*/i, '')
    .replace(/^\/.*\/[a-z]*:\s*/, '')
    .replace(/^\/.*\/[a-z]*\s*/, '');
}

function collect(re: RegExp, line: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  re.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    if (match[0].length === 0) {
      // 零宽匹配：跳过，避免死循环
      re.lastIndex += 1;
      if (re.lastIndex > line.length) break;
      continue;
    }
    ranges.push([match.index, match.index + match[0].length]);
    if (ranges.length > 5000) break;
  }
  return ranges;
}

function hasMatch(re: RegExp, line: string): boolean {
  re.lastIndex = 0;
  const found = re.test(line);
  re.lastIndex = 0;
  return found;
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] <= last[1]) {
      last[1] = Math.max(last[1], next[1]);
    } else {
      merged.push(next);
    }
  }
  return merged;
}

/** 全词边界：优先用 \b；对中文等非 \w 字符退化为前后字符判断 */
function wordBoundaryRegex(term: string, flags: string): RegExp {
  const escaped = escapeRegExp(term);
  const needsUnicodeBoundary = /[^\x00-\x7F]/.test(term);
  if (!needsUnicodeBoundary) {
    return new RegExp(`\\b${escaped}\\b`, flags);
  }
  return new RegExp(`(?<![${WORD_CHAR.source}])${escaped}(?![${WORD_CHAR.source}])`, flags);
}

export function buildMatcher(query: string, options: SearchOptions): LineMatcher {
  const flags = options.caseSensitive ? 'g' : 'gi';

  if (options.regex) {
    const re = new RegExp(query, flags);
    return { rangesFor: (line) => mergeRanges(collect(re, line)) };
  }

  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return { rangesFor: () => [] };

  const expressions = terms.map((term) =>
    options.wholeWord ? wordBoundaryRegex(term, flags) : new RegExp(escapeRegExp(term), flags)
  );

  return {
    rangesFor(line) {
      // AND 语义：每个词都必须出现
      for (const re of expressions) {
        if (!hasMatch(re, line)) return [];
      }
      const all: Array<[number, number]> = [];
      for (const re of expressions) all.push(...collect(re, line));
      return mergeRanges(all);
    },
  };
}
