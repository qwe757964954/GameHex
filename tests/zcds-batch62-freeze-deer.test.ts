import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    ZC_ICE_SLAM_ART_HEIGHT, ZC_ICE_SLAM_ART_WIDTH, ZC_ICE_SLAM_FPS, ZC_ICE_SLAM_FRAME_COUNT,
    ZC_ICE_SLAM_HOLD_INDEX, ZC_ICE_SLAM_PREFAB_SCALE, ZC_ICE_SLAM_RANGE_DIAMETER_PX,
    ZC_ICE_SLAM_UNIT_ID, ZC_ICE_SLAM_VISIBLE_WIDTH,
    zcIceSlamFrame, zcIceSlamHeadFrames, zcIceSlamHeadSeconds, zcIceSlamPathsForUnit,
    zcIceSlamTotalSeconds,
} from '../assets/script/app/zcds/model/ZCIceSlamFx';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZC_ICE_SLAM_ART_ROOT } from '../assets/script/app/zcds/model/ZCGameResourcePlan';
import { readPngAlphaBox } from './helpers/png-alpha';

/**
 * 第 62 批（2026-11-27）四条需求里可被单元测试钉住的那几件：
 *
 * 1. 急冻光线 102404：`strikeCount 3 → 1` + `strikeSeconds/strikeInterval` 窗口 ⇒ 一次技能 **12 道**，
 *    每道单独飞、单独结算；伤害每级 −20%（0.8/0.95/1.1 → 0.64/0.76/0.88）。
 * 2. 移形换影 103404：位移收到 60%（`blinkTravelRatio`）。
 * 3. 鹿神守护冲刺的火船叠层：`火法师_火船-loop_05-15.anim` 的 `wrapMode` 必须是 Loop(22)，
 *    且视图在子节点激活后要主动起播（`playOnLoad` 对 inactive 出厂节点不生效）。
 * 4. 冰山陨落 102403：换成 `急冻瓜_冰山陨落` 的 27 帧序列帧，慢速（20fps），
 *    播到 `197_12` **停住**等冰域走完，再播尾段。
 */

const ROOT = process.cwd();

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function skillTiers(chainId: number): Array<Record<string, unknown>> {
    return readRows('pvpSkillPlan')
        .filter((row) => Number(row.skillChainId) === chainId)
        .sort((a, b) => Number(a.skillLevel) - Number(b.skillLevel));
}

function paramsOf(row: Record<string, unknown>): Record<string, number> {
    return JSON.parse(String(row.skillParamJson)) as Record<string, number>;
}

/* ───────────────────────── 一、急冻光线：12 道、逐道、每级 −20% ───────────────────────── */

test('① 急冻光线三档：每次 1 道 × 窗口 12 波 = 12 道，伤害每级 −20%', () => {
    const tiers = skillTiers(102404);
    assert.equal(tiers.length, 3, '急冻光线应有三档');
    assert.equal(tiers[0].skillName, '急冻光线');
    const params = tiers.map(paramsOf);

    //  🔴 每波只发一道：`strikeCount` 必须是 1。写 12 会变成「一帧齐射 12 颗」，
    //     用户要的是「每次只发射一道」。
    assert.deepEqual(params.map((p) => p.strikeCount), [1, 1, 1], '每波一道');
    //  伤害 = 原值 ×0.8：0.8 / 0.95 / 1.1 → 0.64 / 0.76 / 0.88
    assert.deepEqual(params.map((p) => p.strikeDamageRate), [0.64, 0.76, 0.88], '每级 −20%');
    //  窗口：首波 + floor(seconds / interval) 波
    for (const p of params) {
        assert.equal(p.strikeInterval, 0.1, '逐道间隔 0.1s（与弹道雨同一档手感）');
        assert.ok(p.strikeSeconds > 0, '没有窗口就只有首波 1 道');
        const bursts = 1 + Math.floor((p.strikeSeconds - 1e-9) / p.strikeInterval);
        assert.equal(bursts, 12, `窗口 ${p.strikeSeconds}s / 间隔 ${p.strikeInterval}s 应正好 12 道，实得 ${bursts}`);
        //  急冻光线不是区域技：白环只在「圈住一片」的车道上画，配 0 关掉
        assert.equal(p.strikeRing, 0, '急冻光线不画范围白环');
        assert.equal(p.strikeEvery, 9, '触发节奏不变：累计 9 次普攻');
        assert.equal(p.strikeAppliesStatus, 1, '麻痹 3 秒照旧');
    }
    const total = params.map((p) => p.strikeDamageRate * 12);
    assert.deepEqual(total.map((v) => Math.round(v * 100) / 100), [7.68, 9.12, 10.56],
        '一次技能的伤害总量 = 单道 × 12（策划对强度的口径）');
});

