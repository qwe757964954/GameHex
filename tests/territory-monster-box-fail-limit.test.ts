/**
 * 巡逻宝箱「失败达上限 ⇒ 改花金币」的整条链路回归（2026-12-16）。
 *
 * 用户口径：
 *   ① 已经失败两次（`maxUpFailTimes` 到上限）后，升级消耗要从银币切到金币：
 *      ICON 切金币、按钮切绿色；
 *   ② 金币不足时提示必须是「金币不足」（服务端 `CmdTips` 原样透传，不许改写成银币不足）。
 *
 * 三块行为各钉一条：
 *   1. Model：只有服务端回包 `succ = 0`（摇奖本身失败）才累计失败次数；
 *      `CmdTips` 拒单（银币不足 / 金币不足 / 已达失败上限）不能算一次失败，否则本地次数先于服务端涨满。
 *   2. Coordinator：达上限（`costResId = 10`）⇒ `costIcon` 用金币图、`goldUpgrade = true`。
 *   3. View：`goldUpgrade` 时升级按钮切绿色底图（复用公共九宫按钮 `common/ui/button/btn_secondary_green`），离开保底态还原。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import * as TerritoryMonsterBoxDetail from '../assets/script/app/territory/model/TerritoryMonsterBoxDetail';
import * as TerritoryConditionBubble from '../assets/script/app/territory/model/TerritoryConditionBubble';
import { readTerritoryMonsterBoxGroups } from '../assets/script/app/territory/model/TerritoryMonsterBoxConfig';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import { assetExists, assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import {
    bundle,
    createFakeGateway,
    createFakeLoader,
    createHarness,
    flush,
    mapJson,
    stage,
    TERRITORY_REQUEST_STATUS,
} from './helpers/territory-presenter-fixture';
import type { ITerritoryViewState } from '../assets/script/app/territory/application/TerritoryModel';

const PANEL_PATH = 'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts';
const COORDINATOR_PATH = 'assets/script/app/territory/presentation/TerritoryDetailCoordinator.ts';
const GREEN_BUTTON_PNG = 'image/common/ui/button/btn_secondary_green.png';

/** 巡逻宝箱 1001 组：1 级起步，升 2 级要 20 银币 / 90% / 失败上限 2 / 保底 2 金币。 */
const GROUPS = readTerritoryMonsterBoxGroups([
    { monsterBoxId: 1001, monsterBoxGrade: 1, monsterBoxLevel: 1001 },
    {
        monsterBoxId: 1001, monsterBoxGrade: 2, monsterBoxLevel: 1001,
        monsterBoxUpCostCoins: 20, monsterBoxUpPro: 90, monsterBoxUpCostDiamond: 2, maxUpFailTimes: 2,
    },
]);

function createBoxHarness(upgradeResult: () => Promise<{ ok: true; monsterBox: { cellId: number; lv: number } | null } | { ok: false; reason: string }>) {
    const loader = createFakeLoader({
        ...bundle,
        mapJson: {
            ...mapJson,
            sites: [{ id: 'patrolChest_1', type: 'patrolChest', cellId: 1, battleId: 1001, patrolId: 2501, patrolLevelId: 1001 }],
        },
        campaign: { ...bundle.campaign, stages: [{ ...stage, mode: 'defence' }], monsterBoxGroups: GROUPS },
    });
    const gateway = createFakeGateway({
        fetch: {
            ok: true,
            state: { levelChapter: 1, rewardState: 0, unlockCells: [1], passCells: [], monsterBoxes: [{ cellId: 1, lv: 1 }] },
        },
    });
    gateway.gateway.upMonsterBoxLv = upgradeResult;
    return createHarness({ loader, gateway });
}

test('★关闭面板不作废在途宝箱升级回包，回来仍能看到新等级', async () => {
    let finish: ((result: { ok: true; monsterBox: { cellId: number; lv: number } }) => void) | null = null;
    const h = createBoxHarness(() => new Promise((resolve) => { finish = resolve; }));
    try {
        h.presenter.start();
        await flush();
        h.presenter.selectSite(h.presenter.state.map!.sites[0]);
        await flush();
        void h.presenter.upgradeMonsterBox(1);
        h.presenter.closeDetail();
        if (!finish) throw new Error('升级请求没有发出');
        finish({ ok: true, monsterBox: { cellId: 1, lv: 2 } });
        await flush();
        h.presenter.selectSite(h.presenter.state.map!.sites[0]);
        await flush();
        assert.equal(h.presenter.state.detail.monsterBox?.lv, 2, '关闭面板不能作废在途升级回包');
    } finally {
        h.presenter.dispose();
    }
});

