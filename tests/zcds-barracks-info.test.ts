import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildCardLevelUpTable } from '../assets/script/app/card/CardUpgradeCost';
import { resolveCardLevelAttrsPair } from '../assets/script/app/card/CardLevelAttr';
import { findCatalogCard, resolveUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { buildZCBarracksInfo } from '../assets/script/app/zcds/model/ZCBarracksInfo';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map(values => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

test('兵营信息按六维属性 + 四技能装配（金发老板 68029）', () => {
    const names = ['pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams', 'skillAttrModifier', 'generalStar',
        'pvpAttrMap', 'pvpModifierOverride', 'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan'];
    loadPvpTables(Object.fromEntries(names.map(name => [name, readRows(name)])) as unknown as ZCPvpTables);

    const card = findCatalogCard('68029');
    assert.ok(card, '68029 金发老板必须在本局卡池');
    const definition = resolveUnitDefinition(card.unitId);
    const low = buildZCBarracksInfo(card, definition, 1);
    assert.equal(low.name, '金发老板');
    assert.equal(low.stats.length, 6);
    assert.equal(low.stats[0].value, String(Math.round(definition.maxHp)));
    assert.equal(low.skills.length, 4);
    assert.equal(low.skills[0].name, '菌甲厚化');
    assert.equal(low.skills[0].unlocked, false, '1 级时解锁等级 3 的技能应显示锁定');
    assert.equal(low.skills[0].passive, true);

    const high = buildZCBarracksInfo(card, definition, 5);
    assert.equal(high.skills[0].unlocked, true);
    assert.ok(high.skills[0].description.includes('最大生命'));

    const pea = findCatalogCard('68001');
    assert.ok(pea);
    const peaDefinition = resolveUnitDefinition(pea.unitId);
    const cardLevels = buildCardLevelUpTable(readRows('cardLevelUp'));
    const level = 2;
    const { current, next } = resolveCardLevelAttrsPair(cardLevels, pea.id, level);
    assert.ok(current && next);
    const info = buildZCBarracksInfo(pea, peaDefinition, level, cardLevels);
    assert.equal(info.stats[0].value, String(current.maxHp));
    assert.equal(info.stats[0].gain, `+${next.maxHp - current.maxHp}`);
    assert.equal(info.stats[1].value, String(current.attack));
    assert.equal(info.stats[2].value, String(peaDefinition.attackInterval));
    assert.equal(info.stats[3].value, String(pea.cycleSeconds));
});

test('战斗面板按 1 级兜底：0 级不能把绿色增量整片抹空', () => {
    const names = ['pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
        'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams', 'skillAttrModifier', 'generalStar',
        'pvpAttrMap', 'pvpModifierOverride', 'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan'];
    loadPvpTables(Object.fromEntries(names.map(name => [name, readRows(name)])) as unknown as ZCPvpTables);

    const pea = findCatalogCard('68001');
    assert.ok(pea);
    const definition = resolveUnitDefinition(pea.unitId);
    const cardLevels = buildCardLevelUpTable(readRows('cardLevelUp'));
    const zero = buildZCBarracksInfo(pea, definition, 0, cardLevels);
    const one = buildZCBarracksInfo(pea, definition, 1, cardLevels);
    // 成长表（pvpUnitGrowth / cardLevelUp）都从 1 级起：0 级查不到行，面板要按 1 级显示，
    // 否则「兵种血量 40」后面永远没有 +N，看起来像没实装。
    assert.deepEqual(zero.stats, one.stats);
    assert.notEqual(one.stats[0].gain, '', '血量必须有升级增量');
    assert.notEqual(one.stats[1].gain, '', '攻击必须有升级增量');
    assert.match(one.stats[0].gain, /^\+\d+$/);
});
