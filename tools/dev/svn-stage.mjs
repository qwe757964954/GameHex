#!/usr/bin/env node
/**
 * tools/dev/svn-stage.mjs
 * 
 * SVN 增量改动暂存与零扫描提交辅助工具：
 * - add: 记录指定修改文件（自动关联 assets 伴生 .meta）
 * - pick: 秒级抓取工作区变动路径写入暂存单（0 分析、0 耗时）
 * - rm/remove: 移除暂存文件
 * - list/status: 查看暂存清单
 * - prune: 清理已提交（SVN clean）或已不存在的陈旧暂存项，仅保留仍在变动中的文件
 * - clear: 清空暂存清单
 * - commit: 纯中文校验 + 根目录卫生检查 + 调起 TortoiseProc 提交弹窗（支持 --all 一键对齐提交）
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';

const ROOT = process.cwd();
const TMP_DIR = path.join(ROOT, 'tmp');
const STAGE_FILE = path.join(TMP_DIR, 'svn-staged.txt');
const TORTOISE_PROC = 'C:\\Program Files\\TortoiseSVN\\bin\\TortoiseProc.exe';

const IGNORE_PREFIXES = [
  'tmp/',
  '.codegraph/',
  '.superpowers/',
  '.codex-',
  '.creative-design/',
  '.skill_tmp/',
  '.trae/',
  '.workbuddy/',
  '.tmpwork/',
  'data/outputs/',
  '.git/',
  '.svn/',
  'logs/',
];

function ensureTmpDir() {
  if (!fs.existsSync(TMP_DIR)) {
    fs.mkdirSync(TMP_DIR, { recursive: true });
  }
}

export function loadStagedFiles() {
  if (!fs.existsSync(STAGE_FILE)) {
    return [];
  }
  const buffer = fs.readFileSync(STAGE_FILE);
  if (buffer.length === 0) return [];

  let content = '';
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    // 兼容带 BOM 的 UTF-16LE
    content = buffer.subarray(2).toString('utf16le');
  } else if (buffer.length >= 2 && buffer[1] === 0x00) {
    // 官方推荐无 BOM 的 UTF-16LE
    content = buffer.toString('utf16le');
  } else {
    // UTF-8
    content = buffer.toString('utf8');
  }

  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/[\0\r\n]/g, '').trim())
    .filter((line) => line.length > 0 && !line.includes('\0'));
}

export function saveStagedFiles(files) {
  ensureTmpDir();
  const unique = Array.from(new Set(files
    .map((f) => (typeof f === 'string' ? f.replace(/[\0\r\n]/g, '').trim() : ''))
    .filter((f) => f.length > 0)
    .map((f) => path.resolve(ROOT, f))
  ));
  // TortoiseProc 官方规定：/pathfile 必须是 UTF-16 且无 BOM（严禁写入 0xFF 0xFE，否则会导致首字符被识别为非法字符触发 svn_dirent_is_absolute 断言崩溃）
  const content = Buffer.from(unique.join('\r\n'), 'utf16le');
  fs.writeFileSync(STAGE_FILE, content);
  return unique;
}

export function addFiles(inputPaths) {
  if (!inputPaths || inputPaths.length === 0) {
    console.error('用法: node tools/dev/svn-stage.mjs add <文件路径...>');
    process.exit(1);
  }

  const current = loadStagedFiles();
  const toAdd = [];

  for (const raw of inputPaths) {
    const fullPath = path.resolve(ROOT, raw);
    toAdd.push(fullPath);

    // Cocos 规范：若为 assets 下的非 .meta 文件，伴生 .meta 存在时一并暂存
    if (fullPath.includes(`${path.sep}assets${path.sep}`) && !fullPath.endsWith('.meta')) {
      const metaPath = `${fullPath}.meta`;
      if (fs.existsSync(metaPath)) {
        toAdd.push(metaPath);
      }
    }
  }

  const updated = saveStagedFiles([...current, ...toAdd]);
  console.log(`[SVN 暂存] 成功添加 ${toAdd.length} 项（含伴生 meta）。当前暂存总数: ${updated.length}`);
  return updated;
}

/**
 * 统一采集工作区变动状态（pick 与 prune 共用同一口径）：
 * 本仓为「SVN + Git 双库」，默认取 SVN ∪ Git 并集，避免仅在其中一侧标记的改动被漏抓或误清；
 * 可通过 `svnOnly` / `preferGit` 显式限定单侧口径。
 */