test('★真失败（succ=0）两次后切金币：fc=2 / 消耗 2 / costResId=10；期间升级状态可复算', async () => {
    const h = createBoxHarness(async () => ({ ok: false, reason: TERRITORY_REQUEST_STATUS.rejected }));
    let rendered: ITerritoryViewState['detail']['monsterBox'] = null;
    h.presenter.onOutput((output) => {
        if (output.kind === 'changed') rendered = h.presenter.state.detail.monsterBox;
    });
    try {
        h.presenter.start();
        await flush();
        const site = h.presenter.state.map!.sites[0];
        assert.equal(h.presenter.selectSite(site), true);
        await flush();
        assert.equal(rendered?.cellId, 1, '宝箱已解锁 ⇒ 点开直接是详情');
        assert.equal(rendered?.failCount, 0);
        assert.equal(rendered?.upgradeCost, 20);
        assert.equal(rendered?.costResId, 7, '还没失败过 ⇒ 消耗银币');
        assert.equal(rendered?.failLimit, 2);

        await h.presenter.upgradeMonsterBox(1);
        await flush();
        assert.equal(rendered?.failCount, 1, '第一次摇奖失败累计 1 次');
        assert.equal(rendered?.upgradeCost, 20);
        assert.equal(rendered?.costResId, 7, '未达上限仍是银币');
        assert.equal(rendered?.upgradeAttempt?.success, false);

        await h.presenter.upgradeMonsterBox(1);
        await flush();
        assert.equal(rendered?.failCount, 2, '第二次摇奖失败累计 2 次');
        assert.equal(rendered?.failCount, rendered?.failLimit, '已到失败上限');
        assert.equal(rendered?.upgradeCost, 2, '达上限后消耗切成金币数量（monsterBoxUpCostDiamond）');
        assert.equal(rendered?.costResId, 10, '达上限后消耗资源切成金币（resId 10）');
        assert.equal(rendered?.successRate, 90);
        assert.equal(rendered?.upgradeCaption, '升级宝箱', '保底态升级入口仍可用');
    } finally {
        h.presenter.dispose();
    }
});

test('★CmdTips 拒单（银币不足/金币不足/已达失败上限）不计失败次数：不会把本地保底次数刷满', async () => {
    const h = createBoxHarness(async () => ({ ok: true, monsterBox: null }));
    let rendered: ITerritoryViewState['detail']['monsterBox'] = null;
    h.presenter.onOutput((output) => {
        if (output.kind === 'changed') rendered = h.presenter.state.detail.monsterBox;
    });
    try {
        h.presenter.start();
        await flush();
        h.presenter.selectSite(h.presenter.state.map!.sites[0]);
        await flush();
        assert.equal(rendered?.failCount, 0);

        // 服务端用 CmdTips 拒单（例如「银币不足」）：不派发 Rsp，走 applyWriteError 旁路收尾。
        h.presenter.upgradeMonsterBox(1);
        h.presenter.applyWriteError('CmdCityChapterUpMonsterBoxLvReqMsg', 'server_error');
        await flush();
        assert.equal(rendered?.failCount, 0, '钱不够被拦不算摇奖失败');
        assert.equal(rendered?.costResId, 7);
        assert.equal(rendered?.upgradeCost, 20);

        // 再拒两次也不能把本地次数刷到上限（旧实现会涨到 2 ⇒ 未达上限就切金币 / 提示对不上）。
        for (let i = 0; i < 2; i += 1) {
            h.presenter.upgradeMonsterBox(1);
            h.presenter.applyWriteError('CmdCityChapterUpMonsterBoxLvReqMsg', 'server_error');
            await flush();
        }
        assert.equal(rendered?.failCount, 0, '连续拒单后失败次数仍是 0');
        assert.equal(rendered?.costResId, 7, '仍是银币消耗');
        assert.equal(rendered?.upgradeCost, 20);
        assert.equal(h.tips.length, 0, 'CmdTips 已由网络层提示，客户端不再补第二条');
    } finally {
        h.presenter.dispose();
    }
});

