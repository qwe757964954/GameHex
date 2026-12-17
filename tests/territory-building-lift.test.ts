/**
 * 装饰建筑的**逐图纵向微调**（`model/TerritoryBuildingLift`）。
 *
 * 需求原话：「推土机 在地块中应该居中 上移3px；添加门 和 放大门 上移15px，
 * 使得整个图片的底部偏向地块的中间」。
 *
 * 为什么要单开一张表、而不是复用现成的两个旋钮：
 *   · `buildSize` 改的是**体量**（缩放），上移 3px 用它会顺带把图放大，越调越不像；
 *   · `TERRITORY_BOTTOM_ANCHOR_BUILD_IDS` 是「底边抬到**格心**」的整档口径（树桩 / 草丛），
 *     它是二值的、不是像素级，且抬的距离随可见高变；
 *   · `territorySeriesBottomLift` 只管「序列帧的可见底边对齐它替换掉的那张静态图」，
 *     静态图自己没这东西。
 * 所以本机制是**地图像素级的加分项**：不乘归一系数、不乘 `buildSize`、不影响别的图。
 *
 * 判据分三层：
 *   1. 模型层：三张图的数、缺省 0、非法入参不产 NaN、表冻结；
 *   2. 视图层（真沙盒）：加在落点上、**不乘缩放**、三条分支都带、池化复用不残留、气泡跟着抬；
 *   3. 接线层（源码守卫）：地图侧只对「已开启 + 有这张图」给数，视图侧每帧写。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import {
    TERRITORY_BUILDING_LIFT_PX,
    territoryBuildingLift,
} from '../assets/script/app/territory/model/TerritoryBuildingLift';

const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

/** `TerritoryStationView.applyIconPlacement` 的正文（源码守卫用；两端都取不到就报错，别静默空跑）。 */
function applyIconPlacementSource(): string {
    const start = STATION_SRC.indexOf('private applyIconPlacement(');
    const end = STATION_SRC.indexOf('private setIconBase(');
    assert.ok(start > 0 && end > start, '`applyIconPlacement` 要能定位（改名了就同步改本用例）');
    return STATION_SRC.slice(start, end);
}

// ============================================================
// 一、模型层（零 cc 纯函数）
// ============================================================

test('模型：推土机 3px、两道门 15px —— 与需求给的数一字不差', () => {
    assert.equal(territoryBuildingLift(69023), 3, '69023 推土机 `extension_down`：上移 3px');
    assert.equal(territoryBuildingLift(69024), 15, '69024 添加门 `gate_add`：上移 15px');
    assert.equal(territoryBuildingLift(69025), 15, '69025 放大门 `gate_enlarge`：与添加门同数');
});

test('模型：关卡警示牌 69004 上移 15px ——「建筑图标上移15px，使整体对地块居中」', () => {
    assert.equal(territoryBuildingLift(69004), 15,
        '69004 `territory_outpost_v1`：站点格（关卡营地）的警示牌，底部基座压低 ⇒ 抬 15px');
});

test('模型：没配的建筑恒 0 —— 别的装饰件 / 站点建筑一个都不许被顺带挪动', () => {
    for (const id of [69006, 69009, 69010, 69011, 69022, 69001, 69020, 1001]) {
        assert.equal(territoryBuildingLift(id), 0, `${id} 没配纵向微调，必须走 0（与引入本机制之前逐像素一致）`);
    }
});

test('模型：非法入参不产 NaN —— 落点一旦是 NaN，整座建筑会「消失且零报错」', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined as unknown as number, null as unknown as number, '15' as unknown as number]) {
        const value = territoryBuildingLift(bad);
        assert.ok(Number.isFinite(value), `入参 ${String(bad)} 必须回落到有限值，实得 ${String(value)}`);
        assert.equal(value, 0, `入参 ${String(bad)} 应回落 0`);
    }
});

test('模型：表是冻结的 —— 运行时改不动（否则「某天图自己挪了」查三天）', () => {
    assert.ok(Object.isFrozen(TERRITORY_BUILDING_LIFT_PX), '`TERRITORY_BUILDING_LIFT_PX` 必须 `Object.freeze`');
    // 严格模式下写入会抛 `TypeError`，非严格模式下是静默无效 —— 两种都接受，只要**值没变**。
    try {
        (TERRITORY_BUILDING_LIFT_PX as unknown as Record<number, number>)[69023] = 99;
    } catch (error) {
        assert.ok(error instanceof TypeError, `冻结表写入若抛错，应为 TypeError（实得 ${String(error)}）`);
    }
    assert.equal(territoryBuildingLift(69023), 3, '写入之后真值不变');
});

