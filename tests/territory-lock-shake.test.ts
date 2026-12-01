/**
 * 「点了被前置卡住的地块」的两条反馈（用户 2026-11-30）：
 *
 * > 前置地块未解锁，点击地块无动画反馈（现在会变色，还会逐个跳动）
 * > 1. 只有对应的前置宝箱会跳动
 * > 2. 锁 icon 播放放大缩小的摇晃动画
 *
 * 判据分两侧：
 * - **模型**（真模块、零 cc）：锁摇晃曲线 `territoryLockShakeScale` 的形状与边界；
 *   「哪只宝箱该跳」`territoryPrerequisiteChestCell` 只挑**对应的那一只**。
 * - **接线**（源码守卫）：视图真的在点击路径里起播、真的不再给那套"变色"按压反馈，
 *   并且三条写同一颗锁 `scale` 的曲线互相让位（否则锁会卡在缩放态）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    TERRITORY_LOCK_SHAKE_AMPLITUDE,
    TERRITORY_LOCK_SHAKE_HOPS,
    TERRITORY_LOCK_SHAKE_PEAK,
    TERRITORY_LOCK_SHAKE_SECONDS,
    territoryLockShakeActive,
    territoryLockShakeScale,
} from '../assets/script/app/territory/model/TerritoryLockShake';
import { territoryPrerequisiteChestCell } from '../assets/script/app/territory/model/TerritoryChestHint';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';

const MAP_VIEW = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
/** 只留代码：守卫要断"真的这么写"，不能被注释里的同名字符串骗过。 */
const stripComments = (src: string): string => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

// ============================================================
// A. 曲线
// ============================================================

test('A1｜锁摇晃：首帧正好 1，来回放大 + 缩小，末帧正好回 1', () => {
    assert.equal(territoryLockShakeScale(0), 1, '起播那一帧不能先跳一下');

    let max = -Infinity;
    let min = Infinity;
    const steps = 110;
    for (let i = 0; i <= steps; i += 1) {
        const elapsed = (TERRITORY_LOCK_SHAKE_SECONDS * i) / steps;
        const scale = territoryLockShakeScale(elapsed);
        if (scale > max) max = scale;
        if (scale < min) min = scale;
    }
    assert.ok(max > 1.1, `要"放大"看得见（峰值 ${max.toFixed(3)}）`);
    assert.ok(min < 0.95, `要"缩小"看得见（谷值 ${min.toFixed(3)}）`);
    assert.ok(max <= TERRITORY_LOCK_SHAKE_PEAK + 1e-9, '不能超过常量给的峰值');
    assert.ok(Math.abs(min - (1 - TERRITORY_LOCK_SHAKE_AMPLITUDE)) > 0.005,
        '包络收敛 ⇒ 谷值不会也压到 −18%（两头都到极值会读成"抖"，不是"摇"）');
    // 末帧必须**正好**是 1：没有 tween 收尾，曲线自己不在终点归位，那颗锁就永远停在小/大一圈。
    assert.equal(territoryLockShakeScale(TERRITORY_LOCK_SHAKE_SECONDS), 1);
});

test('A2｜锁摇晃：来回次数 = 常量，且全程连续（不跳变）', () => {
    // 数"向上穿过 1"的次数：一次来回 = 一次上穿。
    let crossings = 0;
    let prev = territoryLockShakeScale(0) - 1;
    const steps = 2000;
    for (let i = 1; i <= steps; i += 1) {
        const value = territoryLockShakeScale((TERRITORY_LOCK_SHAKE_SECONDS * i) / steps) - 1;
        if (prev <= 0 && value > 0) crossings += 1;
        assert.ok(Math.abs(value - prev) < 0.05, `相邻帧差 ${Math.abs(value - prev).toFixed(4)} 太大（会读成抽帧）`);
        prev = value;
    }
    assert.ok(crossings >= TERRITORY_LOCK_SHAKE_HOPS && crossings <= TERRITORY_LOCK_SHAKE_HOPS + 1,
        `向上穿过 1 的次数 ${crossings} 应约等于来回次数 ${TERRITORY_LOCK_SHAKE_HOPS}`);
});

test('A3｜锁摇晃：越界与脏值一律返回 1（写节点缩放不能进 NaN）', () => {
    assert.equal(territoryLockShakeScale(-0.01), 1);
    assert.equal(territoryLockShakeScale(Number.NaN), 1);
    assert.equal(territoryLockShakeScale(Number.POSITIVE_INFINITY), 1);
    assert.equal(territoryLockShakeScale(TERRITORY_LOCK_SHAKE_SECONDS + 0.5), 1);
    assert.equal(territoryLockShakeActive(0), true);
    assert.equal(territoryLockShakeActive(TERRITORY_LOCK_SHAKE_SECONDS - 1e-6), true);
    assert.equal(territoryLockShakeActive(TERRITORY_LOCK_SHAKE_SECONDS), false);
    assert.equal(territoryLockShakeActive(Number.NaN), false);
    assert.ok(TERRITORY_LOCK_SHAKE_SECONDS > 0.3 && TERRITORY_LOCK_SHAKE_SECONDS < 1,
        '时长要在"看得清"的区间：太短读不出摇，太长会盖住后续提示');
});

// ============================================================
// B. 「只有对应的前置宝箱会跳」
// ============================================================

function site(id: string, cellId: number, type: TerritorySite['type'], required: number[] = []): TerritorySite {
    return {
        id,
        type,
        cellId,
        footprint: [cellId],
        unlock: { requiredCells: required },
    } as unknown as TerritorySite;
}

