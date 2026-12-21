import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerritoryCampaign } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { configureTerritoryMap, type TerritoryMapConfig } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { bindTerritoryBattleStages, expandBindingsToAreaSites } from '../assets/script/app/territory/model/TerritoryStageBinding';
import { territoryChestHintBounceOffset } from '../assets/script/app/territory/model/TerritoryChestHint';
import {
    TERRITORY_GUIDE_BUBBLE_HOPS,
    TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE,
    TERRITORY_GUIDE_OFFSET_Y_PEAK,
    TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS,
    TERRITORY_GUIDE_SHAKE_GAP_SECONDS,
    TERRITORY_GUIDE_SHAKE_MODE,
    TERRITORY_GUIDE_SHAKE_SECONDS,
    TERRITORY_GUIDE_TILE_OFFSET_PX,
    territoryGuideAdvance,
    territoryGuideBubbleScale,
    territoryGuideOffsetY,
    territoryGuideShakeElapsed,
    territoryGuideShakeModeOf,
    territoryGuideTileOffsetX,
} from '../assets/script/app/territory/model/TerritoryGuideShake';
import { territoryHomeFocusCell } from '../assets/script/app/territory/model/TerritoryHomeFocus';

function rows(name: string): any[] {
    const payload = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    if (Array.isArray(payload)) return payload;
    return payload.v.map((values: unknown[]) => Object.fromEntries(payload.k.map((key: string, index: number) => [key, values[index]])));
}

function campaign(chapterId: number) {
    return buildTerritoryCampaign(
        rows('levelInfo'),
        rows('monsterCard'),
        rows('npcTeam'),
        rows('pvpCard'),
        chapterId,
        rows('defenceModWave'),
        [...rows('item'), ...rows('roleProperty')],
    );
}

const MAP: TerritoryMapConfig = configureTerritoryMap(JSON.parse(readFileSync(
    new URL('../assets/resources/config/territory-maps/chapter_01.json', import.meta.url),
    'utf8',
)));
const STAGE_BY_CELL = expandBindingsToAreaSites(MAP.sites, bindTerritoryBattleStages(MAP.sites, campaign(1).stages));

function progressOf(unlock: readonly number[] = [], pass: readonly number[] = []): TerritoryProgress {
    const progress = new TerritoryProgress(MAP);
    for (const cellId of unlock) progress.markCellUnlocked(cellId);
    for (const cellId of pass) progress.markCellPassed(cellId);
    return progress;
}

function modeOf(cellId: number, unlock: readonly number[], pass: readonly number[] = [], random: readonly number[] = []) {
    return territoryGuideShakeModeOf({
        map: MAP,
        progress: progressOf(unlock, pass),
        stageByCell: STAGE_BY_CELL,
        randomResourceOpenableCells: random,
    }, cellId);
}

// ---------------------------------------------------------------- 周期

test('引导抖动：抖 1.5s + 歇 4s = 5.5s 一轮（用户口径「间歇 4s」）', () => {
    assert.equal(TERRITORY_GUIDE_SHAKE_SECONDS, 1.5);
    assert.equal(TERRITORY_GUIDE_SHAKE_GAP_SECONDS, 4);
    assert.equal(TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS, 5.5);
    assert.equal(TERRITORY_GUIDE_SHAKE_CYCLE_SECONDS,
        TERRITORY_GUIDE_SHAKE_SECONDS + TERRITORY_GUIDE_SHAKE_GAP_SECONDS);
});