/* ───────────────────────────── 二、移形换影：位移 60% ───────────────────────────── */

test('② 移形换影三档都配了 blinkTravelRatio = 0.6，其余键一个不动', () => {
    const tiers = skillTiers(103404);
    assert.equal(tiers.length, 3);
    const params = tiers.map(paramsOf);
    assert.deepEqual(params.map((p) => p.blinkTravelRatio), [0.6, 0.6, 0.6], '位移收到 60%');
    //  距离参数的语义要分清：`blinkSearchRadius` 是**索敌半径**，不是位移
    assert.deepEqual(params.map((p) => p.blinkSearchRadius), [600, 600, 600], '索敌半径不改');
    assert.deepEqual(params.map((p) => p.blinkDamageRate), [1.2, 1, 1.4], '伤害倍率不动');
    assert.deepEqual(params.map((p) => p.blinkStopDistance), [30, 30, 30], '贴身余量不动');
});

test('② 落点算术：ratio = 1 逐字等于老落点，ratio = 0.6 走六成', () => {
    //  与 `ZCSkillTriggerSystem.applyBlink` 同一段公式（`reach` 取 `length - stop`，贴脸时取 `length`）
    const land = (length: number, stop: number, ratio: number): number => {
        const reach = length > stop ? length - stop : length;
        return reach * ratio;
    };
    assert.equal(land(300, 30, 1), 270, 'ratio=1 ⇒ 老落点：距离 − 贴身余量');
    assert.equal(land(300, 30, 0.6), 162, 'ratio=0.6 ⇒ 270 × 0.6');
    assert.equal(land(20, 30, 1), 20, '贴脸时老代码直接落到目标身上（走了 length）');
    assert.equal(land(20, 30, 0.6), 12, '贴脸同样只走六成');
    assert.equal(land(0, 30, 0.6), 0, '重合时不动');
});

test('② 急冻光线的白环由 strikeRing=0 关掉，三条推环分支都过开关', () => {
    const source = readFileSync('assets/script/app/zcds/model/systems/ZCSkillTriggerSystem.ts', 'utf8');
    assert.match(source, /const ringEnabled = \(params\.strikeRing \?\? 1\) > 0/);
    assert.equal((source.match(/if \(ringEnabled\) this\.pushStrikeRangeRing/g) ?? []).length, 3,
        '窗口 / 冷却 / 普通三条推环分支都要过 ringEnabled');
});

/* ─────────────────────────── 三、冲刺火船：必须循环播放 ─────────────────────────── */

test('③ 火船 loop clip 用真循环（wrapMode = 2 = cc.WrapMode.Loop）', () => {
    const clip = JSON.parse(readFileSync(
        'assets/bundles/battle/units/projectiles/火法师_火船/anim/火法师_火船-loop_05-15.anim', 'utf8')) as
        { wrapMode: number; _duration: number; sample: number; _tracks: unknown[] };
    //  🔴 `cc.AnimationClip.WrapMode`：Loop = **2**、PingPong = 22、Reverse = 36、LoopReverse = 38。
    //  全工程所有 `-loop` clip 都是 2，别把 22（来回摆）当成 Loop —— 摆一帧再倒回去，
    //  看起来更「抖」，不是需求要的「一直循环」。真正让冲刺段看不到火船的是
    //  「节点出厂 `active = false` + `playOnLoad` 不触发」，见下一条。
    assert.equal(clip.wrapMode, 2, '冲刺段的火船必须一直循环');
    assert.ok(clip._duration > 0, '时长来自 11 帧 @12fps');
    assert.ok(clip._tracks.length > 0, 'spriteFrame 曲线不能是空的（空了就是一张不动的图）');
});

