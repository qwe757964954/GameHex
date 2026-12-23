/**
 * 布阵「一键上阵」：评分选卡（生命 1 分 + 攻击 2 分，绿/蓝/紫/金保底，最多 8 张）与 prefab 版式守卫。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZCCardRarity, type ZCDeckCard } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import {
    AUTO_DEPLOY_SLOT_COUNT,
    autoDeployCardScore,
    autoDeployScore,
    pickAutoDeployCards,
} from '../assets/script/app/card/LineupAutoDeploy';
import { LineupBoardModel } from '../assets/script/app/card/LineupBoardModel';
import { LineupDraftStore } from '../assets/script/app/card/LineupDraftStore';
import { CARD_LINEUP_TEXTS } from '../assets/script/app/card/CardLineupTexts';
import { cardArtConfig } from './helpers/card-art-config';

const card = (id: string, rarity: ZCCardRarity): ZCDeckCard => ({ id, name: id, rarity }) as ZCDeckCard;
const ids = (cards: readonly ZCDeckCard[]): string[] => cards.map((entry) => entry.id);

test('一键上阵评分：生命值 1 分、攻击力 2 分，非法值按 0 计', () => {
    assert.equal(autoDeployScore(100, 20), 140);
    assert.equal(autoDeployScore(0, 0), 0);
    assert.equal(autoDeployScore(-5, Number.NaN), 0);
    assert.equal(autoDeployScore(Number.POSITIVE_INFINITY, 30), 60);
});

test('单卡评分与详情页同口径：attrList 优先，没配回落成长表', () => {
    const base = { unitMaxHp: 100, unitAttack: 20, unitMoveSpeed: 1, unitAttackRange: 1, spawnSeconds: 1, baseHp: 0 };
    assert.equal(autoDeployCardScore({ base, growthRows: [], unitId: 'u1', level: 0, levelAttrs: null }), 140,
        '无成长/无 attrList 时按基础值算');
    assert.equal(autoDeployCardScore({
        base, growthRows: [], unitId: 'u1', level: 3,
        levelAttrs: { maxHp: 200, attack: 50, buildingHp: 0 },
    }), 300, '等级属性绝对值为准：200 + 50×2');
    const growthRows = [{
        unitId: 'u1', level: 2, enabled: true,
        attackFlat: 10, attackRate: 0, maxHpFlat: 50, maxHpRate: 0,
        moveSpeedRate: 0, attackRangeFlat: 0,
    }];
    assert.equal(autoDeployCardScore({ base, growthRows, unitId: 'u1', level: 2, levelAttrs: null }), 210,
        '回落成长表：基础 100+50 与 20+10');
});

test('一键上阵：绿/蓝/紫/金各保底 1 张，其余按评分从高到低补齐满 8 张', () => {
    const pool = [
        card('g1', ZCCardRarity.Green), card('g2', ZCCardRarity.Green), card('g3', ZCCardRarity.Green),
        card('b1', ZCCardRarity.Blue),
        card('p1', ZCCardRarity.Purple), card('p2', ZCCardRarity.Purple),
        card('go1', ZCCardRarity.Gold), card('go2', ZCCardRarity.Gold), card('go3', ZCCardRarity.Gold),
        card('low', ZCCardRarity.Blue),
    ];
    const scores = new Map<string, number>([
        ['g1', 100], ['g2', 900], ['g3', 800],
        ['b1', 50],
        ['p1', 300], ['p2', 400],
        ['go1', 500], ['go2', 600], ['go3', 700],
        ['low', 10],
    ]);
    const picked = pickAutoDeployCards(pool, scores);
    assert.equal(picked.length, AUTO_DEPLOY_SLOT_COUNT);
    assert.deepEqual(ids(picked), ['g2', 'g3', 'go3', 'go2', 'go1', 'p2', 'p1', 'b1'],
        'b1 评分最低仍因蓝色保底入选；其余名额全按评分从高到低');
    const rarities = new Set(picked.map((entry) => entry.rarity));
    for (const rarity of [ZCCardRarity.Green, ZCCardRarity.Blue, ZCCardRarity.Purple, ZCCardRarity.Gold]) {
        assert.ok(rarities.has(rarity), `必须保留品质 ${rarity}`);
    }
});

test('一键上阵：同分按品质降序再按卡池原序，缺品质/卡池不足也不报错', () => {
    const pool = [
        card('a', ZCCardRarity.Green), card('b', ZCCardRarity.Blue),
        card('c', ZCCardRarity.Purple), card('d', ZCCardRarity.Gold),
        card('e', ZCCardRarity.Green),
    ];
    const allTied = new Map<string, number>(pool.map((entry): [string, number] => [entry.id, 100]));
    const tied = pickAutoDeployCards(pool, allTied);
    assert.deepEqual(ids(tied), ['d', 'c', 'b', 'a', 'e'], '同分先品质高，再按卡池原序');

    const noGold = pickAutoDeployCards(pool.slice(0, 3), new Map(pool.map((entry): [string, number] => [entry.id, 1])));
    assert.deepEqual(ids(noGold), ['c', 'b', 'a'], '缺金色时跳过该保底，有几张选几张');

    const duplicated = pickAutoDeployCards([card('x', ZCCardRarity.Green), card('x', ZCCardRarity.Green)],
        new Map([['x', 1]]));
    assert.deepEqual(ids(duplicated), ['x'], '同 id 只保留一张');

    assert.deepEqual(pickAutoDeployCards(pool, new Map(), 0), []);
});

test('LineupDraftStore.replace：整组替换并标脏，内容相同不改 dirty', () => {
    const store = new LineupDraftStore([], 8, 2, 0, [[], []]);
    const next = [card('1', ZCCardRarity.Green), card('2', ZCCardRarity.Gold)];
    assert.equal(store.replace(next), true);
    assert.deepEqual(ids(store.snapshot().cards), ['1', '2']);
    assert.equal(store.currentDirty, true);
    store.commit();
    assert.equal(store.currentDirty, false);
    assert.equal(store.replace([card('1', ZCCardRarity.Green), card('2', ZCCardRarity.Gold)]), false);
    assert.equal(store.currentDirty, false, '同样顺序同样 id 不算新改动');
});

test('LineupBoardModel.autoDeploy：按评分填满当前方案草稿，切页签不串方案', () => {
    const pool = [
        card('g1', ZCCardRarity.Green), card('b1', ZCCardRarity.Blue), card('p1', ZCCardRarity.Purple),
        card('go1', ZCCardRarity.Gold), card('go2', ZCCardRarity.Gold),
    ];
    const model = new LineupBoardModel(2, 0);
    model.load({
        art: cardArtConfig, deck: [], pool, heroLevels: new Map(), heroLevelCaps: new Map(),
        formations: [{ formationId: 1, heroIds: [], selected: true }, { formationId: 2, heroIds: [], selected: false }],
        autoDeployScores: new Map([['g1', 10], ['b1', 20], ['p1', 30], ['go1', 40], ['go2', 99]]),
    });
    model.autoDeploy();
    assert.deepEqual(ids(model.snapshot!.cards), ['go2', 'go1', 'p1', 'b1', 'g1']);
    assert.equal(model.snapshot!.dirty, true);
    assert.equal(CARD_LINEUP_TEXTS.boardDeployAll, '一键上阵');
});

test('LineupBoard.prefab：品质加成移到左上角，底部三个等宽按钮绑定一键上阵', () => {
    const objects = JSON.parse(readFileSync(
        'assets/bundles/main-pages/ui/card/LineupBoard.prefab', 'utf8',
    )) as Array<Record<string, any>>;
    const nodeName = (ref: { __id__: number }): string => objects[ref.__id__]._name;
    const page = objects.find((item) => item && typeof item === 'object' && 'qualityBonusButton' in item);
    assert.ok(page, 'prefab 里找不到 LineupBoardPage 组件');

    const footer = objects.find((item) => item?.__type__ === 'cc.Node' && item._name === 'Footer');
    assert.ok(footer);
    assert.deepEqual(footer!._children.map(nodeName), ['BtnReset', 'BtnDeployAll', 'BtnSave']);
    const xs = footer!._children.map((ref: { __id__: number }) => objects[ref.__id__]._lpos.x);
    assert.deepEqual(xs, [-216, 0, 216], '三个按钮等距排开');
    assert.equal(objects[footer!._children[1].__id__]._lpos.y, 14);

    for (const [key, nodeNameExpected] of [
        ['resetButton', 'BtnReset'], ['deployAllButton', 'BtnDeployAll'], ['saveButton', 'BtnSave'],
    ] as Array<[string, string]>) {
        const ref = page![key] as { __id__?: number };
        assert.ok(ref && typeof ref.__id__ === 'number', `${key} 未绑定`);
        const component = objects[ref!.__id__!];
        assert.equal(component.__type__, 'cc.Button');
        assert.equal(objects[component.node.__id__]._name, nodeNameExpected);
    }
    const deployLabel = objects[(page!.deployAllLabel as { __id__: number }).__id__];
    assert.equal(deployLabel.__type__, 'cc.Label');
    assert.equal(deployLabel._string, CARD_LINEUP_TEXTS.boardDeployAll);
    assert.equal(objects[deployLabel.node.__id__]._name, 'DeployAllLabel');

    for (const [key, expectedName] of [['qualityLabel', 'QualityLabel'], ['qualityBonusIconButton', 'QualityIcon']] as Array<[string, string]>) {
        const ref = objects[(page as Record<string, any>)[key].__id__];
        const node = objects[ref.node.__id__];
        assert.equal(node._name, expectedName);
        assert.equal(nodeName(node._parent), 'LineupBoard', `${expectedName} 已移出 Footer、挂在根节点`);
        assert.ok(node._lpos.x < -240 && node._lpos.y > 400, `${expectedName} 位于面板左上角`);
    }
    assert.ok(page!.contentNodes.some((ref: { __id__: number }) => nodeName(ref) === 'QualityIcon'), '品质入口计入弹窗内容区，点它不会关弹窗');
    assert.ok(page!.contentNodes.some((ref: { __id__: number }) => nodeName(ref) === 'QualityLabel'));
});