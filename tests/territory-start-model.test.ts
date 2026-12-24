/**
 * 2026-12-21 新手预告表现改造的回归护栏：
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 起始格装饰模型 | 只有 `chapter_01` 的 367 配 `decorations: [{cellId:367, artId:"68030"}]`，其他章没有 | 只在第一章把起始基地换成篮球少年（篮球天才 68030）模型，别章照旧画基地帧 |
 * | ② 宝箱迁移 | 247 = 开箱承载格（`patrolId 50022` + `buildingId 69021`）；267 = 仅女主 + 气泡 | 野怪宝箱挪到 247，267 不再有箱子和野怪锚点 |
 * | ③ 救援表 | 247 行挂开箱 / 对话 / 奖励；267 行是纯气泡行（只有 `bubbleText`） | 267 只喊「救救我！」，不参与开箱 |
 * | ④ 显示收敛 | 267 气泡在片区通过后收起；女主卡面在片区通过后收起；6-1 引导候选不指 267 | 打完整片后气泡 + 女主一起收，手指只指能点的 247 |
 * | ⑤ 接线 | 预载 68030 → ViewState 发 startModel → 页面透传 → 地图建 idleOnly 视图 | 缺一环 = 367 没有篮球少年模型或永远停帧 |
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
    isTerritoryRescueBubbleOnlyRule,
    readTerritoryChestRescueRules,
} from '../assets/script/app/territory/model/TerritoryChestRescueConfig';
import { buildTerritoryChestRescueBubbles } from '../assets/script/app/territory/model/TerritoryChestRescueBubble';
import { buildTerritoryChestRescueHeroes } from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import {
    configureTerritoryMap,
    territoryStartModelOf,
    type TerritoryMapConfig,
} from '../assets/script/app/territory/model/TerritoryMapConfig';
import {
    guideMapFocusCells,
} from '../assets/script/app/territory/application/TerritoryViewState';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAPS_DIR = path.join(ROOT, 'assets/resources/config/territory-maps');
const BOX_TABLE = path.join(ROOT, 'assets/remoteRef/monsterBoxRescue.json');
const LOADER_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryChapterLoader.ts');
const VIEW_STATE_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryViewState.ts');
const MAP_SOURCE = path.join(ROOT, 'assets/script/app/main/MainTerritoryMap.ts');
const MAP_VIEW_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapView.ts');

function loadMap(name: string): TerritoryMapConfig {
    return configureTerritoryMap(JSON.parse(readFileSync(path.join(MAPS_DIR, name), 'utf8')));
}

function readRescueRules() {
    const raw = JSON.parse(readFileSync(BOX_TABLE, 'utf8')) as { k: string[]; v: unknown[][] };
    const rows = raw.v.map((row) => Object.fromEntries(raw.k.map((key, i) => [key, row[i]])));
    return readTerritoryChestRescueRules(rows);
}

// ── ① 起始格装饰模型 ─────────────────────────────────────

test('真图：只有 chapter_01 的起始格 367 配篮球少年 68030，其他章保持 null', () => {
    const ch1 = loadMap('chapter_01.json');
    assert.equal(ch1.startCellId, 367);
    assert.deepEqual(ch1.decorations, [{ cellId: 367, artId: '68030' }]);
    assert.deepEqual(territoryStartModelOf(ch1), { cellId: 367, cardId: 68030 });
    for (const name of ['chapter_02.json', 'chapter_03.json', 'chapter_04.json', 'chapter_05.json', 'chapter_06.json', 'chapter_07.json']) {
        const map = loadMap(name);
        assert.equal(territoryStartModelOf(map), null, `${name} 的起始格不该换成篮球少年模型`);
    }
});

test('起始格装饰模型只认起始格 + 正整数卡牌 id', () => {
    const base = { startCellId: 367 };
    assert.equal(territoryStartModelOf(null), null);
    assert.equal(territoryStartModelOf({ ...base, decorations: undefined }), null);
    assert.equal(territoryStartModelOf({ ...base, decorations: [] }), null);
    assert.equal(territoryStartModelOf({ ...base, decorations: [{ cellId: 367, artId: 'image/buildings/base_main' }] }), null,
        '非数字 artId（装饰建筑占位）不当作模型');
    assert.equal(territoryStartModelOf({ ...base, decorations: [{ cellId: 368, artId: '68001' }] }), null,
        '非起始格的装饰不参与模型加载');
    assert.deepEqual(territoryStartModelOf({ ...base, decorations: [{ cellId: 367, artId: ' 68001 ' }] }),
        { cellId: 367, cardId: 68001 });
});

// ── ② 宝箱迁移 ───────────────────────────────────────────

test('真图：野怪宝箱锚点从 267 挪到 247（patrolId 50022 + buildingId 69021），267 清空', () => {
    const map = loadMap('chapter_01.json');
    const site = (cellId: number) => map.sites.find((item) => item.cellId === cellId) as
        (TerritoryMapConfig['sites'][number] & { patrolId?: number }) | undefined;
    const box = site(247);
    assert.ok(box, '没有 247 站点');
    assert.equal(box.type, 'patrolChest');
    assert.equal(box.patrolId, 50022, '247 是野怪宝箱新锚点');
    assert.equal(box.buildingId, '69021', '247 要画宝箱模型');
    const old = site(267);
    assert.ok(old, '没有 267 站点');
    assert.equal(old.type, 'patrolChest');
    assert.equal(old.patrolId, undefined, '267 不再有野怪锚点');
    assert.equal(old.buildingId ?? '', '', '267 不再画宝箱模型');
});

// ── ③ 救援表 ─────────────────────────────────────────────

test('真表：247 是开箱行（D19/D20/主角 1001/奖励 16014）但不再冒气泡，267 是「救救我！」纯气泡行', () => {
    const rules = readRescueRules();
    const box = rules.get(247);
    assert.ok(box, '救援表缺 247 行');
    assert.equal(box!.dialogId, 'D19');
    assert.equal(box!.afterDialogId, 'D20');
    assert.equal(box!.heroCardId, 1001);
    assert.equal(box!.unlockFeature, 'hero');
    assert.deepEqual(box!.addRewards.map((item) => [item.resId, item.amount]), [[16014, 1]]);
    // 用户 2026-12-21：「巡逻野怪宝箱 1001 上的救救我 可以隐藏了，只保留女主角的」⇒ 247 气泡文案清空。
    assert.equal(box!.bubbleText, '', '247 宝箱头顶的「救救我」必须隐藏（只留 267 女主气泡）');
    assert.equal(box!.bubbleSeconds, 3);
    assert.equal(box!.conditionSeconds, 12);
    assert.equal(isTerritoryRescueBubbleOnlyRule(box), false, '247 是可点的救援宝箱');

    const bubble = rules.get(267);
    assert.ok(bubble, '救援表缺 267 纯气泡行');
    assert.equal(bubble!.bubbleText, '救救我！');
    assert.equal(bubble!.dialogId, '');
    assert.equal(bubble!.afterDialogId, '');
    assert.equal(bubble!.heroCardId, 0);
    assert.equal(bubble!.unlockFeature, '');
    assert.deepEqual(bubble!.addRewards, []);
    assert.equal(bubble!.bubbleSeconds, 3);
    assert.equal(bubble!.conditionSeconds, 12);
    assert.equal(isTerritoryRescueBubbleOnlyRule(bubble), true, '267 只冒气泡，不参与开箱');
    assert.equal(isTerritoryRescueBubbleOnlyRule({}), false, '老夹具缺字段按宝箱行处理（兼容）');
});

// ── ④ 显示收敛 ───────────────────────────────────────────

test('267 的女主形象与气泡在野怪片区通过后一起收起；救援主角仍按 247 结算', () => {
    const rules = readRescueRules();
    const noProgress = { isAreaPassed: () => false, isCellUnlocked: () => false, isOwned: () => false };
    const bubbleOpen = buildTerritoryChestRescueBubbles(rules, noProgress, [247, 267], [247, 267], new Set());
    assert.deepEqual(bubbleOpen, [{ cellId: 267, text: '救救我！' }],
        '未通过只挂 267 女主的气泡（247 宝箱气泡已隐藏）');
    const bubblePassed = buildTerritoryChestRescueBubbles(rules, noProgress, [247, 267], [247, 267], new Set([267]));
    assert.deepEqual(bubblePassed, [],
        '片区通过 ⇒ 女主气泡收起（女主形象也一起收，见 territory-bonus-card）');

    const heroesBefore = buildTerritoryChestRescueHeroes(rules, { isAreaPassed: () => false });
    assert.deepEqual(heroesBefore, [], '未通过不站救援主角（267 站的是预告卡面女主）');
    const heroesAfter = buildTerritoryChestRescueHeroes(rules, { isAreaPassed: (cellId) => cellId === 247 });
    assert.deepEqual(heroesAfter, [{ cellId: 247, cardId: 1001, rescueCellId: 247 }],
        '通过后救援主角按 247 结算，267 不会多站一只');
});

test('6-1 引导候选只指可点的 247，不指纯气泡的 267', () => {
    const rules = readRescueRules();
    const progress = {
        isOwned: () => false,
        isCellUnlocked: () => true,
        isDisabled: () => false,
        isPrerequisitePending: () => false,
        prerequisiteBlockers: () => [],
    } as never;
    const cells = guideMapFocusCells('Map/Chest_Rescue', {
        map: null,
        randomResourceOpenableCells: [],
        siteOpenableCells: [],
        stageByCell: new Map(),
        progress,
        chestRescueRules: rules,
    });
    assert.deepEqual(cells, [247], '手指必须指 247（箱子）；指 267 会指到不会动的女主格');
});

// ── ⑤ 接线 ───────────────────────────────────────────────

test('接线：预载 68030 → ViewState 发 startModel → 页面透传 → 地图建 idleOnly 视图', () => {
    const loader = readFileSync(LOADER_SOURCE, 'utf8');
    assert.match(loader, /import \{[^}]*territoryStartModelOf[^}]*\} from '\.\.\/model\/TerritoryMapConfig';/);
    assert.match(loader, /const startModel = territoryStartModelOf\(sourceMap\);\s*\n\s*if \(startModel\) heroCardIds\.add\(startModel\.cardId\);/,
        '起始格模型卡必须并进 pvpCard 预载批次，否则视图拿不到 prefab');

    const state = readFileSync(VIEW_STATE_SOURCE, 'utf8');
    assert.match(state, /startModel: territoryStartModelOf\(state\.map\),/,
        'ViewState 要把起始格模型算进渲染状态');

    const page = readFileSync(MAP_SOURCE, 'utf8');
    assert.match(page, /startModel: state\.startModel \?\? null,/,
        'MainTerritoryMap 必须把 startModel 透传给 renderMap');

    const view = readFileSync(MAP_VIEW_SOURCE, 'utf8');
    assert.match(view, /readonly startModel\?: ITerritoryStartModel \| null;/);
    assert.match(view, /private startModelView: TerritoryChestRescueHeroView \| null = null;/);
    assert.match(view, /this\.startModelView \?\?= new TerritoryChestRescueHeroView\(this\.stationIconLayer, 0\);/,
        '复用主角骨架视图，横向偏移 0（站起始格格心）');
    assert.match(view, /this\.startModelView\.sync\(input\.layout, \[\{\s*\n\s*cellId: input\.startModel\.cellId,\s*\n\s*cardId: input\.startModel\.cardId,\s*\n\s*rescueCellId: 0,\s*\n\s*idleOnly: true,\s*\n\s*modelScale: TERRITORY_START_MODEL_SCALE,\s*\n\s*\}\]/,
        '起始格模型必须是 idleOnly（持续呼吸，不切攻击段）且带轻微放大倍率');
    assert.match(view, /const TERRITORY_START_MODEL_SCALE = 1\.15;/,
        '篮球少年模型在 prefabSize 之上再放大 1.15 倍（轻微放大）');
    const heroView = readFileSync(path.join(ROOT, 'assets/script/app/territory/view/TerritoryChestRescueHeroView.ts'), 'utf8');
    assert.match(heroView, /\* prefabSize \* modelScale;/,
        'modelScale 要乘进节点缩放（否则配置了也不变大）');
    assert.match(view, /else this\.startModelView\?\.clear\(\);/);
    assert.match(view,
        /icon: input\.startModel\?\.cardId && input\.art\.heroPrefabs\?\.has\(input\.startModel\.cardId\)\s*\n\s*\? null\s*\n\s*: input\.art\.start,/,
        '模型取得到时起始格要摘掉原基地帧（不是两套叠着画）；取不到 prefab 仍回落到基地帧');
    assert.equal((view.match(/^\s+this\.startModelView\?\.clear\(\);/gm) ?? []).length, 2,
        '两处重置（onDestroy / 换章）都要收');
});
