<div align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="LaTeX Studio Logo" />
  <h1>Antigravity LaTeX Studio</h1>
  <p><b>在 Google Antigravity 聊天侧边栏内嵌一套高度复刻 Overleaf 的本地 LaTeX 写作工作台</b></p>
  <p>
    零第三方 npm 依赖 · 完整项目文件树 · <code>PDF ⇄ TeX</code> 双向 SyncTeX 定位 · <code>.pdf/.eps</code> 矢量主图预览 · 与 AI Agent 实时双向同步
  </p>
  <p>
    <a href="#快速安装-quick-install">快速安装</a> ·
    <a href="#核心特性-features">核心特性</a> ·
    <a href="#快捷键速查-shortcuts">快捷键</a> ·
    <a href="#常见问题-faq">常见问题</a> ·
    <a href="LICENSE">Apache-2.0 License</a>
  </p>
</div>

---

## 界面总览 (Workspace Overview)

**LaTeX Studio** 以 Antigravity 原生 **Sidecar UI 插件** 的形态运行在当前对话窗口右侧辅助栏（Auxiliary Pane）中。无需切换到外部 IDE，即可一边与 Agent 讨论和润色论文，一边在同屏内完成源码编辑、插图管理与实时排版预览：

<p align="center">
  <img src="docs/images/workspace-overview.svg" width="100%" alt="LaTeX Studio 3-Pane Workspace Overview" />
</p>

---

## 核心特性 (Features)

### 1. `PDF ⇄ TeX` 双向精准定位 (Bidirectional SyncTeX)
- **反向跳转（PDF → 源码）**：在右侧 PDF 任意段落、公式或表格上 **双击**（或按住 `⌘ Cmd` / `Ctrl` 单击），自动换算 72-DPI PostScript 坐标并调用 `synctex edit`，**精准跳转到对应 `.tex` 文件（支持 `\input{}` 拆分的子章节文件）并高亮闪烁目标行**。
- **正向跳转（源码 → PDF）**：光标停在任意正文行，按 **`⌘ + J`**（或点击顶部 **`→ PDF ⌘J`**），右侧 PDF 平滑滚动到对应页并在目标段落上绘制高亮定位框。

<p align="center">
  <img src="docs/images/synctex-bidirectional.svg" width="96%" alt="Bidirectional SyncTeX" />
</p>

### 2. 完整项目文件树、文件夹管理与矢量配图预览
- **完整目录操作**：支持新建子文件夹（如 `figures/`、`sections/`、`tables/`）、新建文件、重命名/跨目录移动、删除，以及直接将电脑中的图片或代码文件**拖拽上传**到目标文件夹。
- **主文档锁定（`★ 主`）**：自动识别含 `\documentclass` 的主 `.tex` 文件，也可手动将任意 `.tex` 设为主文档——即使当前正在编辑 `sections/method.tex` 或 `references.bib`，按 `⌘ + S` 也会自动编译主文档。
- **全格式科研配图预览**：不仅支持 `.png / .jpg / .svg / .webp`，还支持直接点击预览会议论文常用的 **`.pdf` 与 `.eps` 矢量主图**，并支持一键复制 `\includegraphics` 或完整 `\begin{figure}` 代码模板。

<p align="center">
  <img src="docs/images/figure-management.svg" width="96%" alt="Figure Folder Management and Vector Preview" />
</p>

