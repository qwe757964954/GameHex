/**
 * 体力消耗气泡（`ChestBubble`）的**常驻摇晃**（需求 2026-12-03）：
 *
 * > 涉及体力消耗的气泡按钮增加摇晃动画循环播放，间歇停止 3s，再接下一个循环动画。
 *
 * 链路 = 「配表/资源事实」→「曲线」→「视图逐帧写位移」：
 * · 幅度：`model/TerritoryChestBubble.TERRITORY_CHEST_BUBBLE_SHAKE_PX`（地图像素，单边）；
 * · 时间轴：`framework/ui/IdleShake`（晃 0.3s + 停 3s，无限循环，内部取模）；
 * · 通道：**位移**，加在 `applyLevelBubblePosition` 的基准 x 上 —— 气泡每秒被重画一次，
 *   偏移必须长在那个出口里，否则重画那一帧会把摇摆中的气泡「拽回去一下」。
 *
 * 🔴 三条容易写错的边界：
 * ① 只在气泡**可见**时推进：收起 / 换格 ⇒ 时钟归零（池化复用不许把半截相位带到下一格）；
 * ② 静止的 3 秒里位移因子恒 0，视图连节点都不写（一秒 60 次空写会把整层标脏）；
 * ③ 不许走缩放通道 —— 那是 `iconBaseScale` / 生成抖动 / 银币退场的地盘，同一颗因子会互相覆盖。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';

import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../assets/script/app/territory/model/TerritoryChestBubble';
import {
    UI_IDLE_SHAKE_CYCLE_SECONDS,
    UI_IDLE_SHAKE_SECONDS,
    uiIdleShakeFactor,
} from '../assets/script/framework/ui/IdleShake';

const STATION_SRC = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');

/** 宝箱结（`territory_fixed_resource_v1`，212 见方）—— 与装饰格用例同一份几何。 */
const ICON_FRAME = {
    rect: { width: 147, height: 129 },
    originalSize: { width: 212, height: 212 },
    offset: { x: 0.5, y: -0.5 },
};
/** 气泡底图 / 体力图标只当「非空」用：视图只判 `frame !== null`。 */
const BUBBLE_FRAME = { name: 'frame_04' };
const STAMINA_ICON = { name: 'icon_stamina' };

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

/** 渲染一格「固定宝箱 + 体力消耗气泡」；`staminaIcon: null` = 这一格不显示气泡。 */
function renderChestBubble(
    handle: ReturnType<StationFixture['makeStationView']>,
    staminaIcon: { name: string } | null = STAMINA_ICON,
): void {
    handle.view.render({
        site: null,
        icon: ICON_FRAME,
        caption: '',
        tint: handle.iconSprite.color,
        badge: '',
        interactive: true,
        levelBubble: '1',
        levelBubbleFrame: BUBBLE_FRAME,
        levelBubbleIcon: staminaIcon,
    });
}

function bubbleX(handle: ReturnType<StationFixture['makeStationView']>): number {
    return handle.view.chestBubbleNode.position.x;
}

test('★★资源事实：摇晃幅度是 4 地图像素（与点击抖动同档），不是 0 也不是几十', () => {
    assert.equal(TERRITORY_CHEST_BUBBLE_SHAKE_PX, 4);
});

test('★★视图：气泡可见时逐帧按曲线左右摆，摆幅不超过幅度', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderChestBubble(handle);
    assert.equal(handle.view.chestBubbleNode.active, true, '体力图标在 ⇒ 走 ChestBubble 那一棵');
    const base = bubbleX(handle);

    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
        handle.view.update(0.02);
        seen.push(bubbleX(handle) - base);
    }
    assert.ok(seen.some((offset) => offset > 0.5), `要往右摆（实测 ${seen.map((v) => v.toFixed(2)).join(',')}）`);
    assert.ok(seen.some((offset) => offset < -0.5), '要往左摆 —— 只往一边是「推了一下」');
    for (const offset of seen) {
        assert.ok(Math.abs(offset) <= TERRITORY_CHEST_BUBBLE_SHAKE_PX + 1e-9,
            `摆幅不许超过 ${TERRITORY_CHEST_BUBBLE_SHAKE_PX}px（实测 ${offset.toFixed(2)}）`);
    }
});

