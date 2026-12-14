/**
 * 气泡落点：**模型可见顶**要适配任意宝箱 / 角色模型（2026-12-11 第 186f 批）。
 *
 * 用户原话：
 * > 「气泡的位置应该在模型的上方（适配任意的宝箱模型/角色模型）现在遮挡了
 * >  或者你把这个预制的名字告诉我」
 *
 * 截图里的对号气泡压在模型下半身上 —— 站点视图只用**静态帧**估高，
 * 而这一格屏上真正站着的是「角色 / 序列帧 / 卡牌形象」，比那张帧高。
 *
 * 这份钉三件事：
 * ① 锚点约定唯一（`bubbleAnchor`，BOSS 守卫早就在用，三个视图共用同一个常量）；
 * ② 站点模型顶 = 「锚点 > BOSS 实测 > 帧可见高」与 `Icon` 子树取**较大值**；
 * ③ 地图侧逐格取「站点 / 救援主角 / 预告卡牌」三者最高 —— 谁高躲谁；
 * ④ **量纲统一**（2026-12-11 第 186h 批）：站点 / BOSS 量的是「相对格心」，
 *    角色 / 卡牌量的是「相对 `layout.points`」（自己补了 `HEX_GRID_CONTENT_LIFT`），
 *    气泡又落在 `point.y + lift` 上 ⇒ 站点项必须补同一个抬升，否则宝箱恒低 12.5px。
 *    用户原话（第 186h 批）：「`territory_monsterBox_L1` 这个系列的宝箱还是被气泡挡住」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../assets/script/app/territory/model/TerritoryConditionBubble';

const read = (path: string): string => readFileSync(path, 'utf8');
const STATION_SRC = 'assets/script/app/territory/view/TerritoryStationView.ts';
const MAP_VIEW_SRC = 'assets/script/app/territory/view/TerritoryMapView.ts';
const HERO_SRC = 'assets/script/app/territory/view/TerritoryChestRescueHeroView.ts';
const BOSS_SRC = 'assets/script/app/territory/view/TerritoryBossGuardView.ts';

test('★★★锚点名唯一：`bubbleAnchor` —— BOSS 守卫 / 站点模型 / 角色模型共用一个常量', () => {
    assert.equal(TERRITORY_MODEL_BUBBLE_ANCHOR, 'bubbleAnchor',
        '美术在模型 prefab 里挂的空节点名，改一次三处一起变');
    // BOSS 守卫从 12-08 就在用这个名字；不许另起一个（两个名字 = 美术挂错一个就「没反应」）。
    assert.match(read(BOSS_SRC), /export const TERRITORY_BOSS_BUBBLE_ANCHOR = TERRITORY_MODEL_BUBBLE_ANCHOR;/,
        'BOSS 的锚点常量必须直接别名到模型层那一个，别留字面量副本');
});

test('★★★站点模型顶：锚点优先，其次 BOSS 实测 / 虚影帧，最后与 `Icon` 子树取较大值', () => {
    const source = read(STATION_SRC);
    // 条件格（未解锁）没有实心模型：屏上是「宝箱图标 + 价格」那一块 UI，
    // 气泡要压在那块顶上，不能拿池化残留帧估高（12-11 截图 387 格被自己的宝箱图标盖住）。
    assert.match(source, /if \(this\.conditionMode && !this\.levelBubbleAnchorFrame\) return this\.conditionBlockTop\(\);/,
        '未解锁格按「条件块顶」算，不按帧（预告格有虚影锚点帧，那一档仍走帧）');
    assert.match(source, /return block\.chestY !== 0 \? block\.chestY \+ chestHeight \/ 2 : block\.rowY \+ iconHeight \/ 2;/,
        '块顶 = 宝箱图标顶（有宝箱那一档）或价格行顶');
    assert.match(source, /const anchorTop = this\.bubbleAnchorTop\(\);\s*if \(anchorTop !== null\) return anchorTop;/,
        '模型 prefab 里挂了 `bubbleAnchor` ⇒ 直接听它的（逐模型微调不必改代码）');
    assert.match(source, /const resolvedHeight = height > 0 \? height : this\.visibleHeightByFrame\(anchorFrame\);/,
        '尺寸非法（contentSize / originalSize 为 0）时按可见框比例兜底 —— 给 0 会让气泡贴格心、压住模型');
    assert.match(source, /const frameTop = offsets\.icon\.y \+ lift \+ resolvedHeight \/ 2 \+ this\.iconLift;/,
        '静态帧那一档保留（底部对齐 / 逐图 `iconLift` 都在里面）');
    assert.match(source, /return Math\.max\(frameTop, this\.subtreeTopOffset\(\)\);/,
        '屏上更高的是子树（序列帧建筑 / 角色预制体）时按子树算 —— 只看帧就会把气泡压进模型');
    assert.match(source, /const ownFrame = this\.iconSprite\.enabled === false \? null : this\.iconSprite\.spriteFrame;/,
        '`Icon` 的 Sprite 关掉时不许用它的帧（池化复用后那是上一格的）');
    assert.match(source, /if \(sprite\.enabled === false\) return null;/,
        '子树量高同理：关掉的 Sprite 不参与');

    // 子树按**帧的 trim 可见高**算，不用 `getBoundingBox()`（透明留白会把气泡抬到半空）。
    assert.match(source, /const topWorld = node\.worldPosition\.y\s*\+ \(trimmed\.height \/ 2 \+ frame\.offset\.y\) \* canvasScaleY \* scaleY;/,
        '精灵顶 = 节点 y + (半个可见高 + trim 偏移) × 映射 × 世界缩放（与 `applyIconPlacement` 的 `- shiftY` 同号）');
    assert.match(source, /stack\.push\(this\.iconSprite\.node\);/,
        '子树从 `Icon` 起搜（序列帧 / 光环 / 散落树都挂在它下面）');
    assert.match(source, /private stationLocalY\(worldY: number\): number \{[\s\S]{0,160}?\/ \(scaleY > 0 \? scaleY : 1\)/,
        '世界 y 折回站点根局部时要除掉世界缩放（镜头 / 层缩放不许被当成模型高度）');
});

test('★★★地图接线：站点 / 救援主角 / 预告卡牌三者取最高（角色比宝箱高时躲角色）', () => {
    const source = read(MAP_VIEW_SRC);
    assert.match(source, /const station = this\.stationViews\.get\(cellId\)\?\.modelTopOffset\(\) \?\? null;/);
    // 🔴 量纲：气泡挂在 `layout.points` 的原始 `y`（`point.y + lift`），站点模型画在
    // `cellCenter(point)` = `point.y + HEX_GRID_CONTENT_LIFT`。站点视图量的是「相对格心」，
    // 角色视图量的是「相对 `point.y`」（自己补了抬升）⇒ 站点项必须补同一个抬升，
    // 否则宝箱这一类恒低 12.5px、气泡压住箱顶（用户 2026-12-11 第 186h 批截图）。
    assert.match(source, /const stationTop = station === null \? null : station \+ HEX_GRID_CONTENT_LIFT;/,
        '站点顶要补 `HEX_GRID_CONTENT_LIFT` 才能与角色 / 卡牌、与气泡落点同尺');
    assert.match(read(MAP_VIEW_SRC), /import \{ HEX_GRID_CONTENT_LIFT \} from '\.\.\/\.\.\/\.\.\/core\/hex\/HexGridLayout';/);
    assert.match(source, /const heroTop = this\.rescueHeroView\?\.modelTopOffset\(cellId\) \?\? null;/,
        '站在宝箱旁边的救援主角也要参与（角色比宝箱高一截）');
    assert.match(source, /const cardTop = this\.bonusCardView\?\.modelTopOffset\(cellId\) \?\? null;/,
        '预告格上的卡牌形象同样参与（截图里被压住的正是它）');
    assert.match(source, /if \(heroTop !== null\) top = top === null \? heroTop : Math\.max\(top, heroTop\);/);
    assert.match(source, /if \(cardTop !== null\) top = top === null \? cardTop : Math\.max\(top, cardTop\);/);
    // 两颗气泡（条件 / 救救我）必须同源：否则交替那一拍会「跳一下」。
    assert.equal((source.match(/\(cellId: number\): number \| null => this\.cellModelTop\(cellId\)/g) ?? []).length, 2,
        '条件气泡与「救救我」都要走 `cellModelTop`，不许一边还用站点视图');
});

test('★★角色模型顶：锚点优先，否则骨架 artboard 实测（与 BOSS 同一把尺）', () => {
    const source = read(HERO_SRC);
    assert.match(source, /top: HEX_GRID_CONTENT_LIFT \+ measured,/,
        '角色顶 = 落点自身抬升 + 骨架可见高');
    assert.match(source, /const measured = Number\.isFinite\(anchorY\) && anchorY > 0\s*\? anchorY \* scale : bossGuardVisibleTop\(runtime, scale, height \/ 2\);/,
        '挂了 `bubbleAnchor` 听美术的，否则读 artboard（兜底半高）');
    assert.match(source, /modelTopOffset\(cellId: number\): number \| null \{/,
        '这一格没角色就回 `null` —— 气泡退回站点 / 卡牌那两个来源');
});
