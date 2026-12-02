/**
 * 第 83 批（2026-12-02）：技能搜索半径必须**匹配攻击距离**。
 *
 * 需求原话：「搜索半径要匹配攻击距离」。
 * 起因：镭射飞龙（68010）追踪导弹 `101003` 的 `strikeRadius` 还是早期口径的 **1100** 表值
 * （= 330 世界 px ≈ 7.9 格），而这张卡的攻击距离只有 320 表值（96 世界 px ≈ 2.3 格）——
 * 搜索半径是攻击距离的 **3.4 倍**，导弹能锁到普攻打不到的目标。
 *
 * 口径换算（设计案佐证）：表值 × `combatDistanceScale`(0.3) = 世界 px。
 * 设计案第 70 行原文「300 表值 ≈ 90 世界 px ≈ 2.5 格」即此口径；同表另外三张 random_strike
 * 卡的半径（210 / 252 / 260）也都在各自攻击距离（260 / 260 / 320）以内，只有 68010 越界。
 *
 * 设计案第 50 行 col16 给的是 `strikeRadius = 336`：336 × 0.3 = 100.8 世界 px，
 * 正好盖住 `attackReach = (unitAttackRange 320 + unitBodyRadius 24 × 0.5) × 0.3 = 99.6`。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const SCALE = 0.3;
const TARGET_CHAIN = 101003;
const TARGET_UNIT = '68010';

type Row = Record<string, unknown>;

function readRows(path: string): Row[] {
    const source = JSON.parse(readFileSync(path, 'utf8')) as Row[] | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function paramsOf(row: Row): Record<string, number> {
    const raw = row.skillParamJson;
    assert.equal(typeof raw, 'string', `${row.skillChainId} 的 skillParamJson 必须是字符串`);
    return JSON.parse(raw as string) as Record<string, number>;
}

/** 表值口径的普攻射程：`(unitAttackRange + unitBodyRadius × 0.5)`，与 `ZCTargetingSystem.attackReach` 同源。 */
function tableReachOf(card: Row): number {
    const range = Number(card.unitAttackRange ?? 0);
    const body = Number(card.unitBodyRadius ?? 0);
    return range + body * 0.5;
}

const PLAN = readRows('assets/remoteRef/pvpSkillPlan.json');
const CARDS = readRows('assets/remoteRef/pvpCard.json');

test('101003 三档搜索半径都是设计案的 336（不再是 1100）', () => {
    const rows = PLAN.filter((row) => row.skillChainId === TARGET_CHAIN);
    assert.equal(rows.length, 3, '追踪导弹必须三档都在');
    for (const row of rows) {
        assert.equal(paramsOf(row).strikeRadius, 336, `L${row.skillLevel} 的 strikeRadius 要回到 336`);
    }
});

test('336 表值换算成世界 px 后与 68010 的攻击距离对齐（误差 < 10%）', () => {
    const card = CARDS.find((item) => String(item.unitId) === TARGET_UNIT);
    assert.ok(card, '68010 必须在 pvpCard 里');
    assert.equal(card!.unitAttackRange, 320, '本用例按 320 攻击距离写的期望值，变了要同步');
    assert.equal(card!.unitBodyRadius, 24, '本用例按 24 身体半径写的期望值，变了要同步');

    const searchWorld = 336 * SCALE;              // 100.8
    const reachWorld = tableReachOf(card!) * SCALE; // (320 + 12) × 0.3 = 99.6
    assert.ok(Math.abs(searchWorld - 100.8) < 1e-9, '336 表值 = 100.8 世界 px');
    assert.ok(Math.abs(reachWorld - 99.6) < 1e-9, '攻击距离 = 99.6 世界 px');
    assert.ok(
        Math.abs(searchWorld - reachWorld) / reachWorld < 0.1,
        `搜索半径 ${searchWorld.toFixed(1)} 必须贴着攻击距离 ${reachWorld.toFixed(1)} 走（<10%），`
        + '否则导弹会锁到普攻打不到的目标',
    );
});

test('全表守卫：任何 random_strike 行的搜索半径都不许超过自己卡片的攻击距离 10% 以上', () => {
    const offenders: string[] = [];
    for (const row of PLAN) {
        const raw = row.skillParamJson;
        if (typeof raw !== 'string' || !raw.includes('"strikeRadius"')) continue;
        const card = CARDS.find((item) => String(item.unitId) === String(row.unitId));
        assert.ok(card, `${row.unitId} 引用了不存在的卡牌`);
        const radius = paramsOf(row).strikeRadius ?? 0;
        const reach = tableReachOf(card!);
        if (radius <= 0 || reach <= 0) continue;
        if (radius > reach * 1.1) {
            offenders.push(`${row.unitId} 链 ${row.skillChainId} L${row.skillLevel}：半径 ${radius} > 攻击距离 ${reach}`);
        }
    }
    assert.deepEqual(offenders, [], `搜索半径越界的计划行：\n${offenders.join('\n')}`);
});

test('三写一致：源的 336 在 doc 侧 client / sever 两份里逐值相同', () => {
    for (const side of ['client', 'sever']) {
        const rows = readRows(`../doc/塔防数据配置/json/${side}/pvpSkillPlan.json`)
            .filter((row) => row.skillChainId === TARGET_CHAIN);
        assert.equal(rows.length, 3, `${side} 侧必须三档都在`);
        for (const row of rows) {
            assert.equal(
                paramsOf(row).strikeRadius,
                336,
                `${side} 侧 L${row.skillLevel} 的 strikeRadius 没跟上源表（重导后最容易漏这一份）`,
            );
        }
    }
});
