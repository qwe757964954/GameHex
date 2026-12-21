import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeRefKvc, rowsOf } from './helpers/ref-kvc';
import { test } from 'node:test';
import { collectEntranceItems, EntranceBelond } from '../assets/script/app/main/MainEntranceTypes';
import { resolveEntranceRoute } from '../assets/script/app/main/MainEntranceRoute';
import { EMPTY_ENTRANCE_PLAYER_STATE, findBlockingEntranceCondition, indexOpenRowsByRefId, isEntranceRowVisible } from '../assets/script/app/main/MainEntranceVisible';
import { join } from 'node:path';
import { configSource } from './helpers/config-source';
import { wallSkillModifierId, WallModel, WallTab, type IWallTables } from '../assets/script/app/wall/model/WallModel';
import { formatWallSkillProgress, formatWallStars } from '../assets/script/app/wall/view/WallPresentation';

function table<T>(name: string, key?: string): T[] {
    const path = new URL(`../assets/remoteRef/${name}.json`, import.meta.url);
    const json = JSON.parse(readFileSync(path, 'utf8'));
    const data = key ? json[key] : json;
    return rowsOf(normalizeRefKvc(data)) as T[];
}

const tables: IWallTables = {
    levels: table('pvpWall'),
    skills: table('pvpWallSkillLevel'),
    skins: table('pvpWallType'),
    modifiers: table('skillAttrModifier'),
};

const items = new Map([['10060', 128], ['10062', 340], ['10602', 3]]);

