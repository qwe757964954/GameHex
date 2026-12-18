import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import {
    ZC_ICE_SLAM_FRAME_COUNT, ZC_ICE_SLAM_FPS,
    zcIceSlamFrame, zcIceSlamHeadFrames, zcIceSlamHoldSecondsOf, zcIceSlamTailSeconds,
    zcIceSlamTotalSeconds, zcIsIceSlamPrefabPath,
} from '../assets/script/app/zcds/model/ZCIceSlamFx';
import {
    ZC_SKILL_RANGE_RING_UNITS, zcRangeRingEnabledForUnit, zcRangeRingPathsForUnit,
} from '../assets/script/app/zcds/model/ZCSkillRangeRingFx';
import { setZCIceSlamFrames, zcIceSlamFrames } from '../assets/script/app/zcds/view/ZCIceSlamFrames';
import { loadViews } from './helpers/zcds-view-fixtures';

/**
 * 第 71 批（2026-11-30）两条：
 *
 * > 1. 冰山陨落这种没有随机范围伤害的隐藏掉白色圈
 * > 2. 冰山陨落的序列帧动画还是没有播放过程，检查下原因修改
 *
 * ① 是名单问题：白环只标「随机落点会撒到哪」，冰山的落点固定（`auraAtTarget: 1`）⇒ 移出名单。
 *
 * ② 是**第三次**反馈。前两轮补的三道守卫（帧没到货 / 找不到 Sprite / 张数不符）全都在，
 *    但一条日志都没打出来 —— 因为它们挂在 `ZCDC_LOG_WARNINGS` 后面（正式包关着），
 *    于是症状只有「圈里一颗不动的冰晶」。根因有两条，本批一起改掉：
 *
 *    a. **换帧的判据是可选字段** `event.iceSlamHoldSeconds !== undefined`。
 *       字段一旦没到视图，`applyIceSlamFrames` 一次都不执行，prefab 里烘焙的 `197_00`
 *       （可见内容只有画布 15% ≈ 42px）就原地钉死 —— 零日志、零报错。
 *       ⇒ 改判**路径**（`zcIsIceSlamPrefabPath`）：那是「这个 prefab 凭什么被建出来」的
 *       同一条真源，节点在判据就成立；停顿时长改从事件寿命反推（`zcIceSlamHoldSecondsOf`）。
 *
 *    b. **视图的时间轴帧数取的是 `frames.length`**，而模型算事件寿命用的是常量 27。
 *       两者一旦不等（美术补删一张、加载少几张），停帧窗口就和区域寿命错开。
 *       ⇒ 两边统一用 `ZC_ICE_SLAM_FRAME_COUNT`。
 *
 * ③ 最关键的一条：以前所有断言都只钉了「方法存在 + 被调用」，**从没钉过「帧真的在换」**。
 *    这里补一条真跑 `ZCCombatEffectView.render` 的行为用例 —— 逐时刻读 sprite 上实际的
 *    `spriteFrame`，把「播放过程」本身变成判据。
 */

const EFFECT_VIEW = 'assets/script/app/zcds/view/ZCCombatEffectView.ts';

/* ───────────────────────── 一、隐藏白圈：冰山退出名单 ───────────────────────── */

test('① 白圈名单只剩两张：冰山陨落（68024）退出，随机落点的两张留着', () => {
    assert.deepEqual([...ZC_SKILL_RANGE_RING_UNITS], ['68008', '68030'],
        '第 71 批起只剩戈壁箭雨与篮球火 —— 它们才是「随机撒一片」');
    assert.equal(zcRangeRingEnabledForUnit('68024'), false,
        '用户原话「冰山陨落这种没有随机范围伤害的隐藏掉白色圈」');
    assert.deepEqual([...zcRangeRingPathsForUnit('68024')], [],
        '不画圈就不该再为它收白环美术（资源计划按这张表走）');
    for (const unitId of ['68008', '68030']) {
        assert.equal(zcRangeRingEnabledForUnit(unitId), true, `${unitId} 仍是随机落点，白圈要留`);
        assert.deepEqual([...zcRangeRingPathsForUnit(unitId)], [ZC_EFFECT_PATHS.skillRangeRing]);
    }
    //  名单外的卡照旧一个都不收
    for (const other of ['68025', '68016', '68026', '', null, undefined]) {
        assert.equal(zcRangeRingEnabledForUnit(other as string | null | undefined), false);
    }
});