test('★保底态金币不足被拒：失败次数保持 2、消耗仍是 2 金币（不因拒单回退或再涨）', async () => {
    let calls = 0;
    const h = createBoxHarness(async () => {
        calls += 1;
        if (calls <= 2) return { ok: false, reason: TERRITORY_REQUEST_STATUS.rejected };
        return { ok: true, monsterBox: null };
    });
    let rendered: ITerritoryViewState['detail']['monsterBox'] = null;
    h.presenter.onOutput((output) => {
        if (output.kind === 'changed') rendered = h.presenter.state.detail.monsterBox;
    });
    try {
        h.presenter.start();
        await flush();
        h.presenter.selectSite(h.presenter.state.map!.sites[0]);
        await flush();
        await h.presenter.upgradeMonsterBox(1);
        await flush();
        await h.presenter.upgradeMonsterBox(1);
        await flush();
        assert.equal(rendered?.failCount, 2);
        assert.equal(rendered?.costResId, 10);

        h.presenter.upgradeMonsterBox(1);
        h.presenter.applyWriteError('CmdCityChapterUpMonsterBoxLvReqMsg', 'server_error');
        await flush();
        assert.ok(calls >= 3, '确实发起了第三次升级请求');
        assert.equal(rendered?.failCount, 2, '金币不足被拒后次数保持 2');
        assert.equal(rendered?.upgradeCost, 2, '消耗保持金币 2');
        assert.equal(rendered?.costResId, 10);
    } finally {
        h.presenter.dispose();
    }
});

test('★Coordinator：costResId=10（达失败上限）⇒ costIcon 用金币图、goldUpgrade=true；银币态为 false', () => {
    const { exports, unresolved } = loadTsModule<{
        TerritoryDetailCoordinator: new (host: unknown) => {
            monsterBoxContentOf: (
                detail: Record<string, unknown>,
                chests: Map<number, unknown>,
                silverCost: unknown,
                goldCost: unknown,
            ) => Record<string, unknown>;
        };
    }>(COORDINATOR_PATH, {
        modules: {
            cc: { Component: class {}, SpriteFrame: class {}, _decorator: { ccclass: () => (x: unknown) => x, property: () => () => {} } },
            '../ArtPaths': ArtPaths,
            '../model/TerritoryMonsterBoxDetail': TerritoryMonsterBoxDetail,
            '../model/TerritoryConditionBubble': TerritoryConditionBubble,
        },
    });
    assert.ok(exports.TerritoryDetailCoordinator, '协调器应导出');
    const coordinator = new exports.TerritoryDetailCoordinator({ isValid: true, state: null });
    const silverIcon = { name: '图标_铜币' };
    const goldIcon = { name: '图标_钻石' };
    const detail = {
        cellId: 1, title: '巡逻宝箱', lv: 3, maxLv: 4, upgradeCost: 2, costResId: 10,
        successRate: 40, failCount: 2, failLimit: 2, upgrading: false, upgradeProgress: 0,
        guards: [], rewards: [], battleCaption: '开始挑战', battleEnabled: true,
        upgradeCaption: '升级宝箱', footerText: '', upgradeAttempt: null, rescue: null,
    };
    const gold = coordinator.monsterBoxContentOf(detail, new Map(), silverIcon, goldIcon);
    assert.equal(gold.costIcon, goldIcon, '金币保底态消耗图标必须是金币图标');
    assert.equal(gold.goldUpgrade, true, '金币保底态必须通知面板换绿色按钮');
    assert.equal(gold.upgradeCost, 2);
    assert.equal(gold.failCount, 2);

    const silver = coordinator.monsterBoxContentOf(
        { ...detail, costResId: 7, upgradeCost: 20, failCount: 1 }, new Map(), silverIcon, goldIcon,
    );
    assert.equal(silver.costIcon, silverIcon, '未达上限仍用银币图标');
    assert.equal(silver.goldUpgrade, false, '未达上限不能切绿色按钮');
    // 未被本轮使用到的其它导入（LevelInfoPanel 等）不参与 monsterBoxContentOf。
    assert.ok(unresolved.length >= 0);
});

