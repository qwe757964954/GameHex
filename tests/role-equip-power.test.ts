import assert from 'node:assert/strict';
import test from 'node:test';

import * as Coerce from '../assets/script/core/value/Coerce';
import * as RolePowerTable from '../assets/script/app/role/RolePowerTable';
import * as RoleTable from '../assets/script/app/role/RoleTable';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import { loadTsModule } from './helpers/cc-sandbox';

const LEVEL_ROWS = [
    { equipLevel: 1, attack: 10, hpPer: 100 },
    { equipLevel: 2, attack: 25, hpPer: 200 },
];
const RANK_ROWS = [
    { rank: 1, qualityLevel: 2, attack: 6, hpPer: 600, add1: 3, add2: 4, add3: 5 },
    { rank: 1, qualityLevel: 3, attack: 8, hpPer: 800, add1: 4, add2: 5, add3: 6 },
];
const LIB_ROWS = [
    { id: 101, attribute: '攻击力' },
    { id: 102, attribute: '生命值' },
];
const EQUIP_ROWS = [{ resId: 5001, quality: 3 }];

function loadPowerModule(parts: unknown[], pages: unknown[], tableCalls?: string[]) {
    return loadTsModule<{
        buildEquipPowerParts: typeof import('../assets/script/app/role/RoleEquipPower').buildEquipPowerParts;
        buildEquipPowerTables: typeof import('../assets/script/app/role/RoleEquipPower').buildEquipPowerTables;
        loadEquipAttack: typeof import('../assets/script/app/role/RoleEquipPower').loadEquipAttack;
    }>('assets/script/app/role/RoleEquipPower.ts', {
        modules: {
            '/Coerce': Coerce,
            '/RolePowerTable': RolePowerTable,
            '/RoleTable': RoleTable,
            '/RoleTypes': RoleTypes,
            '/CacheMgr': {
                CacheMgr: { instance: {
                    getTlCmdEquipPart: () => parts,
                    getTlCmdEquipPage: () => pages,
                } },
            },
            '/RefUtil': {
                RefUtil: { instance: { getRefAllAsync: async (table: string) => {
                    tableCalls?.push(table);
                    if (table === 'equip') return EQUIP_ROWS;
                    if (table === 'equipLevel') return LEVEL_ROWS;
                    if (table === 'equipRank') return RANK_ROWS;
                    if (table === 'equipLib') return LIB_ROWS;
                    return [];
                } } },
            },
        },
    });
}

test('buildEquipPowerParts + buildEquipPowerTables + equipAttackOf：等级跨页取最小非零、附加攻击计入', () => {
    const { exports, unresolved } = loadPowerModule([], []);
    assert.deepEqual(unresolved, []);
    const parts = exports.buildEquipPowerParts(
        [{ equipId: 1, equip: { resId: 5001, rank: 1, curQuality: 2, tlEffects: [101, 102] } }],
        [{ tlCmdEquip: [{ equipId: 5001, level: 0 }] }, { tlCmdEquip: [{ equipId: 5001, level: 2 }] }],
        EQUIP_ROWS,
    );
    const tables = exports.buildEquipPowerTables(LEVEL_ROWS, RANK_ROWS, LIB_ROWS);
    // 等级 2 → 25，阶 1/品质 2 → 6，101 攻击力 → add1(3)，102 生命值不计
    assert.equal(RolePowerTable.equipAttackOf(parts, tables), 25 + 6 + 3);
});

test('curQuality 为 0 时回落到 equip.quality 选阶行', () => {
    const { exports, unresolved } = loadPowerModule([], []);
    assert.deepEqual(unresolved, []);
    const parts = exports.buildEquipPowerParts(
        [{ equipId: 1, equip: { resId: 5001, rank: 1, curQuality: 0, tlEffects: [101] } }],
        [{ tlCmdEquip: [{ equipId: 5001, level: 2 }] }],
        EQUIP_ROWS,
    );
    const tables = exports.buildEquipPowerTables(LEVEL_ROWS, RANK_ROWS, LIB_ROWS);
    // 品质回落 equip.quality=3 → 8，add1(4)
    assert.equal(RolePowerTable.equipAttackOf(parts, tables), 25 + 8 + 4);
});

