/**
 * chapter01 的三座**装饰建筑点击气泡**（6923 推土机 / 69024 添加门 / 69025 放大门）。
 *
 * 需求原话：
 * > 新增了三个装饰建筑，分别替换 chapter01 前 3 关的 3 个随机格建筑，翻出建筑的点击反馈：
 * > 1. 点击推土机弹气泡【战斗里激活我可以一路推平】
 * > 2. 点击添加门弹气泡【穿过我的角色，会复制多1个】
 * > 3. 点击放大门弹气泡【穿过我的角色，会变大变强】
 * > 气泡默认展示 3 秒，再次点击气泡提前关闭，文案配置在 pvp-建筑表，加多个文案字段。
 *
 * 于是这条链有四段，缺一段就是「点了没反应」或「响了但没字」：
 *
 * | 段 | 唯一真源 | 判据在这一层钉什么 |
 * | :--- | :--- | :--- |
 * | 配表 | `PVP-建筑.xlsx` 的「气泡文案」列 → `build.json` 的 `bubbleText` | 列在、三行文案一字不差、`buildresource` 指向真实存在的 png |
 * | 地图 | `chapter_01.json` 的 `randomSites.buildingIds` | 333→69023 / 312→69024 / 311→69025，且三格都在候选格里 |
 * | 模型 | `model/TerritoryLevelBubble` 的纯函数 | 3 秒；只有装饰格采纳文案；宽度按文字撑开且不产 NaN |
 * | 视图 | `TerritoryStationView` | 命中区放开、点开 / 再点收起 / 3 秒自动收起、站点格不许吞点击 |
 *
 * 🔴 两处**方向性**约束（改之前先读）：
 * ① 装饰格的 `site` 就是 `null` —— 点播 / 气泡分支必须 early-return 在 `STATION_TAP` 之前，
 *    否则 `TerritoryMapView.onStationClick` 会把它当成「开章节选择」；
 * ② 装饰格本来 `interactive = false`（没有业务可派发），不**单独**按文案放开命中区，
 *    那颗 `cc.Button` 连 `CLICK` 都不发，`handleClick` 里再怎么判都轮不到。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { assetExists, assetPath } from './helpers/asset-paths';
import {
    TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW,
    TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y,
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    TERRITORY_DECORATION_BUBBLE_FRAME_PATH,
    TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH,
    TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
    TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
    TERRITORY_DECORATION_BUBBLE_PADDING_X,
    TERRITORY_DECORATION_BUBBLE_SECONDS,
    TERRITORY_DECORATION_BUBBLE_TAIL_ROWS,
    TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y,
    TERRITORY_DECORATION_BUBBLE_TEXT_Y,
    territoryDecorationBubbleText,
    territoryDecorationBubbleWidth,
} from '../assets/script/app/territory/model/TerritoryLevelBubble';
import {
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
} from '../assets/script/app/territory/model/TerritoryMonsterBubble';
import { MAP_MARKER_BADGE_TEXT_Y, MAP_MARKER_BUBBLE_HEIGHT } from '../assets/script/app/common/MapMarkerBadge';
import { decodePngRgba } from './helpers/png-alpha';
import {
    TERRITORY_TAP_SHAKE_AMPLITUDE_PX,
    TERRITORY_TAP_SHAKE_SECONDS,
    territoryTapShakeOffsetX,
} from '../assets/script/app/territory/model/TerritoryTapShake';

const BUILD_JSON = 'assets/remoteRef/build.json';
const CHAPTER_MAP = 'assets/resources/config/territory-maps/chapter_01.json';
const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync(
    'assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

/** 需求点名的三栋：`[建筑 id, 资源名, 文案, 气泡落在哪一格]`。 */
const DECORATIONS = [
    { buildId: 69023, art: 'extension_down', text: '战斗里激活我可以一路推平', cellId: '333', name: '推土机' },
    // 2026-12-14 第 205 批重导时源表已给两道门加了「战斗中」前缀（表是唯一真源，产物跟着走）。
    { buildId: 69024, art: 'gate_add', text: '战斗中穿过我的角色，会复制多1个', cellId: '312', name: '添加门' },
    { buildId: 69025, art: 'gate_enlarge', text: '战斗中穿过我的角色，会变大变强', cellId: '311', name: '放大门' },
] as const;

interface BuildTable {
    readonly k: readonly string[];
    readonly v: readonly (readonly unknown[])[];
}

const buildTable = JSON.parse(readFileSync(BUILD_JSON, 'utf8')) as BuildTable;

function buildRow(buildId: number): Record<string, unknown> {
    const index = buildTable.k.indexOf('buildId');
    assert.ok(index >= 0, 'build.json 必须有 buildId 列');
    const row = buildTable.v.find((values) => Number(values[index]) === buildId);
    assert.ok(row, `build.json 里找不到 ${buildId}`);
    const out: Record<string, unknown> = {};
    buildTable.k.forEach((key, i) => { out[key] = row[i]; });
    return out;
}

// ============================================================
// 一、配表层：文案列存在 + 三行内容一字不差 + 图真的在磁盘上
// ============================================================

