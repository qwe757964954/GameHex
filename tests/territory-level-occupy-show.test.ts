import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTerritoryLevelInfo } from '../assets/script/app/territory/application/TerritoryProjection';
import { TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';

/**
 * 「关卡界面 · 占据奖励」的数据来源。
 *
 * 真源是 `PVP-关卡.xlsx` 的「关卡挂机奖励展示」列（`levelInfo.idleRewardShow`）——
 * 2026-12-10 需求：「占据奖励怎么没有读取 pvp 关卡信息中的关卡奖励预览字段」。
 * 这一列能带上硬币之外的信息（`解锁【商店】`），所以有值就原样显示；
 * 没配的关卡仍退回按 `idleRewards` 里的硬币拼的旧文案。
 */

const site: TerritorySite = {
    id: 'stage_2',
    type: TERRITORY_SITE_TYPE.Stage,
    cellId: 9,
    footprint: [9],
    configId: '10002',
    unlock: { requiredCells: [], combatPower: 0, silverCost: 0, exploreSeconds: 0, staminaCost: 0 },
};

const stage: TerritoryCampaignStage = {
    levelId: 10002,
    chapterId: 1,
    stage: 2,
    mode: 'match',
    isBoss: false,
    enemyTeamIds: [2002],
    enemyTeamCardIds: [[11]],
    opponentCount: 1,
    enemies: [],
    waves: [],
    idleRewards: [{ resId: 7, name: '银币', amount: 170, probability: 10000 }],
    staminaCost: 5,
    openGrideTime: 18,
    hpRate: 1,
    attackRate: 1,
};

function occupyOf(overrides: Partial<TerritoryCampaignStage>): string | undefined {
    return buildTerritoryLevelInfo({
        site,
        stage: { ...stage, ...overrides },
        progress: null,
        pendingFixedResourceCells: new Set<number>(),
        startingBattle: false,
    })?.occupy;
}

test('占据奖励优先读表里的「关卡挂机奖励展示」，原样显示（不套【征收】前缀）', () => {
    assert.equal(
        occupyOf({ idleRewardShow: '征收银币+10，解锁【商店】【天赋】' }),
        '征收银币+10，解锁【商店】【天赋】',
        '有 idleRewardShow ⇒ 直接用策划文案，解锁类信息不能被硬币文案顶掉',
    );
});

test('占据奖励：表里的展示文案去掉首尾空白后显示', () => {
    assert.equal(occupyOf({ idleRewardShow: '  征收银币+170  ' }), '征收银币+170');
});

test('占据奖励：没配展示文案 / 空串 ⇒ 退回按硬币拼的旧文案', () => {
    assert.equal(occupyOf({}), '【征收】+170 银币', '缺字段');
    assert.equal(occupyOf({ idleRewardShow: '' }), '【征收】+170 银币', '空串');
    assert.equal(occupyOf({ idleRewardShow: '   ' }), '【征收】+170 银币', '纯空白');
});

test('占据奖励：空表文案且没有硬币奖励 ⇒ 「无」', () => {
    assert.equal(occupyOf({ idleRewards: [] }), '无');
});