test('相位：窗口内给 elapsed，间歇期给 -1，第二轮从 0 重新开始', () => {
    assert.equal(territoryGuideShakeElapsed(0), 0);
    assert.equal(territoryGuideShakeElapsed(0.4), 0.4);
    // 窗口右开：正好 1.5s 已经在间歇里了（否则末帧那一拍会多抖一次）。
    assert.ok(Math.abs(territoryGuideShakeElapsed(1.49) - 1.49) < 1e-9);
    assert.equal(territoryGuideShakeElapsed(1.5), -1);
    assert.equal(territoryGuideShakeElapsed(5.4), -1);
    assert.equal(territoryGuideShakeElapsed(5.5), 0, '5.5s = 第二轮的第一帧');
    assert.ok(Math.abs(territoryGuideShakeElapsed(5.8) - 0.3) < 1e-9);
    // 非法入参一律"不抖"：视图据此把偏移归零，绝不把 NaN 写进节点坐标。
    assert.equal(territoryGuideShakeElapsed(Number.NaN), -1);
    assert.equal(territoryGuideShakeElapsed(-1), -1);
    assert.equal(territoryGuideShakeElapsed(Number.POSITIVE_INFINITY), -1);
});

// ---------------------------------------------------------------- 三条曲线

test('曲线①关卡气泡：缩放抖动，起手/收尾恰好回到 1，峰值 1.12', () => {
    assert.equal(territoryGuideBubbleScale(-1), 1, '间歇期恒 1');
    assert.equal(territoryGuideBubbleScale(TERRITORY_GUIDE_SHAKE_SECONDS), 1, '窗口右开');
    assert.equal(territoryGuideBubbleScale(Number.NaN), 1);
    assert.equal(territoryGuideBubbleScale(0), 1, '起手不能"先跳一下"');
    // 第一个波峰出现在 t = 1/(4·HOPS)（sin 走到 1）。
    const peakAt = TERRITORY_GUIDE_SHAKE_SECONDS / (4 * TERRITORY_GUIDE_BUBBLE_HOPS);
    const peak = territoryGuideBubbleScale(peakAt);
    assert.ok(Math.abs(peak - (1 + TERRITORY_GUIDE_BUBBLE_SCALE_AMPLITUDE * (1 - 1 / (4 * TERRITORY_GUIDE_BUBBLE_HOPS)))) < 1e-6,
        `峰值应约等于 1 + A·(1 − t)：实际 ${peak}`);
    assert.ok(peak > 1.08 && peak < 1.12, `峰值落在 1.08~1.12：${peak}`);
    // 末帧收敛：越接近 1.5s 幅度越小（阻尼），且始终不为负。
    const nearEnd = territoryGuideBubbleScale(TERRITORY_GUIDE_SHAKE_SECONDS - 1e-6);
    assert.ok(Math.abs(nearEnd - 1) < 1e-5, `末帧必须回到 1，实际 ${nearEnd}`);
    for (let t = 0; t < TERRITORY_GUIDE_SHAKE_SECONDS; t += 0.01) {
        const scale = territoryGuideBubbleScale(t);
        assert.ok(scale > 0.8 && scale < 1.2, `缩放越界：t=${t} → ${scale}`);
    }
});

test('曲线②随机格整块：横向抖 ±4px，起手/收尾都是 0', () => {
    assert.equal(territoryGuideTileOffsetX(-1), 0, '间歇期恒 0');
    assert.equal(territoryGuideTileOffsetX(Number.NaN), 0);
    assert.equal(territoryGuideTileOffsetX(0), 0);
    assert.equal(territoryGuideTileOffsetX(TERRITORY_GUIDE_SHAKE_SECONDS), 0);
    let maxAbs = 0;
    for (let t = 0; t < TERRITORY_GUIDE_SHAKE_SECONDS; t += 0.005) {
        maxAbs = Math.max(maxAbs, Math.abs(territoryGuideTileOffsetX(t)));
    }
    assert.ok(maxAbs <= TERRITORY_GUIDE_TILE_OFFSET_PX + 1e-9, `幅度不得超过 ${TERRITORY_GUIDE_TILE_OFFSET_PX}px：${maxAbs}`);
    assert.ok(maxAbs > TERRITORY_GUIDE_TILE_OFFSET_PX * 0.9, `幅度得用满（>90%），实际 ${maxAbs}`);
    // 末帧收敛：最后 0.05s 的幅度要比第一跳小一个量级。
    assert.ok(Math.abs(territoryGuideTileOffsetX(TERRITORY_GUIDE_SHAKE_SECONDS - 0.001))
        < Math.abs(territoryGuideTileOffsetX(TERRITORY_GUIDE_SHAKE_SECONDS / (4 * 20))) * 0.1);
});