test('★★配表：`bubbleText` 列必须进产物（表里叫「气泡文案」，位置在 `buildSize` 之后）', () => {
    assert.ok(buildTable.k.includes('bubbleText'),
        'build.json 的 k 里必须有 bubbleText —— 缺列的表现是「气泡永远不弹」且零报错');
    assert.equal(buildTable.k.indexOf('bubbleText'), buildTable.k.indexOf('buildSize') + 1,
        '新列必须紧挨 buildSize：eSon 的列 flag 遇到第一处空格就停，中间空一列后面就读不到了');
    // 老行不许被这条新列带歪：第一行（69001 基地）没有文案 ⇒ 该键根本不出现（eSon 省略空值）。
    assert.equal(buildTable.v[0].length, buildTable.k.length,
        '每一行的宽度必须与 k 对齐，否则整表错位');
});

test('★★配表：三栋装饰的 `bubbleText` 与需求文案一字不差', () => {
    for (const item of DECORATIONS) {
        const row = buildRow(item.buildId);
        assert.equal(row.bubbleText, item.text,
            `${item.name}（${item.buildId}）的文案必须是需求原话，一个字都不许改`);
        assert.equal(row.buildType, 6, `${item.name} 是随机据点装饰（buildType 6）`);
        // 体量只走表（代码里不许再乘一档）：这里钉的是**表值**。
        // 2026-12-14 第 200 批：推土机 1 → **0.85**（用户「推车的大小改小成85%，并且整个图片需要相对地块居中」），
        // 两道门仍是 1 —— 改体量请改 `PVP-建筑.xlsx` 的「模型大小」，别在这里改数。
        assert.equal(row.buildSize, item.buildId === 69023 ? 0.85 : 1,
            `${item.name} 的体量倍率要与表一致（推土机 0.85，两道门 1）`);
    }
});

