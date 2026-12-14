import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import {
  accessSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { basename, delimiter, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOME = homedir();
const PLAT = platform();
const IS_MAC = PLAT === 'darwin';
const IS_WIN = PLAT === 'win32';

// Dual-mode runtime: native Antigravity `sidecar_sdk` when hosted in Antigravity,
// or zero-dependency `node:http` standalone server when run alongside Codex CLI / terminal.
let SidecarApp;
let Response;
if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
  try {
    const sdk = await import('sidecar_sdk');
    SidecarApp = sdk.SidecarApp;
    Response = sdk.Response;
  } catch {}
}
if (!SidecarApp) {
  class StandaloneResponse {
    constructor(body, opts = {}) {
      this.body = body;
      this.status = opts.status || 200;
      this.contentType = opts.contentType || 'text/plain; charset=utf-8';
      this.headers = opts.headers || {};
    }
  }
  class StandaloneApp {
    constructor() {
      this.pages = new Map();
      this.apis = new Map();
      this.config = {};
    }
    page(route, handler) { this.pages.set(route, handler); }
    api(route, handler, method = 'GET') { this.apis.set(`${method.toUpperCase()} ${route}`, handler); }
    run() {
      const argv = process.argv.slice(2);
      const portIdx = argv.indexOf('--port');
      const dirIdx = argv.indexOf('--dir');
      if (dirIdx !== -1 && argv[dirIdx + 1]) process.env.LATEX_DEFAULT_DIR = resolve(argv[dirIdx + 1]);
      const port = Number((portIdx !== -1 && argv[portIdx + 1]) || process.env.PORT || 18765);
      const noOpen = argv.includes('--no-open');

      const srv = createServer(async (req, res) => {
        try {
          const u = new URL(req.url || '/', `http://127.0.0.1:${port}`);
          if (req.method === 'GET' && u.pathname === '/preload.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end('/* standalone mode */');
            return;
          }
          if (req.method === 'GET' && this.pages.has(u.pathname)) {
            const html = await this.pages.get(u.pathname)();
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(html);
            return;
          }
          const key = `${(req.method || 'GET').toUpperCase()} ${u.pathname}`;
          const handler = this.apis.get(key);
          if (!handler) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Not found' }));
            return;
          }
          let data = Object.fromEntries(u.searchParams.entries());
          if (req.method === 'POST') {
            const chunks = [];
            for await (const c of req) chunks.push(c);
            const raw = Buffer.concat(chunks).toString('utf-8');
            if (raw) data = { ...data, ...JSON.parse(raw) };
          }
          const out = await handler(data);
          if (out instanceof StandaloneResponse) {
            res.writeHead(out.status, { 'Content-Type': out.contentType, ...out.headers });
            res.end(out.body);
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(out ?? {}));
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: String(err) }));
        }
      });

      srv.listen(port, '127.0.0.1', () => {
        const url = `http://127.0.0.1:${port}`;
        console.log(`LaTeX Studio (Standalone Web Mode) running at ${url}`);
        if (!noOpen) {
          const opener = IS_WIN ? 'explorer.exe' : IS_MAC ? '/usr/bin/open' : 'xdg-open';
          execFile(opener, [url], () => {});
        }
      });
    }
  }
  SidecarApp = StandaloneApp;
  Response = StandaloneResponse;
}