test('曲线②③纵向：整块上下位移与宝箱跳动共用「宝箱跳动」那条曲线', () => {
    // 同一条（不是抄一份）：三种形态在同一拍里的纵向读数必须逐值相等。
    for (const t of [0, 0.1, 0.25, 0.5, 0.9, 1.4]) {
        assert.equal(territoryGuideOffsetY(t), territoryChestHintBounceOffset(t), `t=${t}`);
    }
    assert.equal(territoryGuideOffsetY(0), 0, '起手在地面');
    assert.equal(territoryGuideOffsetY(-1), 0, '间歇期恒 0');
    assert.equal(territoryGuideOffsetY(Number.NaN), 0, 'NaN 不许写进坐标');
    assert.equal(territoryGuideOffsetY(TERRITORY_GUIDE_SHAKE_SECONDS), 0, '窗口右开');
    // 三跳、一次比一次低：峰值 14 / 10.5 / 7。
    assert.ok(Math.abs(TERRITORY_GUIDE_OFFSET_Y_PEAK - 14) < 0.01, `第一跳应到 14px：${TERRITORY_GUIDE_OFFSET_Y_PEAK}`);
    const peaks = [1, 3, 5].map((n) => territoryGuideOffsetY(TERRITORY_GUIDE_SHAKE_SECONDS / 6 * n));
    assert.ok(peaks[0] > peaks[1] && peaks[1] > peaks[2], `三跳递减：${peaks.join(' / ')}`);
    assert.ok(peaks[2] > 0, '第三跳还要看得见（不能衰减到 0）');
});

// ---------------------------------------------------------------- 选形态

test('形态①：已激活未通过的关卡 ⇒ 抖编号气泡', () => {
    assert.equal(modeOf(327, [327]), TERRITORY_GUIDE_SHAKE_MODE.LevelBubble);
    // 同关的兄弟格（带建筑 69004）也算：它是"这一关"的承载格。
    assert.equal(modeOf(328, [328]), TERRITORY_GUIDE_SHAKE_MODE.LevelBubble);
});

test('形态②：已激活未打开的随机格 ⇒ 整块位移（随机格不在 sites 里，只认发布的那份集合）', () => {
    assert.equal(modeOf(300, [], [], [300, 301]), TERRITORY_GUIDE_SHAKE_MODE.RandomTile);
    assertEqualsNull(modeOf(300, [], [], [301]), '不在「现在就能开」的集合里 ⇒ 不抖');
});

test('形态③：已激活未打开的固定格宝箱 ⇒ 宝箱原地跳', () => {
    assert.equal(modeOf(348, [348]), TERRITORY_GUIDE_SHAKE_MODE.Chest);
});

test('不抖：异步据点 / 巡逻野怪 / 初始建筑 / 非承载的待激活格', () => {
    assertEqualsNull(modeOf(373, [373]), '异步据点：用户没点名，点开是打玩家');
    assertEqualsNull(modeOf(330, [330]), '巡逻野怪：点开是打野怪');
    assertEqualsNull(modeOf(MAP.startCellId, []), '初始建筑：保底格，不抖');
    assertEqualsNull(modeOf(327, []), '待激活的关卡兄弟格（没建筑、无 UI）不抖');
    assertEqualsNull(modeOf(99999, []), '图里没有的格子');
});

test('形态④：已解锁待激活的关卡承载格 ⇒ 整块抖（第 117 批，优先级最高）', () => {
    // 关卡 1 的前置宝箱 348 领掉 ⇒ 328（带 69004）变成「能点、还没付钱」的那一格。
    assert.equal(modeOf(328, [], [348]), TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile);
    // 前置没到位就不算：还锁着的格点下去只会弹「先打通 XX」，指它是错指路。
    assertEqualsNull(modeOf(328, []), '前置没满足 ⇒ 不抖');
    assertEqualsNull(modeOf(328, [348]), '前置宝箱只解锁没领 ⇒ 显示侧仍算卡住，不抖');
    // 同一关已经买过一格 ⇒ 不再指第二格去付钱。
    assertEqualsNull(modeOf(328, [327], [348]), '这一关已经在手上');
});