test('③ 鹿神守护 prefab 的 fx_火船：默认关、挂着自己的 clip', () => {
    const prefab = JSON.parse(readFileSync(
        'assets/bundles/battle/units/projectiles/鹿神守护/鹿神守护.prefab', 'utf8')) as Array<Record<string, any>>;
    const boat = prefab.find((node) => node._name === 'fx_火船');
    assert.ok(boat, 'prefab 里必须有 fx_火船 子节点');
    assert.equal(boat!._active, false, '出厂是关的：只有冲刺档（sprinting）才点亮');
    const animation = prefab.find((comp) => comp.__type__ === 'cc.Animation'
        && comp.node?.__id__ === prefab.indexOf(boat!));
    assert.ok(animation, 'fx_火船 上要挂 cc.Animation');
    const clipUuid = animation!._defaultClip?.__uuid__;
    assert.equal(clipUuid, '74de2e54-0352-41a7-abc9-4de34b3ee333', '指向 5~15 帧那份 loop clip');
});

test('③ 视图在叠层激活后主动起播（playOnLoad 对 inactive 出厂节点不生效）', () => {
    const source = readFileSync('assets/script/app/zcds/view/ZCCombatEffectView.ts', 'utf8');
    const body = source.slice(source.indexOf('private applyOverlayFx'), source.indexOf('render(event'));
    assert.match(body, /child\.active = wanted/, '先点亮子节点');
    assert.match(body, /animation\.play\(clip\.name\)/, '点亮后必须自己起播一次');
});

/* ─────────────────────── 四、冰山陨落：27 帧 + 停帧等待 ─────────────────────── */

test('④ 序列帧目录：恰好 27 张、每张都有 meta、尺寸一致、首尾与停帧位置', () => {
    const dir = join(ROOT, 'assets/bundles/battle/units/projectiles/急冻瓜_冰山陨落');
    const names = readdirSync(dir).filter((name) => name.endsWith('.png')).sort((a, b) => a.localeCompare(b));
    assert.equal(names.length, ZC_ICE_SLAM_FRAME_COUNT, '目录张数必须等于常量（停帧下标依赖它）');
    assert.equal(names[0], '197_00.png');
    assert.equal(names[ZC_ICE_SLAM_HOLD_INDEX], '197_12.png', '下标 12 必须正好是 197_12');
    assert.equal(names[names.length - 1], '197_28.png', '尾帧');
    //  帧号跳过 23 / 27：按目录排序取下标，别按文件名数字算
    assert.ok(!names.includes('197_23.png') && !names.includes('197_27.png'), '素材本身就跳号');
    const uuids = new Set<string>();
    for (const name of names) {
        const stat = statSync(join(dir, name));
        assert.ok(stat.size > 0, `${name} 不能是空文件`);
        //  🔴 缺一份 `.meta` ⇒ 编辑器不导入它 ⇒ 运行时那条 frame 直接不存在，
        //  序列帧看着就是「卡一下跳过去了」，没有任何报错。本批 197_16 / 197_19 就漏过。
        const metaPath = join(dir, `${name}.meta`);
        assert.ok(existsSync(metaPath), `${name} 必须带 .meta（缺了会被静默丢帧）`);
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
            uuid: string;
            subMetas: Record<string, { uuid: string }>;
        };
        assert.ok(meta.uuid && !uuids.has(meta.uuid), `${name} 的 uuid 必须唯一且非空`);
        uuids.add(meta.uuid);
        assert.equal(meta.subMetas.f9941.uuid, `${meta.uuid}@f9941`, `${name} 必须有 spriteFrame 子资源`);
    }
    assert.deepEqual([ZC_ICE_SLAM_ART_WIDTH, ZC_ICE_SLAM_ART_HEIGHT], [1665, 1623]);
    assert.equal(ZC_ICE_SLAM_ART_ROOT, 'units/projectiles/急冻瓜_冰山陨落');
});

