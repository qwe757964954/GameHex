import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Json = Record<string, unknown>;
type Ref = { __id__?: number } | null | undefined;

interface PageView {
    tree: Json[];
    script: Json;
    source: string;
}

function loadPage(prefabPath: string, sourcePath: string, rootName: string): PageView {
    const tree = JSON.parse(readFileSync(new URL(`../${prefabPath}`, import.meta.url), 'utf8')) as Json[];
    const root = tree.findIndex(entry => entry.__type__ === 'cc.Node' && entry._name === rootName);
    assert.ok(root >= 0, `${prefabPath} 找不到根节点 ${rootName}`);
    const node = tree[root];
    const script = ((node._components as Ref[] | undefined) ?? [])
        .map(ref => tree[ref!.__id__!])
        .find(comp => !String(comp.__type__).startsWith('cc.'));
    assert.ok(script, `${prefabPath} 根节点没有页面脚本`);
    const source = readFileSync(new URL(`../${sourcePath}`, import.meta.url), 'utf8');
    return { tree, script: script!, source };
}

function arrayLength(page: PageView, key: string): number {
    const value = page.script[key];
    assert.ok(Array.isArray(value), `页面脚本缺少数组属性 ${key}`);
    return value.length;
}

function assertMissing(page: PageView, keys: string[]): void {
    for (const key of keys) assert.equal(page.script[key], undefined, `页面脚本仍保留并行数组 ${key}`);
}

const WALL = 'assets/bundles/main-pages/ui/Wall/WallPage.prefab';
const TOWER = 'assets/bundles/main-pages/ui/Tower/TowerPage.prefab';
const TREASURE = 'assets/bundles/main-pages/ui/Treasure/TreasurePage.prefab';

test('城墙页：顶部材料栏复用共享 ResBar，技能/皮肤/主操作收敛为行组件，页面不再持有并行数组', () => {
    const page = loadPage(WALL, 'assets/script/app/wall/view/WallPage.ts', 'WallPage');
    assert.ok(page.script.topResBarNode, '页面缺少顶部共享 ResBar 节点引用');
    assert.equal(arrayLength(page, 'skillRows'), 4);
    assert.equal(arrayLength(page, 'skinCards'), 3);
    assert.ok(page.script.primaryAction, '页面缺少主操作组件引用');
    assertMissing(page, [
        'materials', 'materialItems', 'materialIcons', 'materialCounts',
        'skillButtons', 'skillActionSprites', 'skillNames', 'skillDetails', 'skillActions', 'skillCostIcons', 'skillRowArt',
        'skinButtons', 'skinNames', 'skinStars', 'skinStatuses', 'skinImages', 'skinSelections',
        'upgrade', 'upgradeArt', 'upgradeText', 'upgradeCost', 'upgradeIcon',
    ]);
    assert.doesNotMatch(page.source, /indexOf\(button\)/, 'WallPage 仍在用按钮反查索引');
    assert.doesNotMatch(page.source, /private\s+on(Material|Skill|Skin)\s*\(/, 'WallPage 仍保留逐项点击回调');
});

test('防御塔页：卡/上阵位/操作条收敛为组件，页面不再持有并行数组', () => {
    const page = loadPage(TOWER, 'assets/script/app/tower/TowerPage.ts', 'TowerPage');
    assert.equal(arrayLength(page, 'cardViews'), 4);
    assert.equal(arrayLength(page, 'slotViews'), 2);
    assert.ok(page.script.actionBar, '页面缺少操作条组件引用');
    assertMissing(page, [
        'levelButton', 'gradeButton', 'deployButton', 'gradeText', 'deployText', 'levelCost', 'gradeCost',
        'cardButtons', 'cardNames', 'cardStates', 'cardImages', 'cardSelected', 'cardLocks',
        'slotButtons', 'slotImages', 'slotLabels',
    ]);
    assert.doesNotMatch(page.source, /indexOf\(button\)/, 'TowerPage 仍在用按钮反查索引');
});

test('藏品页：图鉴与详情拆为区块组件，页面只做编排', () => {
    const page = loadPage(TREASURE, 'assets/script/app/treasure/TreasurePage.ts', 'TreasurePage');
    assert.ok(page.script.catalogView, '页面缺少图鉴组件引用');
    assert.ok(page.script.detailView, '页面缺少详情组件引用');
    assertMissing(page, [
        'list', 'headingTemplate', 'cellTemplate', 'levelTab', 'starTab', 'submit', 'tabArt', 'submitArt',
        'buttonFrames', 'action', 'title', 'stats', 'costs', 'progress', 'icon', 'fallback',
    ]);
    assert.doesNotMatch(page.source, /instantiate\(/, 'TreasurePage 仍直接实例化模板');
    assert.doesNotMatch(page.source, /private\s+renderCatalog\s*\(/, 'TreasurePage 仍保留图鉴排版算法');
    assert.doesNotMatch(page.source, /UITransform/, 'TreasurePage 仍直接操作布局组件');
});

test('新组件统一用 @property 引用、render 幂等渲染并经 EventMgr 发意图', () => {
    const components = [
        'assets/script/app/wall/view/WallSkillRow.ts',
        'assets/script/app/wall/view/WallSkinCard.ts',
        'assets/script/app/wall/view/WallPrimaryAction.ts',
        'assets/script/app/tower/TowerCard.ts',
        'assets/script/app/tower/TowerFormationCard.ts',
        'assets/script/app/tower/TowerSlot.ts',
        'assets/script/app/tower/TowerActionBar.ts',
        'assets/script/app/treasure/TreasureCatalogView.ts',
        'assets/script/app/treasure/TreasureQualityHeading.ts',
        'assets/script/app/treasure/TreasureDetailView.ts',
    ];
    for (const path of components) {
        const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
        assert.match(source, /@property\(/, `${path} 缺少 @property 引用`);
        assert.match(source, /render\s*\(/, `${path} 缺少 render 方法`);
        if (!path.endsWith('TreasureCatalogView.ts') && !path.endsWith('TreasureQualityHeading.ts')) {
            assert.match(source, /EventMgr\.instance\.emit/, `${path} 未通过 EventMgr 派发意图`);
        } else {
            assert.doesNotMatch(source, /getChildByName\s*\(/, `${path} 仍在用节点名查找子节点`);
        }
    }
});
