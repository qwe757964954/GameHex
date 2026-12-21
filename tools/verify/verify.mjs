#!/usr/bin/env node
/**
 * verify.mjs —— Demo3.8 验收流水线
 *
 * 存在理由：
 *   本工程测试基线存在已知历史红灯，直接看「全绿」容易失真 —— 改完之后需要明确回答
 *   「这次改动是否引入了新增失败用例或新增 tsc 错误」。唯一有效判据是「相对基线零新增」，
 *   本脚本把这条口径固化成命令。
 *
 * 用法：
 *   node tools/verify/verify.mjs route [--staged]       打印改动文件命中的最小用例集（不执行）
 *   node tools/verify/verify.mjs check [--staged]       跑命中的最小用例集 + tsc，对比基线（推荐，快）
 *   node tools/verify/verify.mjs full                   全量用例 + tsc，对比基线
 *   node tools/verify/verify.mjs baseline               重算并落盘基线快照
 *   node tools/verify/verify.mjs defs [--staged]        改动集内互相引用的符号是否都有导出
 *   node tools/verify/verify.mjs gate [--staged]        提交前一键：route → defs → check，并归档原始输出
 *
 * VERIFY_CHANGED_FILES：换行分隔的改动文件列表，设置后优先于暂存单与 svn/git status。
 * --staged / VERIFY_STAGED=1：以 tmp/svn-staged.txt 作为改动白名单（共享工作副本防脏文件污染）；
 *   暂存单不存在或为空时退出码 2，禁止回落成空集假绿。
 *
 * 退出码：0 = 相对基线零新增；1 = 有新增；2 = 工具自身出错
 *
 * 约定：本文件保持纯 Node ESM（.mjs），不依赖 tsx 启动即可执行。
 */
import { spawnSync } from 'node:child_process';
import { compileTarget, STRICT_TARGETS } from './strict-check.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BASELINE = path.join(ROOT, 'tmp', 'verify', 'baseline.json');
const STAGED_FILE = path.join(ROOT, 'tmp', 'svn-staged.txt');

// 只读取主表，普通文档中的测试引用不参与选测。
const ROUTE_TABLE = 'docs/agent/规范路由与最小验证.md';

function routeSources() {
  return [ROUTE_TABLE];
}

const norm = (p) => p.replace(/\\/g, '/');
const run = (cmd, opts = {}) =>
  spawnSync(cmd, { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024, ...opts });

// ---------------------------------------------------------------- 改动文件

/** 读取 tmp/svn-staged.txt（兼容无 BOM / 带 BOM UTF-16LE 与 UTF-8），返回相对仓库根的去重路径列表。 */
function readStagedFiles(stageFile = STAGED_FILE) {
  if (!fs.existsSync(stageFile)) return [];
  const buffer = fs.readFileSync(stageFile);
  if (buffer.length === 0) return [];

  let content = '';
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    content = buffer.subarray(2).toString('utf16le');
  } else if (buffer.length >= 2 && buffer[1] === 0x00) {
    content = buffer.toString('utf16le');
  } else {
    content = buffer.toString('utf8');
  }

  const seen = new Set();
  const out = [];
  for (const raw of content.split(/\r?\n/)) {
    const cleaned = raw.replace(/[\0\r\n]/g, '').trim();
    if (!cleaned) continue;
    const abs = path.resolve(ROOT, cleaned);
    const rel = norm(path.relative(ROOT, abs));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
    if (!seen.has(rel)) {
      seen.add(rel);
      out.push(rel);
    }
  }
  return out;
}

function changedFiles(opts = {}) {
  // CI / 外部注入白名单优先级最高，避免共享工作区脏文件或干净工作树导致误判。
  const injected = process.env.VERIFY_CHANGED_FILES;
  if (injected && injected.trim()) {
    return injected.split(/\r?\n/).map((l) => norm(l.trim())).filter(Boolean);
  }
  if (opts.staged || process.env.VERIFY_STAGED === '1') {
    return readStagedFiles(opts.stageFile);
  }
  const svn = run('svn status');
  if (svn.status === 0 && svn.stdout.trim()) {
    return svn.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => norm(l.split(/\s+/).slice(1).join(' ')));
  }
  const git = run('git status --porcelain');
  if (git.status === 0 && git.stdout.trim()) {
    return git.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => norm(l.slice(3)));
  }
  return [];
}

/**
 * 供 verify / ast-guard / constant-guard / function-body-layout 共用的改动集解析入口。
 * 当 `--staged` 或 `VERIFY_STAGED=1` 启用且无外部注入、且暂存单为空时，`emptyStaged` 为 true，
 * 调用方必须返回退出码 2，避免空暂存单产出假绿。
 */
function resolveGuardChangedFiles(argv = [], opts = {}) {
  const useStaged = argv.includes('--staged') || process.env.VERIFY_STAGED === '1';
  const hasInjected = Boolean(process.env.VERIFY_CHANGED_FILES && process.env.VERIFY_CHANGED_FILES.trim());
  const files = changedFiles({ staged: useStaged, stageFile: opts.stageFile });
  const emptyStaged = Boolean(useStaged && !hasInjected && files.length === 0);
  return { files, useStaged, hasInjected, emptyStaged };
}

// ---------------------------------------------------------------- 路由表

// 只支持仓库相对路径、单段 * / ? 和跨目录 **，完整匹配，路径大小写与仓库一致。
function routePattern(key) {
  let source = '';
  for (let i = 0; i < key.length; i++) {
    const ch = key[i];
    if (ch === '*' && key[i + 1] === '*') {
      source += '.*';
      i++;
    } else if (ch === '*') source += '[^/]*';
    else if (ch === '?') source += '[^/]';
    else source += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + source + '$');
}

// 表头措辞不参与识别。测试路径只从末列提取，说明和规范引用不作为匹配条件。

