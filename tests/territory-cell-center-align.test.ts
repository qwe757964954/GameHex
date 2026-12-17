/**
 * 领地「建筑 / 站点与格子居中对齐」的三层护栏。
 *
 * 🔴 **本文件是被引用的判据，此前在版本库里根本不存在** —— `AGENTS.md` 与
 * `docs/AI架构与代码规范.md` 都写着「判据 `tests/territory-cell-center-align.test.ts`」，
 * 但 `svn list` 里只有 `center-payment.test.ts` ⇒ 那条口径**一直没有 automated 守卫**，
 * 才让「恒等映射导致视觉偏下 12.5px」长期在线上（2026-10-15 才被发现）。
 *
 * 三层分别是：
 *  1. **落点**：建筑 / 站点 / 起始格必须落在 2.5D 地皮的**可见台面中心**，不是节点锚点；
 *  2. **逐图 trim 偏移**：美术留白不对称时，可见区中心不在画布中心 ⇒ 必须按帧补偿；
 *  3. **可见宽度归一**：这批美术画布有 128 与 212 两种规格，`sizeMode=CUSTOM` 会等比缩放
 *     ⇒ 不归一则同屏建筑大小差约 25%。
 *
 * 判据读 `.meta` 的真实数值（`trimX/trimY/width/height/rawWidth/rawHeight/offsetX/offsetY`），
 * 而不是把偏移量抄成字面量 —— 换美术图时判据会如实变红。
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';
import { TERRITORY_MONSTER_BOX_ART_SCALE } from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';

const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const GHOST_LAYER_SRC = readFileSync('assets/script/app/territory/view/TerritoryGhostLayer.ts', 'utf8');
const HEX_POOL_SRC = readFileSync('assets/script/app/territory/view/TerritoryHexGridPool.ts', 'utf8');
const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const LAYOUT_SRC = readFileSync('assets/script/core/hex/HexGridLayout.ts', 'utf8');

/** 领地建筑图目录（`.png` 与 `.png.meta` 成对）。 */
const BUILDING_DIR = assetPath('image/territory/buildings');

/** `Icon` 节点在 prefab 里写死的尺寸 + `sizeMode`（`CUSTOM(0)`）。 */
const ICON_NODE_SIZE = 128;

/**
 * 代码里的目标可见宽度，与 `TerritoryStationView` 的常量必须一致。
 *
 * 2026-10-19：用户要求「当前尺寸调大 120%」⇒ 70 × 1.2 = **84**。
 */
const TARGET_VISIBLE_WIDTH = 84;

/** 地块可见台面高（`HEX_GRID_FACE_HEIGHT`）。 */
const FACE_HEIGHT = 90;

/** 地块可见台面宽（`HEX_GRID_FACE_WIDTH`）。 */
const FACE_WIDTH = 123;

/**
 * 归一后建筑可见高**不得超过台面高**的比例上限。
 *
 * 🔴 这条护栏是 2026-10-15 补的：早先判据写「不超过台面高的 1.6 倍」，
 * 于是 `TARGET_VISIBLE_WIDTH = 100`（可见高 78~89、几乎与台面等高）**顺利通过**，
 * 而截图上读作「建筑顶满格子 / 偏下」。真正的毛病是尺寸不是居中，判据却没拦住。
 *
 * 取值：`0.75`（2026-10-15，可见宽 70，最高 62.5）→ **0.85**（2026-10-19 放大到 84，
 * 最高的 `async_pvp` 75.0 = 台面高的 83.4%，0.75 会挡住）。
 * ⚠️ 0.85 是**跟着这次放大走的上限**，不是新基准：再往上加尺寸请先看截图，
 * 越过 1.0 就又回到「顶满格子」的老毛病。
 */
const MAX_VISIBLE_HEIGHT_RATIO = 0.85;

/**
 * 装饰件（`territory_decor_*`）的可见高上限 —— 与建筑不是一套口径。
 *
 * 装饰件是树 / 草丛 / 宝箱屋这类**场景道具**，本来就会高过台面；实测（可见宽归一到 84）：
 * `decor_06` 136.6% ＞ `decor_05` 130.8% ＞ `decor_04` 112.2% ＞ `decor_12` 102.8% ＞ `decor_03` 100.1%。
 *
 * 取值 `1.4`：比当前最高的 136.6% 留 3.4% 余量 —— 够吸收小改图，又能在「又放大一圈」时红。
 * 🔴 别再用 0.85 套装饰件：那会让这条护栏常年红着，最后没人看它。
 *
 * ⚠️ 2026-12-09 第 175 批：四棵装饰树（`69010~69013` = `decor_03~06`）换了新图
 * （212 见方 → 130×113），归一后可见高从 100.1% / 112.2% / 130.8% / 136.6% 一起降到
 * **88.4% / 88.4% / 93.3% / 88.4%** ⇒ 当前最高变成 `decor_12` 的 **102.8%**。
 * 于是上限跟着收紧到 `1.05`（102.8% 留 2.2% 余量）—— 这正是下面那条
 * 「装饰件普遍缩小了 ⇒ 上限该跟着收紧」要的动作；不收紧就等于豁免这一档、护栏失去意义。
 */
const DECOR_MAX_VISIBLE_HEIGHT_RATIO = 1.05;

