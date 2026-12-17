/**
 * 资源复用门禁（P0）。
 *
 * 复用真实扫描器 `tools/verify/audit_asset_reuse.py` 的结果与白名单/目录登记表对账：
 *   G1 跨 bundle 反向引用只减不增（prefab/scene/anim/mtl/effect 全量递归 __uuid__；目标只允许同 bundle、resources 或脚本/配置）；
 *   G2 字节重复组只减不增（hash + 排序路径精确匹配白名单；.pac 空壳忽略）；
 *   G3 每个 png/jpg 所在目录都必须在图片目录登记表中登记类别；
 *   G4 `resources/image/common` 内外的图片不得出现未登记的 md5 相同副本。
 *
 * 白名单只冻结存量，新增必须先治理或显式评审后更新白名单；过期条目同样会红。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'assets');
const SCANNER = path.join(ROOT, 'tools', 'verify', 'audit_asset_reuse.py');
const ALLOWLIST_PATH = path.join(ROOT, 'tools', 'verify', 'asset-reuse-allowlist.json');
const IMAGE_DIRS_PATH = path.join(ROOT, 'tools', 'verify', 'asset-reuse-image-dirs.json');

interface DuplicateGroup {
    hash: string;
    size: number;
    wasteBytes: number;
    scope: string;
    paths: string[];
}

interface ReuseReport {
    duplicates: { groups: DuplicateGroup[] };
    crossBundleRefs: Array<{ prefab: string; target: string; from: string; to: string }>;
}

interface Allowlist {
    version: number;
    reviewedAt: string;
    ignoredExtensions: string[];
    duplicates: Array<{ hash: string; paths: string[]; reason: string }>;
    reverseRefs: Array<{ prefab: string; target: string; sourceKind?: string; reason: string }>;
}

interface ImageDirRegistry {
    version: number;
    reviewedAt: string;
    dirs: Record<string, string>;
}

function runScanner(): ReuseReport {
    const outDir = mkdtempSync(path.join(tmpdir(), 'asset-reuse-guard-'));
    const reportPath = path.join(outDir, 'report.json');
    try {
        execFileSync('python', [SCANNER, '--report', reportPath], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
        return JSON.parse(readFileSync(reportPath, 'utf8')) as ReuseReport;
    } finally {
        rmSync(outDir, { recursive: true, force: true });
    }
}

function duplicateKey(hash: string, paths: readonly string[]): string {
    return `${hash}|${[...paths].sort().join('|')}`;
}

function reverseKey(prefab: string, target: string): string {
    return `${prefab} -> ${target}`;
}

function collectImageDirs(root: string): string[] {
    const result: string[] = [];
    const walk = (dir: string, rel: string): void => {
        let hasImage = false;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) {
                walk(path.join(dir, entry.name), rel ? `${rel}/${entry.name}` : entry.name);
            } else if (/\.(?:png|jpe?g)$/i.test(entry.name)) {
                hasImage = true;
            }
        }
        if (hasImage && rel) result.push(rel);
    };
    walk(root, '');
    return result.sort();
}

const report = runScanner();
const allowlist = JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8')) as Allowlist;
const registry = JSON.parse(readFileSync(IMAGE_DIRS_PATH, 'utf8')) as ImageDirRegistry;

test('G1 跨 bundle 反向引用只减不增（prefab/scene/anim/mtl/effect，目标只允许同 bundle 或 resources）', () => {
    const allowed = new Set(allowlist.reverseRefs.map((item) => reverseKey(item.prefab, item.target)));
    const actual = report.crossBundleRefs.map((item) => reverseKey(item.prefab, item.target));
    const unexpected = actual.filter((key) => !allowed.has(key));
    assert.deepEqual(unexpected, [], `新增跨 bundle 反向引用（请迁入 resources 或评审后更新白名单）：\n${unexpected.join('\n')}`);

    const current = new Set(actual);
    for (const item of allowlist.reverseRefs) {
        assert.ok(existsSync(path.join(ASSETS, item.prefab)), `白名单 prefab 已不存在：${item.prefab}`);
        assert.ok(existsSync(path.join(ASSETS, item.target)), `白名单目标已不存在：${item.target}`);
        assert.ok(current.has(reverseKey(item.prefab, item.target)),
            `白名单过期（已无该反向引用，请移除）：${reverseKey(item.prefab, item.target)}`);
    }
});

test('G2 字节重复组只减不增（hash + 排序路径精确匹配白名单，.pac 空壳忽略）', () => {
    assert.ok(allowlist.ignoredExtensions.includes('.pac'), 'ignoredExtensions 必须包含 .pac');
    const allowed = new Set(allowlist.duplicates.map((item) => duplicateKey(item.hash, item.paths)));
    const actualKeys = new Set<string>();
    for (const group of report.duplicates.groups) {
        for (const p of group.paths) {
            for (const ext of allowlist.ignoredExtensions) {
                assert.equal(p.toLowerCase().endsWith(ext), false, `扫描器不应把 ${ext} 计入重复组：${p}`);
            }
        }
        actualKeys.add(duplicateKey(group.hash, group.paths));
    }
    const unexpected = report.duplicates.groups
        .filter((group) => !allowed.has(duplicateKey(group.hash, group.paths)))
        .map((group) => `${group.hash} ${group.paths.join(' | ')}`);
    assert.deepEqual(unexpected, [],
        `新增字节重复资源（请合并为 canonical 或在评审后登记白名单）：\n${unexpected.join('\n')}`);

    for (const item of allowlist.duplicates) {
        assert.ok(actualKeys.has(duplicateKey(item.hash, item.paths)),
            `白名单过期（重复组已不存在，请移除）：${item.hash} ${item.paths.join(' | ')}`);
        for (const p of item.paths) {
            assert.ok(existsSync(path.join(ASSETS, p)), `白名单文件已不存在：${p}`);
        }
    }
});

test('G3 每个 png/jpg 所在目录都已登记图片目录类别', () => {
    const actualDirs = collectImageDirs(ASSETS);
    const registered = registry.dirs;
    const missing = actualDirs.filter((dir) => !(dir in registered));
    assert.deepEqual(missing, [], `以下图片目录未登记到 asset-reuse-image-dirs.json：\n${missing.join('\n')}`);
    const stale = Object.keys(registered).filter((dir) => !actualDirs.includes(dir));
    assert.deepEqual(stale, [], `图片目录登记表存在已无图片的过期目录：\n${stale.join('\n')}`);
    for (const [dir, category] of Object.entries(registered)) {
        assert.ok(typeof category === 'string' && category.length > 0, `目录 ${dir} 缺少类别`);
    }
});

test('G4 resources/image/common 外的图片不得与 common 内图片同 md5（已登记重复组除外）', () => {
    const allowed = new Set(allowlist.duplicates.map((item) => duplicateKey(item.hash, item.paths)));
    const mixed = report.duplicates.groups.filter((group) =>
        group.paths.some((p) => p.startsWith('resources/image/common/'))
        && group.paths.some((p) => !p.startsWith('resources/image/common/')));
    const illegal = mixed
        .filter((group) => !allowed.has(duplicateKey(group.hash, group.paths)))
        .map((group) => `${group.hash} ${group.paths.join(' | ')}`);
    assert.deepEqual(illegal, [], `common 外出现与 common 内同 md5 的图片副本：\n${illegal.join('\n')}`);
});