function parseRows(lines) {
  const blocks = [];
  let cur = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('|')) { cur.push(line); continue; }
    if (cur.length) { blocks.push(cur); cur = []; }
  }
  if (cur.length) blocks.push(cur);

  let best = [];
  for (const block of blocks) {
    const rows = [];
    for (const line of block) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.length < 3) continue;
      // 分隔行：所有格子都是 --- / :--: 之类
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;

      const tests = [...cells.at(-1).matchAll(/(tests\/[\w\-./]+?\.test\.ts)/g)].map((m) => m[1]);
      if (!tests.length) continue;
      const keys = cells[0].split('、').map(key => norm(key.trim().replace(/^`|`$/g, '')));

      rows.push({
        title: cells[cells.length - 3]?.replace(/[`*]/g, '').slice(0, 40) ?? '',
        paths: cells[0],
        keys,
        patterns: keys.map(routePattern),
        tests: [...new Set(tests)],
      });
    }


    if (rows.length > best.length) best = rows;
  }
  return best;
}

function parseRoutes() {
  let lines;
  try {
    lines = fs.readFileSync(path.join(ROOT, ROUTE_TABLE), 'utf8').split(/\r?\n/);
  } catch (error) {
    console.error('无法读取路由主表', error.message);
    return { rows: [], ok: false, sources: [] };
  }
  const rows = parseRows(lines);
  const bindings = lines.filter(line => line.trimStart().startsWith('|') && /tests\/[\w./-]+\.test\.ts/.test(line));
  const ok = rows.length > 0 && rows.length === bindings.length;
  if (!ok) console.error('路由主表缺失或不连续，请核对 ' + ROUTE_TABLE + ' 的路径和测试列');
  return { rows, ok, sources: [ROUTE_TABLE + '(' + rows.length + ')'] };
}

function matchRoute(row, file) {
  const relative = norm(file);
  return row.patterns.some(pattern => pattern.test(relative));
}

// 只在固定路径前缀下查找一个实际文件，不遍历工作副本及构建缓存。
function hasRouteFile(key, pattern) {
  const wildcard = key.search(/[*?]/);
  if (wildcard < 0) {
    const stat = fs.statSync(path.join(ROOT, key), { throwIfNoEntry: false });
    return Boolean(stat && stat.isFile());
  }
  const maxDepth = key.includes('**') ? Infinity : key.split('/').length;
  const prefix = key.slice(0, key.lastIndexOf('/', wildcard) + 1);
  function visit(relative) {
    const dir = path.join(ROOT, relative);
    if (!fs.existsSync(dir)) return false;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = relative + entry.name;
      if (entry.isFile() && pattern.test(file)) return true;
      if (entry.isDirectory() && file.split('/').length < maxDepth && visit(file + '/')) return true;
    }
    return false;
  }
  return visit(prefix);
}

function findStaleRouteEntries(table = parseRoutes()) {
  const { rows, ok } = table;
  const list = [];
  if (!ok) return [{ source: ROUTE_TABLE, token: '(table)', reason: '主表缺失或绑定不完整' }];
  const checked = new Set();
  for (const row of rows) {
    for (const [i, token] of row.keys.entries()) {
      if (checked.has(token)) continue;
      checked.add(token);
      if (!token || token.includes('...') || /[\s…`]/.test(token) || token.split('/').includes('..')
          || path.isAbsolute(token) || !hasRouteFile(token, row.patterns[i])) {
        list.push({ source: ROUTE_TABLE, token, reason: '第一列须为可命中仓库文件的完整相对路径或 glob' });
      }
    }
    for (const token of row.tests) {
      if (!fs.existsSync(path.join(ROOT, token))) {
        list.push({ source: ROUTE_TABLE, token, reason: '路由表绑定的测试文件不存在' });
      }
    }
  }
  return list;
}

let _testFiles = null;
function listTestFiles() {
  if (!_testFiles) {
    _testFiles = fs
      .readdirSync(path.join(ROOT, 'tests'))
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => `tests/${f}`);
  }
  return _testFiles;
}

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// ------------------------------------------- import 可达图（比规范表更硬的判据）

const SPEC_RE = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;

function resolveSpec(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.js')]) {
    try { if (fs.statSync(cand).isFile()) return norm(path.relative(ROOT, cand)); } catch {}
  }
  return null;
}

// -------------------------------- 跨文件定义完整性（规则 402：中间态必须能跑）

const NAMED_IMPORT_RE = /import\s+(?:type\s+)?\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g;
const EXPORT_DECL_RE = /export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;

/** 源文件对外导出的具名符号；`export *` 不可判定，返回 null 让调用方跳过。 */
function exportedNamesOf(source) {
  if (/export\s+\*\s+from/.test(source)) return null;
  const names = new Set();
  for (const m of source.matchAll(EXPORT_DECL_RE)) names.add(m[1]);
  for (const m of source.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  }
  if (/export\s+default/.test(source)) names.add('default');
  return names;
}

/**
 * 跨文件改动「先写定义再写调用点」的静态护栏。
 *
 * 只看 changedFiles 内**互相引用**的相对 import —— 这类组合正是同事整包提交时最容易只带一半的。
 * opts.read 可注入，便于用例构造夹具；opts.headOf(target) 返回该文件在 HEAD 版本的内容（可选，
 * 为 null 表示「HEAD 里还没有这个文件」，此时不做入库判断）。
 */