test('★★配表：三张图真的在 `buildings/` 下（表里路径不带扩展名、不带 /spriteFrame）', () => {
    for (const item of DECORATIONS) {
        const row = buildRow(item.buildId);
        assert.equal(row.buildresource, `image/territory/buildings/${item.art}`,
            `${item.name} 的 buildresource 要指向真图`);
        // `buildresource` 是 resources 相对路径（无扩展名），去掉前缀就是资源根下的相对路径。
        const rel = String(row.buildresource).replace(/^image\//, 'image/');
        assert.ok(assetExists(`${rel}.png`), `${item.art}.png 必须存在（缺图 = 那一格只有绿地块）`);
        assert.ok(assetExists(`${rel}.png.meta`), `${item.art}.png.meta 必须成对（缺 uuid 就是静默丢图）`);
    }
});

test('★★配表：`buildresource` 引用的图全都能解析到（防止"表改了、图搬走了"的老坑）', () => {
    // 69006 / 69009 曾经在源表里被写成 `buildings/yymm` / `buildings/gh`（真图已搬到
    // `territory/yymm/`、`territory/campfire/` 并做成序列帧）⇒ 整表导出会让那两格
    // **连静态帧都没有**，序列帧预制体被 `icon === null` 挡掉 = 篝火/木马整块消失。
    const index = buildTable.k.indexOf('buildresource');
    const missing: string[] = [];
    for (const values of buildTable.v) {
        const resource = String(values[index] ?? '');
        if (!resource) continue;
        if (!assetExists(`${resource}.png`)) missing.push(resource);
    }
    assert.deepEqual(missing, [],
        `以下 buildresource 在资源树里找不到（缺图 = 那一格不画建筑，且不报错）：\n  ${missing.join('\n  ')}`);
});

// ============================================================
// 二、地图层：三格指向三栋新建筑
// ============================================================

interface ChapterMap {
    readonly randomSites?: {
        readonly candidateCells: readonly number[];
        readonly buildingIds?: Readonly<Record<string, string>>;
    };
}

const chapterMap = JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')) as ChapterMap;
const buildingIds = chapterMap.randomSites?.buildingIds ?? {};

test('★★地图：chapter01 的 333 / 312 / 311 三格分别长成推土机 / 添加门 / 放大门', () => {
    for (const item of DECORATIONS) {
        assert.equal(buildingIds[item.cellId], String(item.buildId),
            `cell ${item.cellId} 应该是 ${item.name}（${item.buildId}）`);
        // 键必须是**数字的字符串形态**：地图 JSON 的对象键只能是字符串，而代码里
        // `Number(buildingIds[cellId])` 查表，写错形态就是「配了但外观没变」，零报错。
        const cells = chapterMap.randomSites?.candidateCells ?? [];
        assert.ok(cells.includes(Number(item.cellId)),
            `cell ${item.cellId} 必须在 candidateCells 里 —— 不在候选格里的 buildingIds 永远不会被读到`);
    }
});

test('★地图：这三栋建筑只在上面三格出现（别顺手撒满全章）', () => {
    const wanted = new Set(DECORATIONS.map((item) => item.cellId));
    for (const [cellId, buildId] of Object.entries(buildingIds)) {
        if (!DECORATIONS.some((item) => String(item.buildId) === buildId)) continue;
        assert.ok(wanted.has(cellId),
            `cell ${cellId} 不该是 ${buildId}：需求只点了 333 / 312 / 311 三格`);
    }
});

// ============================================================
// 三、模型层：3 秒、只有装饰格采纳、宽度按文字撑开
// ============================================================

test('★★模型：默认展示 3 秒（需求写死的数字）', () => {
    assert.equal(TERRITORY_DECORATION_BUBBLE_SECONDS, 3,
        '「气泡默认展示 3 秒」是需求原话，改它就是改手感，得先问过');
});

test('★★模型：只有装饰格（`site === null`）才采纳文案，站点格一律不弹', () => {
    assert.equal(territoryDecorationBubbleText(null, ' 穿过我的角色 '), '穿过我的角色',
        '装饰格 + 文案 ⇒ 取 trim 后的文案（Excel 里手敲的尾随空格会让气泡多半个字宽）');
    assert.equal(territoryDecorationBubbleText(undefined, 'x'), 'x', '缺省 site 也按装饰格算');
    assert.equal(territoryDecorationBubbleText({ type: 'stage' }, 'x'), '',
        '站点格不许弹：它的点击要派发战斗 / 领取，被气泡吞掉就是"点了没反应"');
    assert.equal(territoryDecorationBubbleText(null, ''), '', '没配文案 = 不弹');
    assert.equal(territoryDecorationBubbleText(null, '   '), '', '只有空格也算没配');
    assert.equal(territoryDecorationBubbleText(null, undefined), '', '老产物没有键 ⇒ 不弹');
});

test('★★模型：气泡宽 = 文字实测宽 + 左右留白，夹在 [88, 300] 之间且不产 NaN', () => {
    const pad = TERRITORY_DECORATION_BUBBLE_PADDING_X;
    assert.equal(territoryDecorationBubbleWidth(200), 200 + pad * 2,
        '常规文案按实测宽撑开（九宫格拉中间段，圆角不变形）');
    assert.equal(territoryDecorationBubbleWidth(0), TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
        '量不到文字宽 ⇒ 退回最小宽（与编号胶囊同宽），不许变成 0');
    assert.equal(territoryDecorationBubbleWidth(Number.NaN), TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
        'NaN 会让 setContentSize 把节点静默弄成 0 尺寸');
    assert.equal(territoryDecorationBubbleWidth(9999), TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
        '超长文案截在上限：真到那一步该改文案，不是把气泡拉到跨半个屏幕');
    // 12~13 字的中文（17 号字）落在上限以内 ⇒ 线上这三条不会被截。
    const longest = Math.max(...DECORATIONS.map((item) => item.text.length)) * 17;
    assert.ok(longest + pad * 2 <= TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
        `最长文案（${longest}px）必须还在上限内，否则线上会被 SHRINK 缩字`);
});

// ============================================================
// 三·五、点击抖动（12-03 追加：「点击添加门，放大门，推土机 增加一个抖动的动画反馈」）
// ============================================================

test('★★模型：抖动两端恰好归 0、幅度不越界、且真的左右来回（不是单向推）', () => {
    assert.equal(territoryTapShakeOffsetX(0), 0, '起手必须是 0（点下去那一帧不许已经偏着）');
    assert.equal(territoryTapShakeOffsetX(TERRITORY_TAP_SHAKE_SECONDS), 0, '到点必须回 0');
    assert.equal(territoryTapShakeOffsetX(TERRITORY_TAP_SHAKE_SECONDS + 1), 0, '超时后恒 0');

    let maxAbs = 0;
    let positive = false;
    let negative = false;
    for (let step = 1; step < 120; step += 1) {
        const value = territoryTapShakeOffsetX((TERRITORY_TAP_SHAKE_SECONDS * step) / 120);
        maxAbs = Math.max(maxAbs, Math.abs(value));
        if (value > 0.01) positive = true;
        if (value < -0.01) negative = true;
    }
    assert.ok(maxAbs <= TERRITORY_TAP_SHAKE_AMPLITUDE_PX + 1e-9,
        `峰值 ${maxAbs.toFixed(3)} 越过了幅度 ${TERRITORY_TAP_SHAKE_AMPLITUDE_PX}（会晃出格）`);
    assert.ok(maxAbs > TERRITORY_TAP_SHAKE_AMPLITUDE_PX * 0.5,
        `峰值只有 ${maxAbs.toFixed(3)}px，太小看不见`);
    assert.ok(positive && negative, '必须左右都到 —— 只往一边偏是「被推了一下」，不是「抖」');
});

test('★模型：带阻尼 —— 第一摆明显比最后一摆大（否则读成「一直在震」）', () => {
    const peakIn = (from: number, to: number): number => {
        let peak = 0;
        for (let step = 0; step <= 60; step += 1) {
            const t = from + (to - from) * (step / 60);
            peak = Math.max(peak, Math.abs(territoryTapShakeOffsetX(TERRITORY_TAP_SHAKE_SECONDS * t)));
        }
        return peak;
    };
    const head = peakIn(0, 0.3);
    const tail = peakIn(0.75, 1);
    assert.ok(head > tail * 2, `头 ${head.toFixed(3)}px 与尾 ${tail.toFixed(3)}px 差得不够（阻尼没生效）`);
});

test('★模型：脏 `elapsed` 一律 0（`setPosition(NaN)` 会让整栋楼从画面消失且零报错）', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.2]) {
        assert.equal(territoryTapShakeOffsetX(bad), 0, `elapsed = ${String(bad)} 应回 0`);
    }
});

// ============================================================
// 四、视图层：真沙盒（cf. `tests/helpers/territory-station-fixtures`）
// ============================================================

type StationFixture = typeof import('./helpers/territory-station-fixtures');
let stationFixture: StationFixture | null = null;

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