### 3. 为学术写作打磨的实用细节
- **无框高清渲染，编译不跳页**：后端采用 `pdftoppm` 160 DPI 按修改时间戳增量渲染页面卡片，彻底避开 Electron 嵌套 `<iframe>` 的 PDF 插件限制，每次重新编译后**严格保持当前阅读滚动位置**。
- **与 AI Agent 无缝协同**：内置 2.5 秒轻量级磁盘状态监听。当你在左侧聊天框让 Agent 修改某节 `.tex` 或重跑编译时，右侧面板自动无感同步最新代码与 PDF；若你手头有未保存修改，则弹出安全提示条防止误覆盖。
- **可视化本地目录选择器**：内置 **`📂 选择本地项目`** 文件夹浏览器（支持 macOS / Linux 常用目录与 Windows `C:\`、`D:\` 等多盘符跳转，并自动识别高亮 **`含 .tex`** 的项目文件夹，一键直接打开），同时保留跨会话持久化的**最近项目下拉历史**。
- **双模运行（Antigravity 内嵌 + 独立网页模式）**：在 Antigravity 内自动以原生右侧辅助栏运行；脱离 Antigravity 时可直接通过 `node` 启动独立本地网页服务，方便与 **Codex CLI / Claude Code** 等终端 Agent 分屏联动。
- **多引擎与问题直达**：支持切换 `pdfLaTeX` / `XeLaTeX` / `LuaLaTeX`，支持勾选 **自动编译**（停笔 1.8 秒自动触发）；编译报错不仅在行号栏标红，点击底部 **问题定位** 面板中的任意错误可直接跳到报错文件与行号。
- **超低资源占用**：零第三方 `node_modules`，空闲内存仅 ~45 MB，空闲 CPU 接近 0%。

---

## 环境依赖 (Prerequisites — macOS / Windows / Linux)

插件支持 **macOS、Windows 10/11 与 Linux**，通过调用本机原生 TeX 工具链完成编译与 SyncTeX 索引。启动时会自动执行 `/api/doctor` 环境自检，若缺少依赖会在面板顶部给出对应系统的安装命令：

| 依赖项 | 用途 | macOS (Homebrew) | Windows 10/11 (PowerShell `winget`) | Ubuntu / Debian |
| :--- | :--- | :--- | :--- | :--- |
| **Node.js** (≥ 18) | 运行后端服务 | `brew install node` | `winget install OpenJS.NodeJS.LTS` | `sudo apt install nodejs` |
| **TeX 发行版** (`latexmk`, `synctex`) | 编译 PDF 与双向定位 | `brew install --cask mactex-no-gui` | 安装 **TeX Live**（自带 Perl），或:<br>`winget install MiKTeX.MiKTeX StrawberryPerl.StrawberryPerl` | `sudo apt install texlive-full latexmk` |
| **Poppler** (`pdftoppm`) | 高清渲染 PDF 页面与 `.pdf` 配图 | `brew install poppler` | `winget install oschwartz10612.Poppler` | `sudo apt install poppler-utils` |
| **Ghostscript** (可选) | 在线预览 `.eps` 矢量插图 | `brew install ghostscript` | `winget install ArtifexSoftware.Ghostscript` | `sudo apt install ghostscript` |

> **Windows 提示**：安装完上述依赖后，请**重启一次终端 / Antigravity** 以使新的 `PATH` 环境变量生效（插件也会自动扫描 `C:\texlive\202x\bin\windows`、`MiKTeX`、`WinGet Links`、`Scoop`、`C:\Program Files\gs` 等常见默认安装目录）。

---

## 快速安装 (Quick Install — Antigravity 插件模式)

### 第一步：克隆到 Antigravity 全局插件目录

无需 `npm install`，无需重启客户端，直接克隆即可被自动识别：

- **macOS / Linux (Terminal)**：
  ```bash
  git clone https://github.com/Bingpospn/LaTeX-Studio.git ~/.gemini/config/plugins/latex-studio
  ```
- **Windows (PowerShell)**：
  ```powershell
  git clone https://github.com/Bingpospn/LaTeX-Studio.git "$HOME\.gemini\config\plugins\latex-studio"
  ```

### 第二步：启用并打开面板

1. 在 **Antigravity** 左侧边栏进入 **Customizations / Plugins**，确认 **LaTeX Studio** 处于开启状态。
2. 在任意对话窗口右侧辅助栏顶部点击 **`+`** 号，选择 **`LaTeX Studio`**（或直接在聊天框对 Agent 说：*“打开 LaTeX Studio”*）。
3. 点击面板左上角的 **`📂 选择本地项目`** 浏览并选择你电脑中已有的 LaTeX 文件夹（带 **`含 .tex`** 标记的文件夹可一键 **直接打开**）！

### 后续升级与卸载

- **升级到最新版**：
  - macOS / Linux：`git -C ~/.gemini/config/plugins/latex-studio pull`
  - Windows PowerShell：`git -C "$HOME\.gemini\config\plugins\latex-studio" pull`
  （若升级涉及后端 `main.mjs` 更新，在 Antigravity 插件页将 `LaTeX Studio` 关闭再重新开启一次即可生效。）
- **卸载**：直接在 Antigravity 插件页卸载，或删除上述 `latex-studio` 插件目录。

---

## 在 Codex / Claude Code / 独立浏览器中配合使用 (Standalone Mode)

由于 **OpenAI Codex CLI**、**Claude Code** 等终端型 Agent 本身没有 Antigravity 的内置右侧网页辅助栏（Sidecar Aux Pane），无法将 UI 直接嵌在终端内部；但 **LaTeX Studio** 后端内置了零依赖的 **Standalone 本地网页模式**，可以与任何终端 Agent 左右分屏完美配合：

1. **克隆仓库到任意位置**（若已安装到 `~/.gemini/config/plugins/latex-studio` 可直接复用）：
   ```bash
   git clone https://github.com/Bingpospn/LaTeX-Studio.git
   ```
2. **一行命令启动本地 Overleaf 工作台**（默认监听 `http://127.0.0.1:18765` 并自动在浏览器中打开）：
   - **macOS / Linux**：
     ```bash
     node ~/.gemini/config/plugins/latex-studio/sidecars/latex_studio/main.mjs --dir ~/path/to/your-paper
     ```
   - **Windows (PowerShell)**：
     ```powershell
     node "$HOME\.gemini\config\plugins\latex-studio\sidecars\latex_studio\main.mjs" --dir "D:\Papers\your-paper"
     ```
   *(可选参数：`--port 18765` 指定端口，`--no-open` 不自动弹出浏览器。)*