function checkDefinitions(changedFiles, opts = {}) {
  const read = opts.read || ((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const headOf = opts.headOf;
  const scope = new Set(changedFiles.map(norm).filter((f) => f.endsWith('.ts') || f.endsWith('.mjs')));
  const issues = [];
  let checked = 0;
  let skipped = 0;
  for (const file of [...scope].sort()) {
    let source;
    try { source = read(file); } catch { continue; }
    for (const m of source.matchAll(NAMED_IMPORT_RE)) {
      const target = resolveSpec(path.join(ROOT, file), m[2]);
      if (!target || !scope.has(target)) continue;
      let targetSource;
      try { targetSource = read(target); } catch { continue; }
      const exported = exportedNamesOf(targetSource);
      if (!exported) { skipped++; continue; }
      for (const raw of m[1].split(',')) {
        const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
        if (!name || name === 'default' || name.startsWith('*')) { skipped++; continue; }
        checked++;
        if (!exported.has(name)) {
          issues.push({ file, target, name, reason: '目标文件没有导出该符号' });
          continue;
        }
        if (headOf) {
          const head = headOf(target);
          if (head != null) {
            const headExported = exportedNamesOf(head);
            if (headExported && !headExported.has(name)) {
              issues.push({ file, target, name, reason: '定义尚未入库（HEAD 里没有），调用点先提交会跑不起来' });
            }
          }
        }
      }
    }
  }
  return { checked, skipped, issues };
}

let _importsOf = null;
/** `file → 它直接 import 的仓库内文件集合`（按需建，跑一次就缓存）。 */
function importsOf(file) {
  if (!_importsOf) _importsOf = new Map();
  const cached = _importsOf.get(file);
  if (cached) return cached;
  const out = new Set();
  let text = '';
  try { text = fs.readFileSync(path.join(ROOT, file), 'utf8'); } catch {}
  for (const m of text.matchAll(SPEC_RE)) {
    const hit = resolveSpec(path.join(ROOT, file), m[1]);
    if (hit) out.add(hit);
  }
  _importsOf.set(file, out);
  return out;
}

let _reachable = null;
/** `sourceFile → 能到达它的 tests/*.test.ts 列表`（反向可达）。 */
function reverseTestIndex() {
  if (_reachable) return _reachable;
  _reachable = new Map();
  for (const test of listTestFiles()) {
    const seen = new Set([test]);
    const stack = [test];
    while (stack.length) {
      const cur = stack.pop();
      for (const next of importsOf(cur)) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    for (const file of seen) {
      const list = _reachable.get(file) ?? [];
      list.push(test);
      _reachable.set(file, list);
    }
  }
  return _reachable;
}

/**
 * 「源码文本 / 资源路径字面量」反向索引：`被引用的路径 → 引用它的 tests/*.test.ts`。
 *
 * 存在理由（2026-11-13 实测）：`reverseTestIndex` 只认 `import` 边，而工程里 113 个
 * **源码文本结构守卫**和 68 个**资源/配置完整性**用例根本不 import 目标，而是
 * `readFileSync('assets/script/app/bigmap/view/BigMapPage.ts', 'utf8')` 之后拿正则断言。
 * import 图看不见这类引用 ⇒ 改动这些源文件时**一个用例都不跑**，判据报「零新增」是假绿。
 *
 * 量化（2026-11-13 用 `selectTests` 本身跑全量 866 个源文件实测，非另行估算）：
 * import 传递可达 521 个（60.2%），并入字面量后 712 个（**82.2%**），
 * 其中 **191 个只被字面量引用**（并入前完全漏跑，如 `BattleStartService.ts`）。
 * 剩 154 个两者都不可达 —— 那是真的没有用例，不是索引问题。
 *
 * 只做单跳、不做传递闭包 —— 字面量本身就是直接引用，补闭包只会把选择集撑大。
 * 命中偏多（注释里提到某路径也算）是可接受方向：多跑用例是安全侧，漏跑才是判据失效。
 */
const ASSET_LITERAL_RE = /(?:assets|tools)\/[A-Za-z0-9_\-.\\/]+\.(?:ts|mjs|json|prefab|meta|png|jpg)/g;

let _pathRefs = null;
function pathRefIndex() {
  if (_pathRefs) return _pathRefs;
  _pathRefs = new Map();
  for (const test of listTestFiles()) {
    let text = '';
    try { text = fs.readFileSync(path.join(ROOT, test), 'utf8'); } catch { continue; }
    for (const m of text.matchAll(ASSET_LITERAL_RE)) {
      const key = norm(m[0]);
      const list = _pathRefs.get(key) ?? [];
      if (!list.includes(test)) list.push(test);
      _pathRefs.set(key, list);
    }
  }
  return _pathRefs;
}

/**
 * 兜底推导：规范表没命中时用来兜住，避免出现「改了文件但一个用例都不跑」。
 * 实测 23 个改动文件里只有 2 个能命中老路由表，没有兜底的话 diff 路由形同虚设。
 *   1) import 反向可达：谁（直接或间接）import 了它 ⇒ 跑那些用例（**主判据**）
 *   1b) 路径字面量引用：谁把它当字符串读（源码文本守卫 / 资源校验）⇒ 跑那些用例
 *   2) 改动 tests/x.test.ts        → 跑它自己
 *   3) 改动 tests/ 下夹具/helper   → 跑所有 import 了它的用例
 *   4) 同名 manifestation：ZCUnitSystem.ts → tests/zcds-unit-system.test.ts
 *   5) feature 前缀：app/bigmap/…  → tests/bigmap-*.test.ts（超过阈值只提示不展开）
 *
 * 🔴 顺序说明：老版本把「规范表文本匹配」当主判据，结果表一搬家就全掉到兜底。
 * 现在 **import 反向可达优先**（它是机械事实，不随文档措辞变化），规范表只作为
 * 「额外多跑」的补充（可能覆盖 import 图看不到的资源/配置改动）。
 * 1b 是 2026-11-13 补的：只靠 import 图会让 274 个只被字面量引用的源文件永久漏跑。
 */
const FEATURE_AUTORUN_LIMIT = 12;

function fallbackTests(file) {
  const f = norm(file);
  const out = new Set();
  const wide = [];

  if (f.startsWith('tests/') && f.endsWith('.test.ts')) {
    out.add(f);
  } else if (f.startsWith('tests/')) {
    const stem = path.basename(f).replace(/\.ts$/, '');
    for (const t of listTestFiles()) {
      try {
        if (fs.readFileSync(path.join(ROOT, t), 'utf8').includes(stem)) out.add(t);
      } catch {}
    }
    return [...out];
  }

  const baseRaw = path.basename(f).replace(/\.ts$/, '');
  for (const key of new Set([squash(baseRaw), squash(baseRaw.replace(/^ZC/, ''))])) {
    if (key.length < 8) continue;
    for (const t of listTestFiles()) {
      if (squash(path.basename(t, '.test.ts')).includes(key)) out.add(t);
    }
  }

  const m = /^assets\/script\/(?:app|core|platform|framework)\/([^/]+)\//.exec(f);
  if (m) {
    const prefixed = listTestFiles().filter((t) => squash(path.basename(t)).startsWith(squash(m[1])));
    if (prefixed.length && prefixed.length <= FEATURE_AUTORUN_LIMIT) prefixed.forEach((t) => out.add(t));
    else if (prefixed.length) wide.push(`${m[1]} 域共 ${prefixed.length} 个用例，超限请直接跑 full`);
  }
  return { tests: [...out], wide };
}

const QUICK_TEST_LIMIT = 12;

function selectTests(files, opts = {}) {
  const { rows: routes, ok: routeOk, sources } = opts.table ?? parseRoutes();
  const reverse = reverseTestIndex();
  const pathRefs = pathRefIndex();
  const picked = new Set();
  const wide = [];
  const hits = [];
  const quick = Boolean(opts.quick);

  for (const f of files) {
    // 快速模式下跳过深层多跳反向图，防基础类型改动引发级联扇出爆炸
    const importers = quick ? [] : (reverse.get(norm(f)) ?? []);
    // 1b) 路径字面量引用 —— 源码文本守卫 / 资源校验，import 图天生看不见
    const refs = pathRefs.get(norm(f)) ?? [];
    // 2) 规范表 / 同名 / feature 前缀 —— 补充（覆盖 import 图看不到的配置与资源）
    const matched = routes.filter((r) => matchRoute(r, f));
    const fb = fallbackTests(f);
    const derived = Array.isArray(fb) ? fb : fb.tests;
    if (!Array.isArray(fb) && fb.wide.length && !quick) wide.push(...fb.wide);

    hits.push({ file: f, importers, refs, routes: matched.map((r) => r.title), fallback: derived });
    for (const t of importers) picked.add(t);
    for (const t of refs) picked.add(t);
    for (const t of derived) picked.add(t);
    for (const r of matched) for (const t of r.tests) picked.add(t);
  }

  let finalTests = [...picked].filter((t) => fs.existsSync(path.join(ROOT, t))).sort();
  let quickTrimmed = false;
  if (quick && finalTests.length > QUICK_TEST_LIMIT) {
    const priority = (t) => {
      let score = 0;
      for (const h of hits) {
        if (h.fallback.includes(t)) score += 10;
        if (h.file.startsWith('tests/') && norm(h.file) === t) score += 20;
        if (h.routes.length && h.routes.some((title) => t.includes(title))) score += 5;
      }
      return score;
    };
    finalTests.sort((a, b) => priority(b) - priority(a));
    finalTests = finalTests.slice(0, QUICK_TEST_LIMIT).sort();
    quickTrimmed = true;
  }

  return {
    tests: finalTests,
    hits,
    wide: [...new Set(wide)],
    routeOk,
    routeSources: sources,
    quickTrimmed,
  };
}

// ------------------------------------------------------------------ 采集器

function parseTapFailed(stdout) {
  const names = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^not ok \d+ - (.*)$/.exec(line) || /^not ok \d+ (.*)$/.exec(line);
    if (m) names.push(m[1].trim());
  }
  const sum = { tests: -1, pass: -1, fail: -1 };
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^# (tests|pass|fail)\s+(\d+)/.exec(line);
    if (m) sum[m[1]] = Number(m[2]);
  }
  return { failures: names, summary: sum };
}

/**
 * 显式 TAP reporter，不依赖「非 TTY 时默认 tap」这一环境巧合。
 * 默认 spec reporter 不产出 `not ok N - 名称` 行，失败名单会被抓成空数组，
 * 于是「相对基线新增失败 0」恒真 —— 这类假绿比 -1/-1 更难发现。
 */
const LOCAL_TSX = norm(path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'));
const TEST_RUNNER = `node "${LOCAL_TSX}" --require ./tools/cocos-easing-loader.cjs --test --test-reporter=tap --test-reporter-destination=stdout --test-reporter=./tools/verify/failure-reporter.mjs --test-reporter-destination=stderr`;
function testCommand(spec) {
  return `${TEST_RUNNER} ${spec}`;
}

/** 三项汇总必须解析到且自洽；-1/-1/-1 表示根本没跑到用例，不是「没有失败」。 */
function tapSummaryOk(summary) {
  if (!summary) return false;
  const { tests, pass, fail } = summary;
  if (![tests, pass, fail].every((n) => Number.isInteger(n) && n >= 0)) return false;
  return pass + fail === tests;
}

/**
 * 把 spawnSync 结果归一成一次可判定的测试运行。
 * 退出码非 0 不等于采集失败：基线长期带红，有失败用例时 tsx --test 就返回 1，
 * 那是「正常的红」，仍要走基线差集；真异常是进程没起来（status null / spawn error）。
 */
function parseTestRun(r, cmd) {
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  const parsed = parseTapFailed(out);
  const caseIds = [];
  const prefix = '# verify-case ';
  let valid = true;
  for (const line of (r.stderr || '').split(/\r?\n/)) {
    if (!line.startsWith(prefix)) continue;
    try {
      const id = JSON.parse(line.slice(prefix.length));
      if (!Array.isArray(id) || id.length < 2 || id.some(part => typeof part !== 'string') || !id[0]) valid = false;
      else caseIds.push(JSON.stringify(id));
    } catch { valid = false; }
  }
  return {
    ...parsed,
    // 文件级异常可能只在并发跑批时出现，保留本轮 TAP 诊断，避免重跑覆盖现场。
    failureDetails: parsed.summary.fail > 0
      ? out.split(/^not ok \d+ /m).slice(1).map((part) => part.split(/\r?\n  \.\.\./, 1)[0].slice(0, 1600))
      : [],
    caseIds,
    cmd,
    exitCode: r.status,
    spawnFailed: r.status == null || Boolean(r.error),
    summaryOk: tapSummaryOk(parsed.summary) && valid && caseIds.length === parsed.summary.fail
      && (r.status === 0 ? parsed.summary.fail === 0 : r.status === 1 && parsed.summary.fail > 0),
  };
}

function runTests(files) {
  if (!files.length) {
    return { failures: [], summary: { tests: 0, pass: 0, fail: 0 }, cmd: '', exitCode: 0, spawnFailed: false, summaryOk: true };
  }
  const cmd = testCommand(files.map((f) => `"${norm(f)}"`).join(' '));
  return parseTestRun(run(cmd), cmd);
}

/**
 * 全量分批执行。
 *
 * 2026-11-09 实测：单进程并行跑 449 个测试文件会挂住（23m39s 不返回、worker CPU 0，
 * 两次流式诊断分别卡在 2146 / 959 项，位置不固定）；而 60 文件一批 15s 就能跑完并
 * 输出完整 TAP 汇总。每批独立进程 + 单批超时，任何一批不可信就整次判失败，
 * 绝不用半截数据去比基线。
 */
const FULL_TEST_BATCH_SIZE = 60;
const FULL_TEST_TIMEOUT_MS = 180000;

function collectTestFiles() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.test.ts')) out.push(norm(path.relative(ROOT, full)));
    }
  };
  const root = path.join(ROOT, 'tests');
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