/** 随机资源格开出来后的真几何（`territory_random_resource_v1`，212 见方、trim 147×129）。 */
const ICON_FRAME = {
    rect: { width: 147, height: 129 },
    originalSize: { width: 212, height: 212 },
    offset: { x: 0.5, y: -0.5 },
};
/** 气泡底图随便给个对象即可：视图只判 `frame !== null`，不读尺寸（尺寸在 prefab）。 */
const BUBBLE_FRAME = { name: 'frame_03' };

function renderDecoration(
    handle: ReturnType<StationFixture['makeStationView']>,
    text: string,
    extra: Record<string, unknown> = {},
): void {
    handle.view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: false,
        bubbleText: text,
        levelBubbleFrame: BUBBLE_FRAME,
        ...extra,
    });
}

test('★★视图：配了文案的装饰格命中区被单独放开（`interactive = false` 也要能点）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderDecoration(handle, DECORATIONS[0].text);
    assert.equal(handle.view.button.interactable, true,
        '装饰格本来没有业务可派发 ⇒ interactive=false；不单独放开的话 cc.Button 连 CLICK 都不发');

    renderDecoration(handle, '');
    assert.equal(handle.view.button.interactable, false,
        '没配文案 ⇒ 退回"不可点"，与引入气泡之前一致（别留一个白吃点击的命中区）');
});

test('★★视图：点一下弹气泡（文案 = 表里那条），且**不放任何事件**', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationEmitLog.length = 0;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[0].text);
    assert.equal(handle.view.levelBubbleNode.active, false, '没点之前不许自己冒出来');

    handle.root.emit('click');

    assert.equal(fixture.stationEmitLog.length, 0,
        '装饰格的 site 是 null —— 落进 STATION_TAP 会被当成"开章节选择"，绝不能发');
    assert.equal(handle.view.levelBubbleNode.active, true, '点一下要弹');
    assert.equal(handle.view.badgeLabel.string, DECORATIONS[0].text, '气泡里是表里那条文案');
    assert.equal(handle.view.levelBubbleLevelLabel.node.active, false, '不是 PVP 头像气泡，等级角标要藏掉');
});

test('★★视图：再点一次提前收起（同一个出口，不另开计时器）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[1].text);

    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleNode.active, true);
    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleNode.active, false,
        '「再次点击气泡提前关闭」—— 点建筑或点气泡都算（两颗 Button 都接同一个 handleClick）');
});

test('★★视图：满 3 秒自动收起（不依赖下一次 render —— 地图每秒才重画一次）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[2].text);

    handle.root.emit('click');
    handle.view.update(TERRITORY_DECORATION_BUBBLE_SECONDS - 0.1);
    assert.equal(handle.view.levelBubbleNode.active, true, '差 0.1 秒时还该在');

    handle.view.update(0.2);
    assert.equal(handle.view.levelBubbleNode.active, false,
        '到点这一帧要自己收：只靠每秒一次的 render 会多挂将近一秒');
});

test('★★视图：站点格就算带了 `bubbleText` 也不弹，点击仍走业务事件', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    fixture.stationEmitLog.length = 0;
    const handle = fixture.makeStationView();
    const site = { cellId: 327, type: 'stage' };
    handle.view.render({
        site,
        icon: ICON_FRAME,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        bubbleText: DECORATIONS[0].text,
        levelBubbleFrame: BUBBLE_FRAME,
    });

    handle.root.emit('click');

    assert.equal(handle.view.levelBubbleNode.active, false, '站点格不许弹说明气泡');
    assert.equal(fixture.stationEmitLog.length, 1, '站点格必须照旧派发 STATION_TAP');
});

test('★视图：换文案（池化复用换格）要收起旧气泡', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[0].text);
    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleNode.active, true);

    renderDecoration(handle, DECORATIONS[1].text);
    assert.equal(handle.view.levelBubbleNode.active, false,
        '换了建筑（文案变了）⇒ 3 秒内换格也不许把上一格的气泡挂在新建筑头上');
});

test('★视图：`dispose` 之后气泡开关归零（命中区与视觉节点不在一棵树上）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[0].text);
    handle.view.dispose();

    assert.equal(handle.view.toggleDecorationBubble(), false,
        '拆掉的视图不许还能"弹空气泡"（按钮 interactable 是按文案放开的）');
});

test('★★视图：点一下建筑就开始左右晃，走完 0.3 秒精确归位', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[0].text);
    const base = handle.icon.position.x;

    handle.root.emit('click');
    assert.equal(handle.icon.position.x, base, '点下去那一帧还在 0 相位（抖动从下一帧开始）');

    // 逐帧采样：0.3 秒里要左右都到过，且始终不越界
    let positive = false;
    let negative = false;
    for (let frame = 0; frame < 5; frame += 1) {
        handle.view.update(0.04);
        const offset = handle.icon.position.x - base;
        assert.ok(Math.abs(offset) <= TERRITORY_TAP_SHAKE_AMPLITUDE_PX + 1e-6,
            `第 ${frame} 帧偏移 ${offset.toFixed(3)}px 越界（幅度 ${TERRITORY_TAP_SHAKE_AMPLITUDE_PX}）`);
        if (offset > 0.2) positive = true;
        if (offset < -0.2) negative = true;
    }
    assert.ok(positive && negative, '五帧里必须左右都出现过 —— 只往一边动说明算成了单向位移');

    for (let frame = 0; frame < 6; frame += 1) handle.view.update(0.04);
    assert.equal(handle.icon.position.x, base, '0.3 秒后必须**精确**回到基准 X（否则整栋楼会永久偏着）');
});