test('④ 时间轴：20fps、前段 13 帧 → 停在 197_12 → 尾段 14 帧', () => {
    assert.equal(ZC_ICE_SLAM_FPS, 20, '「稍微慢速一点」= 24 → 20');
    assert.equal(zcIceSlamHeadFrames(ZC_ICE_SLAM_FRAME_COUNT), 13);
    assert.ok(Math.abs(zcIceSlamHeadSeconds(ZC_ICE_SLAM_FRAME_COUNT) - 0.65) < 1e-9);
    const total = zcIceSlamTotalSeconds(ZC_ICE_SLAM_FRAME_COUNT, 3);
    assert.ok(Math.abs(total - (0.65 + 3 + 0.7)) < 1e-9, `总时长 = 前段 + 停顿 + 尾段，实得 ${total}`);

    //  逐段取帧：起点 → 停帧 → 停住不动 → 续播 → 播完
    assert.deepEqual(zcIceSlamFrame(27, -0.1, 3), { index: 0, visible: false }, '还没入场');
    assert.deepEqual(zcIceSlamFrame(27, 0, 3), { index: 0, visible: true }, '第一帧');
    assert.equal(zcIceSlamFrame(27, 0.3, 3).index, 6, '0.3s × 20fps = 第 6 帧');
    assert.equal(zcIceSlamFrame(27, 0.62, 3).index, 12, '前段末帧 = 197_12');
    //  停顿段：整整 3 秒都停在第 12 帧（不推进、不循环）
    for (const at of [0.65, 1.2, 2.5, 3.6]) {
        const step = zcIceSlamFrame(27, at, 3);
        assert.deepEqual(step, { index: 12, visible: true }, `${at}s 必须停在 197_12`);
    }
    //  尾段：停顿结束立刻续到第 13 帧
    assert.equal(zcIceSlamFrame(27, 3.65 + 1e-6, 3).index, 13, '停顿刚过 ⇒ 197_13');
    //  取「最后一帧的中点」而不是它的下边界 0.65s —— 0.65 在浮点上会落回 12.999…，
    //  这类边界抖动是水浪那批踩过的同一个坑。
    assert.equal(zcIceSlamFrame(27, 3.65 + 13.5 / 20, 3).index, 26, '最后一帧 = 197_28');
    const done = zcIceSlamFrame(27, total, 3);
    assert.equal(done.visible, false, '播完要收起来（不能停在最后一帧当贴图）');
    //  脏值不抛错
    assert.equal(zcIceSlamFrame(0, 1, 3).visible, false);
    assert.equal(zcIceSlamFrame(27, Number.NaN, 3).visible, false);
    //  停顿秒数非法 ⇒ 按 0 处理（不停顿，直接从头播到尾），不崩
    assert.deepEqual(zcIceSlamFrame(27, 1, -5), zcIceSlamFrame(27, 1, 0), '非法停顿按 0 处理');
    assert.equal(zcIceSlamFrame(27, 1, -5).index, 20, '1s × 20fps = 第 20 帧');
});

test('④ prefab：与兄弟序列帧同构（7 对象、CUSTOM + 关 trim、1665×1623）', () => {
    const prefab = JSON.parse(readFileSync(
        'assets/bundles/battle/units/projectiles/急冻瓜_冰山陨落/急冻瓜_冰山陨落.prefab', 'utf8')) as Array<Record<string, any>>;
    assert.equal(prefab.length, 7, '与神器水浪同一套 7 对象骨架');
    assert.deepEqual(prefab.map((item) => item.__type__), [
        'cc.Prefab', 'cc.Node', 'cc.UITransform', 'cc.CompPrefabInfo',
        'cc.Sprite', 'cc.CompPrefabInfo', 'cc.PrefabInfo',
    ]);
    const node = prefab[1];
    assert.equal(node._layer, 33554432, 'UI_2D');
    const transform = prefab[2];
    assert.deepEqual([transform._contentSize.width, transform._contentSize.height], [1665, 1623], '素材原始像素');
    assert.deepEqual([transform._anchorPoint.x, transform._anchorPoint.y], [0.5, 0.5]);
    const sprite = prefab[4];
    //  🔴 27 帧 trim 框各不相同 ⇒ 必须 CUSTOM + 关 trim，否则逐帧抖大小
    assert.equal(sprite._sizeMode, 2);
    assert.equal(sprite._isTrimmedMode, false);
    assert.equal(node._lscale.y, node._lscale.x, '等比');
});