function splitTestBatches(files, size = FULL_TEST_BATCH_SIZE) {
  if (!Number.isInteger(size) || size <= 0) throw new Error(`批大小非法：${size}`);
  const out = [];
  for (let i = 0; i < files.length; i += size) out.push(files.slice(i, i + size));
  return out;
}

/**
 * 分批采集器 —— full 与「路由命中集过大」的 check 共用。
 * 2026-11-11 实测：check 改动 14 文件时路由命中 200+ 个测试文件，单进程一次性跑挂住
 * ⇒ TAP -1/-1 ⇒ EXIT 2 判据作废。分批后每批独立进程 + 超时 + 重试，任何一批不可信
 * 整次判失败，绝不用半截数据比基线。
 */
function runBatchedTests(files, label) {
  const batches = splitTestBatches(files);
  if (!batches.length) {
    return { failures: [], summary: { tests: -1, pass: -1, fail: -1 }, cmd: label, exitCode: 0, spawnFailed: false, summaryOk: false };
  }
  const merged = { failures: [], caseIds: [], summary: { tests: 0, pass: 0, fail: 0 }, cmd: label, exitCode: 0, spawnFailed: false, summaryOk: true };
  for (const batch of batches) {
    const cmd = testCommand(batch.map((f) => `"${norm(f)}"`).join(' '));
    const opts = { timeout: FULL_TEST_TIMEOUT_MS };
    let r = parseTestRun(run(cmd, opts), cmd);
    // 偶发的进程启动 / IO 抖动会让单批超时（实测同批单跑 15s、连跑两次都正常）。
    // 只重试一次并显式打日志；仍失败就整次判不可信，绝不拿半截数据比基线。
    if (r.spawnFailed || !r.summaryOk) {
      console.warn(`[verify] 批次采集异常（exitCode=${r.exitCode}），重试一次：${batch[0]} … ${batch[batch.length - 1]}`);
      r = parseTestRun(run(cmd, opts), cmd);
    }
    if (r.spawnFailed || !r.summaryOk) {
      return { ...r, cmd: `${label} → ${cmd}`, summaryOk: false };
    }
    if (process.argv.includes('--case-report') && r.summary.fail > 0) {
      for (const detail of r.failureDetails) console.error('[case-detail] ' + JSON.stringify(detail));
    }
    merged.failures.push(...r.failures);
    merged.caseIds.push(...r.caseIds);
    merged.summary.tests += r.summary.tests;
    merged.summary.pass += r.summary.pass;
    merged.summary.fail += r.summary.fail;
  }
  merged.failures.sort();
  merged.summaryOk = tapSummaryOk(merged.summary);
  return merged;
}

function runAllTests() {
  const files = collectTestFiles();
  return runBatchedTests(files, `分批 ${Math.ceil(files.length / FULL_TEST_BATCH_SIZE)}×${FULL_TEST_BATCH_SIZE}`);
}

/**
 * tsc 错误指纹刻意不含行列号 —— 文件头部增删一行不会让行号整体位移虚报新增。
 * 直调本地 node_modules tsc（规避全局 npx 与 PowerShell 执行策略差异），
 * 并同步检查主工程 tsconfig.json、core 严格锁与 platform 严格锁。
 */
export function collectTsc(execute) {
  const set = new Set();
  let total = 0;
  let ignored = 0;
  const main = { config: 'tsconfig.json', scopePrefixes: null };
  for (const target of [main, ...STRICT_TARGETS]) {
    const { errors, ignored: outside, failure } = compileTarget(target, execute);
    if (failure) return { failure: target.config + ' ' + failure };
    ignored += outside;
    const prefix = target === main ? '' : `[strict:${target.name}]`;
    for (const line of errors) {
      const m = /^(.+)\(\d+,\d+\):\s+(error TS\d+):\s*(.*)$/.exec(line);
      if (!m) return { failure: '无法解析编译诊断 ' + line };
      total++;
      set.add(`${prefix}${norm(m[1])}|${m[2]}|${m[3].trim().slice(0, 120)}`);
    }
  }
  return { fingerprints: [...set].sort(), total, ignored };
}

// --------------------------------------------------------------------- 差集

