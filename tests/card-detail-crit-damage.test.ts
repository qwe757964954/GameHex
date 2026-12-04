import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
    LINEUP_CRIT_CHAIN_ID,
    buildCritDamageGainTable,
    critDamageGainAt,
    critDamageTotalAt,
    formatCritDamageGain,
    parseCritDamageGainRow,
} from '../assets/script/app/card/CardDetailCritDamage';

function planRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        enabled: 1,
        skillChainId: LINEUP_CRIT_CHAIN_ID,
        unitId: '68003',
        skillLevel: 1,
        statId: 'critDamage',
        operation: 1,
        value: 1,
        ...overrides,
    };
}

describe('buildCritDamageGainTable', () => {
    it('只收 109001 链上启用的 critDamage 行，按 unit + 等级入表', () => {
        const table = buildCritDamageGainTable([
            planRow({ skillLevel: 1, value: 1 }),
            planRow({ skillLevel: 2, value: 2 }),
            planRow({ skillLevel: 3, value: 2, statId: 'critRate' }),
            planRow({ skillLevel: 4, value: 2, skillChainId: 100101 }),
            planRow({ skillLevel: 5, value: 2, enabled: 0 }),
            planRow({ skillLevel: 6, value: 0 }),
            planRow({ skillLevel: 7, value: 0.5, unitId: '68001' }),
        ]);
        const gains = table.get('68003');
        assert.deepEqual([...gains!.entries()], [[1, 1], [2, 2]]);
        assert.deepEqual([...table.get('68001')!.entries()], [[7, 0.5]]);
    });

    it('addRate 按比例折算成百分点，坏行跳过', () => {
        const table = buildCritDamageGainTable([
            planRow({ skillLevel: 9, operation: 2, value: 0.03 }),
            planRow({ skillLevel: 10, operation: 2, value: 0.07 }),
            planRow({ skillLevel: 0, value: 1 }),
            null,
            { unitId: '68003' },
        ]);
        assert.equal(table.get('68003')!.get(9), 3);
        assert.equal(table.get('68003')!.get(10), 7);
        assert.equal(table.get('68003')!.size, 2);
    });

    it('同一 unit + 等级的重复行后值覆盖', () => {
        const table = buildCritDamageGainTable([
            planRow({ skillLevel: 2, value: 1 }),
            planRow({ skillLevel: 2, value: 2 }),
        ]);
        assert.equal(table.get('68003')!.get(2), 2);
    });
});

describe('parseCritDamageGainRow', () => {
    it('按生成表列类型严格解析，拒绝 Number/String 能洗白的值', () => {
        assert.deepEqual(parseCritDamageGainRow(planRow()), { unitId: '68003', level: 1, points: 1 });
        assert.equal(parseCritDamageGainRow(planRow({ statId: ['critDamage'] })), null);
        assert.equal(parseCritDamageGainRow(planRow({ unitId: 68003 })), null);
        assert.equal(parseCritDamageGainRow(planRow({ unitId: { id: 68003 } })), null);
        assert.equal(parseCritDamageGainRow(planRow({ skillLevel: '2' })), null);
        assert.equal(parseCritDamageGainRow(planRow({ skillLevel: 2.9 })), null);
        assert.equal(parseCritDamageGainRow(planRow({ value: '2' })), null);
        assert.equal(parseCritDamageGainRow(planRow({ enabled: '1' })), null);
        assert.equal(parseCritDamageGainRow(planRow({ operation: 'mulRate' })), null);
        assert.equal(parseCritDamageGainRow(planRow({ skillChainId: '109001' })), null);
    });
});

describe('critDamageGainAt', () => {
    const table = buildCritDamageGainTable([
        planRow({ skillLevel: 11, value: 1 }),
        planRow({ skillLevel: 12, value: 2 }),
    ]);

    it('取「目标等级」那一行 —— 升一级加的是下一档的增量', () => {
        assert.equal(critDamageGainAt(table, '68003', 10), 1);
        assert.equal(critDamageGainAt(table, '68003', 11), 2);
    });

    it('已满级 / 没这个 unit 时是 0（视图据此不显示文案）', () => {
        assert.equal(critDamageGainAt(table, '68003', 12), 0);
        assert.equal(critDamageGainAt(table, '68999', 1), 0);
    });

    it('按 unitId 取数，不认卡 id', () => {
        const unitTable = buildCritDamageGainTable([planRow({ unitId: 'unit-68003' })]);
        assert.equal(critDamageGainAt(unitTable, 'unit-68003', 0), 1);
        assert.equal(critDamageGainAt(unitTable, '68003', 0), 0);
    });
});

describe('critDamageTotalAt', () => {
    const table = buildCritDamageGainTable([
        planRow({ skillLevel: 1, value: 0.5 }),
        planRow({ skillLevel: 2, value: 0.5 }),
        planRow({ skillLevel: 3, value: 1 }),
        planRow({ skillLevel: 4, value: 2 }),
    ]);

    it('从 1 级累加到当前等级，不是只取当前档', () => {
        assert.equal(critDamageTotalAt(table, '68003', 1), 0.5);
        assert.equal(critDamageTotalAt(table, '68003', 3), 2);
        assert.equal(critDamageTotalAt(table, '68003', 4), 4);
    });

    it('0 级 / 没这个 unit 时是 0，超过最高档按已有行累计', () => {
        assert.equal(critDamageTotalAt(table, '68003', 0), 0);
        assert.equal(critDamageTotalAt(table, '68999', 10), 0);
        assert.equal(critDamageTotalAt(table, '68003', 99), 4);
    });
});

describe('formatCritDamageGain', () => {
    it('整数不带小数点，半档保留一位', () => {
        assert.equal(formatCritDamageGain(2), '2%');
        assert.equal(formatCritDamageGain(0.5), '0.5%');
        assert.equal(formatCritDamageGain(1.25), '1.3%');
    });

    it('0 与非法值返回空串，正数四舍五入后归零也不显示', () => {
        assert.equal(formatCritDamageGain(0), '');
        assert.equal(formatCritDamageGain(-1), '');
        assert.equal(formatCritDamageGain(Number.NaN), '');
        assert.equal(formatCritDamageGain(0.04), '');
        assert.equal(formatCritDamageGain(0.05), '0.1%');
    });
});

describe('真表：pvpSkillPlan 的 109001 链', () => {
    const ref = JSON.parse(readFileSync('assets/remoteRef/pvpSkillPlan.json', 'utf8'));
    const rows = (ref.v as unknown[][]).map(row => Object.fromEntries((ref.k as string[]).map((key, index) => [key, row[index]])));
    const table = buildCritDamageGainTable(rows);

    it('35 个 unit × 50 级，每级都有正增量', () => {
        assert.equal(table.size, 35);
        for (const [, byLevel] of table) {
            assert.equal(byLevel.size, 50);
            for (const [, points] of byLevel) assert.ok(points > 0);
        }
    });

    it('蓝卡 68003（火焰树妖）每升一级 +1%', () => {
        assert.equal(critDamageGainAt(table, '68003', 12), 1);
        assert.equal(formatCritDamageGain(critDamageGainAt(table, '68003', 12)), '1%');
        assert.equal(critDamageGainAt(table, '68003', 50), 0, '50 级已满，没有下一档');
    });

    it('12 级的累计量是 1..12 每级 +1% 的和', () => {
        assert.equal(critDamageTotalAt(table, '68003', 12), 12);
        assert.equal(formatCritDamageGain(critDamageTotalAt(table, '68003', 12)), '12%');
    });
});