/**
 * ④ 尺寸：可见冰体 = 白圈 = 伤害范围（2026-11-30 第 68 批用户第三条）。
 *
 * 原文：「【冰山陨落】特效的大小要匹配白圈大小和伤害范围大小 三个保持一致」。
 * 这条必须**从 PNG 和配表两边反算**，不能只比常量：
 *  · PNG 一侧：1665 是画布，冰体只占中间 1083（四周透明留白）—— 拿画布算会小三分之一；
 *  · 配表一侧：`auraRadius` 才是白圈的真源，改了它白圈会变、冰山必须跟着变。
 */
test('④ 尺寸：可见冰体宽 = 白圈直径 = 伤害范围直径（三个一致）', () => {
    const framePath = join(ROOT, 'assets/bundles/battle/units/projectiles/急冻瓜_冰山陨落/197_12.png');
    const box = readPngAlphaBox(framePath);
    const visibleWidth = box.right - box.left;
    assert.equal(visibleWidth, ZC_ICE_SLAM_VISIBLE_WIDTH, '可见宽实测值与常量脱节（美术换过图？）');

    //  白圈直径 = 2 × auraRadius × combatDistanceScale(0.3) × 世界→屏横向比(2.5625)
    const paramJson = JSON.parse(String(skillTiers(102403)[0].skillParamJson)) as Record<string, number>;
    const auraRadius = Number(paramJson.auraRadius);
    assert.equal(auraRadius, 120, '配表 auraRadius 变了 ⇒ 白圈跟着变，冰山 _lscale 必须重算');
    const ringDiameter = 2 * auraRadius * 0.3 * 2.5625;
    assert.ok(Math.abs(ringDiameter - ZC_ICE_SLAM_RANGE_DIAMETER_PX) < 1e-9);
    assert.equal(ZC_ICE_SLAM_RANGE_DIAMETER_PX, 184.5);

    const prefab = JSON.parse(readFileSync(
        'assets/bundles/battle/units/projectiles/急冻瓜_冰山陨落/急冻瓜_冰山陨落.prefab', 'utf8')) as Array<Record<string, any>>;
    const scale = prefab[1]._lscale.x;
    assert.ok(Math.abs(scale - ZC_ICE_SLAM_PREFAB_SCALE) < 1e-9,
        `_lscale 应等于 ${ZC_ICE_SLAM_PREFAB_SCALE}（= ${ZC_ICE_SLAM_RANGE_DIAMETER_PX} ÷ ${ZC_ICE_SLAM_VISIBLE_WIDTH}），实得 ${scale}`);
    const onScreen = visibleWidth * scale;
    assert.ok(Math.abs(onScreen - ringDiameter) < 1,
        `可见冰体 ${onScreen.toFixed(1)}px 必须等于白圈直径 ${ringDiameter.toFixed(1)}px`);
    //  回归钉：改前是「画布铺成 212px」⇒ 可见只有 138px，白圈里一小坨冰晶（用户就是这么看到的）
    assert.ok(onScreen > 212 * 0.12732732732732732 * 1.3, '别再退回「画布 212px」那套算法');
});