test('按实际配置展示 30 级耐久、下一等级、消耗及第四条锁定技能', () => {
    const model = new WallModel(tables, {
        wall: { level: 30, selectType: 0 },
        skills: [{ id: 1, level: 3 }, { id: 2, level: 2 }, { id: 3, level: 1 }],
        skinStars: [],
    });
    const view = model.present(items);
    assert.deepEqual([view.hp, view.nextHp, view.skillHp], [242, 248, 24]);
    assert.deepEqual(view.upgrade.costs, [{ id: 10060, number: 15, owned: 128 }]);
    assert.deepEqual(view.skillRows.map(row => row.action.costs[0]?.number), [100, 75, 50, undefined]);
    assert.equal(view.skillRows[3].unlocked, false);
    assert.equal(view.skillRows[3].unlockLevel, 36);
    assert.deepEqual(view.skillRows.map(formatWallSkillProgress), [
        'Lv.3/11    +24% → +34%', 'Lv.2/11    7% → 9%',
        'Lv.1/11    20% → 22%', '城墙 Lv.36 解锁',
    ]);
    assert.match(formatWallStars(3), /#FFCC35>★★★<\/color><color=#65594D>★★<\/color>/);
    model.applySkill({ id: 1, level: 4 });
    assert.equal(model.present(items).skillHp, 34);
});

test('突破用城墙当前行，满级停更，材料不足由 Controller 提示', () => {
    const model = new WallModel(tables, { wall: { level: 8, selectType: 0 }, skills: [], skinStars: [] });
    const view = model.present(items);
    assert.equal(view.upgrade.text, '突破');
    assert.deepEqual(view.upgrade.costs, [{ id: 10061, number: 5, owned: 0 }]);
    assert.equal(view.upgrade.enabled, true);
    assert.equal(view.upgrade.affordable, false);
    model.applyWall({ level: 182, selectType: 0 });
    assert.equal(model.present(items).upgrade.enabled, false);
    assert.equal(model.present(items).nextHp, null);
});

for (const skin of [
    { type: 1, material: 10601, initial: '全体攻击力+30', next: '全体攻击力+40' },
    { type: 2, material: 10602, initial: '全体暴击率+3%', next: '全体暴击率+4%' },
]) {
    test(`皮肤 ${skin.type} 使用配置消耗激活、升星和上阵，切回默认保留收集耐久`, () => {
        const model = new WallModel(tables, { wall: { level: 30, selectType: 0 }, skills: [], skinStars: [] });
        const counts = new Map([[String(skin.material), 3]]);
        model.tab = WallTab.Skin;
        model.previewType = skin.type;
        const locked = model.present(counts);
        assert.equal(locked.upgradeSkin.text, '激活');
        assert.equal(locked.equip.enabled, false);
        assert.deepEqual(locked.upgradeSkin.costs, [{ id: skin.material, number: 1, owned: 3 }]);

        model.applySkin({ type: skin.type, star: 1 });
        assert.equal(model.present(counts).equip.enabled, true);
        assert.equal(model.present(counts).activeBuff, '无加成');
        model.applyWall({ level: 30, selectType: skin.type });
        assert.equal(model.present(counts).activeBuff, skin.initial);
        assert.equal(model.present(counts).preview.equipped, true);

        model.applySkin({ type: skin.type, star: 2 });
        const upgraded = model.present(counts);
        assert.equal(upgraded.activeBuff, skin.next);
        assert.equal(upgraded.skinHp, 20);
        assert.equal(upgraded.skinNext?.star, 3);

        model.applyWall({ level: 30, selectType: 0 });
        assert.equal(model.present(counts).activeBuff, '无加成');
        assert.equal(model.present(counts).skinHp, 20);
        model.applySkin({ type: skin.type, star: 5 });
        assert.equal(model.present(counts).upgradeSkin.enabled, false);
    });
}

test('两套皮肤材料在预制体与背包表使用相同的 SpriteFrame', () => {
    const readJson = (path: string) => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
    const items = readJson('assets/remoteRef/item.json');
    const prefab = readJson('assets/bundles/main-pages/ui/Wall/WallPage.prefab');
    const page = prefab.find(entry => entry.materialFrames);
    for (const [offset, id] of [10601, 10602].entries()) {
        const item = items.find(row => row.resId === id);
        const meta = readJson(`assets/resources/${item.icon}.png.meta`);
        const frame = Object.values<{ importer: string; uuid: string }>(meta.subMetas).find(sub => sub.importer === 'sprite-frame');
        assert.equal(page.materialFrames[offset + 3].__uuid__, frame.uuid);
    }
});

test('没有旧关卡通关缓存时，城墙入口仍按 open 表的角色等级解锁', () => {
    const rows = table<Parameters<typeof indexOpenRowsByRefId>[0][number] & { url: string; tipShow: string }>('refSmallAll', 'open');
    const wall = rows.find(row => row.url === 'TabWalls');
    assert.equal(wall?.tipShow, '5级解锁');
    assert.equal(wall?.preResId ?? null, null);
    const byRefId = indexOpenRowsByRefId(rows);
    const state = { ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, roleLevel: 4 };
    assert.deepEqual(findBlockingEntranceCondition(wall, byRefId, state), { type: 'roleLevel', param: { value: 5 } });
    assert.equal(collectEntranceItems([wall], EntranceBelond.Left,
        row => isEntranceRowVisible(row, byRefId, state)).length, 0);
    assert.equal(collectEntranceItems([wall], EntranceBelond.Right,
        row => isEntranceRowVisible(row, byRefId, { ...state, roleLevel: 5 })).length, 0);
    const unlocked = collectEntranceItems([wall], EntranceBelond.Left,
        row => isEntranceRowVisible(row, byRefId, { ...state, roleLevel: 5 }));
    assert.equal(unlocked.length, 1);
    assert.equal(isEntranceRowVisible(wall, byRefId, { ...state, roleLevel: 20 }), true);
    assert.equal(isEntranceRowVisible(byRefId.get(4), byRefId, { ...state, roleLevel: 20 }), false);
    assert.deepEqual(resolveEntranceRoute(unlocked[0].url), { kind: 'popup', key: 'wall' });
});

test('客户端省略 modify 时，全部城墙技能等级的修改器与服务端导出一致', () => {
    const rows = JSON.parse(readFileSync(join(configSource('sever'), 'pvpWallSkillLevel.json'), 'utf8'));
    assert.equal(rows.length, 44);
    assert.equal(rows.length, tables.skills.length);
    for (const skill of tables.skills) {
        const row = rows.find((r: { id: number; level: number }) => r.id === skill.id && r.level === skill.level);
        assert.deepEqual(row.modify, [wallSkillModifierId(skill.id, skill.level)]);
        assert.ok(tables.modifiers.some(m => m.id === row.modify[0]));
    }
});
