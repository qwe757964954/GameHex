import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

/**
 * 推车（割草机）轮胎烟：素材落地口径 + 加载/装配/视图接线。
 *
 * 行为侧（帧序、落点、停车隐藏、随方向转烟）在 `zcds-resource-unit-preview.test.ts` 的
 * 「割草机移动中两侧轮胎烟按 10fps 循环」里；这里钉的是**静态资产与接线**，
 * 因为这两个坑都是零报错：
 *   1. `cp` 进 assets 只有图、没有 `.meta` ⇒ `loadDir` 静默返回空数组，烟就是不出现；
 *   2. 帧图若被导入成 `trimType: auto`，每帧裁切矩形不同 ⇒ 烟逐帧「跳」（画布被裁小）。
 */

const ROOT = join(__dirname, '..');
const SMOKE_DIR = 'assets/bundles/battle/image/effects/fx_smoke_wheel';

test('素材：轮胎烟落地 8 帧 PNG，每张都有 .meta 且不裁切', () => {
    const dir = join(ROOT, SMOKE_DIR);
    assert.ok(existsSync(dir), `序列帧目录必须存在：${SMOKE_DIR}`);
    const all = readdirSync(dir);
    const pngs = all.filter(name => name.endsWith('.png')).sort();
    assert.deepEqual(pngs, Array.from({ length: 8 }, (_, index) => `fx_smokeWheel_${index}.png`),
        '只许这一套 8 帧（加载器扫全目录按名排序，多一张就多播一帧）');
    for (const png of pngs) {
        // 🔴 只有图没有 meta 时，`loadDir` 会静默拿到空数组（烟不出现、一条日志都没有）。
        assert.ok(all.includes(`${png}.meta`), `${png} 缺 .meta（必须让编辑器导入一次）`);
        const meta = JSON.parse(readFileSync(join(dir, `${png}.meta`), 'utf8'));
        const frame = meta.subMetas?.f9941?.userData;
        assert.ok(frame, `${png} 的 meta 里没有 sprite-frame 子资源`);
        assert.equal(frame.trimType, 'none',
            '必须关裁剪：帧按整张 128 画布画，走 auto 会让每帧的裁切矩形不同 ⇒ 烟逐帧跳');
        assert.equal(frame.rawWidth, 128);
        assert.equal(frame.rawHeight, 128);
    }
});

