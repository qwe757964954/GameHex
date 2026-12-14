import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TERRITORY_BUILDING_BEFORE_ART, territoryBuildingBeforeArt } from '../assets/script/app/territory/model/TerritoryBuildingVariant';
// `TerritoryStationPresentation` 运行时要 `cc.Color`（主题色）⇒ 走仓库既有沙盒加载器，
// **不**在测试进程里直接 import（`tmp/cc-shim.cjs` 没有 `Color`，会 `not a constructor`）。
import { loadTerritoryStationPresentation } from './helpers/territory-map-view-sandbox';

/**
 * 「关卡图标未通过前用 `territory_outpost_v1_before`，通过后用 `territory_outpost_v1`」
 * ——2026-12-11 用户口径（附两张同画布的暗 / 亮帐篷图）。
 *
 * 这条链不长，但有两个「静默错」的坑，本文件都钉住：
 *
 * ① **白名单必须显式**（`buildId → 未通过那张图`）。按 `buildType` 反推会撞上
 *    「同一类型多张图」（69006 / 69007 都是 6），表现为随机串图；
 *    而「遍历探测 `xxx_before` 是否存在」会给每张建筑图记一条加载失败日志。
 * ② **`passed` 漏传不报错**：默认值给 `false`（多数调用点是虚影 / 预告锚点，本就未通过），
 *    但战斗分支必须显式把 `claimed` 传进去，否则「打完了还挂着暗帐篷」。
 *
 * 另外两张图是**同尺寸同可见框**（都 212×212、可见框 27,34,185,179）⇒ 换图不动几何：
 * `TERRITORY_BUILDING_LIFT_PX` 的 15px、`buildSize`（1.1，见 §131）、气泡锚点高度全照旧。
 * 下面的尺寸断言就是这条前提的守卫（美术换不等高的图时必须先看见它红）。
 */

const BUILDING_DIR = 'assets/resources/image/territory/buildings';
const PAGE_ASSETS = 'assets/script/app/territory/application/TerritoryPageAssets.ts';
const PRESENTATION = 'assets/script/app/territory/view/TerritoryStationPresentation.ts';

