#!/usr/bin/env node
/**
 * 注释债增量检查（非阻断）。
 *
 * 识别注释行里的日期、批次号、用户原话式“变更日志”痕迹：
 *   node tools/verify/comment-debt.mjs            # 扫描 assets/script 并输出统计
 *   node tools/verify/comment-debt.mjs --changed  # 只扫 svn 改动中的 .ts，输出逐条 warning
 *
 * 只提示、不 exit 1：存量注释仍按《注释债治理方案》逐文件清理，避免一次性批量误删 Why。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT_ROOT = 'assets/script';
const PATTERNS = [
    ['日期', /20\d{2}[-/]\d{1,2}[-/]\d{1,2}/],
    ['批次', /第\s*\d+\s*批/],
    ['用户', /用户.{0,10}(说|要求|拍板|反馈|原话)/],
];

function rel(abs) {
    return path.relative(ROOT, abs).replace(/\\/g, '/');
}

function walkTs(dir, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walkTs(abs, out);
        else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(abs);
    }
}

function changedTs() {
    const result = spawnSync('svn', ['status', '--xml'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.status !== 0) return [];
    const files = [];
    for (const block of result.stdout.split(/<entry\s+path="/).slice(1)) {
        const quote = block.indexOf('"');
        if (quote < 0) continue;
        const file = block.slice(0, quote).replace(/&amp;/g, '&').replace(/\\/g, '/');
        const item = /<wc-status[^>]*\bitem="([^"]+)"/.exec(block)?.[1];
        if (!['modified', 'added', 'unversioned', 'replaced'].includes(item)) continue;
        if (!file.startsWith(`${SCRIPT_ROOT}/`) || !file.endsWith('.ts') || file.endsWith('.d.ts')) continue;
        files.push(path.join(ROOT, file));
    }
    return files;
}

function isCommentLine(line) {
    const trimmed = line.trimStart();
    return trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*');
}

function scanFile(abs) {
    const hits = [];
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        if (!isCommentLine(lines[i])) continue;
        for (const [kind, pattern] of PATTERNS) {
            if (pattern.test(lines[i])) {
                hits.push({ line: i + 1, kind, text: lines[i].trim() });
                break;
            }
        }
    }
    return hits;
}

const changed = process.argv.includes('--changed');
const files = changed ? changedTs() : [];
if (!changed) walkTs(path.join(ROOT, SCRIPT_ROOT), files);

const rows = [];
let total = 0;
for (const abs of files) {
    const hits = scanFile(abs);
    if (!hits.length) continue;
    total += hits.length;
    rows.push({ file: rel(abs), hits });
}

if (changed) {
    for (const row of rows) {
        for (const hit of row.hits) console.warn(`[comment-debt] ${row.file}:${hit.line} ${hit.kind}: ${hit.text}`);
    }
    console.log(`[comment-debt] 改动文件 ${files.length} 个，命中 ${rows.length} 个文件 / ${total} 处（非阻断）`);
} else {
    rows.sort((a, b) => b.hits.length - a.hits.length);
    for (const row of rows.slice(0, 10)) console.log(`${String(row.hits.length).padStart(4)} ${row.file}`);
    console.log(`[comment-debt] 扫描 ${files.length} 个文件，命中 ${rows.length} 个文件 / ${total} 处（非阻断）`);
}
process.exit(0);