function discoverWindowsBinDirs() {
  if (!IS_WIN) return [];
  const dirs = [];
  const localApp = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  for (const yr of ['2027', '2026', '2025', '2024', '2023']) {
    dirs.push(`C:\\texlive\\${yr}\\bin\\windows`);
  }
  if (localApp) {
    dirs.push(join(localApp, 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'));
    dirs.push(join(localApp, 'Microsoft', 'WinGet', 'Links'));
  }
  if (appData) {
    dirs.push(join(appData, 'TinyTeX', 'bin', 'windows'));
  }
  dirs.push(
    join(HOME, 'scoop', 'shims'),
    'C:\\ProgramData\\chocolatey\\bin',
    'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
    'C:\\Program Files\\poppler\\Library\\bin',
    'C:\\Program Files\\poppler\\bin',
  );
  try {
    const gsRoot = 'C:\\Program Files\\gs';
    if (existsSync(gsRoot)) {
      for (const d of readdirSync(gsRoot)) {
        dirs.push(join(gsRoot, d, 'bin'));
      }
    }
  } catch {}
  return dirs.filter((d) => { try { return existsSync(d); } catch { return false; } });
}

const EXTRA_BIN_DIRS = IS_WIN
  ? discoverWindowsBinDirs()
  : [
      '/Library/TeX/texbin',
      join(HOME, 'Library/TinyTeX/bin/universal-darwin'),
      join(HOME, '.TinyTeX/bin/x86_64-linux'),
      join(HOME, '.TinyTeX/bin/aarch64-linux'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/texbin',
      '/usr/bin',
      '/bin',
    ];

function buildAugmentedPath() {
  const existing = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const merged = [...EXTRA_BIN_DIRS, ...existing];
  return [...new Set(merged)].join(delimiter);
}

const TEX_PATH = buildAugmentedPath();
const DATA_DIR = existsSync(join(HOME, '.gemini/config'))
  ? join(HOME, '.gemini/config')
  : (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || join(tmpdir(), 'latex_studio_data'));
const CACHE_ROOT = join(tmpdir(), 'latex_studio_pdf_cache');
const PREFS_FILE = join(DATA_DIR, 'latex-studio-prefs.json');
const RENDER_DPI = 160;

function resolveBin(name) {
  const exts = IS_WIN ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of TEX_PATH.split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, name + ext);
      try {
        accessSync(candidate, IS_WIN ? fsConstants.F_OK : fsConstants.X_OK);
        if (statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return '';
}

function resolveGsBin() {
  if (IS_WIN) {
    return resolveBin('gswin64c') || resolveBin('gswin32c') || resolveBin('gs');
  }
  return resolveBin('gs');
}

const TEXT_EXTS = new Set([
  '.tex', '.bib', '.cls', '.sty', '.bst', '.txt', '.md', '.json',
  '.csv', '.tsv', '.yaml', '.yml', '.py', '.sh', '.latexmkrc', '.gitignore',
]);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif']);
const VECTOR_EXTS = new Set(['.pdf', '.eps']);
const BUILD_EXTS = new Set([
  '.aux', '.log', '.out', '.toc', '.lof', '.lot', '.bbl', '.blg',
  '.fls', '.fdb_latexmk', '.nav', '.snm', '.vrb', '.bcf', '.run.xml',
]);
const IGNORED_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.ipynb_checkpoints']);

function isSafePath(target) {
  if (!target || typeof target !== 'string') return false;
  try {
    const abs = resolve(target);
    if (IS_WIN) {
      if (!/^[A-Za-z]:\\/.test(abs)) return false;
      const lower = abs.toLowerCase();
      const blocked = ['c:\\windows', 'c:\\program files', 'c:\\program files (x86)'];
      return !blocked.some((b) => lower === b || lower.startsWith(b + '\\'));
    }
    return abs.startsWith(HOME + sep) || abs === HOME;
  } catch {
    return false;
  }
}

function isInsideDir(child, parentDir) {
  if (!isSafePath(child) || !isSafePath(parentDir)) return false;
  const absChild = resolve(child);
  const absParent = resolve(parentDir);
  if (IS_WIN) {
    const cLow = absChild.toLowerCase();
    const pLow = absParent.toLowerCase().replace(/\\+$/, '');
    return cLow.startsWith(pLow + '\\');
  }
  return absChild.startsWith(absParent + sep);
}

function isBuildArtifact(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.synctex.gz') || lower.endsWith('.synctex') || lower.endsWith('-eps-converted-to.pdf')) {
    return true;
  }
  return BUILD_EXTS.has(extname(lower));
}

function classifyFile(name) {
  const lower = name.toLowerCase();
  if (isBuildArtifact(name)) return 'build';
  const ext = extname(lower);
  if (TEXT_EXTS.has(ext) || name === 'Makefile' || name === '.latexmkrc') return 'text';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VECTOR_EXTS.has(ext)) return 'vector';
  return 'binary';
}

function loadPrefs() {
  try {
    if (existsSync(PREFS_FILE)) {
      return JSON.parse(readFileSync(PREFS_FILE, 'utf-8')) || {};
    }
  } catch {}
  return {};
}

function savePrefs(prefs) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(PREFS_FILE, JSON.stringify(prefs, null, 2), 'utf-8');
  } catch {}
}

function getProjectPref(dir) {
  const prefs = loadPrefs();
  return (prefs.projects && prefs.projects[resolve(dir)]) || {};
}

function setProjectPref(dir, patch) {
  const prefs = loadPrefs();
  if (!prefs.projects) prefs.projects = {};
  const key = resolve(dir);
  prefs.projects[key] = { ...(prefs.projects[key] || {}), ...patch };
  prefs.lastDir = key;
  savePrefs(prefs);
  return prefs.projects[key];
}

function rememberLastDir(dir) {
  const prefs = loadPrefs();
  const abs = resolve(dir);
  prefs.lastDir = abs;
  const prev = Array.isArray(prefs.recentDirs) ? prefs.recentDirs : [];
  prefs.recentDirs = [abs, ...prev.filter((d) => d !== abs && typeof d === 'string')].slice(0, 10);
  savePrefs(prefs);
}

function getRecentDirsFromPrefs() {
  const prefs = loadPrefs();
  const arr = Array.isArray(prefs.recentDirs) ? prefs.recentDirs : [];
  return arr.filter((d) => typeof d === 'string' && isSafePath(d) && existsSync(d));
}

function getDefaultDir() {
  if (process.env.LATEX_DEFAULT_DIR && existsSync(process.env.LATEX_DEFAULT_DIR)) {
    return resolve(process.env.LATEX_DEFAULT_DIR);
  }
  const prefs = loadPrefs();
  if (prefs.lastDir && isSafePath(prefs.lastDir) && existsSync(prefs.lastDir)) {
    return resolve(prefs.lastDir);
  }
  return '';
}