export function collectVcsStatusMap(opts = {}) {
  const map = new Map();
  let anySucceeded = false;

  const mergeSvn = () => {
    const out = execSync('svn status', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    anySucceeded = true;
    for (const line of out.split(/\r?\n/)) {
      if (!line.trim()) continue;
      // SVN status 前 7 列为状态标志（含前导空格如 `  L     dir`），第 8 列为空格，第 9 列起为路径
      const match = line.match(/^(.{1,7})\s+(.+)$/);
      if (!match) continue;
      const statusCode = match[1].trim();
      const relPath = match[2].trim();
      if (!statusCode || statusCode === 'L') continue;
      const key = path.resolve(ROOT, relPath).toLowerCase();
      map.set(key, { statusCode, relPath });
    }
  };

  const mergeGit = () => {
    const out = execSync('git -c core.quotepath=false status --porcelain', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    anySucceeded = true;
    for (const line of out.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const match = line.match(/^(.{1,2})\s+(.+)$/);
      if (!match) continue;
      const statusCode = match[1].trim() || 'M';
      let relPath = match[2].trim();
      if (relPath.includes('->')) {
        relPath = relPath.split('->')[1].trim();
      }
      relPath = relPath.replace(/^"(.*)"$/, '$1');
      const key = path.resolve(ROOT, relPath).toLowerCase();
      if (!map.has(key)) {
        map.set(key, { statusCode, relPath });
      }
    }
  };

  if (!opts.preferGit) {
    try { mergeSvn(); } catch { /* ignore */ }
  }
  if (!opts.svnOnly) {
    try { mergeGit(); } catch { /* ignore */ }
  }
  if (opts.preferGit && !opts.svnOnly) {
    try { mergeSvn(); } catch { /* ignore */ }
  }

  return anySucceeded ? map : null;
}

export function pickFiles(scope = '', opts = {}) {
  const statusMap = opts.vcsStatusMap ?? collectVcsStatusMap({ preferGit: opts.preferGit });
  const picked = [];
  if (statusMap) {
    for (const { relPath } of statusMap.values()) {
      const normalizedRel = relPath.replace(/\\/g, '/');
      if (IGNORE_PREFIXES.some((pre) => normalizedRel.startsWith(pre))) {
        continue;
      }
      if (scope && !normalizedRel.startsWith(scope.replace(/\\/g, '/'))) {
        continue;
      }
      const full = path.resolve(ROOT, relPath);
      picked.push(full);

      if (full.includes(`${path.sep}assets${path.sep}`) && !full.endsWith('.meta')) {
        const meta = `${full}.meta`;
        if (fs.existsSync(meta)) {
          picked.push(meta);
        }
      }
    }
  }

  const updated = saveStagedFiles(picked);
  console.log(`[SVN 暂存] 已秒级对齐工作区变动：共抓取 ${updated.length} 项（含伴生 meta）。`);
  return updated;
}

export function removeFiles(inputPaths) {
  if (!inputPaths || inputPaths.length === 0) {
    console.error('用法: node tools/dev/svn-stage.mjs rm <文件路径...>');
    process.exit(1);
  }

  const current = loadStagedFiles();
  const removeSet = new Set(inputPaths.map((p) => path.resolve(ROOT, p)));

  for (const p of inputPaths) {
    const full = path.resolve(ROOT, p);
    removeSet.add(`${full}.meta`);
  }

  const remaining = current.filter((f) => !removeSet.has(f));
  saveStagedFiles(remaining);
  console.log(`[SVN 暂存] 已移除指定文件。当前暂存总数: ${remaining.length}`);
  return remaining;
}

export function listFiles() {
  const files = loadStagedFiles();
  if (files.length === 0) {
    console.log('[SVN 暂存] 当前暂存单为空。');
    return files;
  }
  console.log(`[SVN 暂存] 当前已记录 ${files.length} 个待提交文件:`);
  files.forEach((f, idx) => {
    const rel = path.relative(ROOT, f);
    console.log(`  ${idx + 1}. ${rel}`);
  });
  return files;
}

export function clearFiles() {
  if (fs.existsSync(STAGE_FILE)) {
    fs.unlinkSync(STAGE_FILE);
  }
  console.log('[SVN 暂存] 暂存清单已清空。');
}

export function pruneFiles(opts = {}) {
  const current = loadStagedFiles();
  if (current.length === 0) {
    console.log('[SVN 暂存] 暂存清单为空，无需清理。');
    return { kept: [], removedMissing: 0, removedClean: 0 };
  }

  let svnStatusMap = opts.svnStatusMap ?? null;
  if (!svnStatusMap) {
    const vcsMap = collectVcsStatusMap({ preferGit: opts.preferGit });
    if (vcsMap) {
      svnStatusMap = new Map();
      for (const [k, v] of vcsMap.entries()) {
        svnStatusMap.set(k, v.statusCode);
      }
    }
  }

  const kept = [];
  let removedMissing = 0;
  let removedClean = 0;

  for (const file of current) {
    const key = path.resolve(ROOT, file).toLowerCase();
    const svnCode = svnStatusMap ? svnStatusMap.get(key) : undefined;
    const isSvnDeleted = typeof svnCode === 'string' && (svnCode.startsWith('D') || svnCode.startsWith('!'));
    if (!fs.existsSync(file) && !isSvnDeleted) {
      removedMissing++;
      continue;
    }
    if (svnStatusMap && svnCode === undefined) {
      removedClean++;
      continue;
    }
    kept.push(file);
  }

  saveStagedFiles(kept);
  console.log(`[SVN 暂存] 清理完成：保留 ${kept.length} 项（移除不存在 ${removedMissing} 项，已提交/无变动 ${removedClean} 项）。`);
  return { kept, removedMissing, removedClean };
}

export function commitFiles(args) {
  const isDryRun = args.includes('--dry-run');
  const isAll = args.includes('--all') || args.includes('-a');
  const runVerify = args.includes('--verify');
  const cleanArgs = args.filter((a) => a !== '--dry-run' && a !== '--all' && a !== '-a' && a !== '--verify');

  if (isAll) {
    console.log('[SVN 提交] 触发 --all 参数，正在秒级同步当前工作区所有改动路径...');
    pickFiles();
  }

  let logmsg = '';
  for (let i = 0; i < cleanArgs.length; i++) {
    if (cleanArgs[i] === '-m' || cleanArgs[i] === '--message') {
      logmsg = cleanArgs[i + 1] || '';
      break;
    } else if (!cleanArgs[i].startsWith('-')) {
      logmsg = cleanArgs[i];
      break;
    }
  }

  if (!logmsg || logmsg.trim().length === 0) {
    console.error('错误: 请提供纯中文提交日志，例如: -m "结算弹窗优化与奖励刷新逻辑修复"');
    process.exit(1);
  }

  // 纯中文检查（禁止英文或中英混排）
  if (/[a-zA-Z]/.test(logmsg)) {
    console.error(`错误: SVN 提交日志必须纯中文，禁止包含英文字符！当前日志: "${logmsg}"`);
    process.exit(1);
  }

  // 根目录卫生检查
  try {
    console.log('[检查] 正在执行根目录卫生检查...');
    execSync('node tools/check-root-hygiene.mjs', { stdio: 'inherit' });
  } catch (err) {
    console.error('错误: 根目录卫生检查未通过，提交已终止。');
    process.exit(1);
  }

  let files = [];
  if (isAll) {
    files = loadStagedFiles();
  } else {
    // 增量提交同样要带上已 svn delete 的路径：磁盘上已不存在，但 SVN 状态必须是 D 态
    let svnStatusByPath = new Map();
    try {
      const svnOut = execSync('svn status', { encoding: 'utf8' });
      for (const line of svnOut.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const match = line.match(/^(.{1,7})\s+(.+)$/);
        if (match) svnStatusByPath.set(path.resolve(ROOT, match[2].trim()), match[1].trim());
      }
    } catch {
      svnStatusByPath = new Map();
    }

    // 过滤掉磁盘不存在且非 SVN 删除态、或包含坏字符的路径
    const rawFiles = loadStagedFiles().filter((f) => {
      try {
        if (f.includes('\0') || f.includes('\r') || f.includes('\n')) return false;
        if (fs.existsSync(f)) return true;
        return (svnStatusByPath.get(path.resolve(f)) || '').startsWith('D');
      } catch {
        return false;
      }
    });

    // 获取 SVN 中真正有状态变动的文件（M/A/D/?/!等），过滤未变动的 clean 文件
    if (!isDryRun) {
      const svnChangedSet = new Set(svnStatusByPath.keys());
      const filtered = rawFiles.filter((f) => svnChangedSet.has(path.resolve(f)));
      files = filtered.length > 0 ? filtered : rawFiles;
    } else {
      files = rawFiles;
    }

    if (files.length === 0) {
      console.error('错误: 暂存单中无有效变动文件！请先通过 `add` 添加，或使用 `commit --all` 自动抓取。');
      process.exit(1);
    }
    // 重新写盘，确保暂存单纯净无 BOM UTF-16LE 且无坏字符
    saveStagedFiles(files);
  }

  if (runVerify) {
    const stagedFlag = isAll ? '' : ' --staged';
    try {
      console.log('[门禁] 正在执行代码硬护栏与定义完整性检查...');
      execSync(`node tools/verify/run-guards.mjs --code-only${stagedFlag}`, { stdio: 'inherit' });
      execSync(`node tools/verify/verify.mjs defs${stagedFlag}`, { stdio: 'inherit' });
    } catch {
      console.error('错误: 提交前代码门禁未通过，提交已终止。');
      process.exit(1);
    }
  }

  if (isDryRun) {
    console.log(`[DRY RUN] 校验通过：纯中文日志合规，根目录卫生通过，待提交文件 ${files.length} 项。未唤起 TortoiseProc。`);
    return;
  }

  if (!fs.existsSync(TORTOISE_PROC)) {
    console.error(`错误: 未找到 TortoiseProc.exe: ${TORTOISE_PROC}`);
    process.exit(1);
  }

  console.log(`[SVN 提交] 准备唤起 TortoiseProc 确认窗口...`);
  console.log(`- 待确认文件数: ${isAll ? '全量工作区' : files.length}`);
  console.log(`- 提交日志: "${logmsg}"`);

  // 全量模式直接传项目根目录，零文件解析、零乱码风险；
  // 增量模式短列表直传 /path，长列表使用纯净 /pathfile
  let pathArgs = [];
  if (isAll) {
    pathArgs = [`/path:${ROOT}`];
  } else {
    const pathArgString = files.join('*');
    pathArgs = pathArgString.length < 2000
      ? [`/path:${pathArgString}`]
      : [`/pathfile:${STAGE_FILE}`];
  }

  const commitArgs = [
    '/command:commit',
    ...pathArgs,
    `/logmsg:${logmsg}`,
  ];

  console.log('\n======================================================');
  console.log(' TortoiseSVN 提交窗口已调起，请在窗口中核对文件并点击【确定】！');
  console.log(' 若未在前台看到窗口，可在本地终端直接粘贴执行以下命令：');
  console.log(`   & "${TORTOISE_PROC}" ${commitArgs.map((a) => `"${a}"`).join(' ')}`);
  console.log(' 提交完成后，可运行 `node tools/dev/svn-stage.mjs clear` 清空暂存单。');
  console.log('======================================================\n');

  // 默认保持进程存活等待用户点击确定或关闭窗口，防止宿主环境过早回收窗口；
  // 仅在明确传入 --detach / -d 时才转为后台分离模式
  const isDetached = args.includes('--detach') || args.includes('-d');
  if (isDetached) {
    const proc = spawn(TORTOISE_PROC, commitArgs, { detached: true, stdio: 'ignore' });
    proc.unref();
  } else {
    const proc = spawn(TORTOISE_PROC, commitArgs, { stdio: 'inherit' });
    proc.on('error', (err) => {
      console.error(`[SVN 提交] 调起 TortoiseProc 失败: ${err.message}`);
      console.log('请在本地终端手动运行以下直调命令：');
      console.log(`  & "${TORTOISE_PROC}" ${commitArgs.map((a) => `"${a}"`).join(' ')}`);
    });
    proc.on('exit', (code) => {
      console.log(`[SVN 提交] TortoiseProc 窗口已关闭（退出码: ${code ?? 0}）。`);
    });
  }
}

// CLI 执行入口
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirectRun || process.argv[1]?.endsWith('svn-stage.mjs')) {
  const [, , command, ...rest] = process.argv;

  switch (command) {
    case 'add':
      addFiles(rest);
      break;
    case 'pick':
      pickFiles(rest[0]);
      break;
    case 'rm':
    case 'remove':
      removeFiles(rest);
      break;
    case 'list':
    case 'status':
      listFiles();
      break;
    case 'prune':
      pruneFiles({ preferGit: rest.includes('--git') });
      break;
    case 'clear':
      clearFiles();
      break;
    case 'commit':
      commitFiles(rest);
      break;
    default:
      console.log(`
SVN 改动暂存工具用法:
  node tools/dev/svn-stage.mjs add <file...>          添加文件（自动带上伴生 .meta）
  node tools/dev/svn-stage.mjs pick [scope]          秒级抓取工作区变动路径入单（0 深度分析）
  node tools/dev/svn-stage.mjs rm <file...>           移除已暂存文件
  node tools/dev/svn-stage.mjs list                  查看当前暂存清单
  node tools/dev/svn-stage.mjs prune [--git]         清理已提交或已不存在的陈旧暂存项
  node tools/dev/svn-stage.mjs clear                 清空暂存清单
  node tools/dev/svn-stage.mjs commit [--verify] -m "日志" 调起 TortoiseProc 弹窗（--verify 先跑代码硬门禁）
  node tools/dev/svn-stage.mjs commit --all -m "日志" 秒级抓取全部改动并一键调起弹窗
`);
      break;
  }
}
