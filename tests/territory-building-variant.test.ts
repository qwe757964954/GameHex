import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TERRITORY_BUILDING_BEFORE_ART, TERRITORY_BUILDING_HEIGHT_FIT_IDS, territoryBuildingBeforeArt, territoryBuildingHeightFit } from '../assets/script/app/territory/model/TerritoryBuildingVariant';
// `TerritoryStationPresentation` 运行时要 `cc.Color`（主题色）⇒ 走仓库既有沙盒加载器，
// **不**在测试进程里直接 import（`tmp/cc-shim.cjs` 没有 `Color`，会 `not a constructor`）。
import { loadTerritoryStationPresentation } from './helpers/territory-map-view-sandbox';

/**
 * 「关卡图标未通过前用 `territory_outpost_v1_before`，通过后用 `territory_outpost_v1`」
 * ——2026-12-11 用户口径；2026-12-14 第 218 批把两张图从**帐篷**换成**危险警示牌**
 * （用户：「用这两个图标替换现在的关卡图标，亮的旗子是通过后，灰的是通过前」）。
 *
 * 这条链不长，但有几个「静默错」的坑，本文件都钉住：
 *
 * ① **白名单必须显式**（`buildId → 未通过那张图`）。按 `buildType` 反推会撞上
 *    「同一类型多张图」（69006 / 69007 都是 6），表现为随机串图；
 *    而「遍历探测 `xxx_before` 是否存在」会给每张建筑图记一条加载失败日志。
 * ② **`passed` 漏传不报错**：默认值给 `false`（多数调用点是虚影 / 预告锚点，本就未通过），
 *    但战斗分支必须显式把 `claimed` 传进去，否则「打完了还挂着灰牌」。
 * ③ **归一系数按宽还是按高**：牌面宽高比 0.66（旧帐篷 1.09），按可见宽归一后屏上高
 *    139px（格面 90）⇒ 上下各压掉半格。`69004` 因此在 `TERRITORY_BUILDING_HEIGHT_FIT_IDS` 里。
 *
 * 另外两张图是**同画布同可见区**（都 128×128 正方形画布、可见区 63×95 居中）⇒ 换图不动几何：
 * 两张的 `buildSize`（1.1，见 §131）、`TERRITORY_BUILDING_LIFT_PX` 的 15px、气泡锚点高度全一致。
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

test('白名单：只有 69004 关卡警示牌有两态外观，其它 id 一律单图', () => {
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

/**
 * 2026-12-14 第 218 批：牌面换成细高的警示牌（可见区 63×95、宽高比 0.66，贴在 128×128 画布）。
 *
 * `applyIconPlacement` 的老口径是「可见宽统一到 84」——对这张图会把屏上高推到
 * `84 / (63/95) ≈ 127`，再乘 `buildSize` 1.1 到 **139**；而格面只有 90 高，
 * 上下各压掉半格，盖住邻格的银币图标和编号气泡。
 *
 * ⇒ 69004 进「按可见高归一」白名单：屏上 63×(84/95)×1.1 ≈ **61×92**，与旧帐篷（92×85）同量级。
 */
test('归一化：只有细高的 69004 警示牌按「可见高」归一（按宽会高 139px）', () => {
    assert.equal(territoryBuildingHeightFit(69004), true,
        '警示牌宽高比 0.66 ⇒ 必须按可见高归一');
    assert.deepEqual([...TERRITORY_BUILDING_HEIGHT_FIT_IDS], [69004],
        '白名单只登记「换图后长宽比明显偏离」的建筑，别当通用缩放旋钮（日常调大小是表的 buildSize）');
    // 近方形 / 横长的老图一律维持「按可见宽」：改口径会整体改掉它们的屏上高度。
    for (const id of [69001, 69003, 69022, 69023, 69024, 69025]) {
        assert.equal(territoryBuildingHeightFit(id), false, `${id} 仍按可见宽归一`);
    }
    assert.equal(territoryBuildingHeightFit(Number.NaN), false, '非法 id ⇒ false（不抛、不猜）');
});

test('磁盘：两张图都在，且同画布（换图不动几何）', () => {
    const after = `${BUILDING_DIR}/territory_outpost_v1.png`;
    // 暗版按白名单里的 resources 相对路径反推磁盘位置 —— 白名单写歪一个字，这里就红。
    const before = `assets/resources/${territoryBuildingBeforeArt(69004)}.png`;
    assert.equal(before, `${BUILDING_DIR}/territory_outpost_v1_before.png`);
    for (const file of [after, before, `${after}.meta`, `${before}.meta`]) {
        assert.ok(existsSync(file), `缺文件：${file}`);
    }
    assert.deepEqual(pngSize(before), { w: 128, h: 128 },
        '画布换尺寸 ⇒ 抬升 15 / 体量倍率 / 气泡锚点都要重算');
    assert.deepEqual(pngSize(before), pngSize(after), '两态必须同画布（源图 128×128）');
    // 可见区（trim 后）也必须是同一块：63×95 贴在 128 画布中央 ⇒ trimX 32 / trimY 16。
    // 两张只要差 1px，「换图」就会跳位 —— 而跳位在游戏里看不出是 meta 的问题。
    for (const file of [`${after}.meta`, `${before}.meta`]) {
        const meta = JSON.parse(readFileSync(file, 'utf8'));
        const frame = meta.subMetas.f9941.userData;
        assert.deepEqual(
            [frame.trimX, frame.trimY, frame.width, frame.height, frame.rawWidth, frame.rawHeight],
            [32, 16, 63, 95, 128, 128],
            `${file} 的 spriteFrame 可见区必须是 63×95 居中贴在 128×128 画布（第 218 批）`,
        );
        // 内容贴在 (32,16) ⇒ 可见中心比画布中心偏右 0.5 / 偏下 0.5，由 offset 反向补偿。
        assert.deepEqual([frame.offsetX, frame.offsetY], [-0.5, 0.5],
            `${file} 的 trim 偏移必须被 offset 补偿掉（否则图标整体偏半个像素）`);
    }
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