// ============================================================
// 二、接线层（源码守卫）
// ============================================================

test('接线：`applyIconPlacement` 的**三条** `setIconBase` 分支都带 `iconLift`', () => {
    const source = applyIconPlacementSource();
    // 两条早退分支（尺寸非法 / 帧缺失）各一处 `+ this.iconLift`，
    // 主分支用局部量 `iconLiftY = this.iconLift` 再加进 Y。
    const earlyLifts = source.match(/\+ this\.iconLift/g) ?? [];
    assert.equal(earlyLifts.length, 2,
        `两条早退分支各自要带 \`+ this.iconLift\`（实得 ${earlyLifts.length} 处）；漏一条就是「有帧时对、没帧时偏」`);
    assert.match(source, /const iconLiftY = this\.iconLift;/,
        '主分支要先把 `iconLift` 取成局部量（读一次、用一次，便于后面按像素解释）');
    // 引导抖动（§106）会在两条摆放链的基准后面插一段 `+ this.guideShiftY`；
    // 本守卫只认「`iconLiftY` 在最后」，抖动那段可选，免得两批需求互相钉死。
    assert.match(source, /this\.mapY \+ (?:this\.guideShiftY \+ )?offsets\.icon\.y - shiftY \+ anchorLiftY \+ iconLiftY,/,
        '主分支的 Y 必须 `+ iconLiftY`，且加在最后 —— 它是地图像素，不许进 `scale` 的括号');
    const setIconBaseCalls = source.match(/this\.setIconBase\(/g) ?? [];
    assert.equal(setIconBaseCalls.length, 3, '`applyIconPlacement` 应当只有三条落点分支（多了说明分流了，本守卫要重写）');
});

test('接线：`iconLift` 不许进缩放 —— 地图像素乘了归一系数，「上移 15px」就不再是 15px', () => {
    const source = applyIconPlacementSource();
    assert.ok(!/applyIconScale\([^)]*iconLift/.test(source),
        '`applyIconScale` 的入参不许出现 `iconLift`（那是体量旋钮，不是位移旋钮）');
    assert.ok(!/BUILDING_VISIBLE_WIDTH[^;]*iconLift/.test(source), '归一系数里不许掺 `iconLift`');
});

test('接线：视图每帧写 `iconLift` —— 站点节点池化复用，不写就带着上一格的数去挪下一格', () => {
    assert.match(STATION_SRC, /const rawLift = Number\(content\.iconLift\);\s*this\.iconLift = Number\.isFinite\(rawLift\) \? rawLift : 0;/,
        '`render` 里必须每帧从 `content.iconLift` 归一写入（非有限值回落 0）');
    const renderStart = STATION_SRC.indexOf('render(content: ITerritoryStationRender)');
    const renderEnd = STATION_SRC.indexOf('private renderLevelBubble(');
    assert.ok(renderStart > 0 && renderEnd > renderStart,
        '`render` 的正文要能定位（切片到紧邻的 `renderLevelBubble` 为止）');
    const render = STATION_SRC.slice(renderStart, renderEnd);
    const writeAt = render.indexOf('this.iconLift = ');
    const placeAt = render.indexOf('this.applyIconPlacement()');
    assert.ok(writeAt > 0 && placeAt > writeAt,
        '写入必须**早于** `applyIconPlacement()`：晚写就晚一帧，且复用时第一帧用的是上一格的数');
});

test('接线：气泡锚点跟着抬 —— 建筑上移 15px 而气泡留在原处会「压顶」', () => {
    // 2026-12-11 第 186c 批：这段算式抽成 `modelTopOffset()`（条件气泡也读它，不再各写一套），
    // 语义不变 —— 可见顶必须 `+ this.iconLift`，否则建筑上移后气泡压顶 / 悬空。
    assert.match(STATION_SRC, /const top = this\.mapY \+ (?:this\.guideShiftY \+ )?this\.modelTopOffset\(\);/,
        '`applyLevelBubblePosition` 的 `top` 必须走 `modelTopOffset()`（与条件气泡同源）');
    // 2026-12-11 第 194 批：帧高加了「尺寸非法时按可见框比例兜底」（`resolvedHeight`），
    // 但 `+ this.iconLift` 与 `+ lift` 的语义没变。
    assert.match(STATION_SRC, /const frameTop = offsets\.icon\.y \+ lift \+ resolvedHeight \/ 2 \+ this\.iconLift;/,
        '`modelTopOffset` 的可见顶必须 `+ this.iconLift`（帧那一档仍要有，186f 只是再和子树取大）');
    assert.match(STATION_SRC, /const resolvedHeight = height > 0 \? height : this\.visibleHeightByFrame\(anchorFrame\);/,
        '尺寸非法时不许给 0（会给到「气泡贴格心、压住模型」），按帧的可见框比例兜底');
    assert.match(STATION_SRC, /return Math\.max\(frameTop, this\.subtreeTopOffset\(\)\);/,
        '静态帧与 `Icon` 子树（序列帧 / 角色预制体）取较大值 —— 只看帧会把气泡压进更高的模型里');
});

test('接线：地图侧只对「已开启 + 有这张图」给数，其余 0', () => {
    assert.match(MAP_VIEW_SRC, /import \{ territoryBuildingLift \} from '\.\.\/model\/TerritoryBuildingLift';/,
        '`TerritoryMapView` 要从模型表取数，不许在这里抄一份 id→px');
    assert.match(MAP_VIEW_SRC, /iconLift: openedFrame && Number\.isFinite\(buildingId\)\s*\? territoryBuildingLift\(buildingId\)\s*: 0,/,
        '随机格的 `iconLift` 必须以 `openedFrame` 为前提（未解锁 / 查不到图 ⇒ 0，免得锁着的格子先浮起来）');
});

test('接线：站点格与虚影也读同一张表 —— 据点帐篷 69004 就在这两条路上', () => {
    const ghostSrc = readFileSync('assets/script/app/territory/view/TerritoryGhostLayer.ts', 'utf8');
    // 站点格：`buildingId` 在地图 JSON 里是字符串，直接传进 `territoryBuildingLift` 会永远查不到。
    assert.match(MAP_VIEW_SRC, /iconLift: territoryBuildingLift\(Number\(site\.buildingId\)\),/,
        '站点格的落点必须 `territoryBuildingLift(Number(site.buildingId))`');
    assert.match(ghostSrc, /iconLift: territoryBuildingLift\(Number\(site\.buildingId\)\),/,
        '虚影层的落点必须 `territoryBuildingLift(Number(site.buildingId))`');
    const stationHits = (MAP_VIEW_SRC.match(/iconLift: territoryBuildingLift\(Number\(site\.buildingId\)\),/g) ?? []).length
        + (ghostSrc.match(/iconLift: territoryBuildingLift\(Number\(site\.buildingId\)\),/g) ?? []).length;
    assert.equal(stationHits, 2,
        `实心站点 + 预告虚影各一处（实得 ${stationHits} 处）；漏虚影那处 = 预告里高 15px、解锁瞬间往下跳`);
});

// ============================================================
// 三、视图层（真沙盒：转译 TerritoryStationView，cc 用夹具桩）
// ============================================================

/**
 * `Icon` 上那张静态帧 —— 照**真图**的几何写（三张都是 128×128 画布，trim 后可见区不到满幅）。
 *
 * 微调用的是「像素加法」，与 trim 无关；但这里仍给非满幅的 trim，是因为
 * 「不乘缩放」那条断言要在**真归一系数**（84 / 可见宽 × buildSize）下量，
 * 满幅假帧会让 `scale` 恰好等于 1，把「乘了也没差」的 bug 放过去。
 */
const ICON_FRAME = {
    rect: { width: 116, height: 89 },
    originalSize: { width: 128, height: 128 },
    offset: { x: 0, y: 0 },
};

type StationFixture = typeof import('./helpers/territory-station-fixtures');
type StationViewHandle = ReturnType<StationFixture['makeStationView']>;
type StationContent = Parameters<StationViewHandle['view']['render']>[0];

let stationFixture: StationFixture | null = null;

/**
 * 惰性加载站点夹具 —— 与 `territory-campfire` 同一套理由：
 * 夹具**静态**依赖 `TerritorySilverChestOpen.ts`（顶层 `import { easing } from 'cc'`），
 * Node 22 下解析不到 `cc` 时整套站点视图用例在 import 期就崩，能跑就真跑、跑不了就 skip。
 */
async function loadStationFixture(t: TestContext): Promise<StationFixture | null> {
    if (stationFixture) return stationFixture;
    try {
        stationFixture = await import('./helpers/territory-station-fixtures');
    } catch (error) {
        const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0];
        t.skip(`站点夹具在 Node 里加载不了（${reason}）⇒ 本条跳过`);
        return null;
    }
    return stationFixture;
}

