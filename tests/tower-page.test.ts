import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    buildTowerView, canPerformTowerAction, TowerAction, type TowerConfig, type TowerGrade, type TowerLevel,
} from '../assets/script/app/tower/TowerModel';
import {
    EMPTY_ENTRANCE_PLAYER_STATE, findBlockingEntranceCondition, indexOpenRowsByRefId, type EntranceVisibleRow,
} from '../assets/script/app/main/MainEntranceVisible';
import { parseZCModifierCatalogs } from '../assets/script/app/zcds/model/ZCModifierRuntime';

function rows<T>(name: string, table?: string): T[] {
    const data = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    const { k, v } = (table ? data[table] : data) as { k: string[]; v: unknown[][] };
    return v.map(row => Object.fromEntries(k.map((key, index) => [key, row[index]])) as T);
}

const configs = rows<TowerConfig>('towerDefence');
const levels = rows<TowerLevel>('towerLevel');
const grades = rows<TowerGrade>('towerGrade');
const catalog = parseZCModifierCatalogs([], [], { pvpSkillPlan: rows<Record<string, unknown>>('pvpSkillPlan') });
const arrow = { id: 69001, level: 10, curQuality: 1, battle: 1 };
const coil = { id: 69002, level: 30, curQuality: 1, battle: 0 };
const items = new Map([['10902', 10], ['19001', 20], ['19003', 50]]);
const view = (id: number, gold = 242, towers = [arrow, coil]) =>
    buildTowerView(configs, levels, grades, catalog, towers, id, items, gold);

test('tower opens at role level 5 without chapter clear data', () => {
    const entries = rows<EntranceVisibleRow & { url: string; tipShow: string }>('refSmallAll', 'open');
    const tower = entries.find(entry => entry.url === 'LayerGuards');
    assert.ok(tower);
    const byRefId = indexOpenRowsByRefId(entries);
    const blocked = (roleLevel: number, guardExists = false) => findBlockingEntranceCondition(tower, byRefId, {
        ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, roleLevel, guardExists,
    });
    assert.equal(tower.tipShow, '5级解锁');
    assert.equal(blocked(4)?.type, 'guardsExist');
    assert.equal(blocked(5), undefined);
    assert.equal(blocked(20), undefined);
    assert.equal(blocked(4, true), undefined);
});

test('tower presents the configured four cards, real positions and passive tier totals', () => {
    const state = view(0);
    assert.deepEqual(state.cards.map(card => card.name), ['普通箭塔', '电塔', '守卫塔', '机器守卫']);
    assert.equal(state.selected.name, '普通箭塔');
    assert.deepEqual(state.slots.map(slot => slot?.id), [69001, undefined]);
    assert.equal(state.selected.skill, '木石·加固');
    assert.equal(state.selected.effect, '生命 +8%');
    assert.equal(view(69002).selected.effect, '攻击 +5%');
    assert.equal(view(69004).selected.effect, '10 级解锁');
    assert.equal(view(69001, 242, [{ ...arrow, level: 30 }]).selected.effect, '生命 +14%');
});

test('tower enforces activation fragments, upgrade costs, max levels and empty deployment slots', () => {
    const state = view(69001);
    assert.equal(canPerformTowerAction(state, TowerAction.Level), true);
    assert.equal(canPerformTowerAction(view(69001, 241), TowerAction.Level), false);
    assert.equal(canPerformTowerAction(state, TowerAction.Grade), true);
    assert.equal(canPerformTowerAction(state, TowerAction.Remove), true);
    assert.equal(canPerformTowerAction(view(69002), TowerAction.Deploy, 1), false);
    assert.equal(canPerformTowerAction(view(69002), TowerAction.Deploy, 2), true);
    assert.equal(canPerformTowerAction(view(69003), TowerAction.Activate), true);
    assert.equal(canPerformTowerAction(view(69004), TowerAction.Activate), false);
    assert.equal(canPerformTowerAction(view(69003), TowerAction.Deploy, 2), false);
    const maxed = view(69001, 100000, [{ ...arrow, level: 100, curQuality: 17 }]);
    assert.equal(canPerformTowerAction(maxed, TowerAction.Level), false);
    assert.equal(canPerformTowerAction(maxed, TowerAction.Grade), false);
    const inactive = view(69003, 242, [{ id: 69003, level: 0, curQuality: 0, battle: 0 }]);
    assert.equal(canPerformTowerAction(inactive, TowerAction.Activate), true);
});
