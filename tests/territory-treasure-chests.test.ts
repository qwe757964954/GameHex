import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    readTerritoryChapterChests,
    TERRITORY_CHEST_QUALITY_MAX,
} from '../assets/script/app/territory/model/TerritoryTreasureChests';
import { buildTerritoryPlayerStage } from '../assets/script/app/territory/application/TerritoryProjection';
import { TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';

/**
 * 异步据点弹窗两块内容的真源（2026-12-10 第 177 批）：
 * 「据点描述」= `levelInfo.idleDesc`；「战斗奖励」= `X-新宝箱配置` 里本章胜利队列的宝箱。
 */

function rows(name: string): any[] {
    const payload = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    if (Array.isArray(payload)) return payload;
    return payload.v.map((values: unknown[]) => Object.fromEntries(payload.k.map((key: string, index: number) => [key, values[index]])));
}

const BOXES = () => rows('newTreasureBoxConfig');
const QUEUES = () => rows('newTreasureBoxQueueConfig');

test('真表：第 1 章战斗奖励 = 普通补给箱 / 铁角配给箱（id 升序，图标与品质随箱带上）', () => {
    const chests = readTerritoryChapterChests(BOXES(), QUEUES(), 1);
    assert.deepEqual(chests.map((chest) => chest.boxId), [19001, 19002]);
    assert.equal(chests[0].name, '普通补给箱');
    assert.equal(chests[0].iconPath, 'image/main/chest/boxLevel1');
    assert.equal(chests[1].name, '铁角配给箱');
    assert.equal(chests[1].quality, 2, '品质框按图标名里的 boxLevelN 近似');
});

test('真表：第 3 章换成 19002/19003，第 27 章只剩一档（队列本身只配了一个箱子）', () => {
    assert.deepEqual(readTerritoryChapterChests(BOXES(), QUEUES(), 3).map((c) => c.boxId), [19002, 19003]);
    assert.deepEqual(readTerritoryChapterChests(BOXES(), QUEUES(), 27).map((c) => c.boxId), [19014]);
});

test('真表：没有配队列的章节给空数组（弹窗第二块留空，不阻断弹窗）', () => {
    assert.deepEqual(readTerritoryChapterChests(BOXES(), QUEUES(), 99), []);
});

test('只取胜利类队列（lineCon=1），失败队列的箱子不进「战斗奖励」', () => {
    const boxes = [
        { cardBoxID: 1, cardBoxName: '胜箱A', cardBoxIconName: 'image/main/chest/boxLevel1' },
        { cardBoxID: 2, cardBoxName: '败箱B', cardBoxIconName: 'image/main/chest/boxLevel2' },
    ];
    const queues = [
        { lineBattleChapter: [1, 1], lineCon: 1, lineBox: [1] },
        { lineBattleChapter: [1, 1], lineCon: 0, lineBox: [2] },
    ];
    assert.deepEqual(readTerritoryChapterChests(boxes, queues, 1).map((c) => c.boxId), [1]);
});

test('同一章多条胜利队列按 id 去重升序（每周首胜 + 胜利循环 + 新账号福利）', () => {
    const boxes = [19001, 19002, 19003].map((id) => ({
        cardBoxID: id, cardBoxName: `箱${id}`, cardBoxIconName: `image/main/chest/boxLevel${id - 19000}`,
    }));
    const queues = [
        { lineBattleChapter: [1, 2], lineCon: 1, lineBox: [19002, 19003] },
        { lineBattleChapter: [2, 2], lineCon: 1, lineBox: [19003, 19001, 19002] },
        { lineBattleChapter: [3, 4], lineCon: 1, lineBox: [19001] },
    ];
    assert.deepEqual(readTerritoryChapterChests(boxes, queues, 2).map((c) => c.boxId), [19001, 19002, 19003]);
    assert.deepEqual(readTerritoryChapterChests(boxes, queues, 4).map((c) => c.boxId), [19001], '只剩只覆盖第 4 章的那条队列');
    assert.deepEqual(readTerritoryChapterChests(boxes, queues, 5).map((c) => c.boxId), [], '区间外不串章');
});

test('脏值静默跳过：缺 id / 缺名 / 缺图 / 表缺失都不抛，也不进格子', () => {
    const boxes = [
        { cardBoxID: 0, cardBoxName: '无id', cardBoxIconName: 'image/main/chest/boxLevel1' },
        { cardBoxID: 11, cardBoxName: '  ', cardBoxIconName: 'image/main/chest/boxLevel1' },
        { cardBoxID: 12, cardBoxName: '无图', cardBoxIconName: '' },
        { cardBoxID: 13, cardBoxName: '正常箱', cardBoxIconName: 'image/main/chest/boxLevel9' },
    ];
    const queues = [
        { lineBattleChapter: [1, 1], lineCon: 1, lineBox: [0, 11, 12, 13, 999] },
        { lineBattleChapter: [], lineCon: 1, lineBox: [13] },
    ];
    const chests = readTerritoryChapterChests(boxes, queues, 1);
    assert.deepEqual(chests.map((c) => c.boxId), [13]);
    assert.equal(chests[0].quality, 7, '图标名 9 档夹到品质框上限 7');
    assert.deepEqual(readTerritoryChapterChests(null, null, 1), []);
});

test('品质档夹在 1..7（品质框 7 档：统一复用 frame/common_img_pzk_0N）', () => {
    assert.equal(TERRITORY_CHEST_QUALITY_MAX, 7);
    const boxes = [{ cardBoxID: 21, cardBoxName: '高档箱', cardBoxIconName: 'image/main/chest/boxLevel14' }];
    const queues = [{ lineBattleChapter: [1, 1], lineCon: 1, lineBox: [21] }];
    assert.equal(readTerritoryChapterChests(boxes, queues, 1)[0].quality, 7);
    const noLevel = [{ cardBoxID: 21, cardBoxName: '无档位', cardBoxIconName: 'image/main/chest/plain' }];
    assert.equal(readTerritoryChapterChests(noLevel, queues, 1)[0].quality, 1, '名字里没有 boxLevelN ⇒ 最低档');
});

const site: TerritorySite = {
    id: 'asyncPvp_372',
    type: TERRITORY_SITE_TYPE.AsyncPvp,
    cellId: 372,
    footprint: [372],
    configId: '20001',
    unlock: { requiredCells: [367], combatPower: 0, silverCost: 10, exploreSeconds: 1, staminaCost: 1 },
};

const stage: TerritoryCampaignStage = {
    levelId: 20001,
    chapterId: 1,
    stage: 4,
    mode: 'match',
    isBoss: false,
    enemyTeamIds: [3001],
    enemyTeamCardIds: [[11]],
    opponentCount: 1,
    enemies: [],
    waves: [],
    idleRewards: [],
    idleDesc: '战胜对手获得宝箱',
    staminaCost: 5,
    openGrideTime: 3,
    hpRate: 1,
    attackRate: 1,
};

const build = (overrides: {
    stage?: TerritoryStageOverride; treasureChests?: any;
} = {}) => buildTerritoryPlayerStage({
    site,
    stage: { ...stage, ...overrides.stage },
    pendingFixedResourceCells: new Set<number>(),
    startingBattle: false,
    treasureChests: overrides.treasureChests,
});

type TerritoryStageOverride = Partial<TerritoryCampaignStage>;

test('弹窗：据点描述 = levelInfo.idleDesc，战斗奖励 = 章级宝箱池（原样透传）', () => {
    const chests = readTerritoryChapterChests(BOXES(), QUEUES(), 1);
    const content = build({ treasureChests: chests })!;
    assert.equal(content.description, '战胜对手获得宝箱');
    assert.equal(content.chests.length, 2);
    assert.equal(content.chests[0].name, '普通补给箱');
});

test('弹窗：没配描述 / 没宝箱表 ⇒ 两块各自空着，按钮与费用照常', () => {
    const content = build({ stage: { idleDesc: undefined }, treasureChests: [] })!;
    assert.equal(content.description, '');
    assert.deepEqual(content.chests, []);
    assert.equal(content.fightCaption, '开始战斗');
    assert.equal(content.fightCost, 5);
    assert.equal(content.fightEnabled, true);
});