function renderWith(handle: StationViewHandle, extra: Partial<StationContent> = {}): void {
    const { view, iconSprite } = handle;
    view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: iconSprite.color,
        badge: '',
        interactive: true,
        ...extra,
    });
}

test('★★视图：`iconLift = 15` ⇒ 落点正好高 15（不是 15×缩放）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderWith(handle, { iconLift: 0 });
    const base = handle.icon.position.y;
    renderWith(handle, { iconLift: 15 });
    const lifted = handle.icon.position.y;

    assert.ok(Math.abs((lifted - base) - 15) <= 1e-6,
        `上移量必须是 15 地图像素（实得 ${(lifted - base).toFixed(4)}）；
         若得到 15×scale 说明被塞进了缩放括号 —— 策划量的是屏上像素`);
});

test('★★视图：`iconScale = 2` 时仍是 15 —— 体量旋钮与位移旋钮互不串联', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderWith(handle, { iconScale: 2, iconLift: 0 });
    const base = handle.icon.position.y;
    renderWith(handle, { iconScale: 2, iconLift: 15 });
    const lifted = handle.icon.position.y;

    assert.ok(Math.abs((lifted - base) - 15) <= 1e-6,
        `buildSize 放大一倍后上移量仍须是 15（实得 ${(lifted - base).toFixed(4)}）`);
});