test('B1｜前置里有多只宝箱：只挑**已激活未领取**那一只（点开就能放行的那格）', () => {
    const target = site('stage_1', 10, 'stage', [20, 21]);
    const sites = [
        target,
        site('fixedResource_1', 20, 'fixedResource'),
        site('fixedResource_2', 21, 'fixedResource'),
    ];
    const unlocked = new Set([21]);   // 20 还没激活（点不开），21 已激活未领取
    const picked = territoryPrerequisiteChestCell(target, sites, {
        isCellUnlocked: (cellId: number) => unlocked.has(cellId),
        isOwned: () => false,
    });
    assert.equal(picked, 21, '★只能跳"现在真能点开"的那一只 —— 跳未激活的锁箱等于指错路');
    assert.equal(typeof picked, 'number', '返回单值：全图同时只有一只宝箱在跳');
});

test('B2｜全都还没激活 ⇒ 退回任一前置宝箱（至少给个方向），按解锁序号取最大', () => {
    const target = site('stage_1', 10, 'stage', [20, 21]);
    const sites = [
        target,
        site('fixedResource_1', 20, 'fixedResource'),
        site('fixedResource_9', 21, 'fixedResource'),
    ];
    const picked = territoryPrerequisiteChestCell(target, sites, {
        isCellUnlocked: () => false,
        isOwned: () => false,
    });
    assert.equal(picked, 21, '解锁序号大的优先（9 > 1）');
});

test('B3｜前置里没有宝箱 / 已经领过 ⇒ 不跳（`null`）', () => {
    const target = site('stage_1', 10, 'stage', [20, 21]);
    const noChest = [target, site('stage_2', 20, 'stage'), site('stage_3', 21, 'stage')];
    assert.equal(territoryPrerequisiteChestCell(target, noChest, {
        isCellUnlocked: () => true,
        isOwned: () => false,
    }), null, '前置是关卡格 ⇒ 没有宝箱可跳');

    const claimed = [target, site('fixedResource_1', 20, 'fixedResource')];
    assert.equal(territoryPrerequisiteChestCell(target, claimed, {
        isCellUnlocked: () => true,
        isOwned: () => true,
    }), null, '前置宝箱已领取 ⇒ 不再催');
});

// ============================================================
// C. 接线（源码守卫）
// ============================================================

test('C1｜点击路径：锁住的地块走「锁摇 + 前置宝箱跳」，**不再**给按压/变色反馈', () => {
    const code = stripComments(MAP_VIEW);
    const at = code.indexOf('private readonly onStationClick =');
    assert.ok(at > 0, 'onStationClick 不见了');
    const body = code.slice(at, code.indexOf('EventMgr.instance.emit(TerritoryUiEvent.Intent', at));
    assert.match(body, /if \(this\.playLockShake\(site\.cellId\)\) \{\s*this\.playChestHint\(site\.cellId\);\s*\} else \{/,
        '★被前置卡住 ⇒ 先试"摇锁"，摇到了就只跳前置宝箱（用户第 1、2 条）');
    const head = body.slice(0, body.indexOf('this.playTapFeedback('));
    const tail = body.slice(body.indexOf('} else {'));
    assert.ok(tail.includes('this.playTapFeedback(site.cellId);'),
        '没锁的地块照旧走原点击反馈');
    assert.doesNotMatch(head, /this\.playTapFeedback\(/, '「会变色」那套必须让位给锁摇');
});

test('C2｜锁摇每帧推进，且与另外两条写同一颗 `scale` 的曲线互相让位', () => {
    const code = stripComments(MAP_VIEW);
    assert.match(code, /this\.stepLockShakes\(dt\);/, '★`update` 里没有推进 ⇒ 锁永远停在起播那一帧');
    const at = code.indexOf('private stepLockShakes(');
    assert.ok(at > 0);
    const body = code.slice(at, code.indexOf('private startUnlockTransitionIfNeeded(', at));
    assert.match(body, /node\.setScale\(1, 1, 1\)/, '摇完必须复位成 1（池化复用后下一把锁要以正常大小长出来）');
    assert.match(body, /territoryLockShakeScale\(next\)/);

    const playAt = code.indexOf('private playLockShake(');
    assert.ok(playAt > 0);
    const play = code.slice(playAt, code.indexOf('private lockShownCellFor(', playAt));
    assert.match(play, /if \(this\.unlockTransitions\.has\(lockCell\)\) return false;/,
        '锁正在消失（解锁过渡）⇒ 不许摇，那是反信号');
    assert.match(play, /this\.lockPops\.delete\(lockCell\);/, '生成弹跳让位（两条曲线抢同一颗 scale）');
    assert.match(play, /this\.lockShakes\.set\(lockCell, 0\);/, '连点 = 重新摇，不是排队摇 N 次');

    // 生成弹跳的自愈那句要为摇晃让位，否则摇到一半会被掰回 1。
    assert.match(code, /!this\.lockPops\.has\(cellId\) && !this\.lockShakes\.has\(cellId\)/,
        '★`applyHexLock` 的自愈会把摇到一半的锁掰回 1');
});

test('C3｜锁要摘 / 换章重建时把摇晃秒表收干净', () => {
    const code = stripComments(MAP_VIEW);
    assert.match(code, /private stopLockShake\(cellId: number\): void \{[\s\S]{0,200}?node\.setScale\(1, 1, 1\);/,
        '摘锁时必须复位缩放，否则池化复用后下一把锁以小尺寸长出来');
    const lockAt = code.indexOf('private applyHexLock(');
    assert.ok(lockAt > 0);
    assert.match(code.slice(lockAt, lockAt + 600), /this\.stopLockShake\(cellId\);/,
        '`applyHexLock` 是所有锁显隐的唯一交汇点，必须在那里收');
    assert.match(code, /this\.lockShakes\.clear\(\);/, '换章 / 清场要把秒表清掉（否则会写别人那颗锁）');
});