test('形态常量：1/2/3 与需求的三条一一对应，不要重排（第 4 条是第 117 批加的整块档）', () => {
    assert.equal(TERRITORY_GUIDE_SHAKE_MODE.LevelBubble, 1);
    assert.equal(TERRITORY_GUIDE_SHAKE_MODE.RandomTile, 2);
    assert.equal(TERRITORY_GUIDE_SHAKE_MODE.Chest, 3);
    assert.equal(TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile, 4);
    assert.equal(TERRITORY_GUIDE_BUBBLE_HOPS, 5);
});

test('不抖：已经通过的关卡/宝箱（回城那一趟就是落到这里）', () => {
    assertEqualsNull(modeOf(327, [327], [327]), '整片 10001 已通过 ⇒ 不再指路');
    assertEqualsNull(modeOf(348, [348], [348]), '宝箱已领 ⇒ 不再抖');
    assertEqualsNull(modeOf(373, [373], [373]), '异步据点打完 ⇒ 不抖（本来也不抖）');
});

test('不抖：玩家手动关掉的格子（isDisabled）', () => {
    const progress = progressOf([348]);
    const input = {
        map: MAP,
        progress,
        stageByCell: STAGE_BY_CELL,
        randomResourceOpenableCells: [] as number[],
    };
    assert.equal(territoryGuideShakeModeOf(input, 348), TERRITORY_GUIDE_SHAKE_MODE.Chest, '先确认本来会抖');
    progress.setDisabled(348, true);
    assertEqualsNull(territoryGuideShakeModeOf(input, 348), '关掉之后不许再抖');
});

function assertEqualsNull(value: unknown, message?: string): void {
    assert.equal(value, null, message);
}

// ============================================================
// 四、第 104 批：那一格做完了 ⇒ 停 + 给出下一格
// ============================================================

function advanceOf(current: number | null, unlock: readonly number[], pass: readonly number[] = []) {
    const input = {
        map: MAP,
        progress: progressOf(unlock, pass),
        stageByCell: STAGE_BY_CELL,
        randomResourceOpenableCells: [] as number[],
    };
    return { step: territoryGuideAdvance(input, current), input };
}

test('★还该抖 ⇒ keepShaking（页面据此别挪镜头，绝不重设目标）', () => {
    const { step } = advanceOf(327, [327]);
    assert.equal(step.keepShaking, true);
    assert.equal(step.nextCellId, null, '还该抖就不该给下一格（给了就会当场挪镜头）');
    assert.equal(step.mode, TERRITORY_GUIDE_SHAKE_MODE.LevelBubble, '顺带给出这一格现在该播的形态');
});

test('★★待激活的关卡格被买下来 ⇒ 同一格、换形态（整块 → 编号气泡）', () => {
    // 买之前：前置宝箱 348 已领、328 还没付钱 ⇒ 整块抖。
    const before = advanceOf(328, [], [348]).step;
    assert.equal(before.keepShaking, true);
    assert.equal(before.mode, TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile);
    // 买之后：还是这一格（镜头不许挪），但价格换成了编号气泡 ⇒ 形态必须换代。
    const after = advanceOf(328, [328], [348]).step;
    assert.equal(after.keepShaking, true, '还是该抖的这一格');
    assert.equal(after.nextCellId, null, '格子没变 ⇒ 不许给下一格（否则镜头会自己跑）');
    assert.equal(after.mode, TERRITORY_GUIDE_SHAKE_MODE.LevelBubble, '形态换成编号气泡');
});

