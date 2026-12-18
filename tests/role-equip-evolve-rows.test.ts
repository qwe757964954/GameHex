/**
 * 装备锻造「强化」页属性行（`EquipEvolvePage.renderGrowthData`）的数值口径。
 *
 * ## 为什么值得钉
 *
 * 2026-11-26 截图：0 级强化预览显示「生命百分比：10500 → 10505%」。两处口径一起错才拼出这个数：
 *
 *   · `hpPercent` 已经是百分数（`equipLevel.hpPer` 100 = 1%，Repository 已 /100），页面又 ×100 ⇒ 105 变 10500；
 *   · 右侧「下一级」不是查 `equipLevel[level+1]`，而是页面自己编的 `hpPercent + 0.05`（再 ×100）⇒ 10505。
 *
 * 两处都**不报错**，只是静默显示一个荒谬的数，所以这里两头都钉：
 * 页面按 Repository 给好的 `nextAttack` / `nextHpPercent` 出文案；Repository 的下一级取自 level+1 行。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { ITEM_TABLE } from '../assets/script/core/config/TableNames';
import { NetRequestStatus, toCount, toIdString } from '../assets/script/app/net/RequestGuard';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import * as RoleActions from '../assets/script/app/role/RoleActions';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';
import * as RoleTable from '../assets/script/app/role/RoleTable';
import * as RolePowerTable from '../assets/script/app/role/RolePowerTable';
import * as RoleEquipRedDotTable from '../assets/script/app/role/RoleEquipRedDotTable';
import * as EquipDecomposeTable from '../assets/script/app/role/EquipDecomposeTable';

interface IStubNode {
    active: boolean;
    parent: IStubNode | null;
    setPosition?(x: number, y: number, z?: number): void;
}

interface IStubLabel {
    node: IStubNode;
    string: string;
}

interface IAttrRow {
    name: string;
    cur: string;
    next?: string;
}

interface IAttrItem {
    node: IStubNode;
    rows: IAttrRow[];
    setData(name: string, cur: string, next?: string): void;
}

interface IStubPage {
    currentTab: RoleTypes.EquipEvolveTab;
    currentGrowth: unknown;
    goodsLevelLabel: IStubLabel;
    goodsRankLabel: IStubLabel;
    maxLvLabel: IStubLabel;
    curLvLabel: IStubLabel;
    nextLvLabel: IStubLabel;
    buildBtn: { node: IStubNode };
    buildAllBtn: { node: IStubNode };
    strengthenAttrItems: IAttrItem[];
    strengthenCostItems: Array<{ node: IStubNode; setCost(): void }>;
    renderGrowthData(): void;
}

interface IUpgradeStubPage extends IStubPage {
    qualityNowLabel: IStubLabel;
    qualityNextLabel: IStubLabel;
    qualityMaxLabel: IStubLabel;
    qualityArrowNode: IStubNode;
    upgradeAttrItems: IAttrItem[];
    upgradeCostItems: Array<{ node: IStubNode; setCost(): void }>;
    washCostItems: Array<{ node: IStubNode; setCost(): void }>;
    upBtn: { node: IStubNode };
    washBtn: { node: IStubNode };
}

const node = (): IStubNode => ({ active: true, parent: null });
const label = (): IStubLabel => ({ node: node(), string: '' });

function movableNode(): IStubNode {
    return {
        active: true,
        parent: null,
        setPosition(): void {},
    };
}

function attrItem(): IAttrItem {
    return {
        node: node(),
        rows: [],
        setData(name: string, cur: string, next?: string): void {
            this.rows.push({ name, cur, next });
        },
    };
}

/** 沙箱里造一个只用到强化页字段的 `EquipEvolvePage` 实例。 */
function createStrengthenPage(loadIcon?: (key: string) => Promise<unknown>): IStubPage {
    const { exports, unresolved } = loadTsModule<{ EquipEvolvePage: new () => IStubPage }>(
        'assets/script/app/role/EquipEvolvePage.ts',
        {
            modules: {
                cc: ccStub(),
                '/PopupBase': { PopupBase: class { popupOpenContext = null; isValid = true; } },
                '/AudioMgr': { AudioMgr: { instance: { playSound: async () => true } } },
                '/RedDot': { RedDot: class {} },
                '/EventMgr': { EventMgr: { instance: { on() {}, off() {}, emit() {} } } },
                '/FW': { FW: { showTip() {} } },
                '/ResConst': { GAME_AUDIO: { upgradeSuccess: 'upgradeSuccess' } },
                '/common/UiUpgradeFx': { UiUpgradeFx: class { load() {} play() {} step() {} reset() {} } },
                '/common/UiUpgradeFxTable': { UI_UPGRADE_ANIMATION: { LevelUp: 'shengji', RankUp: 'shengjie', StarUp: 'shengxing' } },
                '/RoleActions': RoleActions,
                '/RoleEvents': { RoleEvent: {} },
                '/NetResult': { NetRequestStatus },
                '/RequestGuard': { NetRequestStatus },
                '/RoleTypes': RoleTypes,
                '/RoleTexts': { ROLE_TEXTS: { equipEmpty: '未装备', equipChanged: '装备已变更', failed: '操作失败', offline: '网络离线' } },
                '/RoleArtLoader': { RoleBagArtKind: { Equip: 'equip' }, loadRoleBagIconSprite: (_kind: unknown, key: string) => loadIcon ? loadIcon(key) : Promise.resolve(null) },
                '/itemdetail/ItemDetailArtLoader': { loadItemIconArt: async () => null },
                '/EquipWashPopup': { EquipWashPopup: { open() {} } },
                '/EquipEvolveAttrItem': { EquipEvolveAttrItem: class {} },
                '/EquipEvolveCostItem': { EquipEvolveCostItem: class {} },
                '/EquipEvolveSlotItem': { EquipEvolveSlotItem: class {} },
            },
        },
    );
    assert.deepEqual(unresolved, [], '漏桩会让用例测空气');

    const page = new exports.EquipEvolvePage();
    page.currentTab = RoleTypes.EquipEvolveTab.Strengthen;
    page.goodsLevelLabel = label();
    page.goodsRankLabel = label();
    page.maxLvLabel = label();
    page.curLvLabel = label();
    page.nextLvLabel = label();
    page.buildBtn = { node: node() };
    page.buildAllBtn = { node: node() };
    page.strengthenAttrItems = [attrItem(), attrItem()];
    page.strengthenCostItems = [];
    return page;
}

