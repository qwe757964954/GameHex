import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZC_DASH_GUARD_SECONDS, pushDashGuardVisualEvent } from '../assets/script/app/zcds/model/ZCDashFx';
import { ZCStatusResolutionSystem } from '../assets/script/app/zcds/model/systems/ZCStatusResolutionSystem';
import { ZCOwner } from '../assets/script/app/zcds/model/ZCMapConfig';
import type { ZCSnapshot, ZCUnitState } from '../assets/script/app/zcds/model/ZCGameTypes';

/**
 * 护盾表现跟随单位移动（2026-11-30 第 66 批）。
 *
 * 用户原话：「巨力坚果的护盾特效没有根据角色移动，停留在了原地」。
 *
 * 病灶：护盾那条事件是 `Melee`、`from == to`、坐标是**上盾那一刻**的脚点，
 * `ZCCombatEffectView.render` 每帧按事件里的固定坐标摆位 ⇒ 角色一走开，圈留在原地。
 * 当初是刻意「不跟随」的（见 `pushDashGuardVisualEvent` 的旧注释），靠缩短时长绕开；
 * 现在改成真跟随：事件带 `followSourceUnit`，渲染世界每帧把节点搬到单位的当前世界坐标。
 *
 * 这条同时钉住「跟的是谁」—— 事件里的 `sourceUnitId` 是**被上盾的人**：
 * 巨力坚果那处是施法者自己，波利奥「吃口菠萝」给队友上盾时是每个队友。
 * 改成「跟施法者」时，给队友上盾那一批会整片跟错人。
 */

const ROOT = join(__dirname, '..');

/** 最小快照 / 单位：`pushDashGuardVisualEvent` 只碰这三个字段。 */
function makeState(): ZCSnapshot {
    return { combatEvents: [], nextCombatEventId: 1 } as unknown as ZCSnapshot;
}

function makeUnit(id: number): ZCUnitState {
    return { id, owner: ZCOwner.Player } as unknown as ZCUnitState;
}

test('① 护盾事件带 followSourceUnit，且判定字段仍是「纯表现」', () => {
    const state = makeState();
    const unit = makeUnit(7);
    pushDashGuardVisualEvent(state, unit, 12.5, -3.5, 4.25, 30802, '巨力护盾');

    assert.equal(state.combatEvents.length, 1);
    const event = state.combatEvents[0] as unknown as Record<string, unknown>;
    assert.equal(event.followSourceUnit, true, '不带这个标记 ⇒ 表现仍然钉在原地（本批的 bug）');
    assert.equal(event.sourceUnitId, 7, '跟随对象必须是被上盾的人');
    assert.equal(event.effectPrefabPath, ZC_EFFECT_PATHS.dashGuard);
    //  判定 / 伤害 / 时长三条口径一个字节都不许动。
    assert.equal(event.damage, 0, '纯表现，不结算');
    assert.equal(event.radius, 0, '纯表现，没有范围判定');
    assert.equal(event.fromX, event.toX);
    assert.equal(event.fromY, event.toY);
    assert.ok(Math.abs((event.durationSeconds as number) - ZC_DASH_GUARD_SECONDS) < 1e-12,
        '时长必须按 17 帧走完，不能拿 shieldSeconds 当事件时长');
    //  第一帧落位仍是调用方给的坐标（单位一时找不到时靠它兜底）。
    assert.equal(event.fromX, 12.5);
    assert.equal(event.fromY, -3.5);
});

test('② 巨力坚果那条（pushSelfShieldVisual）推出来的事件同样带标记', () => {
    const state = makeState();
    const unit = makeUnit(9);
    const context = { unitPosition: () => ({ x: 2, y: 6 }) } as unknown as
        Parameters<typeof ZCStatusResolutionSystem.pushSelfShieldVisual>[2];
    ZCStatusResolutionSystem.pushSelfShieldVisual(state, unit, context, 30802, '巨力护盾');

    assert.equal(state.combatEvents.length, 1);
    const event = state.combatEvents[0] as unknown as Record<string, unknown>;
    assert.equal(event.followSourceUnit, true, '巨力坚果是这次报障的那张卡');
    assert.equal(event.sourceUnitId, 9);
    assert.equal(event.fromX, 2, '起点仍取 unitPosition 的返回值');
    assert.equal(event.fromY, 6);
});

test('③ 波利奥「吃口菠萝」给队友上盾也走同一个函数（跟着**被上盾的人**，不是施法者）', () => {
    const trigger = readFileSync(
        join(ROOT, 'assets/script/app/zcds/model/systems/ZCSkillTriggerSystem.ts'), 'utf8');
    //  调用点把 target 当第一个单位参数传进来 ⇒ 事件里的 sourceUnitId = 队友，跟随天然正确。
    assert.match(trigger, /pushDashGuardVisualEvent\(state, target, target\.freeX, target\.freeY, now\)/,
        '这处要是改成传施法者，队友的护盾圈会飞到施法者身上');
});

test('④ 渲染世界每帧在 view.render 之后覆盖位置，且不换父级', () => {
    const view = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCGameRenderWorld.ts'), 'utf8');
    const renderCall = view.indexOf('if (view) view.render(event, now, projectile, alpha);');
    const followCall = view.indexOf('if (event.followSourceUnit) this.followSourceUnitPosition(event, entityId);');
    assert.ok(renderCall > 0 && followCall > 0, '缺接线：视图渲染或位置覆盖少了其中一个');
    assert.ok(followCall > renderCall,
        '🔴 必须在 view.render **之后**写：它每帧会用事件里的固定坐标重设一次位置，写在前面等于没写');

    const start = view.indexOf('private followSourceUnitPosition(');
    const end = view.indexOf('private resolveMissingEffectArt(', start);
    assert.ok(start > 0 && end > start, '找不到 followSourceUnitPosition 方法体');
    const body = view.slice(start, end);
    //  世界坐标中转：单位在 CharacterLayer、特效在 mapLayer。
    assert.match(body, /worldPosition/, '必须用世界坐标中转（两层父节点不同）');
    assert.match(body, /setWorldPosition\(/, '必须写世界坐标，不能抄局部坐标');
    assert.match(body, /unitEntityBySource\.get\(event\.sourceUnitId\)/, '跟随对象取自事件的 sourceUnitId');
    assert.ok(!/setParent/.test(body),
        '🔴 不许换父级：挂到单位节点下会让「单位回池」连特效一起带走，还要额外维护 detach');
});

test('⑤ 字段是可选的：存量事件不写它 = 逐字沿用「固定在上盾时刻」', () => {
    const types = readFileSync(join(ROOT, 'assets/script/app/zcds/model/ZCGameTypes.ts'), 'utf8');
    assert.match(types, /followSourceUnit\?: boolean;/,
        '必须可选：写死必填会让所有推事件的调用点编译失败');
});
