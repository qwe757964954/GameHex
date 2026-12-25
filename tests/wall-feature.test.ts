import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectEntranceItems, EntranceBelond } from '../assets/script/app/main/MainEntranceTypes';
import { resolveEntranceRoute } from '../assets/script/app/main/MainEntranceRoute';
import {
    EMPTY_ENTRANCE_PLAYER_STATE,
    findBlockingEntranceCondition,
    indexOpenRowsByRefId,
    isEntranceRowVisible,
} from '../assets/script/app/main/MainEntranceVisible';
import { wallSkillModifierId, WallModel, type IWallTables } from '../assets/script/app/wall/model/WallModel';
import {
    formatWallCost,
    formatWallDurability,
    formatWallNameplate,
    formatWallSkillBadge,
    formatWallSkillDesc,
    formatWallSkillNodeTag,
    formatWallSubStats,
} from '../assets/script/app/wall/view/WallPresentation';
import { configSource } from './helpers/config-source';
import { normalizeRefKvc, rowsOf } from './helpers/ref-kvc';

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

test('按实际配置展示 30 级耐久、下一等级、技能选中/升级与红点状态', () => {
    const model = new WallModel(tables, {
        wall: { level: 30, selectType: 0 },
        skills: [{ id: 1, level: 3 }, { id: 2, level: 2 }, { id: 3, level: 1 }],
        skinStars: [],
    });
    const view = model.present(items);
    assert.deepEqual([view.hp, view.nextHp, view.skillHp], [242, 248, 24]);
    assert.equal(view.unlockedSkillCount, 3);
    assert.deepEqual(view.upgrade.costs, [{ id: 10060, number: 15, owned: 128 }]);
    assert.equal(formatWallCost(view.upgrade, true), '128/15');
    assert.equal(formatWallNameplate(view), '默认城墙 Lv.30');
    assert.match(formatWallDurability(view), /耐久 242.*#4ADE80>248/);
    assert.equal(formatWallSubStats(view), '星级 +0% · 技能 +24%');
    assert.deepEqual(view.skillRows.map(row => row.action.costs[0]?.number), [100, 75, 50, undefined]);
    assert.equal(view.skillRows[3].unlocked, false);
    assert.equal(view.skillRows[3].unlockLevel, 36);
    assert.deepEqual(view.skillRows.map(formatWallSkillNodeTag), ['Lv.3', 'Lv.2', 'Lv.1', 'Lv.36']);
    assert.deepEqual(view.skillRows.map(formatWallSkillBadge), ['Lv.3/11', 'Lv.2/11', 'Lv.1/11', 'Lv.36 解锁']);
    assert.equal(formatWallSkillDesc(view.skillRows[0]), '城墙生命值提升24% → 34%');
    assert.equal(view.selectedSkill?.id, 1);

    assert.equal(model.selectSkill(4), true);
    assert.equal(model.selectSkill(4), false);
    assert.equal(model.selectSkill(99), false);
    const lockedSelected = model.present(items).selectedSkill;
    assert.equal(lockedSelected?.id, 4);
    assert.equal(formatWallSkillBadge(lockedSelected), 'Lv.36 解锁');
    assert.match(formatWallSkillDesc(lockedSelected), /反弹/);

    model.applySkill({ id: 1, level: 4 });
    assert.equal(model.present(items).skillHp, 34);
});

test('突破用城墙当前行，满级停更', () => {
    const model = new WallModel(tables, { wall: { level: 8, selectType: 0 }, skills: [], skinStars: [] });
    const view = model.present(items);
    assert.equal(view.upgrade.text, '突破');
    assert.equal(view.isBreakthrough, true);
    assert.deepEqual(view.upgrade.costs, [{ id: 10061, number: 5, owned: 0 }]);
    assert.equal(view.upgrade.enabled, true);
    assert.equal(view.upgrade.affordable, false);

    model.applyWall({ level: 182, selectType: 0 });
    const maxed = model.present(items);
    assert.equal(maxed.upgrade.enabled, false);
    assert.equal(maxed.nextHp, null);
});

for (const skin of [
    { type: 1, material: 10601, initial: '全体攻击力+30', next: '全体攻击力+40' },
    { type: 2, material: 10602, initial: '全体暴击率+3%', next: '全体暴击率+4%' },
]) {
    test(`皮肤 ${skin.type} 单屏预览、激活、升星和使用，切回默认保留收集耐久`, () => {
        const model = new WallModel(tables, { wall: { level: 30, selectType: 0 }, skills: [], skinStars: [] });
        const counts = new Map([[String(skin.material), 3]]);
        model.previewType = skin.type;

        const locked = model.present(counts);
        assert.equal(locked.upgradeSkin.text, '激活城墙');
        assert.equal(locked.equip.enabled, false);
        assert.equal(locked.preview.canActivate, true);
        assert.equal(locked.preview.hasRedDot, true);
        assert.match(formatWallNameplate(locked), /待激活/);
        assert.match(formatWallDurability(locked), /激活后耐久/);
        assert.equal(locked.materials.some(m => m.id === skin.material), true);
        assert.deepEqual(locked.upgradeSkin.costs, [{ id: skin.material, number: 1, owned: 3 }]);

        model.applySkin({ type: skin.type, star: 1 });
        const activated = model.present(counts);
        assert.equal(activated.equip.enabled, true);
        assert.equal(activated.equip.text, '使用');
        assert.equal(activated.upgradeSkin.text, '升星');
        assert.equal(activated.activeBuff, '无加成');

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

test('WallPage 预制体资源绑定完整、皮肤材料一致且右下角不含当前出战条', () => {
    const readJson = (filePath: string) => JSON.parse(readFileSync(new URL('../' + filePath, import.meta.url), 'utf8'));
    const itemRows = readJson('assets/remoteRef/item.json');
    const prefab = readJson('assets/bundles/main-pages/ui/Wall/WallPage.prefab');
    const page = prefab.find((entry: Record<string, unknown>) => entry?.materialFrames);
    assert.ok(page, 'WallPage component not found in prefab');

    const materialMetaPaths: ReadonlyArray<[number, string]> = [
        [0, 'assets/bundles/main-pages/icons/item/图标_城池升级材料.png.meta'],
        [1, 'assets/bundles/main-pages/icons/item/图标_城池突破材料.png.meta'],
        [2, 'assets/bundles/main-pages/icons/skill/图标_城墙技能升级材料.png.meta'],
        [3, `assets/resources/${itemRows.find((row: { resId: number }) => row.resId === 10601).icon}.png.meta`],
        [4, `assets/resources/${itemRows.find((row: { resId: number }) => row.resId === 10602).icon}.png.meta`],
    ];
    for (const [index, metaPath] of materialMetaPaths) {
        const meta = readJson(metaPath);
        const frame = Object.values<{ importer: string; uuid: string }>(meta.subMetas).find(
            sub => sub.importer === 'sprite-frame',
        );
        assert.equal(page.materialFrames[index].__uuid__, frame?.uuid, `materialFrames[${index}] must match ${metaPath}`);
    }

    const requiredBindings = [
        'detail', 'loading', 'retry', 'back', 'topResBarNode',
        'stageBg', 'nameplateTitle', 'wallImage', 'starBar',
        'durability', 'subStats', 'useButton', 'equippedTag', 'lockedTag',
        'skillConnectorFill', 'skillDescTitle', 'skillDescBadgeBg', 'skillDescBadgeLabel',
        'skillDescBody', 'skillDescBodyTransform', 'skillUpgradeButton', 'skillUpgradeBg',
        'skillUpgradeLabel', 'skillUpgradeCostRow', 'skillUpgradeCostIcon', 'skillUpgradeCostLabel',
        'upgradeAction', 'upgradeActionTransform', 'starUpAction', 'activateAction',
    ];
    for (const key of requiredBindings) {
        assert.ok(page[key]?.__id__ !== undefined, `WallPage.${key} must be bound in prefab`);
    }
    assert.equal(page.skinCards.length, 3);
    assert.equal(page.skillNodes.length, 4);
    assert.equal(page.starSprites.length, 5);

    // 验证全部节点树、组件引用和嵌套 ResBar 实例结构合法，防止 _onBatchCreated 崩溃
    for (let i = 0; i < prefab.length; i += 1) {
        const entry = prefab[i];
        if (entry.__type__ === 'cc.Node') {
            for (const childRef of entry._children ?? []) {
                const child = prefab[childRef.__id__];
                assert.equal(child.__type__, 'cc.Node', `Node[${i}] (${entry._name}) child[${childRef.__id__}] must be cc.Node`);
                assert.equal(child._parent?.__id__, i, `Node[${childRef.__id__}] _parent mismatch`);
            }
            for (const compRef of entry._components ?? []) {
                const comp = prefab[compRef.__id__];
                assert.notEqual(comp.__type__, 'cc.Node', `Node[${i}] _components must not contain cc.Node`);
                assert.equal(comp.node?.__id__, i, `Component[${compRef.__id__}] node mismatch`);
            }
        } else if (entry.__type__ === 'cc.PrefabInstance') {
            for (const ovRef of entry.propertyOverrides ?? []) {
                const ov = prefab[ovRef.__id__];
                assert.equal(ov.__type__, 'CCPropertyOverrideInfo');
                assert.equal(prefab[ov.targetInfo.__id__].__type__, 'cc.TargetInfo');
            }
        }
    }
    const topResBarNode = prefab[page.topResBarNode.__id__];
    assert.equal(topResBarNode.__type__, 'cc.Node');
    assert.equal(prefab[topResBarNode._prefab.__id__].asset?.__uuid__, '83134d52-cdd4-474e-a4b2-4b333ee44ce6');
    const rootPrefabInfo = prefab[prefab[1]._prefab.__id__];
    assert.ok(
        (rootPrefabInfo.nestedPrefabInstanceRoots ?? []).some((r: { __id__: number }) => r.__id__ === page.topResBarNode.__id__),
        'Root cc.PrefabInfo must list TopResBar in nestedPrefabInstanceRoots',
    );

    const footer = prefab.find((entry: Record<string, unknown>) => entry?.__type__ === 'cc.Node' && entry._name === 'Footer');
    assert.ok(footer, 'Footer node must exist');
    const footerChildren = (footer._children as Array<{ __id__: number }>).map(child => prefab[child.__id__]._name);
    assert.deepEqual(footerChildren, ['Background', 'Back']);
    assert.equal(
        prefab.some((entry: Record<string, unknown>) => entry?.__type__ === 'cc.Node' && entry._name === 'LongPressTag'),
        false,
        'WallPage must not contain LongPressTag',
    );

    // 选中框必须位于卡片子节点第 0 位（底图之下），防止遮挡缩略图与名称
    for (const cardName of ['WallCard_0', 'WallCard_1', 'WallCard_2']) {
        const cardNode = prefab.find((entry: Record<string, unknown>) => entry?.__type__ === 'cc.Node' && entry._name === cardName);
        assert.ok(cardNode, `${cardName} must exist`);
        const firstChildName = prefab[(cardNode._children as Array<{ __id__: number }>)[0].__id__]._name;
        assert.equal(firstChildName, 'Selected', `${cardName} Selected must be child index 0`);
    }

    // 舞台背景与前景容器均在 572 以上区域居中对齐且固定尺寸，禁止长屏纵向拉伸或留黑边
    for (const stageName of ['BgStageUpper', 'UpperStage']) {
        const node = prefab.find((entry: Record<string, unknown>) => entry?.__type__ === 'cc.Node' && entry._name === stageName);
        assert.ok(node, `${stageName} must exist`);
        const widget = (node._components as Array<{ __id__: number }>)
            .map(ref => prefab[ref.__id__])
            .find((comp: Record<string, unknown>) => comp?.__type__ === 'cc.Widget');
        assert.equal(widget?._alignFlags, 18, `${stageName} must center-align without vertical stretch`);
    }
});

test('没有旧关卡通关缓存时，城墙入口仍按 open 表的角色等级解锁', () => {
    const rows = table<Parameters<typeof indexOpenRowsByRefId>[0][number] & { url: string; tipShow: string }>(
        'refSmallAll',
        'open',
    );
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