/** 升品页：在同一个沙箱实例上补齐升品分支用到的字段。 */
function createUpgradePage(): IUpgradeStubPage {
    const page = createStrengthenPage() as unknown as IUpgradeStubPage;
    page.currentTab = RoleTypes.EquipEvolveTab.Upgrade;
    page.qualityNowLabel = label();
    page.qualityNextLabel = label();
    page.qualityMaxLabel = label();
    page.qualityArrowNode = node();
    page.upgradeAttrItems = [attrItem(), attrItem()];
    page.upgradeCostItems = [];
    page.washCostItems = [];
    page.upBtn = { node: movableNode() };
    page.washBtn = { node: movableNode() };
    return page;
}

test('强化页生命百分比按百分数直出：105 → 115%，不是 10500 → 10505%', () => {
    const page = createStrengthenPage();
    page.currentGrowth = {
        level: 0, rank: 6, attack: 105, hpPercent: 105, nextAttack: 115, nextHpPercent: 115,
        levelCostFacts: [],
    };
    page.renderGrowthData();

    const [attackRow, hpRow] = page.strengthenAttrItems.map(item => item.rows.at(-1));
    assert.deepEqual(attackRow, { name: '全队攻击力：', cur: '+105', next: '+115' });
    assert.deepEqual(hpRow, { name: '生命百分比：', cur: '105', next: '115%' });
});