function scanProjectTree(rootDir, showBuild = false) {
  const absRoot = resolve(rootDir);
  const flatFiles = [];
  let count = 0;

  function walk(currentDir, depth) {
    if (depth > 6 || count > 1200) return [];
    let entries = [];
    try {
      entries = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return [];
    }
    const nodes = [];
    for (const e of entries) {
      if (e.name === '.DS_Store') continue;
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name)) continue;
        const full = join(currentDir, e.name);
        const rel = relative(absRoot, full).split(sep).join('/');
        count++;
        const children = walk(full, depth + 1);
        nodes.push({
          type: 'dir',
          name: e.name,
          path: full,
          relPath: rel,
          children,
        });
      } else if (e.isFile()) {
        const kind = classifyFile(e.name);
        if (kind === 'build' && !showBuild) continue;
        const full = join(currentDir, e.name);
        const rel = relative(absRoot, full).split(sep).join('/');
        let st;
        try { st = statSync(full); } catch { continue; }
        count++;
        const item = {
          type: 'file',
          name: e.name,
          path: full,
          relPath: rel,
          ext: extname(e.name).toLowerCase(),
          kind,
          size: st.size,
          mtimeMs: st.mtimeMs,
        };
        nodes.push(item);
        flatFiles.push(item);
      }
    }
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    return nodes;
  }

  const tree = walk(absRoot, 0);
  return { tree, flatFiles };
}

function detectMainTex(rootDir, flatFiles) {
  const pref = getProjectPref(rootDir);
  if (pref.mainTex && existsSync(pref.mainTex) && isInsideDir(pref.mainTex, rootDir)) {
    return resolve(pref.mainTex);
  }
  const texFiles = flatFiles.filter((f) => f.ext === '.tex');
  if (!texFiles.length) return '';

  const withDocClass = [];
  for (const f of texFiles) {
    try {
      const head = readFileSync(f.path, 'utf-8').slice(0, 8192);
      if (/^[^%\n]*\\documentclass\b/m.test(head)) {
        withDocClass.push(f);
      }
    } catch {}
  }
  const pool = withDocClass.length ? withDocClass : texFiles;
  const exactMain = pool.find((f) => f.relPath === 'main.tex')
    || pool.find((f) => f.name.toLowerCase() === 'main.tex')
    || pool.find((f) => !f.relPath.includes('/'))
    || pool[0];
  return exactMain ? exactMain.path : '';
}

function pdfPathFor(texFile) {
  if (!texFile) return '';
  const dir = dirname(texFile);
  const base = basename(texFile, extname(texFile));
  return join(dir, `${base}.pdf`);
}

function synctexPathFor(texFile) {
  if (!texFile) return '';
  const dir = dirname(texFile);
  const base = basename(texFile, extname(texFile));
  const gz = join(dir, `${base}.synctex.gz`);
  const plain = join(dir, `${base}.synctex`);
  if (existsSync(gz)) return gz;
  if (existsSync(plain)) return plain;
  return gz;
}

function cacheDirFor(pdfFile, mtimeMs) {
  const key = createHash('sha256').update(`${RENDER_DPI}:${resolve(pdfFile)}`).digest('hex').slice(0, 16);
  const pdfRoot = join(CACHE_ROOT, 'pages', key);
  const verDir = join(pdfRoot, String(Math.floor(mtimeMs)));
  return { pdfRoot, verDir };
}

function sortedPageFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^page-\d+\.png$/i.test(f))
    .sort((a, b) => Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]));
}

function renderPdfPages(pdfFile) {
  return new Promise((resolvePromise) => {
    if (!isSafePath(pdfFile) || !existsSync(pdfFile)) {
      resolvePromise({ ok: false, error: 'PDF not found', pageCount: 0, pages: [], dpi: RENDER_DPI });
      return;
    }
    const pdftoppmBin = resolveBin('pdftoppm');
    if (!pdftoppmBin) {
      resolvePromise({
        ok: false,
        error: IS_MAC
          ? '未检测到 pdftoppm，请在终端运行: brew install poppler'
          : IS_WIN
            ? '未检测到 pdftoppm，请在 PowerShell 运行: winget install oschwartz10612.Poppler'
            : '未检测到 pdftoppm，请运行: sudo apt install poppler-utils',
        pageCount: 0,
        pages: [],
        dpi: RENDER_DPI,
      });
      return;
    }

    const st = statSync(pdfFile);
    const { pdfRoot, verDir } = cacheDirFor(pdfFile, st.mtimeMs);
    const existing = sortedPageFiles(verDir);
    if (existing.length > 0) {
      resolvePromise({
        ok: true,
        mtimeMs: st.mtimeMs,
        dpi: RENDER_DPI,
        pageCount: existing.length,
        pages: existing.map((_, idx) => idx + 1),
      });
      return;
    }

    try {
      if (existsSync(pdfRoot)) {
        for (const old of readdirSync(pdfRoot)) {
          rmSync(join(pdfRoot, old), { recursive: true, force: true });
        }
      }
      mkdirSync(verDir, { recursive: true });
    } catch (e) {
      resolvePromise({ ok: false, error: String(e), pageCount: 0, pages: [], dpi: RENDER_DPI });
      return;
    }

    const prefix = join(verDir, 'page');
    execFile(
      pdftoppmBin,
      ['-png', '-r', String(RENDER_DPI), pdfFile, prefix],
      { env: { ...process.env, PATH: TEX_PATH }, timeout: 30000 },
      (err) => {
        if (err) {
          resolvePromise({ ok: false, error: String(err), pageCount: 0, pages: [], dpi: RENDER_DPI });
          return;
        }
        const files = sortedPageFiles(verDir);
        resolvePromise({
          ok: files.length > 0,
          mtimeMs: st.mtimeMs,
          dpi: RENDER_DPI,
          pageCount: files.length,
          pages: files.map((_, idx) => idx + 1),
        });
      },
    );
  });
}

