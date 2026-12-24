/**
 * `monsterBoxRescue`（救援宝箱）表解析与「额外奖励并进奖励排」的行为网。
 *
 * 这张表是**单格**配置：同章四格巡逻宝箱共用一条 `monsterBox` 奖励池，只有这一格要额外
 * 挂气泡 / 引导 / 站主角，并在奖励排多一格「解锁主角」（18001 只是图标的载体）。
 * 所以三条口径都要钉住：
 * · 解析只认 `cellId`、脏行静默丢弃（不能因为一行写错让整章宝箱都不特殊）；
 * · 详情构造把额外奖励并进当前级奖励排，且**不参与**「下一级多给多少」的差值；
 * · `unlockFeature` 命中的格子是**功能解锁标识**，不是掉落（不打标就是真掉落）。
 */
import * as assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
    EMPTY_CHEST_RESCUE_RULES,
    TERRITORY_CHEST_UNLOCK_FEATURE_ICONS,
    chestRescueUnlockIcon,
    readTerritoryChestRescueRules,
    rescueRuleOfCell,
} from '../assets/script/app/territory/model/TerritoryChestRescueConfig';
import { buildTerritoryMonsterBoxDetail } from '../assets/script/app/territory/model/TerritoryMonsterBoxDetail';
import type { ITerritoryMonsterBoxGroup } from '../assets/script/app/territory/model/TerritoryMonsterBoxConfig';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';

const ROW = {
    id: 1,
    cellId: 387,
    monsterBoxId: 1001,
    bubbleText: ' 救救我 ',
    dialogId: 'D14',
    afterDialogId: 'D15',
    heroCardId: 1001,
    addReward: [{ resId: 18001, number: 1, pro: 10000 }],
    unlockFeature: ' hero ',
};

test('解析：按 cellId 建表，文案去空白，额外奖励按 resId 透传', () => {
    const rules = readTerritoryChestRescueRules([ROW]);
    const rule = rescueRuleOfCell(rules, 387);
    assert.ok(rule);
    assert.equal(rule!.bubbleText, '救救我', '气泡文案两端的空白要去掉');
    assert.equal(rule!.dialogId, 'D14');
    assert.equal(rule!.afterDialogId, 'D15');
    assert.equal(rule!.heroCardId, 1001);
    assert.deepEqual(rule!.addRewards, [{ resId: 18001, amount: 1, pro: 10000 }]);
    assert.equal(rule!.unlockFeature, 'hero', '功能解锁标识去空白后透传（不是掉落）');
});

test('解析：cellId 非正 / 重复行 / 全空行都丢弃，不抛', () => {
    const rules = readTerritoryChestRescueRules([
        { cellId: 0, bubbleText: '没有格子' },
        { ...ROW },
        { ...ROW, id: 2, bubbleText: '重复格取首行' },
        { cellId: 999, bubbleText: '', dialogId: '', afterDialogId: '', heroCardId: 0, addReward: [], unlockFeature: '' },
        null,
        'not-a-row',
    ]);
    assert.equal(rules.size, 1, '只有 387 那一行有效');
    assert.equal(rules.get(387)!.bubbleText, '救救我');
});

test('解析：非数组 / 空表 ⇒ 空表，查询任意格都是 null', () => {
    assert.equal(readTerritoryChestRescueRules(null).size, 0);
    assert.equal(readTerritoryChestRescueRules([]).size, 0);
    assert.equal(rescueRuleOfCell(EMPTY_CHEST_RESCUE_RULES, 387), null);
    assert.equal(rescueRuleOfCell(null, 387), null);
});

const SITE = {
    id: 'patrolChest_155',
    type: 'patrolChest',
    cellId: 387,
    footprint: [387],
    configId: 'patrolChest_155',
    battleId: 1001,
} as unknown as TerritorySite;

const GROUP: ITerritoryMonsterBoxGroup = {
    name: '怪物宝箱1-1',
    grades: [
        {
            grade: 1,
            levelId: 60001,
            upCostCoins: 0,
            upCostDiamond: 0,
            upPro: 0,
            maxFailTimes: 0,
            rewards: [{ resId: 10010, amount: 75, pro: 10000 }, { resId: 7, amount: 50, pro: 500 }],
        },
        {
            grade: 2,
            levelId: 60002,
            upCostCoins: 20,
            upCostDiamond: 2,
            upPro: 90,
            maxFailTimes: 99,
            rewards: [{ resId: 10010, amount: 150, pro: 10000 }, { resId: 7, amount: 100, pro: 500 }],
        },
    ],
};