test('满级 / 表里没有 level+1 行时不显示下一级，也不许回填自造值', () => {
    const page = createStrengthenPage();
    page.currentGrowth = {
        level: 100, rank: 6, attack: 105, hpPercent: 105, nextAttack: undefined, nextHpPercent: undefined,
        levelCostFacts: [],
    };
    page.renderGrowthData();

    const [attackRow, hpRow] = page.strengthenAttrItems.map(item => item.rows.at(-1));
    assert.deepEqual(attackRow, { name: '全队攻击力：', cur: '+105', next: undefined });
    assert.deepEqual(hpRow, { name: '生命百分比：', cur: '105', next: undefined });
});

test('Repository 的下一级取自 equipLevel[level+1]，升品取同等级 + 下一品质档', async () => {
    const repository = loadGrowthRepository();
    const growth = await repository.equipmentGrowth('bag-1', null);
    assert.equal(growth.attack, 150);
    assert.equal(growth.hpPercent, 150);
    assert.equal(growth.nextAttack, 170, '下一级攻击力 = equipLevel[level+1].attack + 当前阶行');
    assert.equal(growth.nextHpPercent, 160, '下一级生命百分比与 hpPercent 同口径（hpPer / 100）');
    assert.equal(growth.nextRankAttack, 160, '升品攻击力 = 当前等级 attack + equipRank 下一品质档');
    assert.equal(growth.nextRankHpPercent, 160, '升品生命百分比与 hpPercent 同口径（hpPer / 100）');
});

test('缺 level+1 行时下一级保持 undefined，不编造数值', async () => {
    const repository = loadGrowthRepository({ missingNextLevel: true });
    const growth = await repository.equipmentGrowth('bag-1', null);
    assert.equal(growth.nextAttack, undefined);
    assert.equal(growth.nextHpPercent, undefined);
});

test('锻造页空部位清掉残留图标，已发出的旧图标回包不得覆盖当前状态', async () => {
    let resolveOld: (frame: unknown) => void = () => {};
    const page = createStrengthenPage(key => new Promise(resolve => {
        if (key === 'old') resolveOld = resolve;
    })) as unknown as Record<string, any>;
    page.currentPartId = 1;
    page.equipName = { string: '' };
    page.goodsIcon = { spriteFrame: 'stale' };
    page.currentGrowth = { name: '旧剑' };
    page.port = { equipParts: () => [{ partId: 1, entry: { iconKey: 'old' } }] };
    page.renderCenterIcon();
    page.currentGrowth = null;
    page.renderCenterIcon();
    assert.equal(page.goodsIcon.spriteFrame, null);
    assert.equal(page.equipName.string, '未装备');
    resolveOld({ name: 'old-frame' });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(page.goodsIcon.spriteFrame, null, '旧部位图标回调必须被当前代次丢弃');
    page.currentGrowth = { name: '空槽' };
    page.port = { equipParts: () => [{ partId: 1, entry: null }] };
    page.goodsIcon.spriteFrame = 'stale';
    page.renderCenterIcon();
    assert.equal(page.goodsIcon.spriteFrame, null, '空部位无 iconKey 时清掉残留图标');
});

test('升品页没有附加词条时仍显示基础属性：攻击力 / 生命百分比 当前 → 下一品质档', () => {
    const page = createUpgradePage();
    page.currentGrowth = {
        level: 7, rank: 1, attack: 24, hpPercent: 24,
        nextRankAttack: 28, nextRankHpPercent: 28,
        effects: [], effectRows: [],
        rarityName: '平凡', nextRarityName: '平凡',
        qualityCostFact: { name: '精炼石', need: 5, owned: 3, iconPath: '' },
        washCostFact: null,
    };
    page.renderGrowthData();

    assert.deepEqual(page.upgradeAttrItems.map(item => item.rows.at(-1)), [
        { name: '全队攻击力：', cur: '+24', next: '+28' },
        { name: '生命百分比：', cur: '24', next: '28%' },
    ]);
    assert.equal(page.qualityNowLabel.string, '平凡');
    assert.equal(page.qualityNextLabel.string, '平凡');
});