function renderVectorAssetPreview(filePath) {
  return new Promise((resolvePromise) => {
    if (!isSafePath(filePath) || !existsSync(filePath)) {
      resolvePromise(null);
      return;
    }
    const st = statSync(filePath);
    const ext = extname(filePath).toLowerCase();
    const key = createHash('sha256').update(`asset:${resolve(filePath)}:${Math.floor(st.mtimeMs)}`).digest('hex').slice(0, 20);
    const outDir = join(CACHE_ROOT, 'assets');
    mkdirSync(outDir, { recursive: true });
    const outPng = join(outDir, `${key}.png`);
    if (existsSync(outPng)) {
      resolvePromise(outPng);
      return;
    }

    const env = { ...process.env, PATH: TEX_PATH };
    if (ext === '.pdf') {
      const pdftoppmBin = resolveBin('pdftoppm');
      if (!pdftoppmBin) { resolvePromise(null); return; }
      const prefix = join(outDir, key);
      execFile(pdftoppmBin, ['-png', '-r', '150', '-singlefile', filePath, prefix], { env, timeout: 20000 }, (err) => {
        resolvePromise(!err && existsSync(outPng) ? outPng : null);
      });
    } else if (ext === '.eps') {
      const gsBin = resolveGsBin();
      if (!gsBin) { resolvePromise(null); return; }
      execFile(
        gsBin,
        ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dEPSCrop', '-sDEVICE=pngalpha', '-r150', `-sOutputFile=${outPng}`, filePath],
        { env, timeout: 20000 },
        (err) => {
          resolvePromise(!err && existsSync(outPng) ? outPng : null);
        },
      );
    } else {
      resolvePromise(null);
    }
  });
}

function parseCompileDiagnostics(combined, baseDir) {
  const lines = combined.split(/\r?\n/);
  const diagnostics = [];
  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const mErr = l.match(/^((?:[A-Za-z]:)?[^\s:]+\.(?:tex|bib|cls|sty)):(\d+):\s*(.+)$/i);
    if (mErr) {
      const absFile = resolve(baseDir, mErr[1]);
      const lineNum = Number(mErr[2]);
      const msg = mErr[3].trim();
      const sig = `E:${absFile}:${lineNum}:${msg}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        diagnostics.push({ level: 'error', file: absFile, relFile: mErr[1].replace(/^[.\\/]+/, ''), line: lineNum, message: msg });
      }
      continue;
    }
    const mWarn = l.match(/(?:LaTeX|Package\s+\S+|Class\s+\S+)\s+Warning:\s*(.+)/i);
    if (mWarn) {
      let msg = mWarn[1].trim();
      if (i + 1 < lines.length && /^\([A-Za-z0-9_-]+\)\s+/.test(lines[i + 1])) {
        msg += ' ' + lines[i + 1].replace(/^\([A-Za-z0-9_-]+\)\s+/, '').trim();
      }
      const lineMatch = msg.match(/on input line (\d+)/i);
      const lineNum = lineMatch ? Number(lineMatch[1]) : null;
      const sig = `W:${lineNum || 0}:${msg}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        diagnostics.push({ level: 'warning', file: '', relFile: '', line: lineNum, message: msg });
      }
    }
  }
  return diagnostics;
}

