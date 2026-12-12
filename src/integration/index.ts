/**
 * 集成测试：在真实 VS Code Extension Host 中运行。
 *
 * 覆盖：激活与 API、工作区/目录/单文件/多文件范围、忽略规则、正则、无效正则、
 *      点击跳转语义（openResult）、以及关键界面截图。
 */

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import type { SearchController } from '../controller';
import type { WeSearchApi } from '../extension';

const execFileAsync = promisify(execFile);
const SHOT_DIR = '/tmp/wesearch-e2e';
const LOG_FILE = `${SHOT_DIR}/test.log`;

let failures = 0;
let logChain: Promise<void> = Promise.resolve();

function log(line: string): void {
  console.log(line);
  logChain = logChain
    .then(() => fs.mkdir(SHOT_DIR, { recursive: true }))
    .then(() => fs.appendFile(LOG_FILE, `${line}\n`, 'utf8'))
    .catch(() => undefined);
}

function check(name: string, condition: boolean, extra?: unknown): void {
  if (condition) {
    log(`  ✓ ${name}`);
  } else {
    failures++;
    log(`  ✗ ${name}${extra === undefined ? '' : ` :: ${JSON.stringify(extra)}`}`);
  }
}

/** 优先截取 VS Code 窗口本身（即使被其它窗口遮挡），失败时退回 root */
async function findCodeWindowId(): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('xwininfo', ['-root', '-tree'], { timeout: 5000 });
    const line = stdout
      .split('\n')
      .find((item) => item.includes('Extension Development Host') && item.includes('Visual Studio Code'));
    if (!line) return undefined;
    const match = line.trim().match(/^(0x[0-9a-f]+)/i);
    return match ? match[1] : undefined;
  } catch {
    return undefined;
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function shot(name: string): Promise<void> {
  await fs.mkdir(SHOT_DIR, { recursive: true });
  const windowId = await findCodeWindowId();
  const target = windowId ?? 'root';
  try {
    await execFileAsync('import', ['-window', target, `${SHOT_DIR}/${name}.png`], {
      timeout: 15000,
      env: { ...process.env, DISPLAY: process.env.DISPLAY ?? ':1' },
    });
    log(`  · 截图 ${name}.png (window=${target})`);
  } catch (error) {
    log(`  · 截图失败 ${name}: ${String(error)}`);
  }
}

const FIXTURE: Record<string, string> = {
  '.gitignore': 'build/\n',
  'README.md': '# fixture\n',
  'orderRoot.ts': "export const rootOrder = 'order at workspace root';\n",
  'src/services/orderService.ts': [
    "import { Order } from '../types/order';",
    '',
    'export interface OrderSummary {',
    '  orderId: string;',
    '  total: number;',
    '}',
    '',
    'export function summarizeOrders(orders: Order[]): OrderSummary[] {',
    '  const total = orders.reduce((sum, o) => sum + o.amount, 0);',
    "  const label = '订单汇总 😀 order';",
    '  return orders.map((o) => ({ orderId: o.id, total, label }));',
    '}',
    '',
  ].join('\n'),
  'src/components/OrderList.tsx': [
    'export function OrderList({ orders }: Props) {',
    '  const rows = orders.map((o) => <OrderRow key={o.orderId} />);',
    '  return <div className="order-list">{rows}</div>;',
    '}',
    '',
  ].join('\n'),
  'src/store/orderStore.ts': [
    'export const orders = createStore<Order>({ pageSize: 20 });',
    'export const selectedOrderId = (state) => state.orderId;',
    '',
  ].join('\n'),
  'src/store/many.ts': Array.from({ length: 150 }, (_, i) => `export const order${i} = 'order ${i}';`).join('\n') + '\n',
  'node_modules/fake/index.js': "module.exports = 'order in node_modules should be ignored';\n",
  'build/ignored.ts': "export const ignored = 'order in build dir should be ignored by .gitignore';\n",
};

async function ensureFixture(rootUri: vscode.Uri): Promise<void> {
  for (const [relPath, content] of Object.entries(FIXTURE)) {
    const target = vscode.Uri.joinPath(rootUri, relPath);
    await fs.mkdir(vscode.Uri.joinPath(target, '..').fsPath, { recursive: true }).catch(() => undefined);
    await fs.writeFile(target.fsPath, content, 'utf8');
  }
}

export async function run(): Promise<void> {
  await fs.mkdir(SHOT_DIR, { recursive: true });
  await fs.writeFile(LOG_FILE, `WeSearch E2E ${new Date().toISOString()}\n`, 'utf8');
  const options = { caseSensitive: false, wholeWord: false, regex: false };
  const regexOptions = { caseSensitive: false, wholeWord: false, regex: true };

  log('\n[E2E] 准备工作区');
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  check('工作区已打开', Boolean(workspaceFolder));
  if (!workspaceFolder) throw new Error('需要打开一个测试工作区');
  const rootUri = workspaceFolder.uri;
  await ensureFixture(rootUri);
  await vscode.window.showTextDocument(vscode.Uri.joinPath(rootUri, 'src/components/OrderList.tsx'), { preview: false });
  await delay(300);

  const extension = vscode.extensions.getExtension<WeSearchApi>('wesearch.wesearch');
  check('扩展已注册（wesearch.wesearch）', Boolean(extension));
  if (!extension) throw new Error('扩展未注册');
  const api = await extension.activate();
  check('activate 返回 controller/provider', Boolean(api?.controller && api?.provider));
  const controller: SearchController = api.controller;

  const defaultScope = controller.getScope();
  check('默认范围为当前文件（当前页面）', defaultScope.kind === 'file', defaultScope);
  check('默认开启正则表达式', controller.getOptions().regex === true, controller.getOptions());

  // 面板可见（resolve webview），否则控制器只能在后台搜
  await vscode.commands.executeCommand('wesearch.results.focus');
  await delay(1500);

  log('\n[E2E][0] 空态布局（最大化面板）');
  await vscode.commands.executeCommand('workbench.action.toggleMaximizedPanel');
  await delay(700);
  await shot('00-idle-full');
  await vscode.commands.executeCommand('workbench.action.toggleMaximizedPanel');
  await delay(300);

  log('\n[E2E][1] 工作区范围搜索 + 忽略规则');
  await controller.setScope({ kind: 'workspace' });
  const r1 = await controller.search('order', options);
  check('工作区搜索有结果', Boolean(r1 && r1.stats.occ > 0), r1?.stats);
  check('扫描数等于总文件数', Boolean(r1 && r1.stats.scanned === r1.stats.total), r1?.stats);
  const relPaths = r1 ? r1.files.map((file) => file.relPath) : [];
  check('命中 orderService.ts', relPaths.some((p) => p.endsWith('src/services/orderService.ts')), relPaths);
  check('命中 OrderList.tsx', relPaths.some((p) => p.endsWith('src/components/OrderList.tsx')), relPaths);
  check('排除 node_modules', !relPaths.some((p) => p.includes('node_modules')), relPaths);
  check('排除 .gitignore 中的 build/', !relPaths.some((p) => p.includes('build/')), relPaths);
  check('中文 / emoji 行仍能定位到 order', Boolean(r1 && r1.files.some((file) => file.matches.some((m) => {
    const first = m.ranges[0];
    return first !== undefined && m.text.slice(first[0], first[1]) === 'order';
  }))));
  await delay(400);
  await shot('01-workspace-results');

  log('\n[E2E][2] 目录范围（含/不含子目录）');
  await vscode.commands.executeCommand('wesearch.searchInFolder', vscode.Uri.joinPath(rootUri, 'src'));
  await delay(600);
  check('范围切换为目录', controller.getScope().kind === 'directory', controller.getScope());
  const r2 = await controller.search('order', options);
  check('目录（含子目录）命中 4 个 src 文件', Boolean(r2 && r2.files.length === 4), r2?.files.map((f) => f.relPath));

  // 用工作区根验证“不含子目录”的语义：根目录只有 orderRoot.ts 直接命中
  await controller.setScope({ kind: 'directory', uri: rootUri.toString(), includeSubdirectories: false }, { persist: false });
  const r3 = await controller.search('order', options);
  check(
    '不含子目录时只命中根目录直接文件',
    Boolean(r3 && r3.files.length === 1 && r3.files[0].relPath === 'orderRoot.ts'),
    r3?.files.map((f) => f.relPath)
  );

  await controller.setScope({ kind: 'directory', uri: rootUri.toString(), includeSubdirectories: true }, { persist: false });
  const r3b = await controller.search('order', options);
  check('含子目录时命中 5 个文件', Boolean(r3b && r3b.files.length === 5), r3b?.files.map((f) => f.relPath));
  await shot('02-directory-scope');

  log('\n[E2E][3] 单文件范围');
  await controller.setScope({
    kind: 'file',
    uri: vscode.Uri.joinPath(rootUri, 'src/services/orderService.ts').toString(),
    follow: false,
  });
  const r4 = await controller.search('order', options);
  check('单文件范围只扫描 1 个文件', Boolean(r4 && r4.stats.total === 1), r4?.stats);
  check('单文件范围有命中', Boolean(r4 && r4.stats.occ > 0), r4?.stats);

  log('\n[E2E][4] 多文件范围');
  const fileA = vscode.Uri.joinPath(rootUri, 'src/components/OrderList.tsx');
  const fileB = vscode.Uri.joinPath(rootUri, 'src/store/orderStore.ts');
  await controller.setScope({ kind: 'files', uris: [fileA.toString(), fileB.toString()] });
  const r5 = await controller.search('order', options);
  check('多文件范围只扫描 2 个文件', Boolean(r5 && r5.stats.total === 2), r5?.stats);

  log('\n[E2E][5] 正则模式');
  await controller.setScope({ kind: 'workspace' });
  const r6 = await controller.search('order(Id|Status)', regexOptions);
  check('正则命中 orderId/OrderStatus', Boolean(r6 && r6.stats.occ > 0), r6?.stats);
  check('正则只展示命中行', Boolean(r6 && r6.files.every((file) => file.matches.length > 0)));

  log('\n[E2E][6] 点击跳转语义（openResult）');
  const target = r6?.files[0];
  const match = target?.matches[0];
  check('存在可跳转的命中', Boolean(target && match));
  if (target && match) {
    const first = match.ranges[0];
    await controller.openResult(target.uri, match.line, first[0] + 1, first[1] + 1);
    await delay(500);
    const editor = vscode.window.activeTextEditor;
    check('主编辑器已打开目标文件', Boolean(editor && editor.document.uri.toString() === target.uri), editor?.document.uri.toString());
    check('光标定位到命中行', Boolean(editor && editor.selection.start.line === match.line - 1), editor?.selection.start.line);
    check(
      '命中文本被选中',
      Boolean(editor && editor.document.getText(editor.selection) === match.text.slice(first[0], first[1])),
      editor?.document.getText(editor.selection)
    );
    check('编辑器获得焦点', vscode.window.activeTextEditor !== undefined);
  }
  await delay(400);
  await shot('03-jump-to-editor');

  log('\n[E2E][7] 正则错误态');
  const invalid = await controller.search('(order', regexOptions);
  check('无效正则不产生结果', invalid === undefined);
  await delay(400);
  await shot('06-regex-error');

  log('\n[E2E][8] 过期态与无结果态');
  await controller.search('order', options);
  await delay(400);
  api.provider.post({ type: 'query', query: 'orderId' });
  await delay(400);
  await shot('04-stale');
  const r7 = await controller.search('zzz_not_exist_token', options);
  check('无结果时返回 0 命中', Boolean(r7 && r7.stats.occ === 0), r7?.stats);
  await delay(400);
  await shot('05-empty-state');

  log('\n[E2E][9] 当前文件跟随主编辑器');
  await controller.setQuery('order');
  // 先切到第三个文件，确保后面的 showTextDocument 会产生 activeEditor 变化事件
  await vscode.window.showTextDocument(vscode.Uri.joinPath(rootUri, 'orderRoot.ts'), { preview: false });
  await delay(250);
  await controller.setScope({ kind: 'file', uri: fileA.toString(), follow: true });
  await controller.search('order', options);
  const searchesBeforeFollow = controller.getSearchCount();
  await delay(300);
  await vscode.window.showTextDocument(fileB, { preview: false });
  await delay(1000);
  const followed = controller.getScope();
  check(
    '切换编辑器后范围跟随到新文件',
    followed.kind === 'file' && followed.uri === fileB.toString(),
    followed
  );
  check(
    '跟随切换不会自动发起搜索（只有 Enter 才搜索）',
    controller.getSearchCount() === searchesBeforeFollow,
    { before: searchesBeforeFollow, after: controller.getSearchCount() }
  );
  check('跟随切换后未处于搜索中', controller.isSearching() === false);
  await shot('07-follow-file');

  log('\n[E2E][10] 跟随模式下点击结果不打断范围');
  const fileC = vscode.Uri.joinPath(rootUri, 'orderRoot.ts');
  await vscode.window.showTextDocument(fileC, { preview: false });
  await delay(300);
  await controller.setScope({ kind: 'file', uri: fileA.toString(), follow: true });
  await delay(150);
  await controller.openResult(fileB.toString(), 1, 1, 2);
  await delay(600);
  const afterJump = controller.getScope();
  check(
    '点击结果跳转不会改变跟随范围',
    afterJump.kind === 'file' && afterJump.uri === fileA.toString(),
    afterJump
  );

  log('\n[E2E][11] 搜索历史');
  const history = controller.getHistory();
  check('历史记录非空', history.length > 0, history.length);
  check('最近一次搜索在最前', history[0]?.query === 'order', history[0]);
  check(
    '历史包含此前的正则搜索',
    history.some((item) => item.query === 'order(Id|Status)'),
    history.map((item) => item.query)
  );
  check('历史最多 20 条', history.length <= 20, history.length);

  log('\n[E2E][12] 全部结果（单文件 150 行命中不截断）');
  const manyUri = vscode.Uri.joinPath(rootUri, 'src/store/many.ts');
  await controller.setScope({ kind: 'file', uri: manyUri.toString(), follow: false });
  const rMany = await controller.search('order', options);
  check('150 行命中全部返回', Boolean(rMany && rMany.files[0]?.matches.length === 150), rMany?.files[0]?.matches.length);
  check('文件未被标记截断', rMany?.files[0]?.truncated === false);
  // 每行有 orderN 与 'order N' 两处命中 => 150 行 × 2
  check('出现次数为 300', rMany?.stats.occ === 300, rMany?.stats.occ);
  await delay(300);
  await shot('08-all-results');

  log('\n[E2E][13] 多组结果折叠/展开');
  api.provider.post({ type: 'toggleCollapseAll' });
  await delay(400);
  await shot('09-result-groups');
  api.provider.post({ type: 'toggleCollapseAll' });
  await delay(300);

  log('\n[E2E][14] 清空结果后的空态');
  await controller.clearResults();
  await delay(500);
  await shot('10-cleared-idle');

  log(`\n[E2E] RESULT: ${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
  await logChain;
  if (failures > 0) throw new Error(`E2E 失败 ${failures} 项`);
}