test('④ 接线：路径登记、按阵容收、事件时长与停顿时长同源', () => {
    assert.equal(ZC_EFFECT_PATHS.iceSlam, 'units/projectiles/急冻瓜_冰山陨落/急冻瓜_冰山陨落');
    assert.deepEqual(zcIceSlamPathsForUnit(ZC_ICE_SLAM_UNIT_ID), [ZC_EFFECT_PATHS.iceSlam]);
    for (const other of ['68008', '68025', '68016', null, undefined]) {
        assert.deepEqual(zcIceSlamPathsForUnit(other), [], `${String(other)} 不该收冰山美术`);
    }
    const plan = readFileSync('assets/script/app/zcds/model/ZCVisualResourcePlan.ts', 'utf8');
    assert.match(plan, /zcIceSlamPathsForUnit\(unit\.unitId\)/, '资源计划要真的调用（漏了就是静默不画）');

    //  模型：`durationSeconds` 必须覆盖整段，`iceSlamHoldSeconds` 取冰域 `auraSeconds`
    const system = readFileSync('assets/script/app/zcds/model/systems/ZCSkillResolutionSystem.ts', 'utf8');
    assert.match(system, /zcIceSlamTotalSeconds\(ZC_ICE_SLAM_FRAME_COUNT, seconds\)/);
    assert.match(system, /iceSlamHoldSeconds: seconds/);
    assert.match(system, /holdVisual: !iceSlam/, '区域不再画「持续光环」，改成整段序列帧');
    assert.match(system, /const landingPath = iceSlam/, '冰山不再抛那批冰锥（否则两套美术叠着演');
    //  🔴 2026-11-30 第 68 批 ①「隐藏掉/删掉 红圈的持续光环伤害效果」：
    //  要从**两个**生产点一起关 —— 常驻那张图（`effectPrefabPath: null`）和每波那条
    //  （`muteWaveVisual: iceSlam`），配套区域系统里 `!zone.holdVisual && !zone.muteWaveVisual`。
    //  🔴 不能只判 `effectPrefabPath === null`：空路径的区域仍会推一条「无美术」事件，
    //  渲染侧照样画通用白圈（`zcds-ground-zone-system` 的夹具就是这种区域）。
    assert.match(system, /effectPrefabPath: iceSlam\s*\n\s*\? null/,
        '冰山区段不许再挂「持续光环伤害效果」（截图红圈那坨深蓝）');
    assert.match(system, /muteWaveVisual: iceSlam/, '每波那条也要关（否则 0.5 秒落一次）');
    const zoneSystem = readFileSync('assets/script/app/zcds/model/systems/ZCGroundZoneSystem.ts', 'utf8');
    assert.match(zoneSystem, /if \(!zone\.holdVisual && !zone\.muteWaveVisual\) \{/,
        '静音字段要真的被读到（漏了 = 那团深蓝照旧每波落一次）');

    //  视图：帧由代码换，不靠 cc.Animation
    const view = readFileSync('assets/script/app/zcds/view/ZCCombatEffectView.ts', 'utf8');
    //  2026-11-30 第 71 批：时间轴帧数改成**常量**（与模型算 `durationSeconds` 同一个数），
    //  原来是 `frames.length` —— 美术补删一张，停帧窗口就和区域寿命错开。
    assert.match(view, /zcIceSlamFrame\(count, now - event\.startedAt, hold\)/);
    assert.match(view, /const count = ZC_ICE_SLAM_FRAME_COUNT;/);
    assert.match(view, /sprite\.enabled = step\.visible/);
    //  ② 「没有播放序列帧动画」：换帧那一段必须真的被调到，且三条断腿各有一道诊断
    //  （帧没到货 / prefab 上找不到 Sprite / 帧数与常量不一致 ⇒ 曾经全是静默）。
    assert.match(view, /private applyIceSlamFrames\(/, '换帧收成一个方法，别再散在 render 里');
    assert.match(view, /this\.applyIceSlamFrames\(event, now\)/, 'render 必须真的调它（漏了 = 一帧不动的占位图）');
    assert.match(view, /getComponent\(Sprite\) \?\? this\.visualNode\.getComponentInChildren\(Sprite\)/,
        'Sprite 先查根节点、再查子节点：美术把 Sprite 挪进子节点时不能静默不换帧');
    assert.match(view, /warnIceSlamOnce\(/, '三条断腿都要喊一次，别再静默');
});