function runCompile(mainTexFile, compiler = 'pdflatex') {
  return new Promise((resolvePromise) => {
    const latexmkBin = resolveBin('latexmk');
    if (!latexmkBin) {
      const hint = IS_MAC
        ? '未检测到 latexmk (TeX Live)，请安装 MacTeX: brew install --cask mactex-no-gui'
        : IS_WIN
          ? '未检测到 latexmk，请安装 TeX Live，或运行: winget install MiKTeX.MiKTeX StrawberryPerl.StrawberryPerl'
          : '未检测到 latexmk，请运行: sudo apt install texlive-latex-extra latexmk';
      resolvePromise({
        ok: false,
        exitCode: 127,
        durationMs: 0,
        pageCount: null,
        mainTex: mainTexFile,
        pdfFile: pdfPathFor(mainTexFile),
        pdfExists: false,
        pdfMtimeMs: 0,
        hasSynctex: false,
        diagnostics: [{ level: 'error', file: mainTexFile, relFile: basename(mainTexFile), line: 1, message: hint }],
        errors: [{ message: hint }],
        warnings: [],
        logTail: hint,
      });
      return;
    }

    const dir = dirname(mainTexFile);
    const base = basename(mainTexFile);
    const start = Date.now();
    const env = { ...process.env, PATH: TEX_PATH };

    const engineFlag = compiler === 'xelatex' ? '-xelatex' : compiler === 'lualatex' ? '-lualatex' : '-pdf';
    const hasSync = existsSync(synctexPathFor(mainTexFile));
    const args = [engineFlag, '-synctex=1', '-interaction=nonstopmode', '-file-line-error'];
    if (!hasSync) args.push('-g');
    args.push(base);

    execFile(latexmkBin, args, { cwd: dir, env, timeout: 90000, maxBuffer: 12 * 1024 * 1024 }, async (err, stdout, stderr) => {
      const durationMs = Date.now() - start;
      const combined = `${stdout || ''}\n${stderr || ''}`;
      const lines = combined.split(/\r?\n/);
      const diagnostics = parseCompileDiagnostics(combined, dir);
      const errors = diagnostics.filter((d) => d.level === 'error');
      const warnings = diagnostics.filter((d) => d.level === 'warning');

      const pageMatch = combined.match(/Output written on .*?\((\d+)\s+pages?/i);
      let pageCount = pageMatch ? Number(pageMatch[1]) : null;
      const pdfFile = pdfPathFor(mainTexFile);
      const pdfExists = existsSync(pdfFile);
      const pdfMtimeMs = pdfExists ? statSync(pdfFile).mtimeMs : 0;

      if (pdfExists) {
        const rendered = await renderPdfPages(pdfFile);
        if (rendered.ok && rendered.pageCount) {
          pageCount = rendered.pageCount;
        }
      }

      resolvePromise({
        ok: !err && pdfExists,
        exitCode: err ? (err.code ?? 1) : 0,
        durationMs,
        pageCount,
        mainTex: mainTexFile,
        pdfFile,
        pdfExists,
        pdfMtimeMs,
        hasSynctex: existsSync(synctexPathFor(mainTexFile)),
        diagnostics,
        errors,
        warnings,
        logTail: lines.slice(-120).join('\n'),
      });
    });
  });
}

function runSynctexInverse(pdfFile, page, xPt, yPt) {
  return new Promise((resolvePromise) => {
    if (!isSafePath(pdfFile) || !existsSync(pdfFile)) {
      resolvePromise({ ok: false, error: 'PDF not found' });
      return;
    }
    const synctexBin = resolveBin('synctex');
    if (!synctexBin) {
      resolvePromise({ ok: false, error: '未检测到 synctex 命令行工具（随 TeX Live / MacTeX 安装）' });
      return;
    }
    const dir = dirname(pdfFile);
    const pdfBase = basename(pdfFile);
    const spec = `${Math.max(1, Math.round(page))}:${Number(xPt).toFixed(2)}:${Number(yPt).toFixed(2)}:${pdfBase}`;

    execFile(synctexBin, ['edit', '-o', spec], { cwd: dir, env: { ...process.env, PATH: TEX_PATH }, timeout: 8000 }, (err, stdout) => {
      if (err || !stdout) {
        resolvePromise({ ok: false, error: 'SyncTeX 数据尚未生成，请先点击一次「编译 ⌘S」' });
        return;
      }
      const inMatch = stdout.match(/^Input:(.+)$/m);
      const lineMatch = stdout.match(/^Line:(\d+)$/m);
      if (!inMatch || !lineMatch) {
        resolvePromise({ ok: false, error: '未找到对应的源码行（请先重新编译一次生成 SyncTeX）' });
        return;
      }
      const resolvedFile = resolve(dir, inMatch[1].trim());
      const line = Math.max(1, Number(lineMatch[1]));
      resolvePromise({ ok: true, file: resolvedFile, line });
    });
  });
}

function runSynctexForward(pdfFile, texFile, line, col = 1) {
  return new Promise((resolvePromise) => {
    if (!isSafePath(pdfFile) || !existsSync(pdfFile) || !isSafePath(texFile)) {
      resolvePromise({ ok: false, error: 'PDF 或源码不存在，请先编译' });
      return;
    }
    const synctexBin = resolveBin('synctex');
    if (!synctexBin) {
      resolvePromise({ ok: false, error: '未检测到 synctex 命令行工具' });
      return;
    }
    const dir = dirname(pdfFile);
    const pdfBase = basename(pdfFile);
    const relTex = './' + relative(dir, resolve(texFile)).split(sep).join('/');

    const tryQuery = (inputPath, cb) => {
      const spec = `${Math.max(1, Math.round(line))}:${Math.max(1, Math.round(col))}:${inputPath}`;
      execFile(synctexBin, ['view', '-i', spec, '-o', pdfBase], { cwd: dir, env: { ...process.env, PATH: TEX_PATH }, timeout: 8000 }, (err, stdout) => {
        if (err || !stdout || !/^Page:\d+/m.test(stdout)) {
          cb(null);
          return;
        }
        const pageM = stdout.match(/^Page:(\d+)/m);
        const hM = stdout.match(/^h:([-\d.]+)/m);
        const vM = stdout.match(/^v:([-\d.]+)/m);
        const WM = stdout.match(/^W:([-\d.]+)/m);
        const HM = stdout.match(/^H:([-\d.]+)/m);
        const xM = stdout.match(/^x:([-\d.]+)/m);
        const yM = stdout.match(/^y:([-\d.]+)/m);
        cb({
          ok: true,
          page: Number(pageM[1]),
          h: hM ? Number(hM[1]) : (xM ? Number(xM[1]) : 72),
          v: vM ? Number(vM[1]) : (yM ? Number(yM[1]) : 72),
          W: WM ? Math.max(12, Number(WM[1])) : 200,
          H: HM ? Math.max(8, Number(HM[1])) : 12,
        });
      });
    };

    tryQuery(resolve(texFile), (res1) => {
      if (res1) {
        resolvePromise(res1);
        return;
      }
      tryQuery(relTex, (res2) => {
        if (res2) resolvePromise(res2);
        else resolvePromise({ ok: false, error: '未在 PDF 中找到该行位置（若为注释/导言区，请定位正文行或重新编译）' });
      });
    });
  });
}

const app = new SidecarApp();

app.page('/', () => readFileSync(join(__dirname, 'index.html'), 'utf-8'));

app.api('/api/doctor', () => {
  const tools = {
    latexmk: Boolean(resolveBin('latexmk')),
    pdflatex: Boolean(resolveBin('pdflatex')),
    xelatex: Boolean(resolveBin('xelatex')),
    synctex: Boolean(resolveBin('synctex')),
    pdftoppm: Boolean(resolveBin('pdftoppm')),
    gs: Boolean(resolveGsBin()),
  };
  const missing = [];
  if (!tools.latexmk) {
    missing.push(IS_MAC
      ? '缺少 TeX Live / latexmk（安装: brew install --cask mactex-no-gui）'
      : IS_WIN
        ? '缺少 latexmk（安装 TeX Live，或: winget install MiKTeX.MiKTeX StrawberryPerl.StrawberryPerl）'
        : '缺少 latexmk（安装: sudo apt install texlive-latex-extra latexmk）');
  }
  if (!tools.pdftoppm) {
    missing.push(IS_MAC
      ? '缺少 Poppler / pdftoppm（安装: brew install poppler）'
      : IS_WIN
        ? '缺少 pdftoppm（安装: winget install oschwartz10612.Poppler）'
        : '缺少 pdftoppm（安装: sudo apt install poppler-utils）');
  }
  return {
    ok: missing.length === 0,
    platform: PLAT,
    homeDir: HOME,
    tools,
    missing,
  };
}, 'GET');

app.api('/api/tree', (data) => {
  let rawDir = (data && typeof data.dir === 'string' && data.dir.trim()) ? data.dir.trim() : getDefaultDir();
  if (rawDir.startsWith('~/')) rawDir = join(HOME, rawDir.slice(2));
  else if (rawDir === '~') rawDir = HOME;

  if (!rawDir) {
    return {
      ok: true,
      needsSetup: true,
      homeDir: HOME,
      recentDirs: getRecentDirsFromPrefs(),
      switchSeq: Number(loadPrefs().switchSeq || 0),
      dir: '',
      tree: [],
      flatFiles: [],
      mainTex: '',
      compiler: 'pdflatex',
      pdfFile: '',
      pdfExists: false,
      pdfMtimeMs: 0,
      hasSynctex: false,
    };
  }

  const dir = resolve(rawDir);
  if (!isSafePath(dir) || !existsSync(dir) || !statSync(dir).isDirectory()) {
    return { ok: false, error: '目录不存在或不可访问（仅支持当前用户主目录下的文件夹）', homeDir: HOME };
  }
  rememberLastDir(dir);

  const showBuild = data?.showBuild === '1' || data?.showBuild === 'true';
  const { tree, flatFiles } = scanProjectTree(dir, showBuild);
  const mainTex = detectMainTex(dir, flatFiles);
  const pref = getProjectPref(dir);
  const compiler = pref.compiler || 'pdflatex';
  const pdfFile = pdfPathFor(mainTex);
  const pdfExists = Boolean(pdfFile && existsSync(pdfFile));
  const pdfMtimeMs = pdfExists ? statSync(pdfFile).mtimeMs : 0;
  const hasSynctex = Boolean(mainTex && existsSync(synctexPathFor(mainTex)));

  return {
    ok: true,
    needsSetup: false,
    homeDir: HOME,
    recentDirs: getRecentDirsFromPrefs(),
    switchSeq: Number(loadPrefs().switchSeq || 0),
    dir,
    tree,
    flatFiles,
    mainTex,
    compiler,
    pdfFile,
    pdfExists,
    pdfMtimeMs,
    hasSynctex,
  };
}, 'GET');

app.api('/api/browse', (data) => {
  let raw = (data && typeof data.dir === 'string' && data.dir.trim()) ? data.dir.trim() : '';
  if (raw.startsWith('~/')) raw = join(HOME, raw.slice(2));
  else if (raw === '~') raw = HOME;

  const fallback = existsSync(join(HOME, 'Desktop')) ? join(HOME, 'Desktop') : HOME;
  let currentDir = raw ? resolve(raw) : (getDefaultDir() || fallback);
  if (!isSafePath(currentDir) || !existsSync(currentDir) || !statSync(currentDir).isDirectory()) {
    currentDir = fallback;
  }

  const parentCandidate = dirname(currentDir);
  const parentDir = (parentCandidate !== currentDir && isSafePath(parentCandidate)) ? parentCandidate : '';

  const shortcuts = [{ label: '主目录 (~)', path: HOME }];
  for (const [name, label] of [['Desktop', '桌面'], ['Documents', '文稿'], ['Downloads', '下载']]) {
    const p = join(HOME, name);
    if (existsSync(p)) shortcuts.push({ label, path: p });
  }
  if (IS_WIN) {
    for (const drv of ['C', 'D', 'E', 'F', 'G']) {
      const root = `${drv}:\\`;
      if (existsSync(root)) shortcuts.push({ label: `${drv}: 盘`, path: root });
    }
  }

  let currentHasTex = false;
  const folders = [];
  try {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isFile() && e.name.toLowerCase().endsWith('.tex')) {
        currentHasTex = true;
      } else if (e.isDirectory() && !IGNORED_DIRS.has(e.name)) {
        const full = join(currentDir, e.name);
        let hasTex = false;
        try {
          hasTex = readdirSync(full).some((fn) => fn.toLowerCase().endsWith('.tex'));
        } catch {}
        folders.push({ name: e.name, path: full, hasTex });
      }
    }
  } catch {}

  folders.sort((a, b) => (Number(b.hasTex) - Number(a.hasTex)) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  return {
    ok: true,
    currentDir,
    currentHasTex,
    parentDir,
    shortcuts,
    recentDirs: getRecentDirsFromPrefs(),
    folders,
  };
}, 'GET');