// 历史基线只保存用例名。同名失败按出现次数一对一抵消，避免新失败被旧记录吞掉。
function unmatched(items, other) {
  const counts = new Map();
  for (const item of other) counts.set(item, (counts.get(item) ?? 0) + 1);
  return items.filter(item => {
    const left = counts.get(item) ?? 0;
    if (!left) return true;
    counts.set(item, left - 1);
    return false;
  });
}

export function compareFailures(cur, base) {
  const legacy = diff(cur.failures, base.failures);
  const identified = Array.isArray(base.caseIds) && Array.isArray(cur.caseIds);
  return { legacy, identified, ...(identified ? diff(cur.caseIds, base.caseIds) : legacy) };
}

export const diff = (cur, base) => ({
  added: unmatched(cur, base),
  gone: unmatched(base, cur),
});

function saveBaseline(cur) {
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(BASELINE, JSON.stringify({ ts: new Date().toISOString(), ...cur }, null, 2), 'utf8');
}

/**
 * 覆盖基线的留痕：谁、什么时候、把哪些红写进了快照、口径从多少变到多少。
 *
 * 没有这条记录时，「基线重算」是一个不可审计的单向动作：半天后没人说得清
 * 某条红是被修复了，还是被 accept 吞掉了。日志用 append，不随快照覆盖丢失。
 */
function appendAcceptLog(cur, prev, addedFailures, addedTsc) {
  // 可用 VERIFY_ACCEPT_LOG 指向别处：让「留痕逻辑」能在不覆盖真实快照的前提下被验证。
  const log = process.env.VERIFY_ACCEPT_LOG || path.join(ROOT, 'tmp', 'verify', 'baseline-accept.log');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const who = (() => {
    try { return os.userInfo().username; } catch { return 'unknown'; }
  })();
  const lines = [
    `[${new Date().toISOString()}] baseline 覆盖 by ${who}`,
    `  口径：${prev ? `${prev.summary?.tests ?? '?'} 用例 / ${prev.failures?.length ?? '?'} 失败 / tsc ${prev.tscTotal ?? '?'}` : '（无旧快照）'}`
      + ` → ${cur.summary?.tests ?? '?'} 用例 / ${cur.failures.length} 失败 / tsc ${cur.tscTotal}`,
    `  新增失败写入快照 ${addedFailures.length} 条${addedFailures.length ? '：' : ''}`,
    ...addedFailures.map((n) => `    - ${n}`),
    `  新增 tsc 写入快照 ${addedTsc.length} 条`,
    '',
  ];
  fs.appendFileSync(log, lines.join('\n') + '\n', 'utf8');
  return log;
}