test('分页里查不到等级只算阶攻击；空部位/坏数据不产生 NaN', () => {
    const { exports, unresolved } = loadPowerModule([], []);
    assert.deepEqual(unresolved, []);
    const parts = exports.buildEquipPowerParts(
        [
            { equipId: 1, equip: { resId: 5001, rank: 2, curQuality: 2, tlEffects: [] } },
            { equipId: 2, equip: null },
            { equipId: 99, equip: { resId: 5001, rank: 1, curQuality: 2 } },
        ],
        [],
        EQUIP_ROWS,
    );
    const tables = exports.buildEquipPowerTables(LEVEL_ROWS, RANK_ROWS, LIB_ROWS);
    const attack = RolePowerTable.equipAttackOf(parts, tables);
    assert.equal(attack, 0);
    assert.ok(Number.isFinite(attack));
});

test('进化装备 resId 改变后按 baseId 匹配分页等级，仍计等级攻击', () => {
    const { exports, unresolved } = loadPowerModule([], []);
    assert.deepEqual(unresolved, []);
    const parts = exports.buildEquipPowerParts(
        [{ equipId: 1, equip: { resId: 5006, baseId: 5001, rank: 1, curQuality: 2, tlEffects: [101] } }],
        [{ tlCmdEquip: [{ equipId: 5001, level: 2 }] }],
        EQUIP_ROWS,
    );
    const tables = exports.buildEquipPowerTables(LEVEL_ROWS, RANK_ROWS, LIB_ROWS);
    assert.equal(RolePowerTable.equipAttackOf(parts, tables), 25 + 6 + 3);
});

test('装备附加的职业 / 阵营 / 主角攻击随 summary 透传给逐卡战力', () => {
    const { exports, unresolved } = loadPowerModule([], []);
    assert.deepEqual(unresolved, []);
    const parts = exports.buildEquipPowerParts(
        [{ equipId: 1, equip: { resId: 5001, baseId: 5001, rank: 1, curQuality: 2, tlEffects: [201, 202] } }],
        [{ tlCmdEquip: [{ equipId: 5001, level: 2 }] }],
        EQUIP_ROWS,
    );
    const tables = exports.buildEquipPowerTables(LEVEL_ROWS, RANK_ROWS, [
        { id: 201, attribute: '射手职业攻击' },
        { id: 202, attribute: '主角攻击' },
    ]);
    const summary = RolePowerTable.equipAttackSummaryOf(parts, tables);
    assert.equal(summary.attack, 25 + 6);
    assert.equal(summary.extras['射手职业攻击'], 3);
    assert.equal(summary.extras['主角攻击'], 4);
});

test('loadEquipAttack：读缓存与配置表算出当前穿戴装备攻击力', async () => {
    const tableCalls: string[] = [];
    const { exports, unresolved } = loadPowerModule(
        [{ equipId: 1, equip: { resId: 5001, rank: 1, curQuality: 2, tlEffects: [101] } }],
        [{ tlCmdEquip: [{ equipId: 5001, level: 2 }] }],
        tableCalls,
    );
    assert.deepEqual(unresolved, []);
    assert.equal(await exports.loadEquipAttack(), 25 + 6 + 3);
    assert.deepEqual(tableCalls, ['equip', 'equipLevel', 'equipRank', 'equipLib']);
});

test('loadEquipAttack：没有穿戴装备直接返回 0，不读配置表', async () => {
    const tableCalls: string[] = [];
    const { exports, unresolved } = loadPowerModule([], [], tableCalls);
    assert.deepEqual(unresolved, []);
    assert.equal(await exports.loadEquipAttack(), 0);
    assert.deepEqual(tableCalls, []);
});