test('满品阶时升品基础属性只显示当前值，不显示下一档', () => {
    const page = createUpgradePage();
    page.currentGrowth = {
        level: 7, rank: 1, attack: 24, hpPercent: 24,
        nextRankAttack: undefined, nextRankHpPercent: undefined,
        effects: [], effectRows: [],
        rarityName: '完美', nextRarityName: null,
        qualityCostFact: null, washCostFact: null,
    };
    page.renderGrowthData();

    assert.deepEqual(page.upgradeAttrItems.map(item => item.rows.at(-1)), [
        { name: '全队攻击力：', cur: '+24', next: undefined },
        { name: '生命百分比：', cur: '24', next: undefined },
    ]);
    assert.equal(page.qualityMaxLabel.string, '完美');
});

function loadGrowthRepository(options: { missingNextLevel?: boolean } = {}) {
    const cmd = { resId: 5001, rank: 1, curQuality: 1, tlEffects: [], uniqueId: 7, baseId: 'b-1' };
    const levels: Record<number, Record<string, number>> = {
        0: { equipLevel: 0, attack: 100, hpPer: 10000, gold: 1, drawings: 1 },
        ...(options.missingNextLevel ? {} : { 1: { equipLevel: 1, attack: 120, hpPer: 11000, gold: 1, drawings: 1 } }),
    };
    const ranks: Record<string, Record<string, unknown>> = {
        '1:1': { attack: 50, hpPer: 5000, rarityName: '平凡', cost: 1, libCount: 0 },
        '1:2': { attack: 60, hpPer: 6000, rarityName: '精良', cost: 1, libCount: 0 },
    };
    const items: Record<number, { name: string; icon: string }> = {
        5001: { name: '试炼长剑', icon: '' },
        9001: { name: '图纸', icon: '' },
        9002: { name: '精炼石', icon: '' },
    };
    const { exports, unresolved } = loadTsModule<{ roleRepository: { equipmentGrowth(bagId: string, partId: number | null): Promise<Record<string, any>> } }>(
        'assets/script/app/role/RoleRepository.ts',
        {
            modules: {
                '/RefUtil': {
                    RefUtil: {
                        instance: {
                            getRefAllAsync: async () => [],
                            getRefAsync: async (table: string, _key: unknown, ...args: unknown[]) => {
                                if (table === 'equip') return items[Number(args[0])] ?? null;
                                if (table === 'equipLevel') return levels[Number(args[0])] ?? null;
                                if (table === 'equipRank') return ranks[`${args[0]}:${args[1]}`] ?? null;
                                if (table === 'gameConfig') return { value: 9002 };
                                if (table === ITEM_TABLE) return items[Number(args[0])] ?? null;
                                return null;
                            },
                        },
                    },
                },
                '/CacheMgr': {
                    CacheMgr: {
                        instance: {
                            getCmdEquipItem: () => cmd,
                            getCmdEquipPart: () => undefined,
                            getCmdEquipPage: () => ({ tlCmdEquip: [] }),
                            getTlCmdRole: () => [{ selectEquipPage: 0, gold: 0 }],
                            getTlCmdGem: () => [],
                        },
                    },
                },
                '/RequestGuard': { NetRequestStatus, toCount, toIdString },
                '/RoleGateway': { RoleGateway: class {} },
                '/CardRepository': { cardRepository: {} },
                '/ItemBag': { readItemCounts: () => new Map<string, number>() },
                '/TableNames': { ITEM_TABLE, HEAD_TABLE: 'head' },
                '/RoleTable': RoleTable,
                '/RoleEquipRedDotTable': RoleEquipRedDotTable,
                '/EquipDecomposeTable': EquipDecomposeTable,
                '/RolePowerTable': RolePowerTable,
                '/RoleTexts': { ROLE_TEXTS },
                '/RoleTypes': RoleTypes,
            },
        },
    );
    assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleRepository 的全部依赖');
    return exports.roleRepository;
}