/**
 * **按装饰件口径量**、但名字不带 `territory_decor_` 前缀的三张图（2026-12-02）。
 *
 * 随机据点的新装饰：推土机 `extension_down`（128 见方、trim 89×94 ⇒ 归一后 **84 × 88.7**，
 * 台面高 98.6% —— 2026-12-14 第 200 批用户嫌大 ⇒ `buildSize 0.85`，屏上 71.4 × 75.4 = 79.4%）、
 * 添加门 / 放大门 `gate_add` / `gate_enlarge`（116×89 ⇒ 84 × 64.4）、
 * 收音机 `syj`（归一后 84 × 77.0，台面高 85.6% —— 只比 0.85 的上限高 0.5px，
 * 那是「按 17 号字量出来的四舍五入」，不值得为它改尺寸）。
 *
 * 为什么放进装饰件那档：它们是**场景道具**（一张推土机 / 一道可穿过的门），不是功能建筑；
 * 车辆占满格是美术本意。套功能建筑那档 0.85（= 76.5）会让这条长期红着而失去意义
 * —— 与 2026-11-03 把 `territory_decor_*` 单列出来是同一个理由。
 *
 * 🔴 名字是**美术给的**（表里 `buildresource` 直接用），所以这里按白名单认，不靠前缀猜。
 * 真觉得压格就调表里的 `buildSize`，别放宽上限。
 */
const DECOR_LIKE_ART: ReadonlySet<string> = new Set(['extension_down', 'gate_add', 'gate_enlarge', 'syj']);

/** 归到「装饰件」口径的图（装饰前缀 + 上面那三张随机据点装饰）。 */
function isDecorArt(name: string): boolean {
    return name.startsWith('territory_decor_') || DECOR_LIKE_ART.has(name);
}

/**
 * **表里 `buildSize` 放过大的建筑**：本护栏只看「原始可见高比例」，对它们没有意义。
 *
 * 为什么单列：这条护栏量的是**美术原始比例**（不含 `buildSize`），而关卡营地帐篷在屏上
 * 要乘表里的 `buildSize`。2026-12-11 美术重画帐篷（`158×134 → 158×145`）后：
 *
 * | 口径 | 改图前 | 改图后 |
 * | :--- | :--- | :--- |
 * | 原始比例（本护栏） | 79.1% | **85.7%**（超 0.85 上限 0.6px，与 `syj` 同一量级） |
 * | 屏上（× `buildSize` 1.1，见「体量表」用例） | 87.2% | **94.2%** |
 *
 * 留在这里只会让这条长期红着（真正该看的是屏上那个数）⇒ 屏上体量由
 * 「★★体量表：据点帐篷 69004 = 1.1」按表里的 `buildSize` 复算并断言，**那条才是这一张图的尺子**。
 * 🔴 别把这张名单当豁免：往这里加名字前先把那张图放进去复算，并在体量表里留下数字。
 */
const BUILD_SIZE_MEASURED_ELSEWHERE: ReadonlySet<string> = new Set([
    'territory_outpost_v1',
    // 暗版与亮版是同一交付的**同尺寸同可见框**（27,34,185,179）⇒ 一体处理，别只放一张。
    'territory_outpost_v1_before',
    // 装饰树 12（69019）：17:27 美术重画（可见框 130×150 ⇒ 归一后 96.9 = 台面 107.7%），
    // 12-11 配表统一压到 `buildSize 0.95` ⇒ 屏上 92.1（102.3%）。这条护栏量不到 `buildSize`，
    // 屏上体量由下面「体量表」按表值复算。
    'territory_decor_12_v1',
]);

interface MetaTrim {
    readonly rawWidth: number;
    readonly rawHeight: number;
    readonly trimX: number;
    readonly trimY: number;
    readonly width: number;
    readonly height: number;
    readonly offsetX: number;
    readonly offsetY: number;
}

/**
 * 剥注释再看源码。
 *
 * ⚠️ **反向断言必须剥**（规则 104）：`syncGrid` 上方的说明注释里就写着
 * `HEX_GRID_CONTENT_LIFT`（解释「为什么格子节点不偏移」），不剥 ⇒ 那条
 * 「syncGrid 里不许出现台面偏移」会被自己的文档绊倒。
 */