test('★★★关卡打穿 ⇒ 停播，并把「最新未通过一关」交给页面', () => {
    const { step, input } = advanceOf(327, [327, 328, 288], [327, 328]);
    assert.equal(step.keepShaking, false, '整片 10001 通过 ⇒ 这一格不能再抖');
    // 下一格 = 六档挑出来的那一格（与「重新进领地会停在哪」同一个口径，不许另写一套）。
    const home = territoryHomeFocusCell(input);
    assert.equal(step.nextCellId, home.cellId);
    assert.notEqual(step.nextCellId, 327, '不能还指着刚做完的那一格');
    const next = { ...input, progress: input.progress };
    assert.notEqual(
        territoryGuideShakeModeOf({ ...next, progress: progressOf([327, 328, 288], [327, 328]) }, step.nextCellId!),
        null,
        '挪过去之后必须真的能抖（挑到"不该抖"的格子等于白挪一趟）',
    );
});

test('★宝箱领掉之后 ⇒ 停播；没有下一格时只停不挪', () => {
    const { step } = advanceOf(348, [348], [348]);
    assert.equal(step.keepShaking, false);
    // 没有任何候选 ⇒ 六档回初始建筑；它与 current 不同 ⇒ 允许挪到保底格（与进页面同口径）。
    assert.equal(step.nextCellId, territoryHomeFocusCell({
        map: MAP, progress: progressOf([348], [348]), stageByCell: STAGE_BY_CELL,
    }).cellId);
});

test('★没有在抖（current = null / 非法值）⇒ 一律不给下一格', () => {
    assert.deepEqual(advanceOf(null, [327]).step, { keepShaking: false, nextCellId: null, mode: null });
    assert.deepEqual(advanceOf(Number.NaN, [327]).step, { keepShaking: false, nextCellId: null, mode: null });
    assert.deepEqual(advanceOf(Number.POSITIVE_INFINITY, [327]).step,
        { keepShaking: false, nextCellId: null, mode: null });
});

test('★挑回来还是同一格 ⇒ 只停不挪（不然镜头会被拽回玩家刚拖开的地方）', () => {
    // 空图：七档只剩 `startCellId` 这一档，而 current 正好就是它。
    const step = territoryGuideAdvance({
        map: { sites: [], startCellId: 0 } as unknown as TerritoryMapConfig,
        progress: {
            isCellUnlocked: () => false,
            isAreaPassed: () => false,
            isDisabled: () => false,
            isPrerequisitePending: () => true,
        },
        stageByCell: new Map(),
        randomResourceOpenableCells: [],
    }, 0);
    assert.deepEqual(step, { keepShaking: false, nextCellId: null, mode: null });
});

// ---------------------------------------------------------------- ⑤ 待激活宝箱（第 154 批）

test('形态⑤：前置满足、还没花银币的固定宝箱 ⇒ 原地跳（不进七档，独一份判据）', () => {
    // 348 号格：固定宝箱，前置只有初始建筑 367 ⇒ 一格都没买时它就是「可激活」。
    assert.equal(modeOf(348, []), TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest,
        '用户原话「前置宝箱可激活时 UI 也跳动提示」');
    assert.equal(modeOf(348, [348]), TERRITORY_GUIDE_SHAKE_MODE.Chest,
        '买下来之后换成「已解锁未打开的宝箱」那条，跳的仍是同一只');
    assertEqualsNull(modeOf(348, [348], [348]), '领掉了 ⇒ 不跳');
    assertEqualsNull(modeOf(347, []), '前置没满足（它要等 348 领掉）⇒ 还锁着，不跳');
    assertEqualsNull(modeOf(330, []), '巡逻格的兄弟格（非锚点）界面上没有宝箱图 ⇒ 不跳');
});

test('形态⑤：已激活的宝箱不再走这一支（避免与「已解锁未打开」抢同一个目标）', () => {
    // 未买 = 5；买了 = 3；两者都不该同时成立。
    const activatable = modeOf(348, []);
    const unlocked = modeOf(348, [348]);
    assert.notEqual(activatable, unlocked);
    assert.equal(TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest, 5, '形态常量追加在末尾，不重排 1~4');
});