test('★★视图：再点一次（收起气泡）也会晃 —— 两个入口走同一个出口', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[1].text);
    const base = handle.icon.position.x;

    handle.root.emit('click');
    for (let frame = 0; frame < 10; frame += 1) handle.view.update(0.04);
    assert.equal(handle.icon.position.x, base, '第一轮已经走完');

    handle.root.emit('click');            // 收起气泡
    handle.view.update(0.04);
    assert.notEqual(handle.icon.position.x, base, '关气泡那一下同样要晃（点建筑 / 点气泡都是同一条 toggle）');
    for (let frame = 0; frame < 10; frame += 1) handle.view.update(0.04);
    assert.equal(handle.icon.position.x, base);
});

test('★★视图：站点格点了不抖 —— 抖动只属于这三栋装饰', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    // 站点格：给了文案也不采纳（`territoryDecorationBubbleText` 挡掉）⇒ 走业务事件，不抖。
    handle.view.render({
        site: { cellId: 7 },
        icon: ICON_FRAME,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        bubbleText: DECORATIONS[0].text,
        levelBubbleFrame: BUBBLE_FRAME,
    });
    const base = handle.icon.position.x;
    handle.root.emit('click');
    handle.view.update(0.04);
    assert.equal(handle.icon.position.x, base, '站点格点击是开战 / 领取，不许附带抖动');
});

test('★视图源码：抖动走**位移**通道，不碰缩放，也不许被生成抖动的早退挡掉', () => {
    // 唯一落节点的出口：基准 X 上加偏移
    const writeAt = STATION_SRC.indexOf('private writeIconPosition(): void {');
    assert.ok(writeAt > 0, '`writeIconPosition` 要能定位');
    const writeBody = STATION_SRC.slice(writeAt, STATION_SRC.indexOf('\n    }', writeAt));
    assert.match(writeBody, /const x = this\.iconBaseX \+ this\.tapShakeOffsetX;/,
        '点击抖动是**位移**：加在基准 X 上（基准由 `setIconBase` 管，抖完不用补帧）');
    assert.doesNotMatch(writeBody, /tapShakeOffsetX[\s\S]*Scale/, '位移通道里不许出现缩放');

    // 缩放通道不许掺它（否则与 `iconBaseScale × buildingShake × pop` 打架）
    const scaleAt = STATION_SRC.indexOf('private writeIconScale(): void {');
    const scaleBody = STATION_SRC.slice(scaleAt, STATION_SRC.indexOf('\n    }', scaleAt));
    assert.doesNotMatch(scaleBody, /tapShake/i, '`writeIconScale` 不许出现点击抖动 —— 那是另一条通道');

    // 每帧推进必须排在「生成抖动没在播就 return」之前，否则点一下永远不抖
    const updateAt = STATION_SRC.indexOf('update(deltaTime: number): void {');
    const updateBody = STATION_SRC.slice(updateAt, STATION_SRC.indexOf('\n    }', updateAt));
    const stepAt = updateBody.indexOf('this.stepTapShake(deltaTime);');
    const earlyReturnAt = updateBody.indexOf('if (this.buildingShakeElapsed < 0) return;');
    assert.ok(stepAt > 0, '`update` 里要推进点击抖动');
    assert.ok(earlyReturnAt > 0 && stepAt < earlyReturnAt,
        '推进必须早于生成抖动的早退 —— 排在后面的话「没在生成抖动」时点击就永远不晃');

    // 触发点在气泡的唯一出口里（点建筑 / 点气泡都算）
    const toggleAt = STATION_SRC.indexOf('toggleDecorationBubble(): boolean {');
    const toggleBody = STATION_SRC.slice(toggleAt, STATION_SRC.indexOf('\n    }', toggleAt));
    assert.match(toggleBody, /this\.playTapShake\(\);/, '气泡开关里要登记抖动');
});

test('★★视图源码：气泡分支与点播一样排在 `STATION_TAP` 之前', () => {
    const at = STATION_SRC.indexOf('private readonly handleClick');
    assert.ok(at > 0, 'TerritoryStationView 要有 handleClick');
    const body = STATION_SRC.slice(at, STATION_SRC.indexOf('\n    };', at));
    const bubbleAt = body.indexOf('toggleDecorationBubble()');
    const tapAt = body.indexOf('STATION_TAP');
    assert.ok(bubbleAt > 0, 'handleClick 里要有气泡分支');
    assert.ok(tapAt > 0, 'handleClick 里要派发 STATION_TAP');
    assert.ok(bubbleAt < tapAt,
        '气泡分支必须 early-return 在 STATION_TAP 之前：装饰格的 site 是 null，落下去就是"开章节选择"');
    assert.match(body, /this\.tapBubbleText !== '' && !this\.site/,
        '判据要同时看「配了文案」与「没有 site」两个条件');
});