test('详情：救援格的额外奖励并进奖励排，且不产生「下一级多给」的增量', () => {
    const detail = buildTerritoryMonsterBoxDetail({
        site: SITE,
        stage: null,
        group: GROUP,
        lv: 1,
        rescue: {
            id: 1,
            cellId: 387,
            monsterBoxId: 1001,
            bubbleText: '救救我',
            dialogId: 'D14',
            afterDialogId: 'D15',
            heroCardId: 1001,
            addRewards: [{ resId: 18001, amount: 1, pro: 10000 }],
            unlockFeature: 'hero',
        },
    });
    assert.ok(detail);
    const fragment = detail!.rewards.find((reward) => reward.resId === 18001);
    assert.ok(fragment, '主角碎片必须出现在奖励排里');
    // 用户 12-08：只加在**第一位置**（最左侧）—— 排在池子后面会被挤出可视区。
    assert.deepEqual(detail!.rewards.map((reward) => reward.resId), [18001, 10010, 7],
        '救援那一格必须是奖励排的第一个');
    assert.equal(fragment!.amount, 1);
    assert.equal(fragment!.addAmount, 0, '额外奖励只在当前级，不该显示 +N');
    assert.equal(fragment!.ratePercent, 100);
    // 12-09：这一条的图标换成角色头像（见下面「图标」那条用例），其它格仍按 resId 查表。
    assert.equal(fragment!.iconPath, 'image/matching/tx_01');
    assert.equal(detail!.rewards.find((reward) => reward.resId === 7)!.iconPath, undefined);
    // 原有资源格不受影响（数量仍取当前级下限）。
    assert.equal(detail!.rewards.find((reward) => reward.resId === 7)!.amount, 50);
});

test('详情：解锁标识只打在「救援追加、组池里没有」的那一条上，池内资源仍是真掉落', () => {
    const detail = buildTerritoryMonsterBoxDetail({
        site: SITE,
        stage: null,
        group: GROUP,
        lv: 1,
        rescue: {
            id: 1,
            cellId: 387,
            monsterBoxId: 1001,
            bubbleText: '救救我',
            dialogId: 'D14',
            afterDialogId: 'D15',
            heroCardId: 1001,
            // 18001 是解锁载体；7 是池子里本来就有的真掉落 —— 不能被一起标成「解锁」。
            addRewards: [{ resId: 18001, amount: 1, pro: 10000 }, { resId: 7, amount: 50, pro: 10000 }],
            unlockFeature: 'hero',
        },
    });
    assert.ok(detail);
    assert.equal(detail!.rewards.find((reward) => reward.resId === 18001)!.unlockFeature, 'hero');
    assert.equal(detail!.rewards.find((reward) => reward.resId === 7)!.unlockFeature, undefined,
        '组奖励池里已有的资源不给解锁标识（它照旧发放）');
    assert.equal(detail!.rewards.find((reward) => reward.resId === 10010)!.unlockFeature, undefined);
});

test('详情：没配 unlockFeature ⇒ 额外奖励仍按普通奖励显示（不误标成解锁）', () => {
    const detail = buildTerritoryMonsterBoxDetail({
        site: SITE,
        stage: null,
        group: GROUP,
        lv: 1,
        rescue: {
            id: 1,
            cellId: 387,
            monsterBoxId: 1001,
            bubbleText: '',
            dialogId: '',
            afterDialogId: '',
            heroCardId: 0,
            addRewards: [{ resId: 18001, amount: 1, pro: 10000 }],
            unlockFeature: '',
        },
    });
    assert.ok(detail);
    assert.equal(detail!.rewards.find((reward) => reward.resId === 18001)!.unlockFeature, undefined);
    assert.equal(detail!.rewards.find((reward) => reward.resId === 18001)!.iconPath, undefined,
        '没配标识就没有图标覆盖（照旧按 18001 的道具图）');
});

test('详情：没有救援配置 ⇒ 奖励排与原来逐字一致（不凭空多一格）', () => {
    const detail = buildTerritoryMonsterBoxDetail({ site: SITE, stage: null, group: GROUP, lv: 1 });
    assert.ok(detail);
    assert.deepEqual(detail!.rewards.map((reward) => reward.resId), [10010, 7]);
});

// ============================================================
// 图标：解锁主角那条用角色头像（12-09 用户口径）
// ============================================================

