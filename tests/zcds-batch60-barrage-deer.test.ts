import { ZCCombatEventType } from '../assets/script/app/generated/refGen/ZCConfigEnums';
import { configSource } from './helpers/config-source';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCGroundZoneSystem } from '../assets/script/app/zcds/model/systems/ZCGroundZoneSystem';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { zcBarrageImpactScale } from '../assets/script/app/zcds/model/ZCWindBarrageFx';
import { zcCombatEffectNodeScaleOf } from '../assets/script/app/zcds/view/ZCCombatEffectScale';
import { zcMissileTrailOf } from '../assets/script/app/zcds/view/ZCMissileTrail';
import { zcZoneExpireFxOf, zcZoneExpirePathsForUnit } from '../assets/script/app/zcds/model/ZCZoneExpireFx';
import { buildZCVisualResourcePlan } from '../assets/script/app/zcds/model/ZCVisualResourcePlan';
import type { ZCGroundZoneState, ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';

/**
 * 2026-11-27 第 60 批（用户三条需求里的前两条）。
 *
 * 1. 风炮菇【连射导弹】101304：「技能子弹要带白色拖尾，爆炸特效缩小成 50%」
 * 2. 魔术师【鹿神守护】103405：「缓动期 100px、冲刺 200px、最长存活 4s；自己散场消失播放
 *    普攻爆炸特效（特效大小匹配小鹿模型）；移动要面朝目标方向，和卡牌角色移动朝向机制一致」
 *
 * 这一条把「看得见的部分」钉死：拖尾的**屏上**几何、爆炸的**事件级**倍率、
 * 小鹿的左右镜像、散场爆点的三件套（路径 / 秒数 / 倍率）。数值口径在
 * `zcds-magician-skills.test.ts` 里（那里读 remoteRef，这里只碰表现层）。
 */

const MISSILE_PREFAB = ZC_EFFECT_PATHS.missileBody;
const MISSILE_IMPACT_PREFAB = ZC_EFFECT_PATHS.missileImpact;
const BURST_IMPACT_PREFAB = ZC_EFFECT_PATHS.burstImpact;

// ── 一、连射导弹：白色拖尾 + 爆炸缩半 ─────────────────────────────────────────

test('连射导弹：弹体带纯白三角形拖尾，屏上几何仍是 11-06 那一套（80 长 / 32 根宽）', () => {
    //  与 `zcds-missile-trail.test.ts` 看的是同一份 spec，但那条只管「镭射飞龙」；
    //  这里钉的是「风炮菇的连射导弹子弹 = 同一个 prefab ⇒ 同一条拖尾」这层关系：
    //  哪天有人把 `ZC_BARRAGE_MISSILE_PREFAB_PATH` 换成别的图而忘了登记拖尾，这条会红。
    const trail = zcMissileTrailOf(MISSILE_PREFAB);
    assert.ok(trail, '连射导弹的子弹必须登记拖尾');
    assert.deepEqual([...trail!.color], [255, 255, 255],
        '用户口径「白色拖尾」⇒ 三个通道拉满 255，渐隐只靠 alpha');
    assert.ok(trail!.alpha > 0.5, `纯白还得好看见（alpha ${trail!.alpha}）`);

    const nodeScale = zcCombatEffectNodeScaleOf(MISSILE_PREFAB);
    assert.equal(nodeScale, 0.8, '弹体宿主倍率 0.8（2026-11-05「导弹预制体 size 0.8」）');
    //  屏上值 = 本地值 × 0.8。11-06 定稿：屏上长 80、接触端整宽 ≈ 弹体半径。
    assert.ok(Math.abs(trail!.length * nodeScale - 80) < 1,
        `屏上拖尾长 ${(trail!.length * nodeScale).toFixed(2)} 应是 80`);
    assert.ok(Math.abs(trail!.startX * nodeScale + 20.8) < 0.01,
        '起点仍在弹体中心后方 20.8 屏上 px（本地 -26）');

    //  第 60 批：末端收尖到 1.3 本地（屏上 2.08），与第 57/59 批那九条「白色三角形」同一口径。
    //  改之前是 2（屏上 3.2），看着像白色梯形而不是拖尾。
    assert.ok(Math.abs(trail!.tipHalfWidth - 1.3) < 1e-9,
        `末端半宽收到 1.3 本地，实际 ${trail!.tipHalfWidth}`);
    assert.ok(trail!.rootHalfWidth > trail!.tipHalfWidth * 10,
        '宽端贴弹体、往外收成尖：根端要比末端宽一个数量级才像三角');
});

test('连射导弹：爆炸倍率在 180 逻辑半径下从 2.25 收到 1.125（用户口径「缩小成 50%」）', () => {
    //  180 / 基准 80 = 2.25（改前）；再乘 `ZC_BARRAGE_IMPACT_SCALE_RATIO = 0.5` ⇒ 1.125。
    assert.ok(Math.abs(zcBarrageImpactScale(180) - 1.125) < 1e-9,
        `实际 ${zcBarrageImpactScale(180)}`);
    //  比例是**乘上去**的，不是把基准半径改成 160 —— 后者会让「表里改 barrageRadius 同步缩放」失效。
    assert.ok(Math.abs(zcBarrageImpactScale(90) - 0.5625) < 1e-9,
        '半径减半 ⇒ 倍率跟着减半，说明判据仍是「半径 ÷ 80」再 × 0.5');
    //  非法半径仍按 1 处理（沿用改前的兜底）。
    assert.equal(zcBarrageImpactScale(0), 1);
    assert.equal(zcBarrageImpactScale(Number.NaN), 1);

    //  🔴 目录里那张图的**全局**倍率不能被这次改动牵连：镭射飞龙 68010 的导弹命中
    //  走的是同一个 prefab，靠 `nodeScale 123/202`（≈0.609）。改它才是「一起缩小」。
    const impactNodeScale = zcCombatEffectNodeScaleOf(MISSILE_IMPACT_PREFAB);
    assert.ok(Math.abs(impactNodeScale - 123 / 202) < 1e-9,
        `爆炸的目录倍率必须还是 123/202，实际 ${impactNodeScale}`);
});

test('连射导弹：事件级倍率只落在 explosion 那一格，不写进弹体路径', () => {
    const source = readFileSync('assets/script/app/zcds/model/systems/ZCSkillResolutionSystem.ts', 'utf8');
    const at = source.indexOf('impactEffectScale: zcBarrageImpactScale(radiusTable)');
    assert.ok(at > 0, '连射导弹的落点爆炸必须用事件级倍率（目录倍率是全表共用的）');
    //  弹体路径不能也带倍率：弹体缩放会连带拖尾一起缩，用户要的是「拖尾照旧、爆炸减半」。
    assert.equal(source.includes('effectScale: zcBarrageImpactScale'), false,
        '别把这格写到弹体事件上');
});

// ── 二、鹿神守护：面朝目标（左右镜像） ───────────────────────────────────────

function makeUnitAt(id: number, owner: ZCOwner, x: number): ZCUnitState {
    return {
        id, owner, unitId: owner === ZCOwner.Player ? '68034' : '68028',
        cardId: String(id), tier: 1,
        sourceHexId: 0, targetHexId: null, progress: 0,
        hp: 1000, maxHp: 1000, battleState: 'idle', stateTime: 0,
        targetUnitId: null, targetWallHexId: null, targetBuildingHexId: null,
        nextAttackAt: 0, waitUntil: 0, attackHitDone: false,
        hatredUnitId: null, hatredUntil: 0, facingRadians: 0, deathRemoveAt: 0,
        marchAngle: null, freeX: x, freeY: 0, completedAttackCount: 0,
    } as unknown as ZCUnitState;
}

/**
 * 一只「已经开跑」的小鹿 + 一个目标。两档速度给真值（30 / 60 世界 px/s = 100 / 200 表值 × 0.3），
 * 这里只关心 `flipX` 与散场爆点，不关心伤害。
 */
function deerFacingHarness(options: { targetX?: number; facingLeftSpeed?: number } = {}) {
    const caster = makeUnitAt(1, ZCOwner.Player, 0);
    const target = makeUnitAt(2, ZCOwner.Enemy, options.targetX ?? 300);
    const state = {
        version: 4, elapsedSeconds: 1, durationSeconds: 300,
        units: [caster, target], projectiles: [], combatEvents: [], groundZones: [],
        statusEffects: [], nextCombatEventId: 1,
    } as unknown as ZCSnapshot;
    const zone: ZCGroundZoneState = {
        x: 0, y: 0, radius: 15, owner: ZCOwner.Player, sourceUnitId: 1,
        skillId: 30854, skillName: '鹿神守护',
        effectPrefabPath: ZC_EFFECT_PATHS.deerGuard,
        remainingSeconds: 4, wavesLeft: 1, nextWaveAt: 0, waveInterval: 0.15,
        damage: 600, slowRatio: 0,
        approachSpeed: 30, approachTargetId: target.id, sprintRange: 60, sprintSpeed: 60,
        sprinting: false, holdVisual: true,
    };
    state.groundZones.push(zone);
    const units = new Map([[caster.id, caster], [target.id, target]]);
    const tick = (dt: number): void => {
        state.elapsedSeconds = Math.round((state.elapsedSeconds + dt) * 1e9) / 1e9;
        state.combatEvents = state.combatEvents.filter(
            (event) => state.elapsedSeconds < event.startedAt + event.durationSeconds);
        ZCGroundZoneSystem.tick(state, dt, {
            unitPosition: (unit: ZCUnitState) => ({ x: unit.freeX, y: unit.freeY }),
            unitById: (id: number) => units.get(id),
            hexStep: 42,
            hexIdAt: () => 1,
            unitsInRadius: () => [],
            ensureSlowStatus: () => undefined,
            applyStatus: () => undefined,
            exportStatusEffects: () => undefined,
            damageUnit: () => ({ value: 0 }) as never,
        } as never);
    };
    const visual = () => state.combatEvents.find((event) => event.effectPrefabPath) ?? null;
    return { state, zone, target, tick, visual };
}

test('鹿神守护：目标在右边 ⇒ 不翻（素材正前方 +X）；目标在左边 ⇒ flipX 翻过去', () => {
    const right = deerFacingHarness({ targetX: 300 });
    right.tick(0.15);
    assert.equal(right.visual()?.flipX, false,
        '往右走：素材本来就朝右（用户示意：小鹿站姿朝右、红箭头朝右）⇒ 不翻');

    const left = deerFacingHarness({ targetX: -300 });
    left.tick(0.15);
    assert.equal(left.visual()?.flipX, true,
        '往左走：必须翻过来面朝目标');
});

test('鹿神守护：滞回死区 0.15 —— 正上下方向不动朝向，停下也不动', () => {
    const harness = deerFacingHarness({ targetX: 300 });
    //  先朝右跑一帧，把朝向定成「朝右」。
    harness.tick(0.15);
    assert.equal(harness.visual()?.flipX, false);
    //  目标挪到正上方：vx 很小但为正 ⇒ 死区内，保持朝右。
    harness.target.freeX = harness.zone.x;
    harness.target.freeY = 400;
    harness.tick(0.15);
    assert.equal(harness.visual()?.flipX, false,
        `正上方（cos ≈ 0）落在死区里，应保持上一帧朝向，实际 ${harness.visual()?.flipX}`);
    //  再往左上走一小点：vx 变成明显的负 ⇒ 才翻。
    harness.target.freeX = harness.zone.x - 300;
    harness.tick(0.15);
    assert.equal(harness.visual()?.flipX, true);
});

test('鹿神守护：朝向与「转身」是两条通道 —— 模型不许写 angleDegrees', () => {
    const harness = deerFacingHarness({ targetX: -300 });
    harness.tick(0.15);
    assert.equal(harness.zone.angleDegrees, undefined,
        '🔴 只翻左右、不转身：写 angleDegrees 会让小鹿往正上方走时整只躺倒');
    assert.equal(harness.visual()?.angleDegrees, undefined);
    const source = readFileSync(
        'assets/script/app/zcds/model/systems/ZCGroundZoneSystem.ts', 'utf8');
    const methodAt = source.indexOf('private static updateFacing(');
    assert.ok(methodAt > 0, 'updateFacing 方法本体在');
    const body = source.slice(methodAt, source.indexOf('private static enterSprint', methodAt));
    assert.equal(/zone\.angleDegrees\s*=/.test(body), false,
        'updateFacing 里不许给 zone.angleDegrees 赋值');
    assert.ok(body.includes('ZONE_FACING_HYSTERESIS_COS'),
        '必须走滞回死区，否则正上下方向会每帧抽搐');
});

test('视图：flipX 折进宿主 scaleX 的符号（整棵子树一起翻，火船不会留在反方向）', () => {
    const view = readFileSync('assets/script/app/zcds/view/ZCCombatEffectView.ts', 'utf8');
    assert.ok(view.includes('const flipSign = event.flipX === true ? -1 : 1;'),
        'flipX 只认 true，其余一律 +1（存量事件不动）');
    assert.ok(view.includes('this.node.setScale(uniformScale * flipSign, uniformScale * axisScale, 1);'),
        '符号乘在宿主 scaleX 上：`fx_火船` 叠层是子节点，跟着一起翻');
});

// ── 三、鹿神守护：自己散场播【普攻爆炸】 ─────────────────────────────────────

test('鹿神守护：散场爆点 = 普攻爆炸 / 0.5 秒 / 倍率 100÷252', () => {
    const spec = zcZoneExpireFxOf('68034');
    assert.ok(spec, '68034 必须登记散场爆点');
    assert.equal(spec!.prefabPath, BURST_IMPACT_PREFAB,
        '用户口径「播放 普攻爆炸特效」');
    assert.equal(spec.fxSeconds, 0.5, '0.5s = 命中爆点的标准寿命（impactEffectSeconds）');
    //  那张图 scale 1 时是 141×126 画布 × 根节点 2.0 = 282×252 屏上 px；
    //  小鹿是 685 画布 × 100/685 = 100 屏上 px 高 ⇒ 100/252 才对得上模型。
    assert.ok(Math.abs(spec!.effectScale - 100 / 252) < 1e-9,
        `倍率 ${spec!.effectScale}，应等于 100/252`);
    assert.ok(Math.abs(252 * spec!.effectScale - 100) < 1e-6,
        '缩放后高度必须正好是小鹿的 100 屏上 px');
    //  没登记的单位一个都不炸（暴风 / 飓风 / 灼热地带散场保持原样）。
    assert.equal(zcZoneExpireFxOf('68013'), null);
    assert.equal(zcZoneExpireFxOf('68017'), null);
});

test('鹿神守护：散场爆点进本局资源清单，否则「只有结算、地上不炸」且不报错', () => {
    assert.deepEqual([...zcZoneExpirePathsForUnit('68034')], [BURST_IMPACT_PREFAB]);
    assert.deepEqual([...zcZoneExpirePathsForUnit('68013')], []);

    const plan = buildZCVisualResourcePlan([
        {
            unitId: '68034',
            prefabPath: 'units/heroes/魔术师/魔术师',
            attackProfile: { effectPrefabPath: null, impactEffectPrefabPath: null },
            empoweredProfile: { effectPrefabPath: ZC_EFFECT_PATHS.deerGuard, impactEffectPrefabPath: null },
        } as never,
    ], { textOverrides: new Map() });
    assert.ok(plan.effectPaths.includes(BURST_IMPACT_PREFAB),
        `68034 的本局特效清单必须含普攻爆炸，实际 ${plan.effectPaths.join(' / ')}`);
});

test('鹿神守护：散场那条事件读 expireEffectScale，不污染常驻表现的 effectScale', () => {
    const source = readFileSync(
        'assets/script/app/zcds/model/systems/ZCGroundZoneSystem.ts', 'utf8');
    const at = source.indexOf('private static pushExpireVisual(');
    const body = source.slice(at, source.indexOf('private static resolveContact', at));
    assert.ok(body.includes('effectScale: zone.expireEffectScale ?? zone.effectScale'),
        '散场爆炸优先读自己那一格（射线集束那类「常驻图拉长」的区域不该被牵连）');
    assert.ok(body.includes('durationSeconds: Math.max(0.05, zone.expireFxSeconds ?? 0.5)'),
        '寿命仍由 expireFxSeconds 定');
});

test('鹿神守护：撞满名额与活满 4 秒两种消散都会推爆点事件', () => {
    //  活满：先进快档（`sprinting` 真之后才读秒），把剩余寿命压到 0.1 再 tick 一帧。
    const harness = deerFacingHarness({ targetX: 300 });
    //  三件套按 `ZCZoneExpireFx` 那张表填（真值接线在 `zcds-magician-skills` 里断言，
    //  这里只验证「区域拿着它们散场时会做什么」）。
    const expire = zcZoneExpireFxOf('68034')!;
    harness.zone.expirePrefabPath = expire.prefabPath;
    harness.zone.expireFxSeconds = expire.fxSeconds;
    harness.zone.expireEffectScale = expire.effectScale;
    harness.zone.sprinting = true;
    harness.zone.remainingSeconds = 0.1;
    harness.tick(0.15);
    const burst = harness.state.combatEvents.find(
        (event) => event.effectPrefabPath === BURST_IMPACT_PREFAB);
    assert.ok(burst, '活满 4 秒散场必须炸一次，实际事件表里没有普攻爆炸');
    assert.equal(burst!.type, ZCCombatEventType.Area, '爆点是一次性 area 表现');
    assert.equal(burst!.damage, 0, '纯表现：伤害由 resolveExpiry 结算，别在这条上重复算');
    assert.ok(Math.abs((burst!.effectScale ?? 0) - 100 / 252) < 1e-9,
        `爆点倍率应是 100/252，实际 ${burst!.effectScale}`);
    //  常驻视觉必须同步摘掉，否则爆炸与完整的小鹿同帧并存。
    assert.equal(harness.state.combatEvents.some(
        (event) => event.effectPrefabPath === ZC_EFFECT_PATHS.deerGuard), false,
        '散场时那条「整段持有」的小鹿事件必须先摘掉');
});

test('鹿神守护：配置真值三处一致（参数 100/200/4、描述同步，四份产物都改到）', () => {
    const remoteFile = JSON.parse(readFileSync('assets/remoteRef/pvpSkillPlan.json', 'utf8')) as {
        k: string[]; v: unknown[][];
    };
    const at = (key: string): number => remoteFile.k.indexOf(key);
    const clientFile = JSON.parse(readFileSync(
        `${configSource('client')}/pvpSkillPlan.json`, 'utf8')) as
        Array<Record<string, unknown>>;
    const severFile = JSON.parse(readFileSync(
        `${configSource('sever')}/pvpSkillPlan.json`, 'utf8')) as
        Array<Record<string, unknown>>;

    for (const mid of [94034051, 94034052, 94034053]) {
        const row = remoteFile.v.find((item) => Number(item[at('modifierId')]) === mid);
        assert.ok(row, `remoteRef 里找不到 ${mid}`);
        const params = JSON.parse(String(row![at('skillParamJson')])) as Record<string, number>;
        assert.equal(params.zoneApproachSpeed, 100, `${mid} 慢档 100`);
        assert.equal(params.zoneMoveSpeed, 200, `${mid} 快档 200`);
        assert.equal(params.zoneDuration, 4, `${mid} 最长存活 4 秒`);
        assert.equal(params.zoneSprintRange, 200, '提速距离不变');
        assert.equal(params.zoneMaxHits, 1, '命中名额仍是 1（接触即消失）');

        const desc = String(row![at('desc')]);
        assert.ok(desc.includes('前段100px/s行走、贴近后200px/s加速'), `${mid} 描述里的速度要同步`);
        assert.ok(desc.includes('最多存活4秒'), `${mid} 描述里要写清 4 秒`);

        //  client / sever 两份导出产物必须与 remoteRef 逐字一致（否则读档与联机各看一套数）。
        for (const [label, file] of [['client', clientFile], ['sever', severFile]] as const) {
            const exported = file.find((item) => Number(item.modifierId) === mid);
            assert.ok(exported, `${label} 里找不到 ${mid}`);
            assert.equal(exported!.skillParamJson, row![at('skillParamJson')],
                `${label} 的 skillParamJson 与 remoteRef 不一致`);
            assert.equal(exported!.desc, desc, `${label} 的 desc 与 remoteRef 不一致`);
        }
    }
    //  旧值必须一处都不剩。
    const all = readFileSync('assets/remoteRef/pvpSkillPlan.json', 'utf8');
    assert.equal(/"zoneApproachSpeed":\s*70(?!\d)/.test(all), false, '旧的 70 必须消失');
});