/** 直接从 PNG 的 IHDR 读宽高（不依赖任何图像库）。 */
function pngSize(file: string): { w: number; h: number } {
    const buf = readFileSync(file);
    assert.equal(buf.readUInt32BE(12), 0x49484452, `${file} 不是 PNG（缺 IHDR）`);
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const FRAME_BEFORE = { name: 'before' };
const FRAME_AFTER = { name: 'after' };

/** 只在乎「选了哪张帧」的站点：`buildingId` 用字符串（地图 JSON 里就是字符串）。 */
function siteWith(buildingId: string): { type: string; buildingId: string } {
    return { type: 'stage', buildingId };
}

/** `stationIconOf` 只读 `build*` 四张表 + `art.stage` 兜底，其余字段给 null 即可。 */
function artWith(before: Map<number, unknown>, after: Map<number, unknown>): Record<string, unknown> {
    return {
        buildFrames: after,
        buildBeforeFrames: before,
        stage: FRAME_AFTER,
        tileLocked: null,
        tileCleared: null,
        lockIcon: null,
        frameBoss: null,
        frameStage: null,
        frameAsyncPvp: null,
        frameChest: null,
        start: null,
        boss: null,
        asyncPvp: null,
        fixedResource: null,
        randomResource: null,
        randomSilverIcon: null,
        bonus: null,
        background: null,
    };
}

test('白名单：只有 69004 据点帐篷有两态外观，其它 id 一律单图', () => {
    // 值是 **resources 相对路径**（与 build.json 的 buildresource 同一种写法），
    // 不是磁盘路径 —— 磁盘那一份由下面「磁盘」用例按 `assets/resources/` 前缀核。
    assert.equal(territoryBuildingBeforeArt(69004),
        'image/territory/buildings/territory_outpost_v1_before',
        '未通过那张必须是 buildings 目录下的 `territory_outpost_v1_before`');
    // 同一类型下的其它建筑不能上这张表（69006/69007 都是 6，按类型反推必串图）。
    for (const id of [69001, 69002, 69003, 69005, 69006, 69007, 69020, 69021]) {
        assert.equal(territoryBuildingBeforeArt(id), null, `${id} 不该有「未通过」变体`);
    }
    assert.equal(territoryBuildingBeforeArt(Number.NaN), null, '非法 id ⇒ null（不抛、不猜）');
    assert.deepEqual(Object.keys(TERRITORY_BUILDING_BEFORE_ART), ['69004'],
        '白名单只放真正的两态建筑；往里加 id 前先确认磁盘上真有 `_before` 兄弟图');
});

test('磁盘：两张图都在，且同画布（换图不动几何）', () => {
    const after = `${BUILDING_DIR}/territory_outpost_v1.png`;
    // 暗版按白名单里的 resources 相对路径反推磁盘位置 —— 白名单写歪一个字，这里就红。
    const before = `assets/resources/${territoryBuildingBeforeArt(69004)}.png`;
    assert.equal(before, `${BUILDING_DIR}/territory_outpost_v1_before.png`);
    for (const file of [after, before, `${after}.meta`, `${before}.meta`]) {
        assert.ok(existsSync(file), `缺文件：${file}`);
    }
    assert.deepEqual(pngSize(before), { w: 212, h: 212 }, '暗版换画布 ⇒ 抬升 15 / 体量倍率 / 气泡锚点都要重算');
    assert.deepEqual(pngSize(before), pngSize(after), '两态必须同画布（源图 212×212）');
    assert.notEqual(readFileSync(before).toString('base64'), readFileSync(after).toString('base64'),
        '两张图内容必须不同（否则「换图」是假的）');
});

test('stationIconOf：未通过画暗版，通过画原图，暗版缺帧退回原图', () => {
    const { stationIconOf } = loadTerritoryStationPresentation() as {
        stationIconOf: (site: unknown, stage: unknown, art: unknown, passed?: boolean) => unknown;
    };
    const before = new Map<number, unknown>([[69004, FRAME_BEFORE]]);
    const after = new Map<number, unknown>([[69004, FRAME_AFTER]]);
    const art = artWith(before, after);

    assert.equal(stationIconOf(siteWith('69004'), null, art), FRAME_BEFORE,
        '默认（未传 passed）= 未通过 ⇒ 暗版');
    assert.equal(stationIconOf(siteWith('69004'), null, art, false), FRAME_BEFORE,
        '显式 false 同理');
    assert.equal(stationIconOf(siteWith('69004'), null, art, true), FRAME_AFTER,
        '已通过 ⇒ 原图');

    // 暗版缺帧（老产物 / 加载失败）：不画空白，退回原图。
    assert.equal(stationIconOf(siteWith('69004'), null, artWith(new Map(), after)), FRAME_AFTER,
        '暗版取不到 ⇒ 退回原图（不能变空）');
    // 天然单态建筑：passed 传什么都不影响。
    const single = artWith(new Map(), new Map<number, unknown>([[69023, FRAME_AFTER]]));
    assert.equal(stationIconOf(siteWith('69023'), null, single), FRAME_AFTER);
    assert.equal(stationIconOf(siteWith('69023'), null, single, true), FRAME_AFTER);
});

test('链路：暗版从表 → 加载 → 美术包 → 站点渲染逐段接通', () => {
    const assets = readFileSync(PAGE_ASSETS, 'utf8');
    assert.ok(assets.includes("import { territoryBuildingBeforeArt } from '../model/TerritoryBuildingVariant';"),
        '加载器必须问那张白名单（不许在加载器里再抄一份 id）');
    assert.ok(assets.includes('const beforeArt = territoryBuildingBeforeArt(row.buildId);'),
        '逐行按 buildId 取未通过那张图');
    // 🔴 buildresource 已经是完整 resources 路径 ⇒ 必须过 `spriteFramePathOf`（幂等），
    // 不能再套 `spriteFramePath(TERRITORY_BUILDING_ART_ROOT, …)`（会拼出双层目录，报
    // `Bundle resources doesn't contain …`，不是 404）。
    assert.ok(assets.includes('loadFrame(assets, spriteFramePathOf(beforeArt)).then((frame) => {'),
        '暗版要与 buildresource 同一把拼路径的口径');
    assert.ok(assets.includes('buildBeforeFrames: buildAssets.beforeFrames'),
        '美术包必须把暗版表交给视图（漏了就是恒亮版，零报错）');

    const presentation = readFileSync(PRESENTATION, 'utf8');
    assert.ok(presentation.includes('const before = art.buildBeforeFrames?.get(buildingId);'),
        '取图顺序：未通过先问暗版');
    assert.ok(presentation.includes('stationIconOf(site, stage, input.art, claimed)'),
        '战斗分支必须显式传 `claimed`（漏传 = 通关后还挂着暗帐篷）');
});