test('★★视图源码：气泡宽度走 model 的纯函数，不许在视图里写死数字', () => {
    assert.match(STATION_SRC, /this\.levelBubbleTransform\.setContentSize\(width, MAP_MARKER_BUBBLE_HEIGHT\)/,
        '撑宽要落在 LevelBubble 的 UITransform 上（九宫格拉中间段）');
    assert.match(STATION_SRC, /territoryDecorationBubbleWidth\(textWidth\)/,
        '宽度必须走 `territoryDecorationBubbleWidth`（上下限与 NaN 兜底都在那边）');
    assert.match(STATION_SRC, /label\.overflow = Label\.Overflow\.NONE/,
        '量宽前必须切 NONE，否则量到的是出厂宽（气泡会先窄后宽地弹一下）');
});

// ============================================================
// 五、上游层：装配按 id 查表、地图按 id 取文案
// ============================================================

test('★★上游：装配把 `bubbleText` 收进 `buildId → 文案` 的表（空串不进表）', () => {
    const at = PAGE_ASSETS_SRC.indexOf('async function loadBuildAssets');
    assert.ok(at > 0, 'TerritoryPageAssets 要有 loadBuildAssets');
    const body = PAGE_ASSETS_SRC.slice(at, PAGE_ASSETS_SRC.indexOf('\nasync function ', at + 10));
    assert.match(body, /if \(row\.bubbleText\) bubbles\.set\(row\.buildId, row\.bubbleText\)/,
        '只有非空文案才进表：空串进表会让「没配文案」与「配了空串」两种状态分不开');
    assert.match(body, /return \{ frames, beforeFrames, scales, bubbles \}/,
        '美术包要把 bubbles 透传出去（`beforeFrames` = 关卡营地两态外观，一并透传）');
});

test('★★上游：地图按 `buildingId` 查文案，站点格段落里不许出现这个字段', () => {
    assert.match(MAP_VIEW_SRC, /input\.art\.buildBubbles\?\.get\(buildingId\)/,
        '随机格按建筑 id 查文案（别在视图里抄一份对照表）');
    assert.match(MAP_VIEW_SRC, /levelBubbleFrame: bubbleText !== '' \? input\.art\.levelBubbleFrame \?\? null : null/,
        '没配文案时连底图都不给，保证与引入气泡之前逐像素一致');
    // 站点格（`stationRenderOf`）那条路不许出现 bubbleText：站点格点击要派发业务事件。
    const renderOf = MAP_VIEW_SRC.indexOf('function stationRenderOf');
    if (renderOf > 0) {
        const body = MAP_VIEW_SRC.slice(renderOf, renderOf + 6000);
        assert.ok(!/bubbleText/.test(body),
            '站点格不许给 bubbleText —— 气泡会吞掉开战 / 领取的点击');
    }
});

// ============================================================
// 六、白底图（2026-12-03：需求「点击领地装饰建筑弹出的对话使用白色的对话框」）
// ============================================================
//
// 原来的说明气泡借的是「已通关」蓝胶囊 `frame_03`，文案压在蓝底上。2026-12-03 美术给了
// 一张**同尺寸同形状的米白气泡**（`qipao_01`：94×45、黑描边、下方小尖角）⇒ 只换底图，
// 落点 / 宽度撑开 / 3 秒收起全部照旧。四条判据，缺一条就是「换了张图但没生效」：
//   ① 图真的在包里，且尺寸 = 气泡高度（尺寸错 ⇒ 九宫格拉扁 / 气泡扎进地块）；
//   ② 九宫格切边避开圆角与尖角（否则一撑宽圆角就被拉坏）；
//   ③ 装配 → 地图 → 视图三处接线都在（少一处就回落到蓝胶囊，且零报错）；
//   ④ 米白底上的文字改深棕（白字压在奶白底上等于没字）。

const DECOR_BUBBLE_PNG = 'image/spawn-region/decor_bubble.png';
const DECOR_BUBBLE_META = 'assets/bundles/battle/image/spawn-region/decor_bubble.png.meta';

test('★★资源：白气泡底图在包里，尺寸 94×45（= 关卡胶囊 / 气泡高度，换了图也不用改落点）', () => {
    assert.ok(assetExists(DECOR_BUBBLE_PNG), `包里没有 ${DECOR_BUBBLE_PNG}`);
    const { width, height } = decodePngRgba(assetPath(DECOR_BUBBLE_PNG));
    assert.equal(width, TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH);
    assert.equal(height, TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT);
    assert.equal(TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT, MAP_MARKER_BUBBLE_HEIGHT,
        '气泡高度必须与 `MAP_MARKER_BUBBLE_HEIGHT`（45）一致：`applyLevelBubblePosition` 按它抬高度');
});

test('★★资源：米白底 + 黑描边（白字压上去必须改深色，这条是「为什么要改文字色」的物证）', () => {
    const { width, pixels } = decodePngRgba(assetPath(DECOR_BUBBLE_PNG));
    const at = (x: number, y: number): [number, number, number, number] => {
        const index = (y * width + x) * 4;
        return [pixels[index], pixels[index + 1], pixels[index + 2], pixels[index + 3]];
    };
    const [r, g, b, a] = at(Math.round(width / 2), 18);
    assert.ok(a > 200, '气泡主体必须是实心的（半透明底上写字会糊）');
    const fill = 0.299 * r + 0.587 * g + 0.114 * b;
    assert.ok(fill > 200, `底色应当是浅色（实测亮度 ${fill.toFixed(1)}）——「白色的对话框」`);
    const [er, eg, eb] = at(0, 18);
    assert.ok(0.299 * er + 0.587 * eg + 0.114 * eb < 60, '左边缘要有一道深描边（美术稿是黑边）');
});