test('★★视图：晃完归位，接着静止 3 秒（这一段的位移恒 0）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderChestBubble(handle);
    const base = bubbleX(handle);

    // 走完整个摇晃段（0.3s）。
    handle.view.update(UI_IDLE_SHAKE_SECONDS);
    assert.equal(bubbleX(handle), base, '到点这一帧必须回原位（曲线两端过零，不需要补帧）');

    // 静止段：每一拍都不许有位移。
    for (let t = 0; t < 3; t += 0.25) {
        handle.view.update(0.25);
        assert.equal(bubbleX(handle), base,
            `静止段的第 ${(t + 0.25).toFixed(2)}s 还在摆 —— 需求是「间歇停止 3s」`);
    }

    // 下一个循环重新开始晃。
    handle.view.update(UI_IDLE_SHAKE_CYCLE_SECONDS - UI_IDLE_SHAKE_SECONDS - 3 + 0.1);
    assert.notEqual(bubbleX(handle), base, '3.3s 的周期一到要接下一个循环');
});

test('★★视图：气泡收起（换格 / 领完）后时钟归零，再出现从 0 号相位起表', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderChestBubble(handle);
    const base = bubbleX(handle);

    // 第一轮：记下 0.1s 时的位移。
    handle.view.update(0.1);
    const firstCycleOffset = bubbleX(handle) - base;
    assert.ok(Math.abs(firstCycleOffset) > 0.5);

    // 气泡收起（这一格不再有体力消耗提示）。
    renderChestBubble(handle, null);
    assert.equal(handle.view.chestBubbleNode.active, false);
    handle.view.update(0.25);

    // 再出现：相位必须从头来 —— 与第一轮同一时刻的位移**逐值相同**；接着走会继续摆。
    renderChestBubble(handle);
    handle.view.update(0.1);
    assert.equal(bubbleX(handle) - base, firstCycleOffset,
        '复用的节点带着上一格的相位 ⇒ 刚弹出来就停在摇摆半程，看着像卡帧');
});

test('★★视图源码：位移加在 `applyLevelBubblePosition` 的基准 x 上，缩放通道不许掺', () => {
    const posAt = STATION_SRC.indexOf('private applyLevelBubblePosition(): void {');
    assert.ok(posAt > 0, '`applyLevelBubblePosition` 要能定位');
    const posBody = STATION_SRC.slice(posAt, STATION_SRC.indexOf('\n    }', posAt));
    assert.match(posBody, /x \+ this\.chestBubbleShakeX/,
        '气泡的 x 必须是「基准 x + 摇晃偏移」：每秒重画时不能把摇摆中的气泡拽回原位');
    assert.doesNotMatch(posBody, /chestBubbleShakeX[\s\S]{0,40}scale/i, '摇晃是位移，别乘进缩放');

    const scaleAt = STATION_SRC.indexOf('private writeIconScale(): void {');
    const scaleBody = STATION_SRC.slice(scaleAt, STATION_SRC.indexOf('\n    }', scaleAt));
    assert.doesNotMatch(scaleBody, /chestBubble/i, '`writeIconScale` 不许出现气泡摇晃 —— 那是另一条通道');

    // 逐帧推进要挂在 update 里，且早于「生成抖动没在播就 return」那道早退。
    const updateAt = STATION_SRC.indexOf('update(deltaTime: number): void {');
    const updateBody = STATION_SRC.slice(updateAt, STATION_SRC.indexOf('\n    }', updateAt));
    const stepAt = updateBody.indexOf('this.stepChestBubbleShake(deltaTime);');
    const earlyReturnAt = updateBody.indexOf('if (this.buildingShakeElapsed < 0) return;');
    assert.ok(stepAt > 0, '`update` 里要推进气泡摇晃');
    assert.ok(earlyReturnAt > 0 && stepAt < earlyReturnAt, '推进不能排在生成抖动的早退之后');

    // 收起那一拍必须复位（否则池化复用会把相位 / 偏移带走）。
    const renderAt = STATION_SRC.indexOf('private renderLevelBubble(');
    assert.ok(renderAt > 0, '`renderLevelBubble` 要能定位');
    const renderEnd = STATION_SRC.indexOf('\n    private themeDecorationBubbleLabel', renderAt);
    assert.ok(renderEnd > renderAt, '`renderLevelBubble` 的结尾要能定位（下一个方法）');
    const renderBody = STATION_SRC.slice(renderAt, renderEnd);
    assert.match(renderBody, /if \(!showChest\) this\.resetChestBubbleShake\(\);/,
        '气泡不显示时要 reset：时钟与偏移都归零');
});

test('★视图：摆幅曲线与 `IdleShake` 同一条（0.1s 的位移 = 曲线 × 幅度）', async (t) => {
    const fixture = await loadStationFixture(t);
    if (!fixture) return;
    const handle = fixture.makeStationView();
    renderChestBubble(handle);
    const base = bubbleX(handle);
    handle.view.update(0.1);
    assert.ok(Math.abs(bubbleX(handle) - base - uiIdleShakeFactor(0.1) * TERRITORY_CHEST_BUBBLE_SHAKE_PX) < 1e-9,
        '视图算出来的位移必须是「同一条曲线 × 同一个幅度」，不许自己再拍一套');
});
