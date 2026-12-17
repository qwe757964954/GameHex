import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { pngSize } from '../tools/verify/auto_atlas_capacity.mjs';

const ASSETS = 'assets';

const toPosix = (path: string) => path.replace(/\\/g, '/');

function listDirs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const abs = join(dir, entry.name);
        out.push(toPosix(abs));
        listDirs(abs, out);
    }
    return out;
}

const dirs = listDirs(ASSETS);
const filesOf = new Map<string, string[]>();
const atlasDirs = new Set<string>();
const pngDirs: string[] = [];

for (const dir of dirs) {
    const files = readdirSync(dir);
    filesOf.set(dir, files);
    for (const name of files) {
        if (!name.endsWith('.pac.meta')) continue;
        try {
            const meta = JSON.parse(readFileSync(join(dir, name), 'utf8')) as { importer?: string };
            if (meta.importer === 'auto-atlas') atlasDirs.add(dir);
        } catch {
        }
    }
    if (files.some((name) => name.endsWith('.png'))) pngDirs.push(dir);
}

function covered(dir: string): boolean {
    let cursor = dir;
    while (cursor && cursor !== ASSETS) {
        if (atlasDirs.has(cursor)) return true;
        const cut = cursor.lastIndexOf('/');
        if (cut < 0) break;
        cursor = cursor.slice(0, cut);
    }
    return false;
}

const KNOWN_NON_ATLAS_DIRS: ReadonlySet<string> = new Set([
    'assets/bundles/bigmap/image',
    'assets/bundles/battle/image',
    'assets/bundles/main-pages/image/carddetail_bg',
    'assets/bundles/battle/units/projectiles/全屏特效_水浪',
    'assets/bundles/battle/units/projectiles/急冻瓜_冰山陨落',
    'assets/bundles/battle/units/projectiles/战士通用剑气',
]);

function isSpineTree(dir: string): boolean {
    let cursor = dir;
    while (cursor && cursor !== ASSETS) {
        const files = filesOf.get(cursor) ?? [];
        const hasSkeleton = files.some((name) => name.endsWith('.skel'));
        const hasAtlas = files.some((name) => name.endsWith('.atlas') || name.endsWith('.atlas.txt') || name.endsWith('.txt'));
        if (hasSkeleton && hasAtlas) return true;
        const cut = cursor.lastIndexOf('/');
        if (cut < 0) break;
        cursor = cursor.slice(0, cut);
    }
    return false;
}

test('T1 每个散图目录树都在某份 auto-atlas 覆盖内（Spine 与已登记大图/全屏特效除外）', () => {
    const uncovered = pngDirs.filter((dir) => !covered(dir));
    const violations = uncovered.filter(
        (dir) => !dir.startsWith('assets/resources/skel/')
            && dir !== 'assets/resources/image'
            && !isSpineTree(dir)
            && !KNOWN_NON_ATLAS_DIRS.has(dir),
    );
    assert.deepEqual(violations, [], '这些碎图目录没有任何 auto-atlas 覆盖：漏配 pac 引擎零报错，构建期也不会提醒');

    assert.equal(
        uncovered.filter((dir) => dir === 'assets/resources/image').length,
        1,
        'image 根目录不应成为散图落点',
    );
    const imageRootPngs = (filesOf.get('assets/resources/image') ?? []).filter((name) => name.endsWith('.png'));
    assert.ok(imageRootPngs.length > 0, 'image 根目录应保留独立大图，不应空置');
    for (const name of imageRootPngs) {
        const size = pngSize(join('assets/resources/image', name));
        assert.ok(size.w > 1024 || size.h > 1024,
            `image 根下的 ${name} 只有 ${size.w}x${size.h}，普通碎图应归入子目录分类并进图集`);
    }
});

test('T2 严禁父子目录同时放 pac（子目录贴图会被重复打包）', () => {
    const nested = [...atlasDirs].filter((dir) => {
        let cursor = dir;
        while (true) {
            const cut = cursor.lastIndexOf('/');
            if (cut < 0) return false;
            cursor = cursor.slice(0, cut);
            if (cursor === ASSETS || cursor.length < ASSETS.length) return false;
            if (atlasDirs.has(cursor)) return true;
        }
    });
    assert.deepEqual(nested.sort(), [], '父子同放 pac 会让同一批图重复进两张图集');
});

test('T3 image 与 icons 根目录禁止放图集', () => {
    const rootLevel = [...atlasDirs]
        .filter((dir) => dir.endsWith('/image') || dir.endsWith('/icons'))
        .sort();
    assert.deepEqual(rootLevel, [], '图集应放在 image/ 或 icons/ 的分类目录内');
});
