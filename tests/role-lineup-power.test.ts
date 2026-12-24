/**
 * 角色页「战斗力」与卡牌页同源（`cardRepository.loadLineupPower`）。
 *
 * ## 为什么要有这条
 *
 * 2026-11-24 实机：角色页显示 72、卡牌页显示 325。两侧当时是**两套算法** ——
 * 角色页走 `RolePowerTable.totalAttackOf`（只有装备那一支），卡牌页走
 * `CardLineupPower.lineupAttackTotal`（上阵卡攻击力之和）。
 * 现在角色快照直接透传卡牌阵容战力（装备攻击已由卡牌侧统一并入阵容战力），本用例钉住这条取数口径，别再分叉。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from './helpers/cc-sandbox';
import * as RoleTable from '../assets/script/app/role/RoleTable';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import * as RolePowerTable from '../assets/script/app/role/RolePowerTable';
import * as RoleEquipRedDotTable from '../assets/script/app/role/RoleEquipRedDotTable';
import * as EquipDecomposeTable from '../assets/script/app/role/EquipDecomposeTable';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import { NetRequestStatus } from '../assets/script/core/types/NetResult';

interface ISnapshotLike {
    power: number;
    bagCounts: Record<number, number>;
    navs: readonly unknown[];
}

interface IRepositoryLike {
    load(): Promise<ISnapshotLike>;
    bagEntries(tab: number): readonly unknown[];
    findGem(id: string): { equipped: boolean } | null;
    reset(): void;
}

function loadRepository(
    power: number,
    cachedPower: number | null = null,
    missingConfig = false,
    parts: unknown[] = [],
    gemCmds: unknown[] = [],
    equipFixture?: { rows: unknown[]; items: unknown[]; parts: unknown[] },
) {
    const counter = { powerCalls: 0 };
    const warnings: string[] = [];
    const { exports, unresolved } = loadTsModule<{ roleRepository: IRepositoryLike }>('assets/script/app/role/RoleRepository.ts', {
        globals: { console: { warn: (message: string) => warnings.push(message) } },
        modules: {
            '/RefUtil': {
                RefUtil: {
                    instance: {
                        getRefAllAsync: async (table: string) => {
                            if (table === 'head') return [{ resId: 70001 }];
                            if (table === 'equip') return equipFixture?.rows ?? [];
                            if (gemCmds.length > 0) {
                                if (table === 'gem') return [{ resId: 1000000, desc: '攻击宝石', gemType: 1, equipId: 0 }];
                                if (table === 'gemAttribute') return [{ id: 4001, type: 1, quality: 4, skillId: 0, modifyDesc: '攻击+10' }];
                                if (table === 'gemQuality') return [{ quality: 4, desc: '金色', icon: '图标_宝石_金色' }];
                            }
                            return [];
                        },
                        getRefAsync: async () => null,
                    },
                },
            },
            '/CacheMgr': {
                CacheMgr: {
                    instance: {
                        getTlCmdGem: () => gemCmds.length > 0
                            ? gemCmds
                            : missingConfig ? [{ id: 1002001, resId: 1000000, attribute: 2001, num: 1 }] : [],
                        getTlCmdEquipItem: () => equipFixture?.items
                            ?? (missingConfig ? [{ resId: 401001 }, { resId: 401001 }] : []),
                        getTlCmdEquipPart: () => equipFixture?.parts ?? parts,
                        getTlCmdEquipPage: () => [],
                        getTlCmdRole: () => [],
                    },
                },
            },
            '/RequestGuard': { toCount: (value: unknown) => Number(value) || 0, toIdString: String },
            '/RoleGateway': { RoleGateway: class {} },
            '/GameNet': { GameNet: {} },
            '/RequestMsg': { RequestMsg: class {} },
            '/CardRepository': {
                cardRepository: {
                    getCachedLineupPower: () => cachedPower,
                    loadLineupPower: async () => {
                        counter.powerCalls += 1;
                        return power;
                    },
                },
            },
            '/ItemBag': { readItemCounts: async () => new Map<string, number>(missingConfig ? [['100001', 3], ['70001', 1]] : []) },
            '/TableNames': { ITEM_TABLE: 'item', HEAD_TABLE: 'head' },
            '/RoleTable': RoleTable,
            '/RoleEquipRedDotTable': RoleEquipRedDotTable,
            '/EquipDecomposeTable': EquipDecomposeTable,
            '/RolePowerTable': RolePowerTable,
            '/RoleTexts': { ROLE_TEXTS },
            '/NetResult': { NetRequestStatus },
                '/RoleTypes': RoleTypes,
        },
    });
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleRepository 的全部依赖（漏桩会静默回空对象）');
    return { repository: exports.roleRepository, counter, warnings };
}

test('角色快照的战斗力直接透传卡牌阵容战力（装备攻击由卡牌侧统一并入）', async () => {
    const { repository, counter } = loadRepository(325);
    const snapshot = await repository.load();
    assert.equal(counter.powerCalls, 1, '角色页必须调用 loadLineupPower（与卡牌页 / 主界面同源）');
    assert.equal(snapshot.power, 325);
});

test('卡牌阵容战力为 0（空阵容 / 未取到）时角色快照原样透传，不另算一个数', async () => {
    const { repository } = loadRepository(0);
    const snapshot = await repository.load();
    assert.equal(snapshot.power, 0);
});

test('卡牌页首屏缓存（内存 / 本地快照）已有时优先复用，不重复取数', async () => {
    const { repository, counter } = loadRepository(999, 325);
    const snapshot = await repository.load();
    assert.equal(counter.powerCalls, 0, '已有卡牌页缓存时不应再发起一次阵容取数');
    assert.equal(snapshot.power, 325);
});

test('角色背包按配置表汇总缺失 ID，同一 ID 每次刷新只打印一次', async () => {
    const { repository, warnings } = loadRepository(0, null, true);
    const snapshot = await repository.load();
    assert.deepEqual(Object.values(snapshot.bagCounts), [0, 0, 0]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /gem \[resId=1000000 \(gemId=1002001\)/);
    assert.match(warnings[0], /gemAttribute \[id=2001 \(gemId=1002001\)/);
    assert.match(warnings[0], /gemQuality \[quality=3 \(gemId=1002001\)/);
    assert.match(warnings[0], /equip.*401001/);
    assert.match(warnings[0], /item.*100001/);
    assert.doesNotMatch(warnings[0], /70001/);
    assert.equal(warnings[0].match(/401001/g)?.length, 1);
});

test('装备槽位数据缺 equip 时角色快照读取不崩溃', async () => {
    const { repository } = loadRepository(0, null, false, [{ equipId: 1 }, { equipId: 2, equip: null }]);
    const snapshot = await repository.load();
    assert.deepEqual(Object.values(snapshot.bagCounts), [0, 0, 0]);
});

test('reset 清空仓库缓存并取消迟到快照写入', async () => {
    const { repository } = loadRepository(0, null, false, [{ equipId: 1, equip: null }]);
    await repository.load();
    repository.reset();
    assert.deepEqual(repository.bagEntries(1), []);
});

test('宝石背包隐藏已装备（镶嵌中）的宝石：只列未镶嵌宝石，findGem 仍可查到全部', async () => {
    const worn = { id: 1004002, resId: 1000000, attribute: 4001, num: 1, lock: 2 };
    const free = { id: 1004001, resId: 1000000, attribute: 4001, num: 3, lock: 0 };
    const { repository } = loadRepository(0, null, false, [], [worn, free]);
    await repository.load();

    const gems = repository.bagEntries(1);
    assert.deepEqual(
        gems.map(entry => (entry as { gemId: string }).gemId),
        ['1004001'],
        'lock >= 2（装备中）的宝石不进入宝石背包列表',
    );
    assert.equal((gems[0] as { count: number }).count, 3, '未镶嵌宝石照常展示');
    assert.equal(repository.findGem('1004002')?.equipped, true, '已镶嵌宝石仍可被弹窗/镶嵌链路查到');
    assert.deepEqual(repository.bagEntries(2), [], '装备背包不受宝石隐藏影响');
});

test('装备背包隐藏已穿戴（装备中）的装备，findBagEntry 仍可查到已穿戴装备', async () => {
    const worn = { uniqueId: 11, resId: 401111, baseId: 401111, rank: 1, curQuality: 1, baseQuality: 1, costNum: 0 };
    const free = { uniqueId: 12, resId: 401112, baseId: 401112, rank: 1, curQuality: 1, baseQuality: 1, costNum: 0 };
    const { repository } = loadRepository(0, null, false, [], [], {
        rows: [
            { resId: 401111, name: '头盔', icon: 'icon1', quality: 2, equipType: 1 },
            { resId: 401112, name: '胸甲', icon: 'icon2', quality: 3, equipType: 2 },
        ],
        items: [free],
        parts: [{ equipId: 1, equip: worn }],
    });
    await repository.load();

    const entries = repository.bagEntries(2).map(entry => entry as { uniqueId?: string; equipped: boolean });
    assert.deepEqual(entries.map(entry => entry.uniqueId), ['12'], '已穿戴装备不进入装备背包列表');
    assert.equal(entries[0].equipped, false);
    const found = repository.findBagEntry('equip', '11') as { uniqueId?: string; equipped: boolean } | null;
    assert.equal(found?.uniqueId, '11', '已穿戴装备仍可被详情/锻造链路查到');
    assert.equal(found?.equipped, true);
});