test('★★资源：白框主体到 raw 36 行为止、尖角 8 行 ⇒ 字要抬 4（数字回 PNG 量，不许抄 frame_02）', () => {
    const { width, height, pixels } = decodePngRgba(assetPath(DECOR_BUBBLE_PNG));
    const rowWidth = (y: number): number => {
        let first = -1;
        let last = -1;
        for (let x = 0; x < width; x++) {
            if (pixels[(y * width + x) * 4 + 3] > 60) {
                if (first < 0) first = x;
                last = x;
            }
        }
        return first < 0 ? 0 : last - first + 1;
    };
    // 主体 = 一整条宽的行；尖角 = 只剩中间几条像素的行。
    let bodyBottom = -1;
    for (let y = 0; y < height; y++) {
        if (rowWidth(y) > TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH / 2) bodyBottom = y;
    }
    assert.equal(bodyBottom, TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW,
        '主体最后一行变了 ⇒ 尖角长度跟着变，`BODY_CENTER_LIFT_Y` 必须重算');
    assert.equal(TERRITORY_DECORATION_BUBBLE_TAIL_ROWS,
        TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT - TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW - 1);
    assert.equal(rowWidth(height - 1) < 8, true, '最下面一行只剩尖角的尖端（几个像素）');
    // 逐行量出来的主体中心：raw 0..36 的中心在 raw 18，比节点中心（raw 22.5）高 4.5 - 0.5 = 4。
    const bodyCenterRow = (0 + TERRITORY_DECORATION_BUBBLE_BODY_BOTTOM_ROW) / 2;
    const nodeCenterRow = (height - 1) / 2;
    assert.equal(nodeCenterRow - bodyCenterRow, TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y,
        '抬升量必须等于「节点中心 − 主体中心」，这才是「字坐在白框正中」');
});

test('★★资源：九宫格切边避开圆角与下方尖角，撑宽时圆角 / 尾巴不变形', () => {
    const meta = JSON.parse(readFileSync(DECOR_BUBBLE_META, 'utf8')) as {
        subMetas: Record<string, { importer: string; userData: Record<string, number> }>;
    };
    const frame = Object.values(meta.subMetas).find((sub) => sub.importer === 'sprite-frame');
    assert.ok(frame, 'meta 里要有 sprite-frame 子资源');
    const { borderTop, borderBottom, borderLeft, borderRight, width, height } = frame.userData;
    assert.equal(width, TERRITORY_DECORATION_BUBBLE_FRAME_WIDTH);
    assert.equal(height, TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT);
    // 圆角约 8px ⇒ 左右切边必须把圆角整段留在固定区，否则一撑宽圆角就被横向拉扁。
    assert.ok(borderLeft >= 8 && borderRight >= 8,
        `左右切边要 ≥ 圆角（实测 ${borderLeft}/${borderRight}）`);
    // 尖角占最下 8 行 ⇒ 下边必须盖住它，别让尾巴跨在「拉伸带」与「固定区」中间（会撕开）。
    assert.ok(borderBottom >= 8, `下边切边要盖住下方尖角（实测 ${borderBottom}）`);
    assert.ok(borderTop >= 8, `上边切边要盖住上圆角（实测 ${borderTop}）`);
    assert.ok(borderLeft + borderRight < width, '左右切边之和必须小于图宽，否则中间没得拉');
    assert.equal(borderLeft, borderRight, '左右对称：尖角在正中，切边不对称会把尾巴推离中心');
});

test('★★接线：页面加载 → 地图只给配了文案的随机格 → 视图只在「点了才弹」时用', () => {
    assert.equal(TERRITORY_DECORATION_BUBBLE_FRAME_PATH, 'image/spawn-region/decor_bubble/spriteFrame');
    assert.ok(PAGE_ASSETS_SRC.includes('TERRITORY_DECORATION_BUBBLE_FRAME_PATH'),
        '`TerritoryPageAssets` 没按常量加载白气泡');
    assert.ok(PAGE_ASSETS_SRC.includes('loadFrame(assets, TERRITORY_DECORATION_BUBBLE_FRAME_PATH)'),
        '加载调用要落在 `loadTerritoryBattleArt` 的 Promise.all 里');
    assert.match(PAGE_ASSETS_SRC, /return \{[^}]*decorationBubbleFrame/,
        '装配没把 `decorationBubbleFrame` 交出去 ⇒ 视图永远拿不到白底图');
    assert.match(MAP_VIEW_SRC,
        /decorationBubbleFrame: bubbleText !== '' \? input\.art\.decorationBubbleFrame \?\? null : null/,
        '随机格要按「有没有文案」给白底图；没配文案的格子一个像素都不该变');
    assert.match(STATION_SRC, /const frame = tapBubble\s*\n?\s*\? content\.decorationBubbleFrame \?\? content\.levelBubbleFrame \?\? null\s*\n?\s*: content\.levelBubbleFrame \?\? null;/,
        '视图只该在「说明气泡」这一支换底图；关卡编号 / PVP 仍走自己的蓝 / 红胶囊');
});