test('① 模型侧：白圈那段仍在白名单守卫里，冰山那一支不再自称「照旧画」', () => {
    const system = readFileSync('assets/script/app/zcds/model/systems/ZCSkillResolutionSystem.ts', 'utf8');
    //  🔴 守卫不能拆：拆了就是「self_aura 车道上的 68025/68016/68026 一起长出白圈」。
    assert.match(system, /if \(zcRangeRingEnabledForUnit\(unit\.unitId\)\) \{/,
        '白圈必须继续按单位白名单出，不能改成车道开关');
    assert.ok(!system.includes('白环照旧画'),
        '第 68 批那句「白环照旧画，它标的是判定范围」已作废（第 71 批移出名单）');
});

/* ─────────────────── 二、换帧判据：路径 + 停顿反推，不再看可选字段 ─────────────────── */

test('② 判据换源：路径认冰山，可选字段丢了也照样播', () => {
    assert.equal(zcIsIceSlamPrefabPath(ZC_EFFECT_PATHS.iceSlam), true);
    for (const other of [null, undefined, '', ZC_EFFECT_PATHS.skillRangeRing, 'units/projectiles/冰法师_冰锥/冰法师_冰锥']) {
        assert.equal(zcIsIceSlamPrefabPath(other as string | null | undefined), false, `${String(other)} 不是冰山`);
    }

    const total = zcIceSlamTotalSeconds(ZC_ICE_SLAM_FRAME_COUNT, 3);
    //  正路：事件带了停顿，原样用
    assert.equal(zcIceSlamHoldSecondsOf(3, total), 3);
    assert.equal(zcIceSlamHoldSecondsOf(2, total), 2);
    //  🔴 病路（本批根因）：字段丢了 / 脏值 ⇒ 从寿命反推，且反推值必须等于配表那 3 秒
    for (const broken of [undefined, null, Number.NaN, -5, 0, '3']) {
        const hold = zcIceSlamHoldSecondsOf(broken, total);
        assert.ok(Math.abs(hold - 3) < 1e-9,
            `停顿字段是 ${String(broken)} 时反推应为 3s，实得 ${hold}`);
    }
    //  寿命也脏 ⇒ 退化成「不停顿」，而不是负停顿把时间轴翻过去
    assert.equal(zcIceSlamHoldSecondsOf(undefined, Number.NaN), 0);
    assert.equal(zcIceSlamHoldSecondsOf(undefined, 0.2), 0);
});

test('② 时间轴：视图与模型同一个帧数常量（不再读 frames.length）', () => {
    const head = zcIceSlamHeadFrames(ZC_ICE_SLAM_FRAME_COUNT);
    assert.equal(head, 13);
    assert.ok(Math.abs(zcIceSlamTailSeconds(ZC_ICE_SLAM_FRAME_COUNT) - 0.7) < 1e-9);
    const total = zcIceSlamTotalSeconds(ZC_ICE_SLAM_FRAME_COUNT, 3);
    assert.ok(Math.abs(total - (head / ZC_ICE_SLAM_FPS + 3 + 0.7)) < 1e-9);

    const view = readFileSync(EFFECT_VIEW, 'utf8');
    assert.match(view, /const count = ZC_ICE_SLAM_FRAME_COUNT;/,
        '时间轴帧数取常量 —— 与模型算 durationSeconds 用同一个数');
    assert.match(view, /zcIceSlamFrame\(count, now - event\.startedAt, hold\)/);
    assert.match(view, /zcIceSlamHoldSecondsOf\(event\.iceSlamHoldSeconds, event\.durationSeconds\)/);
    //  反向守卫：旧的「帧数取 frames.length」不许回来
    assert.ok(!view.includes('zcIceSlamFrame(frames.length'),
        '按 frames.length 算时间轴，美术补删一张停帧窗口就漂');
});

test('② 接线与诊断：按路径调换帧、统一警告默认开启并对同一错误去重', () => {
    const view = readFileSync(EFFECT_VIEW, 'utf8');
    assert.match(view, /if \(zcIsIceSlamPrefabPath\(event\.effectPrefabPath\)\) this\.applyIceSlamFrames\(event, now\);/,
        'render 必须按路径调换帧（可选字段丢了就整段不播，用户为这条报了三次）');
    assert.ok(!view.includes('event.iceSlamHoldSeconds !== undefined'),
        '反向守卫：不能再拿可选字段当「要不要换帧」的判据');

    const warn = view.slice(view.indexOf('function warnIceSlamOnce'), view.indexOf('let iceSlamTraceStart'));
    const switches = readFileSync('assets/script/app/zcds/ZCDCLogSwitch.ts', 'utf8');
    assert.match(switches, /^export const ZCDC_LOG_WARNINGS = true;/m, '正式构建也必须开启警告');
    assert.match(warn, /if \(!ZCDC_LOG_WARNINGS\) return;\s*if \(warnedIceSlam\.has\(message\)\) return;\s*warnedIceSlam\.add\(message\);\s*console\.warn\(/);
    //  自证用的两行：进去了一次、推进了一帧
    assert.match(view, /\[冰山陨落\] 开始换帧/);
    assert.match(view, /\[冰山陨落\] 已推进到第 /);
});

/* ─────────────────── 三、行为：帧真的在换（这条才是「播放过程」） ─────────────────── */

/** 27 张假帧；`name` 就是目录名，方便断言时一眼看出停在哪一张。 */
const FRAMES = Array.from({ length: ZC_ICE_SLAM_FRAME_COUNT }, (_, index) => ({
    name: `197_${String(index).padStart(2, '0')}`,
}));

function buildIceSlamView(): { view: any; sprite: any } {
    const { load, FakeNode, cc } = loadViews();
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    //  壳体那两个 @property（通用兜底短线 + 它自己的 Sprite），与冰山无关但 render 会碰。
    view.spriteNode = new FakeNode('Sprite');
    view.sprite = { spriteFrame: null, enabled: true };
    view.spriteTransform = new cc.UITransform();
    view.graphics = { clear() {} };
    //  冰山 prefab 的骨架：单节点 + 根上那颗 cc.Sprite（第 68 批验过，`_sizeMode` raw）。
    const visual = new FakeNode('急冻瓜_冰山陨落');
    const sprite = visual.addComponent(cc.Sprite);
    sprite.spriteFrame = 'BAKED_197_00';
    sprite.enabled = true;
    visual.getComponentInChildren = () => null;
    view.initialize({ name: '急冻瓜_冰山陨落', make: () => visual }, false, ZC_EFFECT_PATHS.iceSlam, null);
    return { view, sprite };
}

function iceSlamEvent(startedAt: number, hold: number | undefined) {
    const event: Record<string, unknown> = {
        id: 71, type: 3, owner: 'player', sourceUnitId: 1, targetUnitId: null,
        skillId: 102403, skillName: '冰山陨落', effectKey: null, projectileKey: null,
        effectPrefabPath: ZC_EFFECT_PATHS.iceSlam,
        fromX: 0, fromY: 0, toX: 0, toY: 0, radius: 36, damage: 0, empowered: false,
        startedAt,
        durationSeconds: zcIceSlamTotalSeconds(ZC_ICE_SLAM_FRAME_COUNT, 3),
    };
    if (hold !== undefined) event.iceSlamHoldSeconds = hold;
    return event;
}

/** 按时刻依次喂给 `render`，把每拍实际写进 sprite 的帧名记下来。*/
function playIceSlam(event: Record<string, unknown>, times: readonly number[]): Array<string | null> {
    const { view, sprite } = buildIceSlamView();
    const played: Array<string | null> = [];
    const base = Number(event.startedAt);
    for (const offset of times) {
        view.render(event, base + offset, undefined, 1);
        played.push(sprite.enabled ? (sprite.spriteFrame?.name ?? null) : null);
    }
    return played;
}

test('③ 帧真的在换：逐时刻读 sprite，前段推进 → 停 197_12 → 尾段融化 → 收起', () => {
    setZCIceSlamFrames(FRAMES);
    try {
        const head = zcIceSlamHeadFrames(ZC_ICE_SLAM_FRAME_COUNT);   // 13
        const holdEnd = head / ZC_ICE_SLAM_FPS + 3;                 // 0.65 + 3
        //  时间基准刻意**不从 0 起**（局内 `startedAt` 是这一局的秒数），
        //  期望值也走**同一条浮点路径**：`100.1 - 100` = 0.0999…，与字面量 0.1 不是同一个数，
        //  差一点点就会被 `Math.floor` 少算一张 —— 手抄下标会假红，这条口径写进注释以免再踩。
        const BASE = 100;
        const times = [0, 0.1, 0.3, 0.5, 0.62, 1.5, 3.0, holdEnd + 0.03, holdEnd + 0.5, 6];
        const played = playIceSlam(iceSlamEvent(BASE, 3), times);

        //  每拍写进 sprite 的帧，必须就是时间轴算出来的那一张（`visible=false` ⇒ 收起来）。
        const expected = times.map((offset) => {
            const step = zcIceSlamFrame(ZC_ICE_SLAM_FRAME_COUNT, (BASE + offset) - BASE, 3);
            return step.visible ? `197_${String(step.index).padStart(2, '0')}` : null;
        });
        assert.deepEqual(played, expected,
            `写进 sprite 的帧与时间轴不一致（实得 ${JSON.stringify(played)}）`);

        //  —— 语义锚点（浮点安全的那几个时刻）——
        assert.equal(played[0], '197_00', '第一帧');
        assert.deepEqual(played.slice(5, 7), ['197_12', '197_12'],
            '停顿段整整 3 秒钉在 197_12（原始需求「播放到 197_12 时停止」）');
        assert.equal(played[7], '197_13', '停顿刚过就续播尾段');
        assert.equal(played[8], '197_23', '尾段同样按 20fps 推进');
        assert.equal(played[9], null, '播完必须收起，不许停在最后一帧当贴图');

        //  「有播放过程」的量化判据（前两轮用例从没钉过这一条）：
        //  整段出现过的**不同帧**必须够多，且前段是单调递增的。
        const distinct = new Set(played.filter((name) => name !== null));
        assert.ok(distinct.size >= 6,
            `一条「播放过程」至少要看得出 6 个不同帧，实得 ${distinct.size}（${[...distinct].join(',')}）`);
        const headFrames = played.slice(0, 5).map((name) => Number(String(name).slice(4)));
        assert.deepEqual(headFrames, [...headFrames].sort((a, b) => a - b), '前段必须单调往后走');
        assert.ok(headFrames[headFrames.length - 1] > headFrames[0], '前段不许原地不动');
    } finally {
        setZCIceSlamFrames([]);
    }
});

test('③ 可选字段丢了也照样播：判据是路径，不是 iceSlamHoldSeconds', () => {
    setZCIceSlamFrames(FRAMES);
    try {
        //  事件里**根本没有** `iceSlamHoldSeconds`（第 71 批之前的形态）
        const played = playIceSlam(iceSlamEvent(200, undefined), [0.3, 0.5, 2.0]);
        assert.deepEqual(played, ['197_06', '197_10', '197_12'],
            `没有停顿字段时停帧仍按「寿命反推的 3 秒」算，实得 ${JSON.stringify(played)}`);
    } finally {
        setZCIceSlamFrames([]);
    }
});

test('③ 帧没到货 ⇒ 收起 sprite（绝不退回 prefab 烘焙的占位首帧）', () => {
    setZCIceSlamFrames([]);
    const { view, sprite } = buildIceSlamView();
    view.render(iceSlamEvent(300, 3), 300.2, undefined, 1);
    assert.equal(sprite.enabled, false,
        '一张不动的冰山比没有更让人以为技能卡住了（第 62 批定下的口径，别退回首帧）');
    assert.equal(sprite.spriteFrame, 'BAKED_197_00', '只是不显示，不改写资源');
    assert.equal(zcIceSlamFrames().length, 0);
});
