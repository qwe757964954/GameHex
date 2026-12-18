#!/usr/bin/env node
/**
 * tmp 目录卫生检查：tmp 根目录只允许白名单条目与规范命名的任务目录。
 *
 * 规则来源：docs/agent/tmp目录规范.md
 *   - 白名单：tmp/verify/（仅限基线 3 个文件）、tmp/pbgen/、tmp/svn-staged.txt 及工具固定输出
 *   - 任务目录：<task>-YYYYMMDD/、_bak-YYYYMMDD-<topic>/，保留期 14 天
 *   - 根目录散落文件/非规范目录：宽限期 24 小时，超时即违规
 *   - tmp/verify/ 内非基线临时日志同样给 24 小时宽限，超时即违规
 *
 * 用法：node tools/check-tmp-hygiene.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TMP = path.join(ROOT, 'tmp');
const BASELINE = path.join(TMP, 'verify', 'baseline.json');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const LOOSE_GRACE_MS = 24 * HOUR;
const TASK_RETENTION_MS = 14 * DAY;

const VERIFY_ALLOWED = new Set([
  'baseline.json',
  'baseline-accept.log',
  'function-body-layout-baseline.json',
]);

const ALLOWED_PERMANENT = new Set([
  'pbgen',
  'svn-staged.txt',
  'asset-reuse-report.json',
  'image-usage-audit.json',
  'gen_seven_day.mjs',
]);

/** 被在用设计文档临时引用的旧脚本，到期后必须清理，否则守卫失败。 */
const ALLOWED_UNTIL = new Map([
  ['asset-dup-report.mjs', '2026-12-24'],
  ['asset-dups.json', '2026-12-24'],
  ['merge-common-batch2.mjs', '2026-12-24'],
  ['merge-common-batch4.mjs', '2026-12-24'],
  ['repoint-tybg.mjs', '2026-12-24'],
]);

const TASK_DIR_RE = /^[a-z0-9][a-z0-9._-]*-20\d{6}$/i;
const BACKUP_DIR_RE = /^_bak-20\d{6}-[a-z0-9-]+$/i;

/** 统计条目内文件数与最新修改时间；不跟随 junction/symlink。 */
function scanEntry(fullPath, stat) {
    if (!stat.isDirectory()) {
        return { files: 1, bytes: stat.size, latest: stat.mtimeMs };
    }
    let files = 0;
    let bytes = 0;
    let latest = stat.mtimeMs;
    const walk = (dir) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const child = path.join(dir, entry.name);
            let childStat;
            try {
                childStat = fs.lstatSync(child);
            } catch {
                continue;
            }
            if (childStat.isSymbolicLink()) continue;
            if (childStat.isDirectory()) {
                if (childStat.mtimeMs > latest) latest = childStat.mtimeMs;
                walk(child);
            } else {
                files += 1;
                bytes += childStat.size;
                if (childStat.mtimeMs > latest) latest = childStat.mtimeMs;
            }
        }
    };
    walk(fullPath);
    return { files, bytes, latest };
}