app.api('/api/project-config', (data) => {
  const dir = data?.dir;
  if (!isSafePath(dir) || !existsSync(dir)) return { ok: false, error: 'Invalid directory' };
  const patch = {};
  if (typeof data.mainTex === 'string' && isInsideDir(data.mainTex, dir)) {
    patch.mainTex = resolve(data.mainTex);
  }
  if (typeof data.compiler === 'string' && ['pdflatex', 'xelatex', 'lualatex'].includes(data.compiler)) {
    patch.compiler = data.compiler;
  }
  const saved = setProjectPref(dir, patch);
  return { ok: true, pref: saved };
}, 'POST');

app.api('/api/read', (data) => {
  const file = data?.file;
  if (!isSafePath(file) || !existsSync(file) || !statSync(file).isFile()) {
    return { ok: false, error: '文件不存在' };
  }
  const st = statSync(file);
  const kind = classifyFile(basename(file));
  const mainTex = (data?.mainTex && isSafePath(data.mainTex) && existsSync(data.mainTex))
    ? resolve(data.mainTex)
    : file;
  const pdfFile = pdfPathFor(mainTex);
  const pdfExists = Boolean(pdfFile && existsSync(pdfFile));
  const pdfMtimeMs = pdfExists ? statSync(pdfFile).mtimeMs : 0;

  if (kind === 'text' || kind === 'build') {
    const content = readFileSync(file, 'utf-8');
    return {
      ok: true,
      file: resolve(file),
      kind: 'text',
      size: st.size,
      mtimeMs: st.mtimeMs,
      content,
      pdfFile,
      pdfExists,
      pdfMtimeMs,
    };
  }
  return {
    ok: true,
    file: resolve(file),
    kind,
    ext: extname(file).toLowerCase(),
    size: st.size,
    mtimeMs: st.mtimeMs,
    pdfFile,
    pdfExists,
    pdfMtimeMs,
  };
}, 'GET');

