#!/usr/bin/env node
/**
 * graphics-guard.mjs —— Graphics 治理的只读结构门禁。
 *
 * 规则：
 *   G1（error）：同节点禁止 cc.Graphics 与其他 UIRenderer 共存，且禁止 prefab/scene 残留未挂进 _components 的孤儿 cc.Graphics。
 *   G2（error）：禁止新增不在 tools/verify/graphics-allowlist.json 登记的独立 cc.Graphics（覆盖 Prefab/Scene 与 TS 源码）。
 *   G3（error）：使用 Graphics 的 TS 文件内，禁止向 Graphics.fillColor/strokeColor 赋值时出现裸 new Color(...)。
 *   G4（error）：禁止新增不在白名单内的 GRAPHICS_ELLIPSE（_type === 1）头像 cc.Mask（统一走 CircleAvatar）。
 *   G5（warn） ：白名单中已迁完但未移除的过期条目给出提醒。
 *
 * 用法：
 *   node tools/verify/graphics-guard.mjs check [--staged]
 *   node tools/verify/graphics-guard.mjs audit [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const ALLOWLIST_PATH = path.join(HERE, 'graphics-allowlist.json');

const UI_RENDERER_TYPES = new Set([
    'cc.Sprite',
    'cc.Label',
    'cc.RichText',
    'sp.Skeleton',
]);

const EXCLUDED_TS_PREFIXES = [
    'assets/script/lib/',
    'assets/script/vscrollview/',
    'assets/script/app/generated/',
];

const EXCLUDED_DIRS = new Set(['node_modules', 'library', 'temp', 'build', 'native', '.git', '__pycache__']);

function norm(relPath) {
    return relPath.replace(/\\/g, '/');
}

function walkFiles(root, relDir, exts, out = []) {
    const absDir = path.join(root, relDir);
    if (!fs.existsSync(absDir)) return out;
    const stack = [absDir];
    while (stack.length > 0) {
        const current = stack.pop();
        let entries = [];
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                if (EXCLUDED_DIRS.has(entry.name)) continue;
                stack.push(full);
                continue;
            }
            if (!entry.isFile()) continue;
            const ext = path.extname(entry.name).toLowerCase();
            if (!exts.has(ext)) continue;
            out.push(norm(path.relative(root, full)));
        }
    }
    return out;
}

function nodePathOf(arr, nodeIdx) {
    const parts = [];
    const seen = new Set();
    let cur = nodeIdx;
    while (typeof cur === 'number' && cur >= 0 && cur < arr.length && !seen.has(cur)) {
        seen.add(cur);
        const node = arr[cur];
        if (!node) break;
        parts.unshift(node._name || '?');
        cur = node._parent && typeof node._parent.__id__ === 'number' ? node._parent.__id__ : -1;
    }
    return parts.join('/');
}

function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\r\n]/g, ' '))
        .replace(/\/\/[^\r\n]*/g, '');
}