test('★★视图：点开后底图是米白那张，收起 / 编号气泡仍是蓝胶囊', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const WHITE_FRAME = { name: 'decor_bubble' };
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[0].text, { decorationBubbleFrame: WHITE_FRAME });

    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleSprite.spriteFrame, WHITE_FRAME,
        '说明气泡（点了才弹）必须用米白底图');

    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleNode.active, false, '再点一次收起（不是把白图留给下一格）');
    // 收起这一帧是**不可见**分支：直接用这一棵子树画一句编号，必须是蓝胶囊（白图不许渗透过去）。
    handle.view.render({
        site: null, icon: ICON_FRAME, caption: '', tint: handle.iconSprite.color, badge: '',
        interactive: false, levelBubble: '1-1', levelBubbleFrame: BUBBLE_FRAME,
    });
    assert.equal(handle.view.levelBubbleSprite.spriteFrame, BUBBLE_FRAME,
        '关卡编号气泡仍走自己的蓝胶囊 —— 白底图只属于「点了才弹」那一支');
});

test('★★视图：白底图没加载到时回落蓝胶囊（宁可旧一点，不许「点了没字」）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderDecoration(handle, DECORATIONS[1].text, { decorationBubbleFrame: null });
    handle.root.emit('click');
    assert.equal(handle.view.levelBubbleNode.active, true, '没图也要弹');
    assert.equal(handle.view.levelBubbleSprite.spriteFrame, BUBBLE_FRAME, '回落到编号胶囊');
});

test('★★文字：与野怪那只白气泡**同一套字**（16 号 / 纯黑 / 加粗 / 不描边）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const WHITE_FRAME = { name: 'decor_bubble' };
    const handle = fixture.makeStationView();

    renderDecoration(handle, DECORATIONS[0].text, { decorationBubbleFrame: WHITE_FRAME });
    handle.root.emit('click');
    const label = handle.view.badgeLabel;
    // 直接读**野怪那份常量**：两边各抄一个数字，改一边就悄悄变成两种字。
    assert.equal(label.fontSize, TERRITORY_MONSTER_BUBBLE_FONT_SIZE, '字号必须与野怪气泡同源');
    assert.equal(label.lineHeight, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT, '行高同源');
    assert.equal(label.isBold, true, '字重同源：两只都是加粗');
    assert.equal(label.spacingX, 0, '野怪那只的字距是 0（编号胶囊的 -1 是给 `1-1` 收紧的）');
    const color = label.color;
    assert.equal(color.r + color.g + color.b, 0, `说明气泡的字要是纯黑（实测 ${color.r},${color.g},${color.b}）`);
    assert.equal(label.enableOutline, false, '黑字不要描边：16 号字上那道边只会糊掉笔画');
    assert.equal(label.outlineWidth, 0, '关描边时宽度也要归零，别留「关不干净」的尾数');

    // 反向：同一颗 Label 换成「编号气泡」时必须整组写回白字（2026-12-07 起两边都不描边）。
    handle.view.render({
        site: null, icon: ICON_FRAME, caption: '', tint: handle.iconSprite.color, badge: '',
        interactive: false, levelBubble: '1-1', levelBubbleFrame: BUBBLE_FRAME,
    });
    assert.equal(handle.view.badgeLabel.color.r, 255, '编号气泡仍是白字');
    assert.equal(handle.view.badgeLabel.color.g, 255);
    assert.equal(handle.view.badgeLabel.color.b, 255);
    assert.equal(handle.view.badgeLabel.enableOutline, false, '编号气泡按需求摘掉黑描边，不许从这颗池化 Label 上回来');
    assert.equal(handle.view.badgeLabel.outlineWidth, 0, '描边宽度也要归零，别留「关不干净」的尾数');
});

test('★★文字：字块上下居中在**白框主体**（尾巴不算），不是编号胶囊的 +5', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();

    renderDecoration(handle, DECORATIONS[0].text, { decorationBubbleFrame: { name: 'decor_bubble' } });
    handle.root.emit('click');
    assert.equal(handle.badge.position.y, TERRITORY_DECORATION_BUBBLE_TEXT_Y,
        '文字框中心要落在白框主体中心（节点中心 + 尾巴的一半）');
    assert.equal(TERRITORY_DECORATION_BUBBLE_TEXT_Y,
        TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y + TERRITORY_DECORATION_BUBBLE_TEXT_NUDGE_Y,
        '视图写的是「几何中心 + 手调」：手调默认 0，真机微调只动它');
    assert.equal(TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y, 4,
        '白框主体占 raw 0..36、尖角 37..44 ⇒ 主体中心比节点中心高 8/2 = 4');
    assert.notEqual(TERRITORY_DECORATION_BUBBLE_BODY_CENTER_LIFT_Y, MAP_MARKER_BADGE_TEXT_Y,
        '编号胶囊的 +5 是给「1-1 给小尾巴让位」手调的，说明气泡不能沿用');
    // 编号气泡要回到 +5：同一颗节点池化复用，收摊后残留 +4 会让编号整体偏下。
    handle.view.render({
        site: null, icon: ICON_FRAME, caption: '', tint: handle.iconSprite.color, badge: '',
        interactive: false, levelBubble: '1-1', levelBubbleFrame: BUBBLE_FRAME,
    });
    assert.equal(handle.badge.position.y, MAP_MARKER_BADGE_TEXT_Y, '编号气泡仍是 +5');
});