function loadBaseline() {
  if (!fs.existsSync(BASELINE)) return null;
  try {
    return JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 基线红哨兵：把 baseline.json 的失败用例名反查到测试文件，check 时一并跑。
 * 2026-11-11 实测：改动文件=2 时路由只跑 11 个用例、判据报「新增失败 0」，而同批
 * 5 个文件单跑是 123 用例 / 32 fail —— 红根本没跑，「零新增」是假绿。哨兵保证基线红
 * 始终在判据视野内；未跑到的部分在判据里显式声明，不冒充完整判据。
 */
function baselineSentinelFiles() {
  const base = loadBaseline();
  if (!base || !Array.isArray(base.failures)) return [];
  if (Array.isArray(base.caseIds)) {
    const files = new Set(base.caseIds.map(id => JSON.parse(id)[0]));
    return listTestFiles().filter(file => files.has(norm(file)));
  }
  const names = base.failures.filter((n) => typeof n === 'string' && n.length >= 8);
  if (!names.length) return [];
  const out = new Set();
  for (const t of listTestFiles()) {
    let src;
    try { src = fs.readFileSync(path.join(ROOT, t), 'utf8'); } catch { continue; }
    if (names.some(n => src.includes(n) || norm(n).replace(/\/{2,}/g, '/') === t)) out.add(t);
  }
  return [...out].sort();
}

/** 失败用例名 → 包含它的 tests/*.test.ts（TAP 只给用例名，不给文件，只能反查）。 */
function attributeFailures(names) {
  const hits = new Map(names.map((n) => [n, []]));
  const pending = new Set();
  for (const n of names) {
    if (n.startsWith('["')) {
      try {
        const id = JSON.parse(n);
        if (Array.isArray(id) && listTestFiles().includes(id[0])) { hits.set(n, [id[0]]); continue; }
      } catch { /* 旧测试名可能恰好以 JSON 标点开头。 */ }
    }
    // 整个文件跑挂时，TAP 的 `not ok` 名字是**文件路径**而不是用例名（如
    // `tests\battle-runtime-controller.test.ts`）。按文本反查永远查不到 ——
    // 这类必须直接认成「它自己就是那个文件」，否则红清单里会挂一堆「未定位」。
    const m = /^tests[\\/].+\.test\.ts$/.exec(String(n).trim());
    // TAP 名字里的路径可能是 `tests\\x.test.ts`（双反斜杠），归一后要再压掉重复斜杠，
    // 否则表格里会出现 `tests//x.test.ts`。
    const rel = m ? norm(String(n).trim()).replace(/\/{2,}/g, '/') : null;
    if (rel && fs.existsSync(path.join(ROOT, rel))) { hits.set(n, [rel]); continue; }
    pending.add(n);
  }
  for (const t of listTestFiles()) {
    if (!pending.size) break;
    let src;
    try { src = fs.readFileSync(path.join(ROOT, t), 'utf8'); } catch { continue; }
    for (const n of [...pending]) {
      if (src.includes(n)) hits.get(n).push(t);
    }
  }
  return hits;
}

/** 文件的最后一次入库时间（拿不到就回空串）。 */
function lastChanged(file) {
  const r = run(`svn info --show-item last-changed-date "${norm(file)}"`);
  return r.status === 0 ? (r.stdout || '').trim() : '';
}

/**
 * 单跑复核：把「整文件级失败」分成真红与分批噪声。
 *
 * 2026-11-13 实测：`battle-runtime-controller.test.ts` 在 60 文件一批的全量跑里
 * 报 `not ok - tests\battle-runtime-controller.test.ts`（文件级，不是某条断言），
 * 单跑却 26/26 全绿 —— 批次超时 / 资源竞争，不是代码坏了。
 *
 * 红清单如果不区分这两者，就会把采集噪声写成「13 条红」，然后没人认领、也没人能修。
 * 单跑成本只有几秒（13 个文件量级），换来的是清单可信。
 */
function soloVerdicts(doneFiles) {
  const out = new Map();
  for (const f of doneFiles) {
    const r = parseTestRun(run(testCommand(`"${norm(f)}"`), { timeout: FULL_TEST_TIMEOUT_MS }), '');
    if (r.spawnFailed || !r.summaryOk) out.set(f, 'unknown');
    else out.set(f, r.summary.fail === 0 ? 'solo-green' : 'solo-red');
  }
  return out;
}

/**
 * 基线红清单：把「谁红了、红在哪个文件、是不是基线之后才出现的」落成可派工的表格。
 *
 * 存在理由：`baseline.json` 只有一个扁平的名字数组，97 条红没有 owner、没有归属域，
 * 结果是「红在那儿挂着，没人认领，重算基线时被一次性吞掉」。清单把名字变成
 * 「文件 + 是否基线新增 + 最后改动时间」，才谈得上分派。
 *
 * 默认重跑全量（清单必须反映当下，读旧基线等于自欺）。`--from-baseline` 只做离线归属，
 * 用于不想等 2 分钟时快速看基线里那批红落在哪些文件。
 */
function printRedList(argv) {
  const offline = argv.includes('--from-baseline');
  let names;
  let summary = null;
  if (offline) {
    const base = loadBaseline();
    if (!base) { console.error('❌ 没有基线，无法离线归属'); return 2; }
    names = base.caseIds ?? base.failures ?? [];
    summary = base.summary ?? null;
  } else {
    const t = runAllTests();
    if (t.spawnFailed || !t.summaryOk) {
      console.error('❌ 采集失败，红清单不可信（退出码 2）');
      return 2;
    }
    names = t.caseIds;
    summary = t.summary;
  }

  const base = loadBaseline();
  const remaining = new Map();
  for (const id of base?.caseIds ?? base?.failures ?? []) remaining.set(id, (remaining.get(id) ?? 0) + 1);
  const attributed = attributeFailures(names);

  // 只对「能定位到文件」的失败做单跑复核；定位不到的（名字是动态拼的）留给人工。
  const filesToCheck = [...new Set([...attributed.values()].flat())];
  const solo = offline ? new Map() : soloVerdicts(filesToCheck);

  console.log(`# 测试基线红清单\n`);
  console.log(`> 由 \`node tools/verify/verify.mjs reds${offline ? ' --from-baseline' : ''}\` 生成，勿手改数据行。`);
  console.log(`> 归属（owner）列由人工填写；修完后重跑本命令，行会自动消失。\n`);
  console.log(offline
    ? `数据源：\`tmp/verify/baseline.json\`（离线归属，可能已过时，未做单跑复核）\n`
    : `本次全量：${summary.tests} 条 / ${summary.pass} 通过 / **${summary.fail} 失败**\n`);
  console.log('| # | 用例 | 所属测试文件 | 单跑复核 | 基线里有没有 | 文件最后入库 | owner |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  names.forEach((n, i) => {
    const files = attributed.get(n) ?? [];
    const fileCell = files.length ? files.map((f) => `\`${norm(f).replace(/^tests\//, '')}\``).join('<br>') : '⚠️ 未定位';
    const verdict = (() => {
      if (offline) return '—';
      if (!files.length) return '—';
      const vs = files.map((f) => solo.get(f));
      if (vs.includes('solo-red')) return '单跑也红（**真红**）';
      if (vs.every((v) => v === 'solo-green')) return '单跑绿（批跑噪声）';
      return '未判定';
    })();
    const identity = offline ? null : JSON.parse(n);
    const key = !identity || base?.caseIds ? n : identity.at(-1);
    const count = remaining.get(key) ?? 0;
    if (count) remaining.set(key, count - 1);
    const inBase = offline ? '—' : count ? (base?.caseIds ? '有' : '名称匹配，归属待核') : '**新增**';
    const when = files.length ? (lastChanged(files[0]) || '—') : '—';
    console.log(`| ${i + 1} | ${n} | ${fileCell} | ${verdict} | ${inBase} | ${when} | |`);
  });
  if (!names.length) console.log('| — | （无红色用例） | — | — | — | — | — |');
  return 0;
}


// ---------------------------------------------------------------------- CLI

function printRouteHits(sel, files) {
  const covered = (h) => h.importers.length || (h.refs ?? []).length || h.routes.length || h.fallback.length;
  const uncovered = sel.hits.filter((h) => !covered(h));
  console.log(`改动 ${files.length} 个文件\n`);
  for (const h of sel.hits) {
    console.log(`  ${norm(h.file)}`);
    if (h.importers.length) console.log(`      → import 可达：${h.importers.length} 个用例`);
    if ((h.refs ?? []).length) console.log(`      → 路径字面量引用：${h.refs.length} 个用例（${h.refs.slice(0, 3).join(', ')}${h.refs.length > 3 ? ' …' : ''}）`);
    if (h.routes.length) console.log(`      → 规范路由：${h.routes.join(' / ')}`);
    if (h.fallback.length) console.log(`      → 推导：${h.fallback.join(', ')}`);
    if (!covered(h)) {
      console.log(`      → ⚠️ 完全无覆盖：无 import、无字面量引用、无路由、无同名用例`);
    }
  }
  if (sel.wide.length) {
    console.log('\n⚠️ 需要全量：');
    sel.wide.forEach((w) => console.log(`   ${w}`));
  }
  if (sel.routeSources.length) console.log(`\n路由真源：${sel.routeSources.join(' + ')}`);
  // 🔴 「改了但一个用例都没跑」必须显式汇总出来：这才是 reviewer 真正要的信号，
  // 淹没在每个文件的缩进行里等于没报。
  if (uncovered.length) {
    console.log(`\n⚠️ 完全无覆盖的改动文件 ${uncovered.length} 个（改了它们不会有任何用例跑）：`);
    uncovered.forEach((h) => console.log(`   ${norm(h.file)}`));
  }
  return uncovered.length;
}

// ------------------------------------------------------- 提交前一键门禁 + 归档

const GATE_STEPS = [
    { name: 'route', label: '路由覆盖' },
    { name: 'defs', label: '定义完整性' },
    { name: 'check', label: '相对基线零新增' },
];

/** 把门禁原始输出与判据汇总归档到 outputs/audit-<日期>/，并按需生成审查报告骨架。 */
function writeGateReport(files, outputs, bad, outDir = null) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const dir = outDir || path.join(ROOT, 'outputs', `audit-${day}`);
    fs.mkdirSync(dir, { recursive: true });

    const lines = [
        `# 提交前门禁记录 ${now.toLocaleString('zh-CN')}`,
        '',
        `> 由 \`node tools/verify/verify.mjs gate\` 自动生成。改动文件 ${files.length} 个。`,
        '> 按[代码审查规范](../../docs/agent/代码审查规范.md) §2.1 核对本轮白名单、未覆盖项及旧快照归属。下表只汇总子命令退出码。',
        '',
        '## 判据汇总',
        '',
        '| 门 | 命令 | 退出码 | 结果 |',
        '| --- | --- | --- | --- |',
        ...outputs.map((o) => `| ${o.label} | \`verify ${o.name}\` | ${o.code} | ${o.code === 0 ? 'PASS' : 'FAIL'} |`),
        '',
        `**结论：${bad ? `FAIL（${bad} 道门未过）` : 'PASS（三道门全过）'}**`,
        '',
        '## 改动文件（前 50 条）',
        '',
        ...files.slice(0, 50).map((f) => `- \`${norm(f)}\``),
        ...(files.length > 50 ? [`- …… 其余 ${files.length - 50} 个省略`] : []),
        '',
        '## 原始输出',
        '',
    ];
    for (const o of outputs) {
        lines.push(`### ${o.label}（verify ${o.name}，退出码 ${o.code}）`, '', '```text', o.out.trimEnd(), '```', '');
    }

    const report = path.join(dir, `gate-${time}.md`);
    fs.writeFileSync(report, lines.join('\n') + '\n', 'utf8');

    const skeleton = path.join(dir, '审查报告.md');
    if (!fs.existsSync(skeleton)) {
        const template = path.join(ROOT, 'docs', 'agent', '审查报告模板.md');
        if (fs.existsSync(template)) {
            fs.writeFileSync(skeleton, fs.readFileSync(template, 'utf8'), 'utf8');
        }
    }
    return report;
}