3. **分屏协同**：左侧终端运行 **Codex** 修改你的 `.tex` / `.bib` 代码，右侧浏览器中的 **LaTeX Studio** 会每 2.5 秒自动检测磁盘变更、同步最新源码与 PDF，并完整支持 `PDF ⇄ TeX` 双向点击跳转。

---

## 快捷键速查 (Shortcuts)

| 快捷键 / 操作 | 功能说明 |
| :--- | :--- |
| `⌘ + S` / `Ctrl + S` | 保存当前文件并自动编译锁定的主 `.tex` 文档 |
| `⌘ + J` / `Ctrl + J` | **正向 SyncTeX**：从当前代码光标行定位到右侧 PDF 对应段落并高亮 |
| **双击 PDF 页面**（或 `⌘ + 单击`） | **反向 SyncTeX**：从 PDF 点击位置反向跳转到对应 `.tex` 文件与精确行号 |
| `⌘ + /` / `Ctrl + /` | 批量注释 / 取消注释选中的 LaTeX 代码行（`%`） |
| `⌘ + F` / `Ctrl + F` | 打开编辑器内联查找与批量替换工具栏 |
| `Tab` | 插入 2 个空格缩进 |

---

## 目录结构 (Repository Layout)

```text
latex-studio/
├── plugin.json                        # Antigravity 插件清单
├── assets/
│   └── logo.svg                       # 插件图标
├── docs/
│   └── images/                        # README 功能演示矢量图
├── skills/
│   └── latex-studio/
│       └── SKILL.md                   # 内置对话唤醒技能（支持对话打开面板）
└── sidecars/
    └── latex_studio/
        ├── package.json
        ├── sidecar.json               # Sidecar Web UI 挂载配置
        ├── main.mjs                   # 本地 Node 后端（目录树 / 编译 / SyncTeX / 渲染）
        └── index.html                 # 三栏 Overleaf 风格前端界面
```

---

## 常见问题 (FAQ)

1. **双击 PDF 提示“SyncTeX 数据尚未生成”？**
   只需点击一次顶部的 **`⟳ 编译 ⌘S`**，插件会自动附加 `-synctex=1` 生成 `.synctex.gz` 索引，之后即可双向秒跳。
2. **编辑子文件（如 `sections/intro.tex`）时按 `⌘ + S` 会报错没有 `\documentclass` 吗？**
   不会。插件会自动识别项目中的主文档（带绿色 **`主`** 标签），也可以在左侧文件树悬停任意 `.tex` 点击 **`★`** 手动锁定主文档。
3. **侧边栏较窄时三栏显得拥挤怎么办？**
   点击左上角 **`☰ 文件`** 可一键收起文件树，或点击右上角切换 **`上下` / `源码` / `PDF`** 视图，也可以拖动文件树右侧分隔线自由调节宽度。

---

## License

Released under the [Apache-2.0 License](LICENSE).