test('★★视图：三张图各自的数分别生效（3 / 15 / 15）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    for (const id of [69023, 69024, 69025]) {
        renderWith(handle, { iconLift: 0 });
        const base = handle.icon.position.y;
        renderWith(handle, { iconLift: territoryBuildingLift(id) });
        const delta = handle.icon.position.y - base;
        assert.ok(Math.abs(delta - territoryBuildingLift(id)) <= 1e-6,
            `${id} 的上移量应为 ${territoryBuildingLift(id)}（实得 ${delta.toFixed(4)}）`);
    }
});

test('★视图：没帧的兜底分支也带 `iconLift` —— 否则「有图时对、没图时偏」', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderWith(handle, { icon: null, iconLift: 0 });
    const base = handle.icon.position.y;
    renderWith(handle, { icon: null, iconLift: 15 });
    const lifted = handle.icon.position.y;
    assert.ok(Math.abs((lifted - base) - 15) <= 1e-6,
        `帧缺失走「只摆位置、不缩放」那条分支，也要抬 15（实得 ${(lifted - base).toFixed(4)}）`);
});

test('★视图：池化复用不残留 —— 15 → 0 必须回到原位（不写就是「下一格也跟着偏」）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderWith(handle, { iconLift: 0 });
    const origin = handle.icon.position.y;
    renderWith(handle, { iconLift: 15 });
    renderWith(handle, { iconLift: 0 });
    assert.ok(Math.abs(handle.icon.position.y - origin) <= 1e-6,
        `同一颗节点换成「不微调」的格子后必须回到 ${origin.toFixed(4)}（实得 ${handle.icon.position.y.toFixed(4)}）`);
});

test('★视图：非法 `iconLift` 不产 NaN（落点 NaN ⇒ 建筑静默消失）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderWith(handle, { iconLift: 0 });
    const origin = handle.icon.position.y;
    renderWith(handle, { iconLift: Number.NaN });
    assert.ok(Number.isFinite(handle.icon.position.y), 'NaN 入参必须回落 0，位置不许变 NaN');
    assert.ok(Math.abs(handle.icon.position.y - origin) <= 1e-6, 'NaN 入参等同 0');
    renderWith(handle, { iconLift: undefined });
    assert.ok(Math.abs(handle.icon.position.y - origin) <= 1e-6, '缺省等同 0');
});

test('★★视图：说明气泡跟着抬 15px —— 建筑上移而气泡不动就会压住图顶', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    // 装饰格（`site: null`）+ 配了文案 ⇒ 点一下才展示；`toggleDecorationBubble` 内部重画同一份 content。
    // `levelBubbleFrame` 必须给（`visible` 的硬条件之一）：没有底图时气泡整棵收起，
    // `applyLevelBubblePosition` 也就不会被调用 —— 那样量到的 0 是「没摆」而不是「没抬」。
    const content = { bubbleText: '穿过我的角色，会复制多1个', levelBubbleFrame: { fake: 'frame_03' } };
    renderWith(handle, { ...content, iconLift: 0 });
    assert.equal(handle.view.toggleDecorationBubble(), true, '配了文案的装饰格应当能点开');
    const base = handle.view.levelBubbleNode.position.y;
    renderWith(handle, { ...content, iconLift: 15 });
    const lifted = handle.view.levelBubbleNode.position.y;
    assert.ok(Math.abs((lifted - base) - 15) <= 1e-6,
        `气泡锚点也要 +15（实得 ${(lifted - base).toFixed(4)}）；文案不变 ⇒ 展示状态连续，直接比重画前后`);
});