app.api('/api/asset', async (data) => {
  const file = data?.file;
  if (!isSafePath(file) || !existsSync(file)) {
    return new Response('Not found', { status: 404 });
  }
  const ext = extname(file).toLowerCase();
  const mimeMap = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
  };
  if (mimeMap[ext]) {
    return new Response(readFileSync(file), {
      contentType: mimeMap[ext],
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  if (ext === '.pdf' || ext === '.eps') {
    const png = await renderVectorAssetPreview(file);
    if (png && existsSync(png)) {
      return new Response(readFileSync(png), {
        contentType: 'image/png',
        headers: { 'Cache-Control': 'no-store' },
      });
    }
  }
  return new Response('Unsupported preview', { status: 415 });
}, 'GET');

app.api('/api/stat', (data) => {
  const file = data?.file;
  const mainTex = data?.mainTex || file;
  const fileExists = Boolean(file && isSafePath(file) && existsSync(file));
  const mtimeMs = fileExists ? statSync(file).mtimeMs : 0;
  const pdfFile = mainTex && isSafePath(mainTex) ? pdfPathFor(mainTex) : '';
  const pdfExists = Boolean(pdfFile && existsSync(pdfFile));
  const pdfMtimeMs = pdfExists ? statSync(pdfFile).mtimeMs : 0;
  const prefs = loadPrefs();
  return {
    ok: true,
    fileExists,
    mtimeMs,
    pdfFile,
    pdfExists,
    pdfMtimeMs,
    serverLastDir: prefs.lastDir || '',
    switchSeq: Number(prefs.switchSeq || 0),
  };
}, 'GET');

app.api('/api/save', async (data) => {
  const file = data?.file;
  const content = data?.content;
  if (!isSafePath(file) || typeof content !== 'string') {
    return { ok: false, error: '保存参数无效' };
  }
  writeFileSync(file, content, 'utf-8');
  const st = statSync(file);
  if (data?.compile) {
    const targetMain = (data.mainTex && isSafePath(data.mainTex) && existsSync(data.mainTex))
      ? resolve(data.mainTex)
      : resolve(file);
    const compiler = data.compiler || 'pdflatex';
    const compileResult = await runCompile(targetMain, compiler);
    return { ok: true, mtimeMs: st.mtimeMs, compile: compileResult };
  }
  return { ok: true, mtimeMs: st.mtimeMs };
}, 'POST');

app.api('/api/compile', async (data) => {
  const mainTex = data?.mainTex || data?.file;
  if (!isSafePath(mainTex) || !existsSync(mainTex)) {
    return { ok: false, error: '未找到主 .tex 文件' };
  }
  const compiler = data?.compiler || 'pdflatex';
  const compileResult = await runCompile(resolve(mainTex), compiler);
  return { ...compileResult };
}, 'POST');

app.api('/api/clean', (data) => {
  const mainTex = data?.mainTex;
  if (!isSafePath(mainTex) || !existsSync(mainTex)) return { ok: false, error: '未找到主文档' };
  const dir = dirname(resolve(mainTex));
  let removed = 0;
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.synctex.gz') || name.endsWith('.synctex')) continue;
    if (isBuildArtifact(name)) {
      try {
        rmSync(join(dir, name), { force: true });
        removed++;
      } catch {}
    }
  }
  return { ok: true, removed };
}, 'POST');

app.api('/api/mkdir', (data) => {
  const dir = data?.dir;
  const relPath = (data?.relPath || '').trim().replace(/^\/+/, '');
  if (!isSafePath(dir) || !relPath) return { ok: false, error: '文件夹名不能为空' };
  const target = resolve(dir, relPath);
  if (!isInsideDir(target, dir)) return { ok: false, error: '路径越界' };
  if (existsSync(target)) return { ok: false, error: '该路径已存在' };
  mkdirSync(target, { recursive: true });
  return { ok: true, path: target };
}, 'POST');

app.api('/api/create-file', (data) => {
  const dir = data?.dir;
  const relPath = (data?.relPath || '').trim().replace(/^\/+/, '');
  if (!isSafePath(dir) || !relPath) return { ok: false, error: '文件名不能为空' };
  const target = resolve(dir, relPath);
  if (!isInsideDir(target, dir)) return { ok: false, error: '路径越界' };
  if (existsSync(target)) return { ok: false, error: '文件已存在' };
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, typeof data.content === 'string' ? data.content : '', 'utf-8');
  return { ok: true, path: target };
}, 'POST');

