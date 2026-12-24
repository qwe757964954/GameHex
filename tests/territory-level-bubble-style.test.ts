import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    MAP_MARKER_BADGE_BOLD,
    MAP_MARKER_BADGE_FONT_SIZE,
    MAP_MARKER_BADGE_HEIGHT,
    MAP_MARKER_BADGE_LINE_HEIGHT,
    MAP_MARKER_BADGE_SPACING_X,
    MAP_MARKER_BADGE_TEXT_Y,
    MAP_MARKER_BADGE_WIDTH,
} from '../assets/script/app/common/MapMarkerBadge';
import { territoryLevelBubbleText } from '../assets/script/app/territory/model/TerritoryLevelBubble';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import type { TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';

/** 造一个"只需要 `type`"的站点（`territoryLevelBubbleText` 的入参就是这么窄）。 */
const siteOf = (type: TERRITORY_SITE_TYPE) => ({ type });
/** 造一个只用得上 `chapterId` / `stage` 的关卡。 */
const stageOf = (chapterId: number, stage: number) =>
    ({ chapterId, stage } as unknown as TerritoryCampaignStage);

/**
 * 关卡编号气泡（`1-1`）的文字样式，2026-10-28 按美术效果图对齐。
 *
 * 美术稿和当时线上实拍差在两处，**都不是字号**：
 *   ① 笔画：美术稿笔画约占字高 25%，常规体只有 14% ⇒ 必须 `isBold`；
 *   ② 字距：美术稿是 `1-1` 三字紧贴，线上是 `1 - 1`（字符串里塞了空格）。
 * 字号（`MAP_MARKER_BADGE_FONT_SIZE = 19`：15 → 17 是 2026-10-28「调大 15%」，
 * 2026-12-09 用户「BadgeLabel 字号改成 19」再上调，行高同步 23 → 26），
 * 字块仍在 88×30 的内容框内。这里**不钉字号数值**，
 * 只钉字重、字距、描边关闭，以及「间距不许写进字符串」。
 *
 * 2026-12-07 用户「关卡提示文字去除黑色描边」：原「靠 3px 黑描边模拟超粗体」那条口径作废，
 * 现在白字 + 加粗，描边开关与宽度一起关（Label 池化复用，见下面那条用例）。
 */

const stationView = (): string =>
    readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const mapView = (): string =>
    readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
/** 气泡文案的唯一真源（2026-11-02 从 `TerritoryMapView` 搬进 model）。 */
const levelBubble = (): string =>
    readFileSync('assets/script/app/territory/model/TerritoryLevelBubble.ts', 'utf8');

/**
 * 从源码里取 `export const X = '…';` 的字面量。
 *
 * `TerritoryMapView` 顶部 `import ... from 'cc'` ⇒ node 里**不能直接 import**（没有引擎），
 * 所以气泡文案这类纯字符串常量只能读文本比对。
 */
function textConst(source: string, name: string): string {
    const hit = source.match(new RegExp(`export const ${name} = '([^']*)';`));
    return hit ? hit[1] : '';
}

test('编号气泡必须加粗：美术稿笔画约占字高 25%，常规体只有 14%', () => {
    assert.equal(MAP_MARKER_BADGE_BOLD, true, '`1-1` 在美术稿上是超粗体，不加粗怎么调字号都不像');
    assert.match(stationView(), /this\.badgeLabel\.isBold = MAP_MARKER_BADGE_BOLD;/);
    // 反向：不能再有写死的 `isBold = false`
    assert.doesNotMatch(stationView(), /this\.badgeLabel\.isBold = false/,
        '气泡样式必须整组覆盖，不能回落到 prefab 的旧角标口径（12/16/常规体）');
});

test('编号气泡不许有描边（2026-12-07 用户「关卡提示文字去除黑色描边」）', () => {
    // 开关和宽度**一起关**：Label 是池化复用的，只关开关不归零宽度，
    // 下一格切回来时旧宽度还在 Label 上，中间几行就带着看不见的描边参与排版。
    assert.match(stationView(), /this\.badgeLabel\.enableOutline = false;/);
    assert.match(stationView(), /this\.badgeLabel\.outlineWidth = 0;/);
    // 反向：不许再把描边加回来补字重（原先靠 3px 黑边模拟超粗体，已被需求否掉）。
    assert.doesNotMatch(stationView(), /this\.badgeLabel\.enableOutline = true/,
        '描边已按需求摘掉，别再把它当字重补丁加回来');
    assert.doesNotMatch(stationView(), /this\.badgeLabel\.outlineWidth = MAP_MARKER_BADGE_OUTLINE_WIDTH/);
});

test('字距走 spacingX，不许靠字符串里的空格凑', () => {
    assert.ok(MAP_MARKER_BADGE_SPACING_X < 0,
        'Arial 数字侧边距偏大，`1-1` 会显得松，要用负字距收紧');
    // 2026-11-02：文案拼法搬进 `model/TerritoryLevelBubble`（点击提示要「名字同气泡文案」，
    // 两处必须同源）。判据跟着搬，但口径不变：连字符两侧不许有空格。
    const source = levelBubble();
    assert.ok(source.includes('`${stage.chapterId}-${stage.stage}`'),
        '美术稿是 `1-1`，连字符两侧不留空格');
    assert.ok(!source.includes('`${stage.chapterId} - ${stage.stage}`'),
        '⛔ 空格宽度跟字号绑定，塞进字符串后换字号 / 换字体就会漂 —— 间距只能交给 spacingX');
    // 反向钉住"视图不许再自己拼一份"：拼法只许有一个出处。
    assert.ok(!mapView().includes('${stage.chapterId}-${stage.stage}'),
        'MapView 又自己拼了一遍编号 ⇒ 与提示文案各改一半就会对不上');
});

test('renderLevelBubble 必须把字重 / 字距 / 行高 / 抬升真的写进 Label', () => {
    const source = stationView();
    assert.match(source, /this\.badgeLabel\.spacingX = MAP_MARKER_BADGE_SPACING_X;/);
    assert.match(source, /this\.badgeLabel\.lineHeight = MAP_MARKER_BADGE_LINE_HEIGHT;/);
    assert.match(source, /this\.badgeLabel\.node\.setPosition\(0, MAP_MARKER_BADGE_TEXT_Y, 0\);/);
    // 只剩字号一处硬编码是允许的，但要经常量出口
    assert.match(source, /this\.badgeLabel\.fontSize = MAP_MARKER_BADGE_FONT_SIZE;/);
});

test('行高要装得进文字节点，否则 SHRINK 会把刚调好的字号又缩回去', () => {
    assert.ok(MAP_MARKER_BADGE_LINE_HEIGHT >= MAP_MARKER_BADGE_FONT_SIZE,
        '行高小于字号会把字裁掉');
    assert.ok(MAP_MARKER_BADGE_HEIGHT >= MAP_MARKER_BADGE_LINE_HEIGHT,
        '文字节点只有 30 高，行高再大就会触发 Overflow.SHRINK 反缩字号');
});

test('文字抬升不能把自己顶出气泡框', () => {
    assert.ok(MAP_MARKER_BADGE_TEXT_Y > 0, '气泡底部有小尾巴，居中会被尾巴吃掉一截');
    assert.ok(MAP_MARKER_BADGE_TEXT_Y < MAP_MARKER_BADGE_HEIGHT / 2,
        '抬太多文字会顶到框上沿');
});

// ============================================================
// 气泡**文案**：异步据点「PVP」（初始点位已不再挂「章节」气泡）
// ============================================================

test('异步据点的气泡文案必须是 PVP，不许再显示章节-关卡编号', () => {
    const source = levelBubble();
    assert.equal(textConst(source, 'TERRITORY_ASYNC_PVP_BUBBLE_TEXT'), 'PVP');
    // 判据必须在**编号之前**：异步据点也绑了 `stage`（configId 2000x），
    // 先算编号的话只有"没绑关卡"的异步据点才会变 —— 看起来像没改。
    const at = source.indexOf('site?.type === TERRITORY_SITE_TYPE.AsyncPvp');
    assert.ok(at > 0, '异步据点的判定要排在章节-关卡的模板串之前');
    assert.ok(at < source.indexOf('`${stage.chapterId}-${stage.stage}`'),
        '一旦把 `isAsyncPvp` 挪到编号后面，线上还是显示 `1-4`');
    // 反向：`asyncPvp` 那一支不许再拼编号。
    const branch = source.slice(at, source.indexOf("return TERRITORY_ASYNC_PVP_BUBBLE_TEXT", at));
    assert.doesNotMatch(branch, /chapterId/);
    // 行为口径（沙箱里拼源码之后，真函数也跑一遍 —— 上面几条只是防"有人在别处又拼一份"）。
    assert.equal(territoryLevelBubbleText(siteOf('asyncPvp'), stageOf(2, 4)), 'PVP');
    assert.equal(territoryLevelBubbleText(siteOf('stage'), stageOf(2, 4)), '2-4');
    assert.equal(territoryLevelBubbleText(siteOf('fixedResource'), stageOf(2, 4)), '2-4');
    assert.equal(territoryLevelBubbleText(siteOf('stage'), null), undefined);
});

test('「PVP」文案必须装得进气泡（不触发 SHRINK 缩字）', () => {
    assert.ok('PVP'.length * MAP_MARKER_BADGE_FONT_SIZE <= MAP_MARKER_BADGE_WIDTH);
});