test('接线：ArtPaths → Loader → PreparedResources → ZCGame → 渲染层 → 视图', () => {
    const artPaths = readFileSync(join(ROOT, 'assets/script/app/ArtPaths.ts'), 'utf8');
    assert.match(artPaths, /export const MOWER_SMOKE_ART_ROOT = `\$\{ART_ROOT\}\/effects\/fx_smoke_wheel`/,
        '路径真源落在 ArtPaths，别在 loader / 视图里另写一份');

    const loader = readFileSync(join(ROOT, 'assets/script/app/zcds/application/ZCGameLoader.ts'), 'utf8');
    assert.match(loader, /MOWER_SMOKE_ART_ROOT/, 'loader 要引 ArtPaths 的常量');
    assert.match(loader, /loadMowerSmokeFrames\(scope\)/, '首帧美术要真的去加载这 8 帧');
    assert.match(loader, /mowerSmokeFrames: await this\.loadMowerSmokeFrames\(scope, AssetPriority\.Deferred\)/,
        '渐进局（progressive）这 8 帧走 deferred 补，别指望首帧就有');

    const prepared = readFileSync(join(ROOT, 'assets/script/app/zcds/application/ZCGamePreparedResources.ts'), 'utf8');
    assert.match(prepared, /mowerSmokeFrames:\s*readonly SpriteFrame\[\]/, 'prepared 要有帧字段');

    const game = readFileSync(join(ROOT, 'assets/script/app/zcds/ZCGame.ts'), 'utf8');
    assert.match(game, /mowerSmokeFrames:\s*prepared\.mowerSmokeFrames/, 'ZCGame 要把它递给渲染层');

    const world = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCGameRenderWorld.ts'), 'utf8');
    assert.match(world, /view\.setMowerSmokeFrames\(this\.mowerSmokeFrames\)/, '建地块视图时要喂给视图');
    assert.match(world, /view\.setMowerSmokeFrames\(art\.mowerSmokeFrames\)/, 'deferred 到货后要重新注入');

    const view = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCHexView.ts'), 'utf8');
    assert.match(view, /setMowerSmokeFrames\(frames: readonly SpriteFrame\[\] \| null\)/, '视图要有注入入口');
    // 🔴 落点必须补 `−frame.offset`：车图 Sprite 是 TRIMMED（节点原点是裁切矩形中心），
    //    而烟雾帧是整张 128 画布 —— 直接放 (0,0) 会整体偏 3~4px。
    assert.match(view, /node\.setPosition\(-offsetX, -offsetY, 0\)/, '烟节点要按画布中心对齐');
    // 🔴 帧按 `extension_down` 烘焙 ⇒ 烟团在画布上半（车尾）。车一掉头必须转到前进方向的反侧，
    //    否则会变成「车往前冲、车头喷尾气」；角度真源是纯函数 `zcMowerSmokeAngle`。
    assert.match(view, /node\.setRotationFromEuler\(0, 0, zcMowerSmokeAngle\(directionX, directionY, flip\)\)/,
        '烟要按前进方向的反侧旋转（含车图镜像翻角）');
    assert.match(view, /this\.renderMowerSmoke\(frame, active, elapsed, directionX, directionY, flip\)/,
        '方向与镜像符号要传进 renderMowerSmoke');
    assert.match(view, /sprite\.sizeMode = Sprite\.SizeMode\.CUSTOM/, '烟 Sprite 按自定义尺寸画满 128 画布');
    assert.match(view, /sprite\.trim = false/, '烟 Sprite 关掉裁剪（帧与帧的裁切矩形不同会抖）');
});

test('接线：原地割草机间歇动画（3s 播 / 12s 冷却）走逐帧集合', () => {
    const util = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCGameViewUtil.ts'), 'utf8');
    assert.match(util, /export const ZC_MOWER_IDLE_PLAY_SECONDS = 3/);
    assert.match(util, /export const ZC_MOWER_IDLE_COOLDOWN_SECONDS = 12/);
    assert.match(util, /export function zcMowerIdlePlayElapsed\(elapsed: number\): number/);

    const view = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCHexView.ts'), 'utf8');
    assert.match(view, /hasIdleMower\(\): boolean/, '视图要暴露「这一格原地有割草机」给渲染层');
    assert.match(view, /renderMowerIdle\(now: number\): boolean/, '原地间歇动画的逐帧入口');
    assert.match(view, /const local = zcMowerIdlePlayElapsed\(now\)/);
    assert.match(view, /this\.renderMowerSmoke\(frame, true, local, 0, 0, flip\)/,
        '原地浓烟复用同一套烟帧与落点/角度规则（方向 0 ⇒ 不转向，烟在车顶上方飘起）');
    assert.match(view, /this\.iconSprite\.node\.setScale\(base \* \(1 \+ stretch\) \* flip, base \* \(1 - stretch\), 1\)/,
        '原地抖动与移动同口径：X 拉长 / Y 压扁，镜像符号乘在 X 最外层');

    const world = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCGameRenderWorld.ts'), 'utf8');
    assert.match(world, /view\.hasIdleMower\(\)\) this\.mowerIdleHexes\.add\(state\.id\)/,
        '静态刷新时登记原地割草机格');
    assert.match(world, /this\.renderMowerIdles\(frame\)/, 'renderDynamic 每帧推进原地割草机');
    assert.match(world, /view\.renderMowerIdle\(now\)/, '逐帧集合里调视图推进');
});