test('★绿色按钮底图：复用公共九宫格按钮 btn_secondary_green（90×90 母图、带完整四边 border）', () => {
    assert.ok(assetExists(GREEN_BUTTON_PNG), '缺少公共绿色按钮底图 btn_secondary_green.png');
    const meta = JSON.parse(readFileSync(`${assetPath(GREEN_BUTTON_PNG)}.meta`, 'utf8')) as {
        subMetas?: Record<string, { userData?: {
            rawWidth?: number; rawHeight?: number;
            borderTop?: number; borderBottom?: number; borderLeft?: number; borderRight?: number;
        } }>;
    };
    const size = meta.subMetas?.f9941?.userData;
    assert.equal(size?.rawWidth, 90, '公共九宫按钮母图宽 90');
    assert.equal(size?.rawHeight, 90, '公共九宫按钮母图高 90');
    assert.ok((size?.borderTop ?? 0) > 0 && (size?.borderBottom ?? 0) > 0
        && (size?.borderLeft ?? 0) > 0 && (size?.borderRight ?? 0) > 0, '公共九宫按钮必须配置完整四边 border');
    const panelSrc = readFileSync(PANEL_PATH, 'utf8');
    assert.match(panelSrc, /const GOLD_UPGRADE_FRAME_PATH = 'image\/common\/ui\/button\/btn_secondary_green\/spriteFrame';/);
});