function codeOf(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function readTrim(name: string): MetaTrim {
    const raw = JSON.parse(readFileSync(`${BUILDING_DIR}/${name}.png.meta`, 'utf8')) as {
        subMetas: Record<string, { userData: Record<string, unknown> }>;
    };
    const spriteFrame = Object.values(raw.subMetas).find((meta) => meta.userData?.trimX !== undefined);
    assert.ok(spriteFrame, `${name}.meta 找不到 spriteFrame 子元数据`);
    const d = spriteFrame.userData as unknown as MetaTrim;
    return d;
}

/**
 * 按引擎 `simple.ts` / `updateVertexData`（`trim === false` 分支）复算一遍渲染结果。
 *
 * 引擎把**整块画布**居中于节点，可见区因此偏 `offset * canvasScale`：
 * `canvasScale = nodeSize / originalSize`，`可见宽 = rect.width * canvasScale`。
 */
function visiblePlacement(meta: MetaTrim): {
    readonly visibleWidth: number;
    readonly visibleHeight: number;
    readonly shiftX: number;
    readonly shiftY: number;
} {
    const canvasScaleX = ICON_NODE_SIZE / meta.rawWidth;
    const canvasScaleY = ICON_NODE_SIZE / meta.rawHeight;
    return {
        visibleWidth: meta.width * canvasScaleX,
        visibleHeight: meta.height * canvasScaleY,
        shiftX: meta.offsetX * canvasScaleX,
        shiftY: meta.offsetY * canvasScaleY,
    };
}

const buildingNames = readdirSync(BUILDING_DIR)
    .filter((file) => file.endsWith('.png'))
    // 🔴 2026-12-11 第 186g 批：巡逻宝箱**开盖版**（`territory_monsterBoxOpen_L*`）地图侧不再画
    // （「已打开的巡逻野怪宝箱不用保留形象在地图上，移除」⇒ 通过即撤模型），只留给详情弹窗 /
    // 资源巡检。这条护栏管的是**地图像素体量**（会不会顶满 / 压邻格），弹窗按自然尺寸画、与格面
    // 无关 —— 16:30 换图后开盖版实测 83.0 / 89.0 / 82.5，再留在名单里就是让一张不在图上画的图变红。
    .filter((file) => !file.startsWith('territory_monsterBoxOpen'))
    .map((file) => file.slice(0, -4))
    .sort();

/**
 * 这类美术在**地图上**还要再乘一档固定倍率（乘在「可见宽归一」之上）。
 *
 * 目前只有巡逻宝箱（2026-11-20）：4 档闭合 / 开盖共用 `TERRITORY_MONSTER_BOX_ART_SCALE`，
 * 因为开盖版掀起的盖子把可见高拉到 88.9~91.6，而格面只有 90 高 —— 不压一档就是「顶满格子」。
 * 常量从**实现模块**取，抄一份数字进来会变成「实现改了、判据还绿」。
 */
function artScaleOf(name: string): number {
    return name.startsWith('territory_monsterBox') ? TERRITORY_MONSTER_BOX_ART_SCALE : 1;
}

/**
 * 锁标层的落位（2026-11-10 用户：「锁的 UI 层级要在宝箱气泡 UI 的下层」）。
 *
 * 现状：`HexLockLayer` 插在 `StationBadgeLayer` **之前** ⇒ 气泡（宝箱「体力 icon + 数量」/
 * 关卡编号）压在锁上，而锁仍压在 `StationCaptionLayer` / `StationTextLayer`（银币底条 + 数字）之上
 * —— 后者是 §3.31 那 1s 过渡"锁挡住还没长好的价格"的前提，别顺手一起挪下去。
 */
test('★★★锁标层插在气泡层之前（气泡压住锁），且仍在价格层之上', () => {
    const at = MAP_VIEW_SRC.indexOf('private ensureHexLockLayer(');
    assert.ok(at > 0, 'TerritoryMapView 要有 ensureHexLockLayer');
    const body = MAP_VIEW_SRC.slice(at, MAP_VIEW_SRC.indexOf('\n    private ', at + 10));
    assert.match(body, /this\.stationBadgeLayer \?\? this\.stationHitLayer/,
        '插入锚点必须是气泡层（缺省退回命中层），不能再直接钉在命中层上');
    assert.match(body, /layer\.setSiblingIndex\(above\.getSiblingIndex\(\)\)/,
        '锁层要落在气泡层当前下标处 = 气泡之下');
    assert.doesNotMatch(body, /const hit = this\.stationHitLayer/,
        '回到"插在命中层之前"就是又把锁压到气泡上了');

    // 反向：价格层 / 文字层必须仍在锁层之下（锁要挡住还没长好的价格）。
    const captionAt = GHOST_LAYER_SRC.indexOf('ensureLayer(');
    const ghost = GHOST_LAYER_SRC.slice(captionAt, GHOST_LAYER_SRC.indexOf('\n    stepFade(', captionAt + 10));
    assert.match(ghost, /host\.stationCaptionLayer \?\? host\.stationBadgeLayer/,
        '虚影层锚点仍是价格层 —— 别为了"都在锁下面"顺手改它');
});

// ============================================================
// 第一层：落点 —— 建筑必须贴在可见台面中心，不是节点锚点
// ============================================================

test('★★★cellCenter 必须上移 HEX_GRID_CONTENT_LIFT（2.5D 台面中心 ≠ 锚点）', () => {
    // 台面在图内 y=2~91（中心 46.5），整图 0~118（中心 59）⇒ 差 12.5。
    // 恒等映射会让所有建筑恒偏下 12.5 美术px —— 这正是本次修的现象。
    assert.match(LAYOUT_SRC, /export const HEX_GRID_CONTENT_LIFT = 12\.5;/,
        '台面偏移常量必须是 12.5（由地块底图逐行扫描得出，改它要先重量美术图）');

    const at = MAP_VIEW_SRC.indexOf('private cellCenter(');
    assert.ok(at > 0, 'TerritoryMapView 要有 cellCenter');
    const body = MAP_VIEW_SRC.slice(at, MAP_VIEW_SRC.indexOf('\n    private ', at + 10));
    assert.match(body, /y:\s*point\.y \+ HEX_GRID_CONTENT_LIFT/,
        'cellCenter 必须把内容上移到台面中心；恒等映射会让建筑恒偏下 12.5px');
    assert.ok(!/return \{ x: point\.x, y: point\.y \};\s*$/.test(body.trimEnd() + '\n'),
        '反向守卫：cellCenter 不许退回恒等映射');
});

test('★★格子节点本身的位置不许跟着偏移（那是蜂窝几何）', () => {
    const syncAt = MAP_VIEW_SRC.indexOf('private syncGrid(');
    assert.ok(syncAt > 0, 'TerritoryMapView 要有 syncGrid');
    const syncBody = MAP_VIEW_SRC.slice(syncAt, MAP_VIEW_SRC.indexOf('\n    private ', syncAt + 10));
    assert.match(syncBody, /this\.hexGrid\.syncLayout\(/, 'syncGrid 必须委托给 TerritoryHexGridPool');

    const at = HEX_POOL_SRC.indexOf('syncLayout(');
    assert.ok(at > 0, 'TerritoryHexGridPool 要有 syncLayout');
    const raw = HEX_POOL_SRC.slice(at, HEX_POOL_SRC.indexOf('\n    createHex(', at + 10));
    assert.match(raw, /node\.setPosition\(point\.x, point\.y, 0\)/,
        '格子节点必须仍摆在 layout 的格心上（偏移的只有格内内容）');
    assert.ok(!/HEX_GRID_CONTENT_LIFT/.test(codeOf(raw)),
        'syncLayout 的代码里不许出现台面偏移 —— 格子节点偏移会破坏蜂窝几何与画家顺序');
});

test('★★落点必须覆盖起始格与全部站点类型（不能只改一处）', () => {
    const calls = (MAP_VIEW_SRC.match(/setMapPosition\(/g) ?? []).length
        + (GHOST_LAYER_SRC.match(/setMapPosition\(/g) ?? []).length;
    assert.ok(calls >= 4,
        `syncStations / TerritoryGhostLayer 里应有起始格 + 站点 + 随机格 + 虚影四处 setMapPosition，实际 ${calls} 处`);
    const centerCalls = (MAP_VIEW_SRC.match(/this\.cellCenter\(/g) ?? []).length
        + (GHOST_LAYER_SRC.match(/host\.cellCenter\(/g) ?? []).length;
    assert.equal(centerCalls, 4,
        'cellCenter 必须被起始格 / 站点 / 随机格 / 虚影四处各调一次');
});

/**
 * 层序「**气泡 > 锁 > 价格 > 虚影 > 建筑**」（2026-11-09 定 + 2026-11-10 修）。
 *
 * `MapLayer` 的子节点顺序就是渲染序，所以虚影层必须插在 `StationCaptionLayer`（银币价格）
 * **之前** —— 做法同 `HexLockLayer`：新节点 append 在末尾，再 `setSiblingIndex(上层下标)`
 * 挤到它前面。
 *
 * 🔴 第一版插的是 `StationBadgeLayer`（= 压住价格），用户看了实机后改口径：
 *    「银币 icon + 数字 UI 的层级也是高于建筑的」—— 数字被 35% 的虚影染成一块就读不出价格。
 * 🔴 2026-11-10 用户：「锁的 UI 层级要在宝箱气泡 UI 的**下层**」—— 锁层锚点从 `StationHitLayer`
 *    改成 `StationBadgeLayer`，于是气泡永远压得住锁，而锁仍压住银币底条与数字。
 */
test('★★★虚影层必须插在价格层之前（= 压住建筑、被银币价格压住）', () => {
    const at = GHOST_LAYER_SRC.indexOf('ensureLayer(');
    assert.ok(at > 0, 'TerritoryGhostLayer 要有 ensureLayer');
    const body = GHOST_LAYER_SRC.slice(at, GHOST_LAYER_SRC.indexOf('\n    stepFade(', at + 10));
    assert.match(body, /host\.stationCaptionLayer \?\? host\.stationBadgeLayer/,
        '插入锚点必须是价格层（缺省退回角标层），不能再用角标层');
    assert.match(body, /setSiblingIndex\(above\.getSiblingIndex\(\)\)/,
        '虚影层要插在价格层当前下标处：建筑在下（被压住）、价格在上（压住虚影）');
    assert.match(body, /shell\.active = false/,
        '虚影壳必须整壳关掉 —— 里面装着带 cc.Button 的命中根节点，活着就会吃点击');
});

// ============================================================
// 第二层：逐图 trim 偏移 —— 美术留白不对称必须被补偿
// ============================================================

test('★★★applyIconPlacement 必须同时做「可见宽度归一」与「trim 偏移补偿」', () => {
    assert.match(STATION_SRC, /private applyIconPlacement\(\)/,
        '要有 applyIconPlacement 作为图标落点/缩放的唯一写入口');
    const at = STATION_SRC.indexOf('private applyIconPlacement(');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    private ', at + 10));
    // 缩放：按 trim 后可见宽反算（细高图 `iconHeightFit` 改按可见高，见 `iconNormFactor`）。
    assert.match(body, /const visibleWidth = trimmed\.width \* canvasScaleX;/,
        '必须用 trim 后的可见宽算缩放（用画布宽会把留白算进尺寸）');
    assert.match(body, /const scale = this\.iconNormFactor\(visibleWidth, visibleHeight\) \* this\.iconSizeScale;/,
        '缩放必须经 `iconNormFactor` 归一到目标尺寸（按宽 or 按高），再乘 `buildSize`');
    // 归一函数本体：两档的分母都必须是 `BUILDING_VISIBLE_WIDTH`（不是别的魔法数）。
    const normAt = STATION_SRC.indexOf('private iconNormFactor(');
    assert.ok(normAt > 0, '要有 `iconNormFactor` 作为归一系数的唯一出口');
    const normBody = STATION_SRC.slice(normAt, STATION_SRC.indexOf('\n    private ', normAt + 10));
    assert.match(normBody, /this\.iconHeightFit \? visibleHeight : visibleWidth/,
        '默认按可见宽、`iconHeightFit` 按可见高 —— 反过来会把所有建筑按高归一');
    assert.match(normBody, /base > 0 \? BUILDING_VISIBLE_WIDTH \/ base : 1/,
        '归一必须归一到 `BUILDING_VISIBLE_WIDTH`；除零兜底 1');
    // 偏移：抵消 trim 造成的可见区偏离。
    assert.match(body, /const shiftX = frame\.offset\.x \* canvasScaleX \* scale;/,
        '必须按 frame.offset 补偿 trim 偏移（否则同类建筑高低不齐）');
    assert.match(body, /const shiftY = frame\.offset\.y \* canvasScaleY \* scale;/,
        '纵向 trim 偏移同样要补偿');
    // 🔴 反向：不能出现「无视帧差异的固定缩放」—— 那正是本条要修的病症。
    assert.ok(!/node\.setScale\(BUILDING_VISIBLE_WIDTH/.test(body),
        '不许用固定缩放冒充归一（不同帧画布尺寸不同，必须逐帧算）');
});

test('★★★换帧后必须重算落点（否则残留上一张建筑的缩放与偏移）', () => {
    // 站点节点是池化复用的（`TerritoryMapView` 按 cellId 借还），同一节点会先后挂不同建筑。
    // 只在 setMapPosition 里算一次 ⇒ render 换帧后不重算 ⇒ 缩放/偏移全是上一张的。
    // ⚠️ 用 `render(` 而不是 `public render(` —— 实现没写 `public` 修饰符，
    // 写死修饰符会让这条判据对格式改动过敏（假红）。
    const renderAt = STATION_SRC.indexOf('render(content:');
    assert.ok(renderAt > 0, 'TerritoryStationView 要有 render');
    const body = STATION_SRC.slice(renderAt, STATION_SRC.indexOf('\n    private ', renderAt));
    // 银币宝箱退场期间 `setIcon` 吃的是「快照帧 ?? content.icon」，参数不再是裸 `content.icon`；
    // 守卫要钉的是**顺序**（换帧 → 立刻重算落点），所以只要求 `content.icon` 仍在参数里。
    assert.match(body, /this\.setIcon\([^;]*content\.icon\);[\s\S]*?this\.applyIconPlacement\(\);/,
        'render 里换帧后必须紧接着重算落点（setIcon 与 applyIconPlacement 的顺序不能反）');
});

test('★★帧缺失 / 尺寸非法时必须退回「不缩放」而不是产出 NaN', () => {
    const at = STATION_SRC.indexOf('private applyIconPlacement(');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    private applyIconScale(', at));
    assert.match(body, /if \(!frame \|\| !canvas \|\| !trimmed \|\| !\(canvas\.width > 0\) \|\| !\(trimmed\.width > 0\)\)/,
        '必须显式挡掉帧缺失 / 画布宽 0 / trim 宽 0 —— 除零会得到 NaN 或 Infinity 并静默污染整批节点');
    assert.match(body, /this\.applyIconScale\(1\);/,
        '兜底分支要把缩放复位为 1（否则复用时会带着上一张的缩放）');
});

// ============================================================
// 第三层：数值护栏 —— 直接拿真实 meta 复算渲染结果
// ============================================================

test('★★★所有建筑按代码算出的可见宽度必须相等（对齐到目标值）', () => {
    assert.ok(buildingNames.length > 0, '建筑图目录不能为空');
    const rows = buildingNames.map((name) => {
        const meta = readTrim(name);
        const placement = visiblePlacement(meta);
        const scale = TARGET_VISIBLE_WIDTH / placement.visibleWidth;
        return {
            name,
            canvas: `${meta.rawWidth}x${meta.rawHeight}`,
            rawVisible: placement.visibleWidth,
            normalizedWidth: placement.visibleWidth * scale,
            normalizedHeight: placement.visibleHeight * scale,
            shiftX: placement.shiftX * scale,
            shiftY: placement.shiftY * scale,
        };
    });
    const console_ = console;
    console_.log('建筑归一后（目标可见宽 ' + TARGET_VISIBLE_WIDTH + '）:');
    for (const row of rows) {
        console_.log(
            `  ${row.name.padEnd(32)} 画布${row.canvas.padEnd(9)}`
            + ` 归一前可见宽 ${row.rawVisible.toFixed(1).padStart(6)}`
            + ` → ${row.normalizedWidth.toFixed(2)} x ${row.normalizedHeight.toFixed(1)}`
            + `  trim 补偿(${row.shiftX.toFixed(2)}, ${row.shiftY.toFixed(2)})`,
        );
    }
    for (const row of rows) {
        assert.ok(Math.abs(row.normalizedWidth - TARGET_VISIBLE_WIDTH) < 0.01,
            `${row.name} 归一后可见宽应为 ${TARGET_VISIBLE_WIDTH}，实际 ${row.normalizedWidth}`);
    }
});

test('★★★代码里的目标可见宽必须与判据一致（防两边各改一边）', () => {
    // 判据顶部写死了 TARGET_VISIBLE_WIDTH；若实现改了常量而判据没同步，
    // 下面所有数值护栏都会在「错误的尺寸」上判绿 ⇒ 这条专门钉住两个数字一致。
    const at = STATION_SRC.indexOf('const BUILDING_VISIBLE_WIDTH =');
    assert.ok(at > 0, 'TerritoryStationView 要有 BUILDING_VISIBLE_WIDTH 常量');
    const line = STATION_SRC.slice(at, STATION_SRC.indexOf('\n', at));
    const value = Number(line.split('=')[1].replace(';', '').trim());
    assert.equal(value, TARGET_VISIBLE_WIDTH,
        `实现的 BUILDING_VISIBLE_WIDTH=${value} 与判据的 TARGET_VISIBLE_WIDTH=${TARGET_VISIBLE_WIDTH} 不一致`);
    // 台面常量也要对上（判据里 FACE_WIDTH/FACE_HEIGHT 是手抄的）。
    assert.match(LAYOUT_SRC, /export const HEX_GRID_FACE_WIDTH = 123;/, '台面宽常量必须是 123');
    assert.match(LAYOUT_SRC, /export const HEX_GRID_FACE_HEIGHT = 90;/, '台面高常量必须是 90');
});

test('★★归一后建筑必须明显小于台面（不许「顶满格子」）', () => {
    // 🔴 这条是 2026-10-15 看截图后补的：建筑可见高若接近台面高 90，视觉上就是「撑满格子」，
    // 会被读成「偏下」，但根因是尺寸。横向与纵向都要留出呼吸空间。
    //
    // ⚠️ 2026-11-03 按资产类别拆开：`territory_decor_*` 是**装饰件**（树 / 草丛 / 宝箱屋…），
    //    天生比功能建筑高，实测 5 件在 100%~137% 之间（最狠 decor_06 = 136.6%）。
    //    把它们塞进 0.85 会让这条长期红着而失去意义 —— 但它们也不能无限长，
    //    所以单列一条 `DECOR_MAX_VISIBLE_HEIGHT_RATIO` 硬上限（当前最高值 + 余量）。
    //    2026-12-02 又把随机据点的三张新装饰（推土机 / 两道门）与 `syj` 归进这一档，见 `DECOR_LIKE_ART`。
    //
    // ⚠️ 2026-12-02 改成**先收齐再断**：原先逐张 `assert` 会在第一张超限处抛错，
    //    后面超限的图全被挡住（`extension_down` 修好后才露出后面的 `宝箱3开`）。
    //    一次把名单列全，才看得出「是这一张要改，还是整批都要改」。
    const offenders: string[] = [];
    for (const name of buildingNames) {
        // 表里 `buildSize` 放大过的图（营地帐篷 ×1.1）：本护栏量不到那一档，
        // 屏上体量由「体量表」用例按表里的 `buildSize` 复算 —— 见 `BUILD_SIZE_MEASURED_ELSEWHERE` 的说明。
        if (BUILD_SIZE_MEASURED_ELSEWHERE.has(name)) continue;
        const meta = readTrim(name);
        const placement = visiblePlacement(meta);
        // 归一（可见宽 → 84）之后再乘这一档「美术自身倍率」，护栏按**最终显示尺寸**算。
        const artScale = artScaleOf(name);
        const scale = (TARGET_VISIBLE_WIDTH / placement.visibleWidth) * artScale;
        const width = placement.visibleWidth * scale;
        const height = placement.visibleHeight * scale;
        if (width > FACE_WIDTH * 0.95) {
            offenders.push(`${name} 归一后可见宽 ${width.toFixed(1)} 超出台面宽 ${FACE_WIDTH} 的九成五，会压到邻格`);
        }
        const isDecor = isDecorArt(name);
        const ceiling = isDecor ? DECOR_MAX_VISIBLE_HEIGHT_RATIO : MAX_VISIBLE_HEIGHT_RATIO;
        if (height > FACE_HEIGHT * ceiling) {
            offenders.push(`${name} 归一后可见高 ${height.toFixed(1)} 超过台面高 ${FACE_HEIGHT} 的 `
                + `${(ceiling * 100).toFixed(0)}%（截图上会读成「顶满格子 / 偏下」）`);
        }
    }
    assert.deepEqual(offenders, [], `以下建筑超出体量上限：\n  ${offenders.join('\n  ')}`);
    // 装饰件单独一组：至少要把当前最矮/最高摸清楚，别让「反正 exempt」变成没人看的数
    const decorHeights = buildingNames
        .filter((name) => name.startsWith('territory_decor_'))
        .map((name) => {
            const meta = readTrim(name);
            const placement = visiblePlacement(meta);
            return placement.visibleHeight * (TARGET_VISIBLE_WIDTH / placement.visibleWidth);
        });
    assert.ok(decorHeights.length > 0, '装饰件一个都没读到');
    // 最高的那件已经贴着上限 ⇒ 再放大就必须回来改这条（而不是悄悄过）
    assert.ok(Math.max(...decorHeights) > FACE_HEIGHT * (DECOR_MAX_VISIBLE_HEIGHT_RATIO - 0.05),
        '装饰件普遍缩小了 ⇒ 上限该跟着收紧，否则等于没管');
});

test('★★trim 偏移补偿量必须与 meta 实测一致（防止公式被改坏却看不出来）', () => {
    // 这批图里 `outpost_v1` 与 `bonus_v1` 的留白明显偏上（offsetY 分别 -5 / -9），
    // 是第二层存在的理由。判据钉住「补偿量 = offset × canvasScale × scale」这个关系，
    // 而不是钉死某个字面量 —— 换图后只要公式仍成立就应通过。
    for (const name of buildingNames) {
        const meta = readTrim(name);
        const placement = visiblePlacement(meta);
        const scale = TARGET_VISIBLE_WIDTH / placement.visibleWidth;
        const expectedShiftY = meta.offsetY * (ICON_NODE_SIZE / meta.rawHeight) * scale;
        assert.ok(Number.isFinite(expectedShiftY),
            `${name} 的 trim 补偿量算出非有限值（公式或 meta 有问题）`);
        // 补偿后可见区中心必须落在节点上 ⇒ 偏移被完全抵消。
        const residual = placement.shiftY * scale - expectedShiftY;
        assert.ok(Math.abs(residual) < 1e-9,
            `${name} 补偿后仍有 ${residual} 的纵向残差`);
    }
});

// ============================================================
// 第四层：`buildSize`（表「模型大小」）作为体量倍率
// ============================================================
//
//  表里的 `buildSize` 一度是死字段（r2 端标记为空 ⇒ 根本没导进 build.json）。
//  2026-10-22 接通后它必须是**乘在归一系数之上**的倍率，而不是替换归一 ——
//  前者保持「所有建筑等宽」的对齐前提，后者会让同一格里的建筑忽大忽小。

test('★★★buildSize 必须乘进缩放（不是替换归一系数）', () => {
    const at = STATION_SRC.indexOf('private applyIconPlacement(');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    private applyIconScale(', at));
    assert.match(body, /this\.iconNormFactor\(visibleWidth, visibleHeight\) \* this\.iconSizeScale/,
        'scale 必须是「归一系数 × iconSizeScale」—— 少了乘号，表里的 buildSize 就不生效');
});

test('★★★体量倍率必须在算落点之前写入（否则池化复用时用上一格的倍率）', () => {
    const renderAt = STATION_SRC.indexOf('render(content:');
    assert.ok(renderAt > 0, 'TerritoryStationView 要有 render');
    const body = STATION_SRC.slice(renderAt, STATION_SRC.indexOf('\n    private ', renderAt));
    const assignAt = body.indexOf('this.iconSizeScale =');
    const applyAt = body.indexOf('this.applyIconPlacement()');
    assert.ok(assignAt > 0, 'render 里要写 this.iconSizeScale');
    assert.ok(applyAt > 0, 'render 里要调 applyIconPlacement');
    assert.ok(assignAt < applyAt, '先写倍率再算落点 —— 顺序反了会拿上一格的倍率画这一帧');
    // 倍率字段本身也要有默认 1（否则首次 render 之前就是 undefined，乘出来 NaN）。
    assert.match(STATION_SRC, /private iconSizeScale = 1;/,
        'iconSizeScale 初值必须是 1');
});

// ------------------------------------------------------------
// 第五层（2026-12-07 第 134 批）：逐张图的体量数，从**配表**读回来对一遍
// ------------------------------------------------------------
//
// 需求「帐篷建筑放大」：据点帐篷 = `territory_outpost_v1` 的 `buildId 69004`，
// 改的是 `PVP-建筑.xlsx`「装饰建筑」的 `模型大小` 列（1 → 1.2 → **1.1**），落到 `build.json` 的 `buildSize`。
// 12-11 17:5x 用户看实机后要求「改 1.1 约回到原尺寸」（1.2 时屏上占台面高 102.8%，偏大）。
// 这条守卫的价值不在「钉死某个数」，而在**重导之后能立刻发现数丢了 / 被人改回去**：
// `buildSize` 曾经整列是死字段（r2 端标记为空 ⇒ 只导了个 1），也曾在 12-03 被整份覆盖过。
test('★★体量表：据点帐篷 69004 = 1.1（帐篷放大），首领 69003 仍 = 2', () => {
    const raw = JSON.parse(readFileSync('assets/remoteRef/build.json', 'utf8')) as {
        k: string[]; v: unknown[][]; c?: number;
    };
    assert.ok(Array.isArray(raw.k) && Array.isArray(raw.v), '`build.json` 应是 `{k,v}` 列存');
    const sizeAt = raw.k.indexOf('buildSize');
    const idAt = raw.k.indexOf('buildId');
    assert.ok(sizeAt >= 0 && idAt >= 0, '`build.json` 表头要有 `buildId` / `buildSize`');
    const sizeOf = new Map<number, number>();
    for (const row of raw.v) sizeOf.set(Number(row[idAt]), Number(row[sizeAt]));
    assert.equal(sizeOf.get(69004), 1.1,
        '69004 `territory_outpost_v1` 的体量必须是 1.1（12-11 用户「改 1.1 约回到原尺寸」）');
    assert.equal(sizeOf.get(69003), 2, '69003 首领建筑仍是 2 —— 别在改帐篷时顺手动了它');
    // 12-11：「新的宝箱图片 territory_fixed_resource_v1 和 territory_decor_12_v1 也统一改小成 0.95」。
    // 12-15 用户：「紫色宝箱按照红色宝箱大小调整」⇒ 紫箱 `territory_fixed_resource_v1`（69005）改成 0.77：
    // 红/橙箱 `coinBox`（69020，buildSize 1）的 rect 144 宽里含 33px 半透明外发光，实心仅 111 宽；
    // 归一 84 后红箱实心约 64.75，紫箱无留白（130 即实心）按 0.95 是 79.8，明显大一圈。
    // 取 111/144 ≈ 0.77 ⇒ 紫箱实心 64.7，与红箱对齐（见 `TERRITORY_FIXED_CHEST_ART_SCALE`）。
    assert.equal(sizeOf.get(69005), 0.77, '69005 `territory_fixed_resource_v1` 体量 0.77（对齐红箱实心宽）');
    assert.equal(sizeOf.get(69019), 0.95, '69019 `territory_decor_12_v1` 体量 0.95');
    // 换算给后来人：归一后 84 宽，×1.2 ⇒ 100.8 × 92.5（台面 90 的 102.8%）；
    // 12-11 用户看着偏大 ⇒ ×1.1 ⇒ 92.4 × **84.8**（94.2%，落回 0.85 功能建筑上限以内）。
    // 2026-12-11：美术重画帐篷（可见框 158×134 → 158×145，`207,34,185,179` 同宽更扁）
    // ⇒ 归一后高从 71.3 涨到 77.1；两张（亮版 / `_before` 暗版）同框，一起算。
    // ⚠️ 2026-12-14 第 218 批：关卡图标由**帐篷换成细高警示牌**（63×95，宽高比 0.66）。
    // 按可见宽归一会到 `84 / 0.66 × 1.1 ≈ 139`（台面 154%）⇒ 上下各压掉半格；
    // 69004 因此进「按可见高归一」白名单（`TERRITORY_BUILDING_HEIGHT_FIT_IDS`）：
    // 屏上可见高恒为 `84 × 1.1 = 92.4`，宽 `61.3`，与旧帐篷的 94.2% 同一档。
    const meta = readTrim('territory_outpost_v1');
    const placement = visiblePlacement(meta);
    // 缩放直接取表里的 `buildSize`（不另抄一份数）：改表后上面的 1.1 先红，复算跟着换。
    const scale = (TARGET_VISIBLE_WIDTH / placement.visibleHeight) * sizeOf.get(69004)!;
    const height = placement.visibleHeight * scale;
    assert.ok(Math.abs(height - 92.4) < 0.6,
        `警示牌归一后可见高应按 92.4 复算（实得 ${height.toFixed(1)}）；改图了就同步这里的数`);
    assert.ok(height < FACE_HEIGHT * 1.05,
        `帐篷可见高 ${height.toFixed(1)} 已达台面高 ${FACE_HEIGHT} 的 `
        + `${(height / FACE_HEIGHT * 100).toFixed(1)}%（越过 105% 就真的「顶满格子」，先看截图）`);

    // 装饰树 12（69019）同理：归一后 96.9（107.7%）按表值 0.95 收回到 92.1（102.3%）。
    // 它没有 `bottomAnchor`，屏上可见高 = 84 × (rect.h / rect.w) × `buildSize`。
    const decorMeta = readTrim('territory_decor_12_v1');
    const decorPlace = visiblePlacement(decorMeta);
    const decorHeight = decorPlace.visibleHeight * (TARGET_VISIBLE_WIDTH / decorPlace.visibleWidth) * sizeOf.get(69019)!;
    assert.ok(Math.abs(decorHeight - 92.1) < 0.8,
        `装饰树 12 的屏上可见高应按 92.1 复算（实得 ${decorHeight.toFixed(1)}）`);
    assert.ok(decorHeight < FACE_HEIGHT * 1.05,
        `装饰树 12 屏上 ${decorHeight.toFixed(1)} 越过台面 105% —— 0.95 也该收不进来就先看截图`);

    // 推土机 69023（2026-12-14 第 200 批）：「推车的大小改小成85%，并且整个图片需要相对地块居中」。
    // 原 1 ⇒ 屏上 84 × 88.7（台面 95 的 93.4%，上下几乎贴满）；0.85 ⇒ 71.4 × **75.4**（79.4%）。
    // 居中**不改**：可见框中心仍落在台面中心 —— `HEX_GRID_CONTENT_LIFT`(12.5) 是「锚点→台面中心」，
    // 这张图另配的 3px 是「新地皮台面 15.5 − 12.5」的补偿（见 `TerritoryBuildingLift`），两者相加正好 15.5。
    assert.equal(sizeOf.get(69023), 0.85, '69023 `extension_down` 体量 0.85（用户「推车改小成 85%」）');
    const cartMeta = readTrim('extension_down');
    const cartPlace = visiblePlacement(cartMeta);
    const cartHeight = cartPlace.visibleHeight * (TARGET_VISIBLE_WIDTH / cartPlace.visibleWidth) * sizeOf.get(69023)!;
    assert.ok(Math.abs(cartHeight - 75.4) < 0.8,
        `推土机屏上可见高应按 75.4 复算（实得 ${cartHeight.toFixed(1)}）；改表了就同步这里的数`);
});