app.api('/api/rename', (data) => {
  const dir = data?.dir;
  const oldPath = data?.oldPath;
  const newRelPath = (data?.newRelPath || '').trim().replace(/^\/+/, '');
  if (!isSafePath(dir) || !isInsideDir(oldPath, dir) || !newRelPath) {
    return { ok: false, error: '重命名参数无效' };
  }
  const newPath = resolve(dir, newRelPath);
  if (!isInsideDir(newPath, dir)) return { ok: false, error: '目标路径越界' };
  if (!existsSync(oldPath)) return { ok: false, error: '原文件不存在' };
  if (existsSync(newPath)) return { ok: false, error: '目标名称已存在' };
  mkdirSync(dirname(newPath), { recursive: true });
  renameSync(oldPath, newPath);
  return { ok: true, oldPath: resolve(oldPath), newPath };
}, 'POST');

app.api('/api/delete', (data) => {
  const dir = data?.dir;
  const targetPath = data?.targetPath;
  if (!isSafePath(dir) || !isInsideDir(targetPath, dir)) {
    return { ok: false, error: '不允许删除项目根目录或外部路径' };
  }
  if (!existsSync(targetPath)) return { ok: false, error: '目标不存在' };
  rmSync(targetPath, { recursive: true, force: true });
  return { ok: true };
}, 'POST');

app.api('/api/upload', (data) => {
  const dir = data?.dir;
  const targetFolder = data?.targetFolder ? resolve(data.targetFolder) : resolve(dir || '');
  const fileName = basename((data?.fileName || '').trim());
  const b64 = data?.base64;
  if (!isSafePath(dir) || !fileName || typeof b64 !== 'string') {
    return { ok: false, error: '上传参数无效' };
  }
  if (targetFolder !== resolve(dir) && !isInsideDir(targetFolder, dir)) {
    return { ok: false, error: '上传目录越界' };
  }
  mkdirSync(targetFolder, { recursive: true });
  const dest = join(targetFolder, fileName);
  const raw = b64.includes(',') ? b64.split(',').pop() : b64;
  writeFileSync(dest, Buffer.from(raw, 'base64'));
  return { ok: true, path: dest };
}, 'POST');

app.api('/api/synctex-inverse', async (data) => {
  const pdf = data?.pdf;
  const page = Number(data?.page || 1);
  const x = Number(data?.x || 0);
  const y = Number(data?.y || 0);
  return await runSynctexInverse(pdf, page, x, y);
}, 'GET');

app.api('/api/synctex-forward', async (data) => {
  const pdf = data?.pdf;
  const tex = data?.tex;
  const line = Number(data?.line || 1);
  const col = Number(data?.col || 1);
  return await runSynctexForward(pdf, tex, line, col);
}, 'GET');

app.api('/api/pdf-pages', async (data) => {
  const file = data?.file;
  if (!isSafePath(file) || !existsSync(file)) {
    return { ok: false, error: 'PDF not found', pageCount: 0, pages: [], dpi: RENDER_DPI };
  }
  return await renderPdfPages(file);
}, 'GET');

app.api('/api/pdf-page', async (data) => {
  const file = data?.file;
  const pageNum = Number(data?.page || 1);
  if (!isSafePath(file) || !existsSync(file) || !Number.isInteger(pageNum) || pageNum < 1) {
    return new Response('Page not found', { status: 404 });
  }
  const rendered = await renderPdfPages(file);
  if (!rendered.ok || pageNum > rendered.pageCount) {
    return new Response('Page not found', { status: 404 });
  }
  const { verDir } = cacheDirFor(file, rendered.mtimeMs);
  const files = sortedPageFiles(verDir);
  const target = files[pageNum - 1];
  if (!target) return new Response('Page not found', { status: 404 });
  return new Response(readFileSync(join(verDir, target)), {
    contentType: 'image/png',
    headers: { 'Cache-Control': 'no-store' },
  });
}, 'GET');

app.api('/api/open-pdf', (data) => {
  const file = data?.file;
  if (!isSafePath(file) || !existsSync(file)) return { ok: false };
  const real = realpathSync(file);
  if (!real.toLowerCase().endsWith('.pdf')) return { ok: false };
  const opener = IS_WIN ? 'explorer.exe' : IS_MAC ? '/usr/bin/open' : (resolveBin('xdg-open') || 'xdg-open');
  execFile(opener, [real], () => {});
  return { ok: true };
}, 'POST');

app.run();
