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
import test from 'node:test';

import {
    EMPTY_CHEST_RESCUE_RULES,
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
});

test('详情：没有救援配置 ⇒ 奖励排与原来逐字一致（不凭空多一格）', () => {
    const detail = buildTerritoryMonsterBoxDetail({ site: SITE, stage: null, group: GROUP, lv: 1 });
    assert.ok(detail);
    assert.deepEqual(detail!.rewards.map((reward) => reward.resId), [10010, 7]);
});
