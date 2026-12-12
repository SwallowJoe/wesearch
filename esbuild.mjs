import { rmSync } from 'node:fs';
import * as esbuild from 'esbuild';

const OUT_DIR = 'outputs';
const watch = process.argv.includes('--watch');
const cleanOnly = process.argv.includes('--clean');

if (cleanOnly) {
  rmSync(OUT_DIR, { recursive: true, force: true });
  console.log('[clean] outputs/ removed');
  process.exit(0);
}

// 所有编译产物统一输出到 outputs/（已在 .gitignore / .vscodeignore 中约定）。
// 非 watch 构建先清空目录，避免旧产物（如已删除入口的文件）残留。
if (!watch) {
  rmSync(OUT_DIR, { recursive: true, force: true });
}

const common = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  external: ['vscode'],
};

const targets = [
  { ...common, entryPoints: ['src/extension.ts'], outfile: `${OUT_DIR}/extension.js` },
  { ...common, entryPoints: ['src/testHarness.ts'], outfile: `${OUT_DIR}/testHarness.js` },
  { ...common, entryPoints: ['src/integration/index.ts'], outfile: `${OUT_DIR}/integration/index.js` },
];

if (watch) {
  const ctxs = await Promise.all(targets.map((t) => esbuild.context(t)));
  await Promise.all(ctxs.map((c) => c.watch()));
  console.log('[watch] ready');
} else {
  await Promise.all(targets.map((t) => esbuild.build(t)));
  console.log('[build] done');
}