/** 提交前一键：逐道门跑一遍，汇总退出码并归档；任一门非 0 即不放行。 */
function runGate(files, opts = {}) {
    const script = norm(path.join(ROOT, 'tools', 'verify', 'verify.mjs'));
    const childEnv = opts.injectedFiles
        ? { ...process.env, VERIFY_CHANGED_FILES: opts.injectedFiles.join('\n') }
        : process.env;
    const outputs = [];
    let bad = 0;
    for (const step of GATE_STEPS) {
        const r = run(`node "${script}" ${step.name}`, { env: childEnv });
        const out = `${r.stdout || ''}${r.stderr || ''}`;
        const code = r.status == null ? 2 : r.status;
        if (code !== 0) bad++;
        console.log(`[gate] ${step.label} (verify ${step.name}) → 退出码 ${code}`);
        outputs.push({ ...step, code, out });
    }
    const report = writeGateReport(files, outputs, bad);
    console.log(`[gate] 报告已归档 ${norm(path.relative(ROOT, report))}`);
    console.log(bad === 0 ? '✅ PASS：三道门全过' : `❌ FAIL：${bad} 道门未过（详见归档报告）`);
    return bad === 0 ? 0 : 1;
}

/** CLI 主体，返回退出码（0 零新增 / 1 有新增 / 2 工具自身出错）。 */
function runCli(argv) {
  const mode = argv[2] || 'check';
  const { files: rawChanged, useStaged, hasInjected, emptyStaged } = resolveGuardChangedFiles(argv);

  if (emptyStaged && ['route', 'defs', 'check', 'gate'].includes(mode)) {
    console.error('❌ --staged 模式未读到任何暂存文件（tmp/svn-staged.txt 不存在或为空）；请先执行 `node tools/dev/svn-stage.mjs add <文件>`');
    return 2;
  }

  // 保留原有源码覆盖检查，同时接纳主表显式绑定的任意资源和工具扩展名。
  const table = ['route', 'check', 'gate'].includes(mode) ? parseRoutes() : null;
  const files = rawChanged.filter(f => /\.(ts|mjs|py|java|json|prefab|meta)$/.test(f)
    || (table && table.rows.some(row => matchRoute(row, f))));

  if (mode === 'route') {
    const stale = findStaleRouteEntries(table);
    const sel = selectTests(files, { table });
    printRouteHits(sel, files);
    if (stale.length) {
      console.error(`\n❌ 路由表过期项 ${stale.length} 条（改表后请同步源码/测试位置）：`);
      stale.forEach((s) => console.error(`   ${s.token}：${s.reason}`));
    }
    console.log(`\n应跑 ${sel.tests.length} 个用例：`);
    sel.tests.forEach((t) => console.log(`  ${t}`));
    return sel.routeOk && !stale.length ? 0 : 2;
  }

  if (mode === 'defs') {
    // 定义检查只处理脚本，包括 tests → tools/**/*.mjs 的跨文件引用。
    const defsFiles = rawChanged.filter((f) => /\.(ts|mjs)$/.test(f));
    const result = checkDefinitions(defsFiles);
    console.log(`[verify] 定义完整性：检查 ${result.checked} 个跨文件引用，跳过 ${result.skipped} 个`);
    if (!result.issues.length) {
      console.log('✅ 无缺失定义（改动集内互相引用的符号都能在目标文件找到导出）');
      return 0;
    }
    result.issues.forEach((i) => console.log(
      `   ❌ ${norm(i.file)} → ${norm(i.target)} 缺 ${i.name}：${i.reason}`));
    return 1;
  }

  if (mode === 'gate') {
    return runGate(files, useStaged && !hasInjected ? { injectedFiles: rawChanged } : {});
  }

  if (mode === 'reds') {
    return printRedList(process.argv);
  }

  /**
   * `run`：把全量用例跑一遍，只报结果、不比基线。
   *
   * 存在理由：`package.json` 原来的 `"test": "tsx --test tests/**\/*.test.ts"` 是**单进程**
   * 跑 496 个文件，实测会挂住（本文件 `runBatchedTests` 注释记着 449 文件 23m39s 不返回）。
   * 也就是说：文档推荐的第一条命令，恰好是唯一跑不完的那条。
   * 分批后同样内容 133s 跑完，且每批独立进程 + 超时重试，不会半截数据冒充完整结果。
   *
   * 与 `check` / `full` 的区别：**不读也不写基线**，退出码只看「有没有失败用例」。
   * 门禁语义留给 `check`（相对基线零新增）和 `gate`（多功能一键）。
   */
  if (mode === 'run') {
    const t = runAllTests();
    if (t.spawnFailed || !t.summaryOk) {
      console.error('\n❌ 采集失败：批次未正常结束，本次结果不可信（退出码 2）');
      if (t.spawnFailed) console.error(`   子进程未正常结束：exitCode=${t.exitCode}`);
      else console.error(`   TAP 汇总缺失或不一致：${JSON.stringify(t.summary)}`);
      console.error(`   命令：${t.cmd}`);
      return 2;
    }
    console.log(`\n[verify] 全量 ${t.summary.tests} 条：${t.summary.pass} 通过 / ${t.summary.fail} 失败`);
    t.failures.forEach((n) => console.log(`   ❌ ${n}`));
    if (!t.summary.fail) {
      console.log('\n✅ 全绿');
      return 0;
    }
    console.log('\n⚠️ 有失败用例（本模式不比基线；判「有没有引入回归」请用 npm run verify）');
    return 1;
  }

  if (!['check', 'full', 'baseline'].includes(mode)) {
    console.error(`未知模式：${mode}`);
    return 2;
  }

  const isQuick = argv.includes('--quick') || process.env.VERIFY_QUICK === '1';
  const useFull = mode === 'full' || mode === 'baseline';
  const selection = useFull ? null : selectTests(files, { quick: isQuick, table });
  const sentinels = (useFull || isQuick) ? [] : baselineSentinelFiles();
  const picked = useFull ? [] : [...new Set([...selection.tests, ...sentinels])].sort();
  // 🔴 路由真源解析不出来 = 验收口径降级，此时任何 PASS 都不可信 ⇒ 不允许带病放行。
  const routeFail = !useFull && selection !== null && !selection.routeOk;

  console.log(`[verify] 模式=${mode}${isQuick ? ' (⚡ quick)' : ''}  改动文件=${files.length}  待跑用例=${useFull ? '全量' : picked.length}`);
  if (isQuick && selection?.quickTrimmed) {
    console.log(`[verify] ⚡ 快速模式已启用：跳过深层级联，精简至核心直系用例（上限 ${QUICK_TEST_LIMIT}），实现秒级反馈`);
  }
  if (!useFull && !isQuick) {
    const extra = sentinels.filter((s) => !selection.tests.includes(s)).length;
    console.log(`[verify] 基线红哨兵：${sentinels.length} 个测试文件并入（路由未命中 ${extra} 个），防「没跑 ≠ 修好」`);
  }
  if (!useFull && selection) printRouteHits(selection, files);

  const t0 = Date.now();
  const t = useFull ? runAllTests()
    : picked.length > FULL_TEST_BATCH_SIZE
      ? runBatchedTests(picked, `check 分批 ${Math.ceil(picked.length / FULL_TEST_BATCH_SIZE)}×${FULL_TEST_BATCH_SIZE}`)
      : runTests(picked);
  const c = collectTsc();
  if (c.failure) {
    console.error(`❌ 编译器采集失败，不能判定零新增或更新基线：${c.failure}`);
    return 2;
  }
  console.log(`[verify] 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`[verify] 用例 ${t.summary.pass}/${t.summary.tests} 通过，${t.summary.fail} 失败；tsc(assets/script) ${c.total} 条，严格检查归属外 ${c.ignored} 条`);

  // 🔴 采集器自检必须先于写基线 / 比基线：汇总不完整时失败名单可能是空的，
  // 此时「新增失败 0」恒真，任何 PASS 都不作数（2026-11-05 `verify full` 退出 0 却显示 -1/-1）。
  if (t.spawnFailed || !t.summaryOk) {
    console.error('\n❌ 中止：测试采集失败，本次「零新增」不作数（退出码 2）');
    if (t.spawnFailed) console.error(`   子进程未正常结束：exitCode=${t.exitCode}`);
    else console.error(`   TAP 汇总缺失或不一致：${JSON.stringify(t.summary)}`);
    console.error(`   命令：${t.cmd}`);
    return 2;
  }

  const cur = {
    mode: useFull ? 'full' : 'partial',
    failures: t.failures.sort(),
    caseIds: (t.caseIds ?? []).sort(),
    tsc: c.fingerprints,
    tscTotal: c.total,
    summary: t.summary,
  };

  if (mode === 'baseline') {
    // 🔴 重算守护：baseline 无条件覆盖会把「这次新引入的回归」永久写进快照，
    // 之后所有人看到的「相对基线零新增」都是假的。口径可比（全量↔全量）时，
    // 只要新增失败 / 新增 tsc 就拒绝落盘，必须显式 VERIFY_BASELINE_ACCEPT=1 才覆盖。
    const prev = loadBaseline();
    const comparable = prev && prev.mode === cur.mode;
    const addedFailures = comparable ? compareFailures(cur, prev).added : [];
    if (comparable && !prev.caseIds && prev.failures.length && process.env.VERIFY_BASELINE_ACCEPT !== '1') {
      console.error('旧基线缺少文件和套件归属。先用 full --case-report 核对，再按既有基线确认流程迁移。');
      return 2;
    }
    const addedTsc = comparable ? diff(cur.tsc, prev.tsc).added : [];
    const accept = process.env.VERIFY_BASELINE_ACCEPT === '1';
    if (comparable && (addedFailures.length || addedTsc.length) && !accept) {
      console.error(`\n❌ 拒绝写入基线：相对旧快照新增 ${addedFailures.length} 条失败用例、${addedTsc.length} 条 tsc 错误`);
      addedFailures.forEach((n) => console.error(`   ❌ ${n}`));
      addedTsc.slice(0, 20).forEach((n) => console.error(`   ❌ ${n}`));
      console.error('\n   若确认这些是「已接受的已知红」（例如新功能先带红入库），显式覆盖：');
      console.error('      按 docs/agent/测试基线维护规范.md 的隔离流程确认 VERIFY_BASELINE_ACCEPT');
      console.error('   否则先修掉它们 —— 让基线吞掉回归，等于永久取消回归判据。');
      return 1;
    }
    if (comparable && (addedFailures.length || addedTsc.length)) {
      console.warn(`⚠️  已按 VERIFY_BASELINE_ACCEPT=1 覆盖：新增 ${addedFailures.length} 条失败 / ${addedTsc.length} 条 tsc 被写入基线`);
    }
    const acceptLog = appendAcceptLog(cur, prev, addedFailures, addedTsc);
    saveBaseline(cur);
    console.log(`\n✅ 基线已写入 ${norm(path.relative(ROOT, BASELINE))}`);
    console.log(`   留痕追加至 ${norm(path.relative(ROOT, acceptLog))}`);
  console.log(`   失败用例 ${cur.failures.length} 条 · tsc ${cur.tscTotal} 条`);
    return 0;
  }

  const base = loadBaseline();
  if (!base) {
    console.error(`\n❌ 没有基线。先跑：node tools/verify/verify.mjs baseline`);
    return 2;
  }

  if (useFull && base.mode !== 'full') {
    console.warn(`⚠️  基线是 partial 快照（${base.summary.tests} 条用例），与全量口径不可比`);
  }
  if (!useFull && base.mode === 'full') {
    console.log(`ℹ️  基线为全量快照（${base.summary.tests} 用例）；本次覆盖 ${picked.length} 个测试文件，未跑到的基线红不计入判据。`);
    if (selection.wide.length) {
      console.log(`ℹ️  有 ${selection.wide.length} 个域超过路由展开上限 ${FEATURE_AUTORUN_LIMIT}，完整判据请跑：npm run verify:full`);
    }
  }

  const failures = compareFailures(cur, base);
  if (!useFull) failures.gone = [];
  console.log(`[verify] 旧名称口径新增 ${failures.legacy.added.length}，文件与套件口径${failures.identified ? '新增 ' + failures.added.length : '待核对旧基线归属'}`);
  if (argv.includes('--case-report')) {
    for (const id of cur.caseIds) console.log('[case] ' + id);
  }
  const tscDiff = useFull ? diff(cur.tsc, base.tsc) : { added: diff(cur.tsc, base.tsc).added, gone: [] };

  console.log('\n———— 判据 ————');
  console.log(`新增失败用例：${failures.added.length}`);
  failures.added.forEach((n) => console.log(`   ❌ ${n}`));
  if (failures.gone.length) {
    console.log(`已修复（基线红、现在绿）：${failures.gone.length}`);
    failures.gone.slice(0, 20).forEach((n) => console.log(`   ✅ ${n}`));
  }
  console.log(`新增 tsc 错误：${tscDiff.added.length}`);
  tscDiff.added.slice(0, 30).forEach((n) => console.log(`   ❌ ${n}`));
  if (tscDiff.gone.length) console.log(`消失 tsc 错误：${tscDiff.gone.length}`);
  console.log(`tsc 总数：基线 ${base.tscTotal} → 现在 ${cur.tscTotal}（Δ ${cur.tscTotal - base.tscTotal}）`);

  const bad = failures.added.length + tscDiff.added.length;
  if (routeFail) {
    console.log('\n❌ 中止：路由真源解析失败，本次「零新增」不作数（退出码 2）');
    return 2;
  }
  console.log(bad === 0 ? '\n✅ PASS：相对基线零新增' : `\n❌ FAIL：${bad} 条新增`);
  if (!failures.identified && base.failures.length) {
    console.warn('旧快照只支持名称与次数比较。同名失败的文件、套件归属待核对，详见 docs/agent/测试基线维护规范.md。');
  }
  if (bad === 0 && isQuick) {
    console.log(`ℹ️  快速自检通过！若修改涉及公共基础架构或提交前，建议运行完整 'npm run verify'。`);
  }
  return bad === 0 ? 0 : 1;
}

export { runCli, printRouteHits, parseRoutes, parseRows, routeSources, matchRoute, selectTests, norm, changedFiles, readStagedFiles, resolveGuardChangedFiles, runGate, writeGateReport, checkDefinitions, exportedNamesOf, testCommand, tapSummaryOk, parseTestRun, splitTestBatches, baselineSentinelFiles, runBatchedTests, attributeFailures, appendAcceptLog, soloVerdicts, findStaleRouteEntries };

// 直接 `node tools/verify/verify.mjs …` 才跑 CLI；被 import 时只导出（供用例断言）。
const invokedDirectly = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exit(runCli(process.argv));