export function scanGraphics(root = ROOT) {
    const prefabFiles = walkFiles(root, 'assets', new Set(['.prefab', '.scene'])).sort();
    const tsFiles = walkFiles(root, 'assets/script', new Set(['.ts']))
        .filter((rel) => !EXCLUDED_TS_PREFIXES.some((prefix) => rel.startsWith(prefix)))
        .filter((rel) => !/\.d\.ts$/i.test(rel))
        .sort();

    const conflicts = [];
    const orphans = [];
    const standalonePrefabs = [];
    const ellipseMasks = [];
    let maskOwnedGraphicsCount = 0;

    for (const rel of prefabFiles) {
        const text = fs.readFileSync(path.join(root, rel), 'utf8');
        if (!text.includes('cc.Graphics') && !text.includes('cc.Mask')) continue;
        let arr;
        try {
            arr = JSON.parse(text);
        } catch {
            continue;
        }
        if (!Array.isArray(arr)) continue;

        const attachedByNode = new Map();
        arr.forEach((obj, idx) => {
            if (obj && obj.__type__ === 'cc.Node' && Array.isArray(obj._components)) {
                const set = new Set();
                for (const ref of obj._components) {
                    if (ref && typeof ref.__id__ === 'number') set.add(ref.__id__);
                }
                attachedByNode.set(idx, set);
            }
        });

        arr.forEach((obj, idx) => {
            if (!obj) return;
            if (obj.__type__ === 'cc.Mask' && obj._type === 1) {
                const nid = obj.node && typeof obj.node.__id__ === 'number' ? obj.node.__id__ : -1;
                const attached = attachedByNode.get(nid);
                if (attached && attached.has(idx)) {
                    ellipseMasks.push({ file: rel, nodePath: nodePathOf(arr, nid) });
                }
                return;
            }
            if (obj.__type__ !== 'cc.Graphics') return;
            const nid = obj.node && typeof obj.node.__id__ === 'number' ? obj.node.__id__ : -1;
            const attached = attachedByNode.get(nid);
            const nodePath = nodePathOf(arr, nid);
            if (!attached || !attached.has(idx)) {
                orphans.push({ file: rel, nodePath, index: idx });
                return;
            }
            const compTypes = [...attached]
                .map((cid) => arr[cid] && arr[cid].__type__)
                .filter(Boolean);
            const conflicting = compTypes.filter((type) => UI_RENDERER_TYPES.has(type));
            if (conflicting.length > 0) {
                conflicts.push({ file: rel, nodePath, withTypes: conflicting });
            }
            if (compTypes.includes('cc.Mask')) {
                maskOwnedGraphicsCount += 1;
            } else {
                standalonePrefabs.push({ file: rel, nodePath });
            }
        });
    }

    const tsUsages = [];
    const drawNewColors = [];

    for (const rel of tsFiles) {
        const raw = fs.readFileSync(path.join(root, rel), 'utf8');
        const stripped = stripComments(raw);
        if (!/\bGraphics\b/.test(stripped)) continue;
        const dynamicAdd = /\baddComponent\s*\(\s*Graphics\s*\)/.test(stripped);
        tsUsages.push({ file: rel, dynamicAdd });

        if (/Theme\.ts$/i.test(rel)) continue;
        const lines = stripped.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (!/\bnew\s+Color\s*\(/.test(line)) continue;
            if (/\.(?:fillColor|strokeColor)\s*=/.test(line) || /\bstroke\w*\s*\([^)]*new\s+Color\s*\(/.test(line)) {
                drawNewColors.push({ file: rel, line: i + 1, text: line.trim() });
            }
        }
    }

    return {
        conflicts,
        orphans,
        standalonePrefabs,
        ellipseMasks,
        maskOwnedGraphicsCount,
        tsUsages,
        drawNewColors,
    };
}

export function loadAllowlist(filePath = ALLOWLIST_PATH) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function checkGraphics(root = ROOT, allowlist = loadAllowlist()) {
    const scan = scanGraphics(root);
    const errors = [];
    const warnings = [];

    for (const c of scan.conflicts) {
        errors.push({
            code: 'G1',
            message: `${c.file} :: ${c.nodePath} 同节点同时挂载 cc.Graphics 与 ${c.withTypes.join(', ')}`,
        });
    }
    for (const o of scan.orphans) {
        errors.push({
            code: 'G1',
            message: `${o.file} :: ${o.nodePath} (idx=${o.index}) 残留未挂进 _components 的孤儿 cc.Graphics`,
        });
    }

    const allowedPrefabKeys = new Set(Object.keys(allowlist.prefabNodes || {}));
    const seenPrefabKeys = new Set();
    for (const item of scan.standalonePrefabs) {
        const key = `${item.file}::${item.nodePath}`;
        seenPrefabKeys.add(key);
        if (!allowedPrefabKeys.has(key)) {
            errors.push({
                code: 'G2',
                message: `未登记的新增 Prefab/Scene 独立 cc.Graphics：${key}`,
            });
        }
    }

    const allowedTsFiles = new Set(Object.keys(allowlist.tsFiles || {}));
    const seenTsFiles = new Set();
    for (const item of scan.tsUsages) {
        seenTsFiles.add(item.file);
        if (!allowedTsFiles.has(item.file)) {
            errors.push({
                code: 'G2',
                message: `未登记的新增 TS Graphics 依赖：${item.file}${item.dynamicAdd ? '（含动态 addComponent）' : ''}`,
            });
        }
    }

    for (const item of scan.drawNewColors) {
        errors.push({
            code: 'G3',
            message: `${item.file}:${item.line} Graphics 绘制路径禁止裸 new Color(...)：${item.text}`,
        });
    }

    const allowedEllipseKeys = new Set(Object.keys(allowlist.ellipseMasks || {}));
    const seenEllipseKeys = new Set();
    for (const item of scan.ellipseMasks) {
        const key = `${item.file}::${item.nodePath}`;
        seenEllipseKeys.add(key);
        if (!allowedEllipseKeys.has(key)) {
            errors.push({
                code: 'G4',
                message: `未登记的 GRAPHICS_ELLIPSE 头像 cc.Mask（应使用 CircleAvatar）：${key}`,
            });
        }
    }

    for (const key of allowedPrefabKeys) {
        if (!seenPrefabKeys.has(key)) {
            warnings.push({ code: 'G5', message: `白名单可收缩（Prefab 节点已清除）：${key}` });
        }
    }
    for (const file of allowedTsFiles) {
        if (!seenTsFiles.has(file)) {
            warnings.push({ code: 'G5', message: `白名单可收缩（TS 文件已清除）：${file}` });
        }
    }
    for (const key of allowedEllipseKeys) {
        if (!seenEllipseKeys.has(key)) {
            warnings.push({ code: 'G5', message: `白名单可收缩（椭圆 Mask 已清除）：${key}` });
        }
    }

    return { scan, errors, warnings };
}

function runCli(argv) {
    const cmd = argv[0] || 'check';
    if (cmd === 'audit') {
        const scan = scanGraphics(ROOT);
        if (argv.includes('--json')) {
            console.log(JSON.stringify(scan, null, 2));
            return 0;
        }
        console.log(
            `[graphics-guard] 独立 Prefab/Scene Graphics: ${scan.standalonePrefabs.length}, `
            + `Mask 附生: ${scan.maskOwnedGraphicsCount}, 椭圆 Mask: ${scan.ellipseMasks.length}, `
            + `TS 文件: ${scan.tsUsages.length} (动态 addComponent: ${scan.tsUsages.filter((x) => x.dynamicAdd).length}), `
            + `冲突: ${scan.conflicts.length}, 孤儿: ${scan.orphans.length}, 绘制 new Color: ${scan.drawNewColors.length}`,
        );
        return 0;
    }

    if (cmd !== 'check') {
        console.error(`[graphics-guard] 未知命令: ${cmd}`);
        return 2;
    }

    if (!fs.existsSync(ALLOWLIST_PATH)) {
        console.error(`[graphics-guard] 缺少白名单文件: ${ALLOWLIST_PATH}`);
        return 2;
    }

    const { scan, errors, warnings } = checkGraphics(ROOT, loadAllowlist(ALLOWLIST_PATH));
    if (warnings.length > 0) {
        for (const w of warnings) {
            console.warn(`[graphics-guard] WARN ${w.code}: ${w.message}`);
        }
    }
    if (errors.length > 0) {
        for (const e of errors) {
            console.error(`[graphics-guard] FAIL ${e.code}: ${e.message}`);
        }
        console.error(`[graphics-guard] 失败：${errors.length} 项违规`);
        return 1;
    }
    console.log(
        `[graphics-guard] PASS（Prefab/Scene 独立 ${scan.standalonePrefabs.length}，TS ${scan.tsUsages.length}，椭圆 Mask ${scan.ellipseMasks.length}，0 冲突，0 孤儿，0 绘制 new Color）`,
    );
    return 0;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
    process.exit(runCli(process.argv.slice(2)));
}