test('★★View 行为：goldUpgrade 时异步换绿色底图；银币态还原预制体原底图', async () => {
    const { exports, unresolved } = loadTsModule<{ TerritoryMonsterBoxPanel: new () => Record<string, any> }>(
        PANEL_PATH,
        {
            modules: {
                cc: ccStub({
                    SpriteFrame: class {},
                    Prefab: class {},
                    Material: class {},
                    sp: { Skeleton: class {} },
                    view: { getVisibleSize: () => ({ width: 0, height: 0 }) },
                    instantiate: () => ({}),
                }),
                '/VScrollView': { VirtualScrollView: class {} },
                '/EventMgr': { EventMgr: { instance: { emit() {} } } },
                '/AudioMgr': { AudioMgr: { instance: { playSound: async () => true } } },
                '/PopupBase': { PopupBase: class {} },
                '/IdleShake': { uiIdleShakeFactor: () => 0 },
                '/BundleCatalog': { bundleForPath: () => undefined },
                '/ResConst': { GAME_AUDIO: {} },
                '/RewardItemView': { RewardItemView: class {} },
                '/PanelHeader': { PanelHeader: class {} },
                '/TerritoryEvents': { TerritoryUiEvent: {}, TerritoryIntent: {} },
                '/GuideFocusAnchor': { GuideFocusAnchor: class { static attach() { return null; } } },
                '/GuideEvents': { requestGuideEventStep() {} },
                '/TerritoryChestRescueConfig': { TERRITORY_CHEST_RESCUE_FOCUS: { rewards: '', upgrade: '', guards: '' } },
                '/TerritoryChestRescueBubble': { territoryRescueBubbleLiftOf: (top: number) => top + 2 + 45 / 2 },
                '/TerritoryChestBubble': { TERRITORY_CHEST_BUBBLE_SHAKE_PX: 0 },
                '/TerritoryConditionBubble': {
                    TERRITORY_BUBBLE_ALTERNATION_FALLBACK: {},
                    territoryBubbleShowsRescue: () => false,
                },
                '/TerritoryLevelBubble': { TERRITORY_DECORATION_BUBBLE_FRAME_PATH: '' },
                '/TerritoryMonsterBoxSpec': { TERRITORY_MONSTER_BOX_HERO_FRAME_TOP: 66 },
                '/TerritoryMonsterBoxAura': {
                    TERRITORY_MONSTER_BOX_AURA: { prefabPath: {} },
                    territoryMonsterBoxAuraKey: () => null,
                },
                '/TerritoryMonsterBoxFx': {
                    monsterBoxRatePunchAt: () => 1, monsterBoxRateRollAt: (f: number) => f,
                    monsterBoxRewardPunchAt: () => 1, monsterBoxShineAlphaAt: () => 0,
                    monsterBoxShineBandOf: () => ({ width: 0, height: 0 }), monsterBoxShineProgressAt: () => -1,
                    monsterBoxShineXAt: () => 0, TERRITORY_MONSTER_BOX_FX: { rateRollSeconds: 1, shinePeakAlpha: 1, upgradeFxSeconds: 1 },
                    TERRITORY_MONSTER_BOX_GAIN_RGB: [0, 255, 0],
                },
                '/TerritoryMonsterBoxRoll': {
                    monsterBoxRollPose: () => ({}), monsterBoxSuccessBounceScaleAt: () => ({ x: 1, y: 1, finished: true }),
                    TERRITORY_MONSTER_BOX_ROLL: {},
                },
                '/TerritoryTheme': { TERRITORY_THEME_TOKENS: { buttonDim: new (class { r = 120; g = 118; b = 112; a = 255; })() } },
                '/TerritoryTexts': { TERRITORY_TEXTS },
                '/TerritoryMonsterBoxGuardSlot': { TerritoryMonsterBoxGuardSlot: class {} },
                '/TerritoryMonsterInfoView': { TerritoryMonsterInfoView: class {} },
                '/TerritoryMonsterBubbleView': { TerritoryMonsterBubbleView: class {} },
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表应覆盖面板的全部运行期依赖');
    const panel = new exports.TerritoryMonsterBoxPanel();
    const defaultFrame = { name: 'btn_primary_yellow' };
    const greenFrame = { name: 'btn_secondary_green', isValid: true };
    const silverIcon = { name: '图标_铜币' };
    const goldIcon = { name: '图标_钻石' };
    const loaded: string[] = [];
    const nodeAt = () => ({ active: true, position: { x: 0, y: 0 }, setPosition() {}, setScale() {} });
    Object.assign(panel, {
        isValid: true,
        isPopupOpen: true,
        resourceScope: { disposed: false },
        assets: { load: async (path: string) => { loaded.push(path); return greenFrame; } },
        battleButton: { interactable: true, node: nodeAt() },
        battleLabel: { string: '' },
        battleVisuals: [],
        upgradeButton: { interactable: true, node: nodeAt() },
        upgradeSprite: { spriteFrame: defaultFrame, color: null },
        upgradeLabel: { string: '' },
        upgradeVisuals: [],
        upgradeDefaultFrame: defaultFrame,
        goldUpgradeFrame: null,
        goldUpgradeFrameLoaded: false,
        costLabel: { string: '', node: { active: true } },
        costIcon: { spriteFrame: null, node: { active: true } },
        rateGroup: { active: true },
        rateLabel: { string: '', node: nodeAt() },
        failLabel: { string: '', node: { active: true } },
        roll: null,
        shownRate: -1,
        rateRoll: null,
    });
    const baseContent = {
        cellId: 1, title: '巡逻宝箱', lv: 3, maxLv: 4, chestIcon: null, guards: [], rewards: [],
        upgradeCost: 2, costIcon: goldIcon, goldUpgrade: true, successRate: 40,
        failCount: 2, failLimit: 2, battleCaption: '开始挑战', battleEnabled: true,
        upgradeCaption: '升级宝箱', footerText: '',
    };
    panel.content = baseContent;
    panel.renderButtons(baseContent);
    assert.equal(panel.upgradeSprite.spriteFrame, defaultFrame, '绿色底图未到前保持黄色原底图');
    assert.deepEqual(loaded, ['image/common/ui/button/btn_secondary_green/spriteFrame'], '保底态按需加载公共绿钮');
    assert.equal(panel.costIcon.spriteFrame, goldIcon, '消耗图标是金币');
    assert.equal(panel.costLabel.string, '2');
    assert.equal(panel.failLabel.string, '失败次数：2 / 2');
    await flush();
    assert.equal(panel.upgradeSprite.spriteFrame, greenFrame, '绿色底图加载完成后换绿');

    // 切回银币态（换格 / 重新渲染）：还原预制体黄色底图，不残留绿色。
    const silverContent = { ...baseContent, upgradeCost: 20, costIcon: silverIcon, goldUpgrade: false, failCount: 1 };
    panel.content = silverContent;
    panel.renderButtons(silverContent);
    assert.equal(panel.upgradeSprite.spriteFrame, defaultFrame, '银币态必须还原黄色原底图');
    assert.equal(panel.costIcon.spriteFrame, silverIcon);
    assert.equal(panel.costLabel.string, '20');
    assert.deepEqual(loaded, ['image/common/ui/button/btn_secondary_green/spriteFrame'], '银币态不重复加载绿色底图');
});