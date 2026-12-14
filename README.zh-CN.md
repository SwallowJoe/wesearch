# WeSearch

[English](https://github.com/SwallowJoe/wesearch/blob/main/README.md) | **简体中文**

**先定范围，再搜内容。** WeSearch 是一个 VS Code 搜索扩展：把「范围受限的精确搜索」固定在底部面板里，检索**工作区、指定目录（子目录可选）、当前文件或选中的多个文件**，结果按文件分组保留，点击直接跳到命中行。

与 VS Code 内置搜索互补：内置搜索面向整个工作区、偏「广撒网」；WeSearch 先明确搜索范围，再输入关键词，适合在某个模块、某个目录或某几个文件里反复查找。

> 当前版本 **0.0.3** · 要求 VS Code **≥ 1.85** · 许可证 **MIT**
>
> 面板与提示默认英文；将 `wesearch.language` 设为 `zh-cn` 可切换为中文。

## 界面预览

<p align="center">
  <img src="docs/assets/wesearch-demo.gif" alt="WeSearch 演示：在 code/github/wesearch 中搜索" width="860">
  <br>
  <sub>在仓库中检索：输入关键词、按 Enter、点击结果跳转到命中行</sub>
</p>

## 特性

- **范围优先**：工作区 / 目录（含子目录可一键切换）/ 当前文件（跟随编辑器）/ 已选文件（快照）四种范围；默认搜索当前文件，没有可搜索文件时回退工作区。
- **多种入口**：快捷键、命令面板、资源管理器右键（目录、单文件、多选）、编辑器右键 **Search Selection**（搜索所选内容）。
- **查询能力**：区分大小写、全词匹配、多词 AND、正则表达式（Rust regex 子集，拦截 lookbehind 与反向引用）；正则默认开启，语法错误就地提示且不发请求。
- **自定义排除**：在范围菜单里直接管理排除文件夹和额外后缀，也可用高级正则整目录剪枝；修改后当前搜索会自动重跑。
- **可折叠的多组结果**：每次搜索形成一组，最新在上；旧组自动折叠、可展开回看，最多保留 8 组。结果按文件分组、命中高亮、虚拟滚动，单文件默认不限行数。
- **点击直达**：打开或激活目标文件 → 定位行 → 选中命中区间 → 焦点进入编辑器；文件已被删除时给出错误提示。
- **可控的搜索**：Enter 触发；修改关键词、选项或范围只标记「已过期」，需再次确认；实时进度（已扫描 / 总数）、随时取消、跳过文件明细可查。
- **搜索历史**：最近 20 条（含选项），输入框为空时聚焦或按 ↓ 打开，跨工作区持久化。
- **空态引导**：无结果时根据当前范围与选项给出可执行建议（加子目录、关大小写、纳入被排除文件、扩大范围等）。
- **纯本地运行**：不访问网络、不上报遥测，只读取用户指定范围内的文件。

## 安装

从 VS Code Marketplace 安装：

```bash
code --install-extension wesearch.wesearch
```

也可以从源码构建并安装 VSIX：

```bash
npm install
npm run build        # 编译到 outputs/
npm run package      # 生成 outputs/wesearch-<version>.vsix
code --install-extension outputs/wesearch-0.0.3.vsix   # 按实际版本号调整
```

安装后按 `Cmd+Alt+F`（macOS）或 `Ctrl+Alt+F`（Windows / Linux）打开面板；也可以执行命令 **WeSearch: Open Search Panel**（打开搜索面板）。

### 从源码调试

```bash
npm install
npm run build
```

在 VS Code 中打开本仓库，按 `F5`（配置「Run WeSearch」，preLaunchTask 会自动构建），或在命令行执行：

```bash
code --extensionDevelopmentPath="$PWD" <一个测试工作区>
```

## 使用

### 搜索范围

| 范围 | 说明 |
| --- | --- |
| 工作区 | 当前窗口的所有工作区文件夹（多根工作区会逐个遍历） |
| 目录 | 通过范围菜单选择目录，按钮旁可勾选/取消「含子目录」；目录范围会被记住 |
| 当前文件 | 跟随主编辑器切换；只更新范围并标记过期，**不会自动开搜** |
| 已选文件 | 对资源管理器中多选的条目做快照；混选文件夹时会展开为其中的文件 |

> 单文件、目录、多文件的入口都在右键菜单里：资源管理器右键目录 → **Search in This Folder…**（在此目录中搜索…）；右键单个/多个文件 → **Search in Selected Files…**（在选中的文件中搜索…）；编辑器标签页右键 → **Search in This File…**（在此文件中搜索…）。

### 查询语法与选项

- **普通模式**：按空白拆词，同一行必须包含全部词（AND），每个词的所有出现位置都会高亮。
- **`.*` 正则模式**：整串作为一个正则；只允许 Rust regex 子集，不支持后行断言 `(?<=` / `(?<!`、反向引用 `\1` 和 `\k<name>`。
- **`Aa` 区分大小写**、**`ab` 全词匹配**：与正则模式互斥；正则开启时点击 `ab` 会自动关闭正则并启用全词匹配。
- 输入或选项变化后结果会淡化并提示「按 Enter 重新搜索」，避免误触发大范围检索。

### 结果面板

- 结果按文件分组，文件行显示路径与命中次数；命中行带行号与高亮。
- 每组组头包含关键词、选项徽标、范围、命中数/文件数与耗时；点击组头折叠或展开。
- 右键菜单支持：打开、复制路径、复制匹配内容、在资源管理器中显示、重新搜索该组、复制结果、删除该组、折叠/展开全部、清空结果。
- 结果总量默认上限 100,000；触顶后可在摘要行「提高上限（本次）」把上限放大 2 倍，最多 4 倍。
- 单文件最多展示行数默认不限制（`wesearch.maxMatchesPerFile = 0`）；长行只保留命中附近的窗口文本，避免占用过多内存。
- 搜索过程中可随时取消；被跳过的文件（二进制、超大、无权限、非 UTF-8）可在摘要行点击「N 个文件已跳过」查看明细。

### 常用键盘操作

| 操作 | 快捷键 / 按键 |
| --- | --- |
| 打开搜索面板 | `Cmd+Alt+F` / `Ctrl+Alt+F` |
| 重新搜索 | `Cmd+Alt+Shift+F` / `Ctrl+Alt+Shift+F` |
| 开始搜索 | `Enter` |
| 切换大小写 / 全词 / 正则 | `Alt+C` / `Alt+W` / `Alt+R` |
| 历史记录 | 输入框为空时 `↑` / `↓`，`Enter` 选择，`Esc` 关闭 |
| 结果树导航 | `↑` `↓` `Home` `End` `PageUp` `PageDown`；`←` `→` 折叠/展开；`Enter` 打开 |
| 复制命中内容 / 复制文件路径 | `Ctrl/Cmd+C` / `Ctrl/Cmd+Shift+C`（组头为整组结果） |
| 关闭菜单 / 历史 | `Esc` |

## 设置

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `wesearch.includeSubdirectories` | `true` | 目录范围默认是否包含子目录 |
| `wesearch.respectExcludeRules` | `true` | 是否遵循 `.gitignore`、`search.exclude`、`files.exclude` 与自定义排除设置 |
| `wesearch.maxResults` | `100000` | 结果总数上限（最小 100） |
| `wesearch.maxMatchesPerFile` | `0` | 单文件最多展示的命中行数，0 表示不限制 |
| `wesearch.maxFileSizeKB` | `2048` | 超过该大小的文件跳过（KB） |
| `wesearch.excludeGlobs` | `[]` | 额外排除的 glob（相对工作区根） |
| `wesearch.excludeFolders` | `[]` | 排除的文件夹（相对工作区根）；可在范围菜单直接管理 |
| `wesearch.excludeExtensions` | `[]` | 额外排除的文件后缀（如 `.map`、`.min.js`、`map`） |
| `wesearch.excludeFolderRegex` | `[]` | 匹配文件夹路径的正则（例如 `(^|/)dist($|/)`）；命中的文件夹及其内容整体排除（非法正则会被忽略） |
| `wesearch.fileExtensions` | `[]` | 只纳入这些扩展名；留空表示全部文本文件 |
| `wesearch.language` | `en` | 面板与提示语言：`en`（英文）/ `zh-cn`（中文） |

## 命令

| 命令 | 标题（VS Code） | 说明 |
| --- | --- | --- |
| `wesearch.open` | `WeSearch: Open Search Panel` | 打开搜索面板 |
| `wesearch.searchInFolder` | `WeSearch: Search in This Folder…` | 在此目录中搜索 |
| `wesearch.searchInFile` | `WeSearch: Search in This File…` | 在此文件中搜索 |
| `wesearch.searchInFiles` | `WeSearch: Search in Selected Files…` | 在选中的文件中搜索 |
| `wesearch.searchSelection` | `WeSearch: Search Selection` | 搜索所选内容 |
| `wesearch.rerun` | `WeSearch: Rerun Search` | 重新搜索 |
| `wesearch.collapseAll` | `WeSearch: Collapse/Expand All` | 全部折叠/展开 |
| `wesearch.clearResults` | `WeSearch: Clear Results` | 清空结果 |
| `wesearch.cancel` | `WeSearch: Cancel Search` | 取消搜索 |

## 构建、测试与发布产物

**约定：所有编译与发布产物统一放在仓库根目录的 `outputs/` 下，不提交到版本库。** 源码目录保持干净，`outputs/` 已加入 `.gitignore`，打包时再由 `.vscodeignore` 只挑出运行所需文件。

```text
outputs/
├── extension.js              # 扩展入口（package.json 的 main）
├── extension.js.map
├── testHarness.js            # 引擎单元测试入口
├── testHarness.js.map
├── integration/
│   └── index.js              # VS Code Extension Host 集成测试入口
└── wesearch-<version>.vsix   # npm run package 的发布产物
```

常用命令：

```bash
npm install
npm run typecheck    # tsc --noEmit，不产生文件
npm run build        # 清空 outputs/ 后由 esbuild 生成入口与测试产物
npm run test:engine  # 引擎单测（42 项断言，不需要 VS Code）
npm run package      # 构建并打包为 outputs/wesearch-<version>.vsix
npm run clean        # 删除 outputs/
```

`npm run build` 会生成 `outputs/extension.js`、`outputs/testHarness.js`、`outputs/integration/index.js`（均为 CJS，target Node 18，sourcemap 开启）。开发时可用 `npm run watch` 持续构建。

### 集成测试（E2E）

在 Linux + X 显示环境、真实 VS Code Extension Host 中运行（39 项断言，并输出截图到 `/tmp/wesearch-e2e/`）：

```bash
npm run build
code --no-sandbox --disable-gpu --password-store=basic \
  --user-data-dir=/tmp/wesearch-ud --extensions-dir=/tmp/wesearch-ext \
  --extensionDevelopmentPath="$PWD" \
  --extensionTestsPath="$PWD/outputs/integration/index.js" \
  <测试工作区>
```

覆盖范围切换、忽略规则、正则与非法正则、中文/emoji 定位、结果跳转、过期态、空结果与多文件范围等主链路。

### 发布到 Marketplace

仓库通过 GitHub Actions + Marketplace Trusted Publishing（OIDC）发布，无需保存 PAT。

首次配置：

1. 在 [Marketplace 管理页](https://marketplace.visualstudio.com/manage) 创建 Publisher，ID 与 `package.json` 的 `publisher` 一致（当前为 `wesearch`）；
2. 在 Publisher → Trusted Publishing 创建策略：Repository owner `SwallowJoe`、Repository `wesearch`、Workflow `publish.yml`、Environment 留空。

发布新版本：

1. 修改 `package.json` 的 `version`（每次必须高于已发布版本）；
2. 提交并推送；
3. 在 GitHub Actions 手动运行 **Publish Extension**。

工作流文件为 [`.github/workflows/publish.yml`](.github/workflows/publish.yml)；首次发布也可以直接在 Marketplace 管理页上传 `outputs/wesearch-<version>.vsix`。

## 目录结构

```text
.
├── src/
│   ├── extension.ts             激活、命令注册、编辑器/配置事件
│   ├── controller.ts            搜索编排：范围状态、执行/取消、建议、跳转、历史
│   ├── scope.ts                 范围解析、描述、持久化与「跟随当前文件」
│   ├── types.ts                 公共类型与 Webview 消息协议
│   ├── i18n.ts                  中英文文案字典与语言切换
│   ├── search/
│   │   ├── enumerate.ts         文件枚举与剪枝（.gitignore / 排除规则）
│   │   ├── contentSearch.ts     并发读取、逐行匹配、保序流式输出
│   │   ├── excludeRules.ts      自定义排除后缀与文件夹正则
│   │   └── matcher.ts           普通/正则匹配器与正则子集校验
│   ├── view/
│   │   ├── provider.ts          WebviewViewProvider、消息队列与生命周期
│   │   └── html.ts              Webview HTML 与 CSP
│   ├── testHarness.ts           引擎单测
│   └── integration/index.ts     Extension Host 集成测试
├── media/
│   ├── main.js                  Webview 渲染与交互（虚拟滚动、折叠、菜单、键盘）
│   ├── main.css                 仅使用 --vscode-* 主题变量
│   ├── icon.png                 扩展图标（256×256）
│   └── search.svg               面板图标
├── docs/
│   ├── assets/wesearch-demo.gif  README 演示动图
│   ├── prd.md                   PRD v1.0：需求、验收用例、发布计划
│   └── ux-design.md             UX 设计稿 v0.2：布局、状态机、交互与视觉规格
├── outputs/                     编译/发布产物（生成目录，不提交）
├── .github/workflows/publish.yml  Marketplace 发布（OIDC）
├── .vscode/                     调试与任务配置
├── esbuild.mjs                  构建脚本（输出到 outputs/）
├── package.json                 扩展清单、命令、设置与脚本
├── tsconfig.json                TypeScript 配置（tsc --noEmit）
├── .gitignore                   忽略依赖与 outputs/ 等
├── .vscodeignore                控制 VSIX 打包内容
├── README.md                    英文说明（默认）
├── README.zh-CN.md              中文说明
├── CHANGELOG.md                 版本记录
└── LICENSE                      MIT
```

## 实现说明

PRD 曾计划内置 ripgrep（`rg --json`）作为检索内核，当前实现改为**纯 Node 扫描器**（`src/search/contentSearch.ts` + `src/search/enumerate.ts`），原因：

1. **确定性进度**：逐文件处理才能给出「已扫描 / 总数」，ripgrep 的流式输出无法提供该计数；
2. **可取消**：按文件、按行检查取消标记，取消后立即停止；
3. **UTF-16 列号**：Node 字符串天然是 UTF-16，中文/emoji 前缀不需要从字节偏移换算，跳转列号零风险；
4. **分发**：不打包平台相关二进制，VSIX 更小，三平台行为一致。

实现要点：

- 枚举时按目录剪枝：跳过 `.git/.hg/.svn/.bzr`、符号链接，逐级读取 `.gitignore`，合并 `files.exclude` / `search.exclude` / `wesearch.excludeGlobs`，并应用自定义排除后缀与文件夹正则；
- 内容扫描 12 路并发读取，结果按枚举顺序流式发出（批量 20 个文件或 80ms 刷一次），列表不跳动；
- 二进制嗅探前 8KB，非 UTF-8 文件计入「已跳过」，单文件异常不影响整体搜索；
- Webview 使用 nonce + CSP 限制脚本与资源，样式全部基于 VS Code 主题变量；
- 结果列表虚拟滚动（只渲染可视区），长行窗口化，并设有结果文本总量护栏。

## 已知限制

- 不支持 Web 版 VS Code 与虚拟工作区（仅处理 `file` scheme）；符号链接目录直接跳过。
- 无索引：首次搜索依赖磁盘读取，超大仓库请结合进度、取消与结果上限使用。
- 非 UTF-8 文件与二进制文件会被跳过，不会出现在结果中。
- 正则能力限定在 Rust regex 子集内，不支持 lookbehind、反向引用。
- 结果内二次筛选、排序、单文件折叠记忆、`Ctrl+Enter` 侧边打开、跳过明细导出等 P1 能力尚未实现。
- 面板关闭后当前结果不保留（再次打开为空态），历史关键词会保留。

## 文档

- [产品需求文档（PRD）](docs/prd.md)
- [交互与 UI 设计稿](docs/ux-design.md)
- [版本记录](CHANGELOG.md)

## 反馈

问题与建议请提交到 [GitHub Issues](https://github.com/SwallowJoe/wesearch/issues)。

## 许可证

[MIT](LICENSE)
