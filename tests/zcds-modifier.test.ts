import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    mergeSkillAttrModifierRows,
    collectZCFormulaModifiers,
    applyZCFormulaModifiers,
} from '../assets/script/app/zcds/model/ZCModifierEngine';
import {
    compileZCGeneralStarLoadout,
    parseZCModifierCatalogs,
    resolveZCUnitDefinition,
} from '../assets/script/app/zcds/model/ZCModifierRuntime';
import type { ZCUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';

function readTable(name: string): Record<string, unknown>[] {
    const packed = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'));
    if (Array.isArray(packed)) return packed as Record<string, unknown>[];
    return (packed.v as unknown[][]).map((values) => Object.fromEntries(
        (packed.k as string[]).map((key, index) => [key, values[index]]),
    ));
}

test('skillAttrModifier 同 id 多行按顺序合并并执行属性修改', () => {
    const catalog = mergeSkillAttrModifierRows([
        { id: 10, modify: [{ type: '修改属性', data: { 攻击力: 20 } }] },
        { id: 10, modify: [{ type: '修改属性', data: { 攻击力: 5, 连射数量: 3 } }] },
        { id: 11, modify: [{ type: '替换属性', data: { 连射数量: 8 } }] },
    ]);
    const result: Record<string, unknown> = {};
    applyZCFormulaModifiers(result, collectZCFormulaModifiers([10, 11], catalog));
    assert.equal(result.攻击力, 25);
    assert.equal(result.连射数量, 8);
});

test('旧行为不生成公式属性，也不影响同条修改器的属性', () => {
    const catalog = mergeSkillAttrModifierRows([{
        id: 20,
        modify: [
            { type: '添加兵种buff列表', data: [{ 兵种: '弓兵', buff: '连射' }] },
            { type: '修改属性', data: { 攻击力: 3 } },
        ],
    }]);
    assert.deepEqual(collectZCFormulaModifiers([20], catalog), [{ replace: false, values: { 攻击力: 3 } }]);
    assert.throws(() => collectZCFormulaModifiers([99], catalog), /找不到修改器 99/);
});

const unit: ZCUnitDefinition = {
    unitId: '68001', name: '精灵弓箭手', maxHp: 60, attack: 12, moveSpeed: 100,
    attackRange: 300, attackInterval: 1, attackDuration: .6, attackHitTime: .3,
    bodyRadius: 10, spawnSeconds: 1, flying: false, canAttackAir: true, hero: true,
    prefabPath: 'unit/test',
    attackProfile: { skillId: 30151, name: '普攻', mode: 2 },
};

test('generalStar 编译为指定武将的通用数值与技能公式属性', () => {
    const catalogs = parseZCModifierCatalogs([
        { id: 100, modify: [{ type: '添加武将', data: { monster: 68001, 兵种: '弓兵', 技能: [30151] } }] },
        { id: 101, modify: [{ type: '修改属性', data: { 攻击力: 80, 弓兵武将技能箭矢数量: 10 } }] },
        { id: 102, modify: [{ type: '修改属性', data: { 移动速度: 20 } }] },
    ], [
        { id: 68001, star: 1, modify: [100, 101], impactData: [102] },
    ], {
        pvpAttrMap: readTable('pvpAttrMap'),
        pvpSkillBinding: readTable('pvpSkillBinding'),
    });
    const loadout = compileZCGeneralStarLoadout({ generalId: 68001, star: 1 }, [unit], catalogs);
    assert.deepEqual(loadout.appliedModifierIds, [100, 101, 102]);
    assert.deepEqual(loadout.unsupportedAttributes, []);

    const resolved = resolveZCUnitDefinition(unit, [loadout]);
    assert.equal(resolved.attack, 92);
    assert.equal(resolved.moveSpeed, 110);
    assert.equal(unit.attack, 12, '不得修改全局单位目录');
    assert.equal(unit.moveSpeed, 100);
});

test('没有 pvpAttrMap 时数值属性必须报错，不能静默丢属性', () => {
    const catalogs = parseZCModifierCatalogs([
        { id: 110, modify: [{ type: '修改属性', data: { 攻击力: 80 } }] },
    ], [
        { id: 68001, star: 1, modify: [110] },
    ]);
    assert.throws(
        () => compileZCGeneralStarLoadout({ generalId: 68001, star: 1 }, [unit], catalogs),
        /pvpAttrMap 未加载/,
    );
});

test('显式选择不存在的星级会失败，不会静默生成空修正', () => {
    const catalogs = parseZCModifierCatalogs([], []);
    assert.throws(
        () => compileZCGeneralStarLoadout({ generalId: 68001, star: 9 }, [unit], catalogs),
        /generalStar 不存在：68001:9/,
    );
});

test('当前 remoteRef 可把 68001 一星攻击力修正编译为有效属性', () => {
    const modifierRows = JSON.parse(readFileSync('assets/remoteRef/skillAttrModifier.json', 'utf8'));
    const generalStarRows = JSON.parse(readFileSync('assets/remoteRef/generalStar.json', 'utf8'));
    const catalogs = parseZCModifierCatalogs(modifierRows, generalStarRows, {
        pvpAttrMap: readTable('pvpAttrMap'),
        pvpSkillBinding: readTable('pvpSkillBinding'),
    });
    const loadout = compileZCGeneralStarLoadout({ generalId: 68001, star: 1 }, [unit], catalogs);
    assert.equal(resolveZCUnitDefinition(unit, [loadout]).attack, 92);
    assert.ok(loadout.appliedModifierIds.includes(36800796));
});