test('★★图标：解锁主角那条改用角色头像 tx_01，不用 18001 的道具图', () => {
    // 映射本身：去空白命中、空串与未知标识都退回「按 resId 查表」。
    assert.equal(chestRescueUnlockIcon(' hero '), 'image/matching/tx_01');
    assert.equal(chestRescueUnlockIcon(''), '');
    assert.equal(chestRescueUnlockIcon('unknownFeature'), '');

    const detail = buildTerritoryMonsterBoxDetail({
        site: SITE,
        stage: null,
        group: GROUP,
        lv: 1,
        rescue: {
            id: 1, cellId: 387, monsterBoxId: 1001,
            bubbleText: '救救我', dialogId: 'D14', afterDialogId: 'D15', heroCardId: 1001,
            addRewards: [{ resId: 18001, amount: 1, pro: 10000 }],
            unlockFeature: 'hero',
        },
    });
    assert.ok(detail);
    const fragment = detail!.rewards.find((reward) => reward.resId === 18001)!;
    assert.equal(fragment.iconPath, 'image/matching/tx_01', '救援那条要带图标覆盖');
    assert.equal(detail!.rewards.find((reward) => reward.resId === 10010)!.iconPath, undefined,
        '池子里的资源仍是道具表图标');

    // 🔴 路径必须真的在首包 `resources` 里：`RewardItemView.loadFrame` 不传 `bundle`，
    //    写错（或图只进了战斗分包）只会静默渲染成空图标，不报错。
    for (const icon of [fragment.iconPath!, ...Object.values(TERRITORY_CHEST_UNLOCK_FEATURE_ICONS)]) {
        assert.ok(existsSync(`assets/resources/${icon}.png`), `${icon}.png 不在 assets/resources 下`);
        assert.ok(!icon.endsWith('/spriteFrame'), '映射存目录 + 名，`/spriteFrame` 由 `spriteFramePathOf` 补');
    }
});

test('★真表：巡逻宝箱 1-1 的解锁展示项是 16014 × 1、标识 hero', () => {
    const table = JSON.parse(readFileSync('assets/remoteRef/monsterBoxRescue.json', 'utf8')) as {
        k: string[];
        v: unknown[][];
    };
    const record = Object.fromEntries(table.k.map((key, index) => [key, table.v[0][index]]));
    // 12-14 承载格从 387 迁到 267（地图里两组巡逻宝箱对调了 `battleId`），12-15 曾随
    // 「9 片并列锚点统一到视觉中心」迁到 246，晚间用户裁决全部迁回 267；
    // 2026-12-21 用户再裁决：野怪宝箱从 267 挪到 247（267 只摆女主 +「救救我！」气泡）。
    // 这条断言故意钉「表指向的格子确实还在地图上」—— 下次地图再挪格会先红在这里。
    assert.equal(record.cellId, 247, '第一章那只带模型的巡逻宝箱');
    const map = JSON.parse(readFileSync('assets/resources/config/territory-maps/chapter_01.json', 'utf8')) as {
        sites: { type: string; cellId: number; buildingId?: string }[];
    };
    const site = (map.sites ?? []).find((entry) => entry.cellId === record.cellId);
    assert.equal(site?.type, 'patrolChest', '救援格必须仍是巡逻宝箱站点');
    assert.equal(site?.buildingId, '69021', '承载格要带模型，否则「箱子 + 主角」都没有落脚点');
    const oldSite = (map.sites ?? []).find((entry) => entry.cellId === 267);
    assert.equal(oldSite?.type, 'patrolChest', '267 仍是同一片巡逻区（预告承载格）');
    assert.equal(oldSite?.buildingId, '', '267 不再放宝箱模型（只站女主）');
    assert.equal((oldSite as { patrolId?: number } | undefined)?.patrolId, undefined, '267 不再有野怪锚点');
    assert.equal(record.unlockFeature, 'hero');
    // 用户 12-09：「数量改为 1」。改数量要同步这条用例（面板直接读它显示）。
    assert.deepEqual((record.addReward as { resId: number; number: number }[]).map((item) => [item.resId, item.number]),
        [[16014, 1]]);
    // 267 纯气泡行：只喊「救救我！」，不带开箱 / 对话 / 奖励 / 主角卡（女主走预告卡面 1001）。
    const bubbleOnly = table.v.find((row) => row[table.k.indexOf('cellId')] === 267);
    assert.ok(bubbleOnly, '救援宝箱表缺 267 女主气泡行');
    const bubble = Object.fromEntries(table.k.map((key, index) => [key, bubbleOnly![index]]));
    assert.equal(bubble.bubbleText, '救救我！');
    assert.equal(bubble.dialogId, '');
    assert.equal(bubble.afterDialogId, '');
    assert.equal(bubble.heroCardId, 0);
    assert.equal(bubble.unlockFeature, '');
    assert.deepEqual(bubble.addReward, []);
    assert.equal(bubble.bubbleSeconds, 3);
    assert.equal(bubble.conditionSeconds, 12);
});