function formatMb(bytes) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function check() {
    const violations = [];
    const pending = [];
    const whitelisted = [];
    let totalBytes = 0;
    let totalFiles = 0;

    if (!fs.existsSync(TMP)) {
        violations.push('缺少 tmp/ 目录');
    } else if (!fs.existsSync(BASELINE)) {
        violations.push('缺少 tmp/verify/baseline.json（verify.mjs 基线快照，禁止删除）');
    }

    const now = Date.now();
    const entries = fs.existsSync(TMP)
        ? fs.readdirSync(TMP, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
        : [];

    for (const entry of entries) {
        const full = path.join(TMP, entry.name);
        let stat;
        try {
            stat = fs.lstatSync(full);
        } catch {
            continue;
        }
        const info = scanEntry(full, stat);
        totalBytes += info.bytes;
        totalFiles += info.files;
        const age = now - info.latest;
        const isDir = stat.isDirectory();

        if (entry.name === 'verify') {
            whitelisted.push(entry.name);
            if (isDir) {
                for (const child of fs.readdirSync(full, { withFileTypes: true })) {
                    if (VERIFY_ALLOWED.has(child.name)) continue;
                    const childPath = path.join(full, child.name);
                    let childStat;
                    try {
                        childStat = fs.lstatSync(childPath);
                    } catch {
                        continue;
                    }
                    const childInfo = scanEntry(childPath, childStat);
                    if (now - childInfo.latest <= LOOSE_GRACE_MS) {
                        pending.push(`verify/${child.name}（临时日志，新于 24h，用完请删除）`);
                    } else {
                        violations.push(
                            `tmp/verify/${child.name} 不在 verify 白名单（仅允许 baseline.json / baseline-accept.log / function-body-layout-baseline.json），请删除或移入任务目录`,
                        );
                    }
                }
            }
            continue;
        }

        if (ALLOWED_PERMANENT.has(entry.name)) {
            whitelisted.push(entry.name);
            continue;
        }
        if (ALLOWED_UNTIL.has(entry.name)) {
            const expiry = Date.parse(`${ALLOWED_UNTIL.get(entry.name)}T23:59:59+08:00`);
            if (now > expiry) {
                violations.push(`${entry.name} 已超过临时白名单期限 ${ALLOWED_UNTIL.get(entry.name)}，请归档或删除`);
            } else {
                pending.push(`${entry.name}（临时白名单至 ${ALLOWED_UNTIL.get(entry.name)}）`);
            }
            continue;
        }

        const isTaskDir = isDir && TASK_DIR_RE.test(entry.name);
        const isBackupDir = isDir && BACKUP_DIR_RE.test(entry.name);
        if (isTaskDir || isBackupDir) {
            if (age > TASK_RETENTION_MS) {
                const days = Math.floor(age / DAY);
                violations.push(`${entry.name}/ 已保留 ${days} 天，超过 ${TASK_RETENTION_MS / DAY} 天保留期，请清理或归档`);
            }
            continue;
        }

        if (age <= LOOSE_GRACE_MS) {
            pending.push(`${entry.name}${isDir ? '/' : ''}（${formatMb(info.bytes)}，新于 24h）`);
            continue;
        }

        const kind = isDir ? '根目录目录' : '根目录散落文件';
        const suggestion = isDir
            ? `改名为 <task>-YYYYMMDD/ 或 _bak-YYYYMMDD-<topic>/，或直接删除`
            : `移入 tmp/<task>-YYYYMMDD/ 或删除，禁止把临时脚本/日志/截图落在 tmp 根目录`;
        violations.push(`${kind} ${entry.name}（${formatMb(info.bytes)}，已超 24h 宽限）：${suggestion}`);
    }

    return {
        entryCount: entries.length,
        totalFiles,
        totalBytes,
        whitelisted,
        pending,
        violations,
    };
}

const result = check();
if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
} else if (result.violations.length > 0) {
    console.error(`tmp 目录卫生检查发现 ${result.violations.length} 项违规：`);
    for (const v of result.violations) console.error(`  - ${v}`);
    console.error('\n规则见 docs/agent/tmp目录规范.md；清理后重跑 npm run verify:tmp-hygiene。');
} else {
    console.log(
        `tmp hygiene OK: ${result.entryCount} 项（白名单 ${result.whitelisted.length} / 宽限期内 ${result.pending.length}），` +
        `${result.totalFiles} 文件，${formatMb(result.totalBytes)}`,
    );
    if (result.pending.length > 0) {
        console.log('  待收口（24h 宽限期内，任务结束后移入规范目录或删除）：');
        for (const item of result.pending.slice(0, 8)) console.log(`    - ${item}`);
        if (result.pending.length > 8) console.log(`    - … 其余 ${result.pending.length - 8} 项`);
    }
}

process.exit(result.violations.length > 0 ? 1 : 0);