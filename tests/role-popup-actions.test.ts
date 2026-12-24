import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus } from '../assets/script/core/types/NetResult';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { RoleEvent, RoleIntent } from '../assets/script/app/role/RoleEvents';
import { RoleSkinEvent, RoleSkinOutput } from '../assets/script/app/role/RoleSkinEvents';
import { ROLE_TEXTS, rolePartIdByName, rolePartName, roleQualityName } from '../assets/script/app/role/RoleTexts';
import * as RoleActions from '../assets/script/app/role/RoleActions';
import * as MilitiaTypes from '../assets/script/app/role/MilitiaTypes';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import type { IEquipWashPopupOpenParams } from '../assets/script/app/role/EquipWashPopup';
import { PopupSession, type IPopupComposition } from '../assets/script/framework/ui/PopupCompositionHost';

type Status = 'ok' | 'offline' | 'failed';
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

class PopupStub {
    popupOpenContext = {
        cancelled: false,
        onCancel: () => () => {},
    };
    openParams = null;
    close(): void {
        this.popupOpenContext.cancelled = true;
    }
}

function loadPopup<T>(name: string, modules: Record<string, unknown>) {
    const tips: string[] = [];
    const { exports, unresolved } = loadTsModule<Record<string, new () => T>>(
        `assets/script/app/role/${name}.ts`,
        {
            modules: {
                cc: ccStub(),
                '/PopupBase': { PopupBase: PopupStub },
                '/PopupDef': { PopupCloseReason: { Manual: 'manual' } },
                '/EventMgr': { EventMgr },
                '/FW': { FW: { showTip: (text: string) => tips.push(text), playSound: () => undefined } },
                '/RoleEvents': { RoleEvent, RoleIntent },
                '/NetResult': { NetRequestStatus },
                '/RequestGuard': { NetRequestStatus },
                '/RoleTypes': RoleTypes,
                '/MilitiaTypes': MilitiaTypes,
                '/RoleActions': RoleActions,
                '/RoleTexts': { ROLE_TEXTS, rolePartIdByName, rolePartName, roleQualityName },
                '/RoleArtLoader': {},
                '/RewardItemEvents': { REWARD_ITEM_DETAIL_INTENT: {} },
                '/RefEnum': { roleProperty: {} },
                '../itemdetail/ItemDetailArtLoader': {},
                '../common/RedDot': { RedDot: class RedDot {} },
                // 洗炼对比行：默认空桩；真正验行为的用例会把真实组件模块传进来覆盖
                '/EquipWashAttrItem': {},
                // 装备升级 / 强化的成功反馈（2026-11-26）：通用音效 + 屏正中字特效
                '/audio/AudioMgr': { AudioMgr: { instance: { playSound: () => Promise.resolve(true) } } },
                '/ResConst': { GAME_AUDIO: { upgradeSuccess: 'upgradeSuccess' } },
                '/RoleTheme': {
                    ROLE_THEME_COLORS: {
                        white: {}, equipCream: {}, equipInk: {}, equipChipPart: {}, equipChipGreen: {}, equipChipGray: {},
                    },
                    ROLE_EQUIP_QUALITY_COLORS: {},
                },
                '/common/UiUpgradeFx': {
                    UiUpgradeFx: class {
                        load(): void { }
                        play(): boolean { return true; }
                        step(): void { }
                        reset(): void { }
                    },
                },
                '/common/UiUpgradeFxTable': {
                    UI_UPGRADE_ANIMATION: { LevelUp: 'shengji', RankUp: 'shengjie', StarUp: 'shengxing' },
                    UI_UPGRADE_FX_PREFAB: 'ui/territory/TerritoryMonsterBoxUpgradeFx',
                    UI_UPGRADE_FX_SECONDS: 1.12,
                },
                ...modules,
            },
        },
    );
    assert.deepEqual(unresolved, []);
    return { popup: new exports[name](), tips };
}

test('锻造切换部位后，洗炼回包仍使用请求装备及其原词条数值', async () => {
    let respond: (response: CmdEquipWashRspMsg) => void = () => assert.fail('洗炼请求未发出');
    const request = { equipId: 0 };
    const previews: IEquipWashPopupOpenParams[] = [];
    const { popup } = loadPopup<{
        currentGrowth: { baseId: number; name: string; rank: number; level: number; effects: string[]; washValues: number[] };
        port: Record<string, unknown>;
        onWashClick(): Promise<void>;
    }>('EquipEvolvePage', {
        '/EquipWashPopup': { EquipWashPopup: { open: ({ userData }: { userData: IEquipWashPopupOpenParams }) => previews.push(userData) } },
        '/EquipEvolveAttrItem': {},
        '/EquipEvolveCostItem': {},
        '/EquipEvolveSlotItem': {},
    });
    popup.port = {
        equipmentWashAttributes: async (_ids: number[], values: number[]) => values.map(value => String(value)),
        requestEquipWashPreview: (baseId: number, _caller: object, apply: (response: CmdEquipWashRspMsg) => void) => {
            request.equipId = baseId;
            return new Promise<Status>(resolve => {
                respond = response => {
                    apply(response);
                    resolve('ok');
                };
            });
        },
    };
    const helmet = { baseId: 1, name: '头盔', rank: 2, level: 4, effects: ['攻击 +25'], washValues: [25] };
    popup.currentGrowth = helmet;
    const requestPending = popup.onWashClick();
    assert.equal(request.equipId, 1);
    popup.currentGrowth = { ...helmet, baseId: 3, name: '武器', washValues: [70] };
    respond({ equipId: 1, tlLibs: [2] });
    await requestPending;
    assert.equal(previews.length, 1);
    assert.equal(previews[0].equipId, 1);
    assert.equal(previews[0].name, '头盔');
    assert.deepEqual(previews[0].washValues, [25]);

    const { popup: wash } = loadPopup<{
        nameLabel: { string: string };
        qualityLabel: { string: string };
        lvLabel: { string: string };
        onOpen(data: IEquipWashPopupOpenParams): Promise<void>;
        renderAttributeLists(): void;
        newEffects: readonly string[];
    }>('EquipWashPopup', {});
    wash.nameLabel = wash.qualityLabel = wash.lvLabel = { string: '' };
    wash.renderAttributeLists = () => {};
    await wash.onOpen(previews[0]);
    assert.deepEqual(wash.newEffects, ['25']);
});

test('洗炼对比词条写进行组件的 label，空词条整行收起', () => {
    // 行内 `Dot` 自身也是 Label（内容 `●`，20×26），所以词条只能写进 prefab 绑定的 `label`
    // —— 用真实组件跑，避免桩里复制一份 setEffect 把用例测成空气。
    class FakeNode {
        active = true;
    }
    class FakeComponent {
        node = new FakeNode();
    }
    class FakeLabel {
        string = '';
        node = new FakeNode();
    }
    interface IRow {
        label: FakeLabel;
        node: FakeNode;
        setEffect(text: string): void;
    }
    const attrItem = loadTsModule<{ EquipWashAttrItem: new () => IRow }>(
        'assets/script/app/role/EquipWashAttrItem.ts',
        { modules: { cc: ccStub({ Component: FakeComponent, Label: FakeLabel }) } },
    );
    assert.deepEqual(attrItem.unresolved, []);

    const { popup } = loadPopup<{
        oldEffects: readonly string[];
        newEffects: readonly string[];
        nowAttrItems: IRow[];
        nextAttrItems: IRow[];
        renderAttributeLists(): void;
    }>('EquipWashPopup', { '/EquipWashAttrItem': attrItem.exports });

    const makeRow = (): IRow => {
        const row = new attrItem.exports.EquipWashAttrItem();
        row.label = new FakeLabel();
        return row;
    };
    const now = [makeRow(), makeRow(), makeRow(), makeRow()];
    const next = [makeRow(), makeRow(), makeRow(), makeRow()];
    popup.nowAttrItems = now;
    popup.nextAttrItems = next;
    popup.oldEffects = ['攻击 +25', '防御 +10'];
    popup.newEffects = ['攻击 +30'];

    popup.renderAttributeLists();

    assert.deepEqual(now.map(row => row.label.string), ['攻击 +25', '防御 +10', '', '']);
    assert.deepEqual(now.map(row => row.node.active), [true, true, false, false]);
    assert.deepEqual(next.map(row => row.label.string), ['攻击 +30', '', '', '']);
    assert.deepEqual(next.map(row => row.node.active), [true, false, false, false]);
});

test('洗炼弹窗空白关闭按保留原属性提交，提交中重复关闭不重复发包', async () => {
    const calls: Array<[number, boolean, boolean]> = [];
    let finish: (status: Status) => void = () => assert.fail('洗炼确认请求未发出');
    const { popup, tips } = loadPopup<Record<string, any>>('EquipWashPopup', {});
    popup.isValid = true;
    popup.isPopupOpen = true;
    popup.equipId = 3;
    popup.closeBtn = { interactable: true };
    popup.washBtn = { interactable: true };
    popup.cancelBtn = { interactable: true };
    popup.port = {
        confirmEquipWash: (equipId: number, change: boolean, caller: unknown) => {
            calls.push([equipId, change, caller === popup]);
            return new Promise<Status>(resolve => { finish = resolve; });
        },
    };
    assert.equal(popup.canCloseOnBlank(), false);
    assert.deepEqual(calls, [[3, false, true]]);
    assert.equal(popup.closeBtn.interactable, false);
    popup.canCloseOnBlank();
    popup.onCancelClick();
    assert.equal(calls.length, 1, '提交中空白关闭 / 取消不能再发协议');
    finish('ok');
    await tick();
    assert.deepEqual(tips, [ROLE_TEXTS.equipKeepWash]);
    assert.equal(popup.popupOpenContext.cancelled, true);
});

test('装备详情背包装备直接发出分解 / 穿戴意图，不再走二级选择弹窗', () => {
    const { popup } = loadPopup<{ currentBagId: string; onDecomposeClick(): void; onWearClick(): void }>('RoleEquipInfoPopup', {
        '/RoleEquipGemItem': {},
        '/RoleStatRow': {},
    });
    const owner = {};
    const intents: unknown[] = [];
    EventMgr.instance.on(RoleEvent.Intent, (intent: unknown) => intents.push(intent), owner);
    try {
        popup.currentBagId = 'gear-123';
        popup.onDecomposeClick();
        popup.onWearClick();
        assert.deepEqual(intents.map(value => ({ ...value as object })), [
            { kind: 'equip', id: 'gear-123', action: 'decompose' },
            { kind: 'equip', id: 'gear-123', action: 'wear' },
        ]);
    } finally {
        EventMgr.instance.offTarget(owner);
    }
});

test('装备详情按来源切换底部按钮：背包装备显示分解 / 穿戴，已穿戴装备与宝石页仍显示锻造', () => {
    const { popup } = loadPopup<Record<string, any>>('RoleEquipInfoPopup', {
        '/RoleEquipGemItem': {},
        '/RoleStatRow': {},
    });
    const makeNode = () => ({
        active: true,
        pos: [0, 0] as [number, number],
        setPosition(x: number, y: number) { this.pos = [x, y]; },
    });
    const makeLabel = () => ({ string: '', color: null as unknown, enableOutline: false });
    popup.equipViewRoot = makeNode();
    popup.gemViewRoot = makeNode();
    popup.tabEquipActive = makeNode();
    popup.tabGemActive = makeNode();
    popup.tabEquipLabel = makeLabel();
    popup.tabGemLabel = makeLabel();
    popup.tabEquipOutline = makeLabel();
    popup.tabGemOutline = makeLabel();
    popup.btnDestroyGems = { node: makeNode(), interactable: true };
    popup.btnDestroyGemsTitle = makeLabel();
    popup.btnForge = { node: makeNode() };
    popup.btnForgeTitle = makeLabel();
    popup.btnDecompose = { node: makeNode() };
    popup.btnDecomposeTitle = makeLabel();
    popup.btnWear = { node: makeNode() };
    popup.btnWearTitle = makeLabel();

    popup.currentTab = 'equip';
    popup.currentBagId = 'gear-123';
    popup.updateTabDisplay();
    assert.equal(popup.btnForge.node.active, false, '背包装备不再显示「装备操作」按钮');
    assert.equal(popup.btnDecompose.node.active, true);
    assert.equal(popup.btnWear.node.active, true);
    assert.equal(popup.btnDecomposeTitle.string, '分解');
    assert.equal(popup.btnWearTitle.string, '穿戴');
    assert.deepEqual(popup.btnDecompose.node.pos, [-310, -294]);
    assert.deepEqual(popup.btnWear.node.pos, [10, -294]);

    popup.currentBagId = null;
    popup.updateTabDisplay();
    assert.equal(popup.btnForge.node.active, true, '已穿戴装备仍走锻造入口');
    assert.equal(popup.btnForgeTitle.string, '装备锻造');
    assert.equal(popup.btnDecompose.node.active, false);
    assert.equal(popup.btnWear.node.active, false);

    popup.currentTab = 'gem';
    popup.currentBagId = 'gear-123';
    popup.updateTabDisplay();
    assert.equal(popup.btnDestroyGems.node.active, true);
    assert.equal(popup.btnForge.node.active, true);
    assert.equal(popup.btnForgeTitle.string, '前往锻造');
    assert.equal(popup.btnDecompose.node.active, false);
    assert.equal(popup.btnWear.node.active, false);
});

test('装备详情未绑背包装备时不发分解 / 穿戴意图', () => {
    const { popup } = loadPopup<{ currentBagId: string | null; onDecomposeClick(): void; onWearClick(): void }>('RoleEquipInfoPopup', {
        '/RoleEquipGemItem': {},
        '/RoleStatRow': {},
    });
    const owner = {};
    const intents: unknown[] = [];
    EventMgr.instance.on(RoleEvent.Intent, (intent: unknown) => intents.push(intent), owner);
    try {
        popup.currentBagId = null;
        popup.onDecomposeClick();
        popup.onWearClick();
        assert.deepEqual(intents, []);
    } finally {
        EventMgr.instance.offTarget(owner);
    }
});

test('装备详情宝石槽位空槽展示编号与点击提示，已镶嵌展示宝石信息，整行与按钮均可触发', () => {
    const gemMap = new Map([
        ['g-1', { gemId: 'g-1', name: '紫水晶', desc: '攻击 +15%', quality: 4, iconKey: '' }],
    ]);
    const { exports, unresolved } = loadTsModule<{ RoleEquipGemItem: new () => Record<string, any> }>(
        'assets/script/app/role/RoleEquipGemItem.ts',
        {
            modules: {
                cc: ccStub(),
                '/RoleArtLoader': { RoleBagArtKind: { Gem: 'gem' }, loadRoleBagIconSprite: async () => null, loadRoleQualityFrame: async () => null },
                '/RoleTexts': { ROLE_TEXTS, rolePartIdByName, rolePartName, roleQualityName },
            },
        },
    );
    assert.deepEqual(unresolved, []);

    const item = new exports.RoleEquipGemItem();
    item.node = { active: false };
    item.rowButton = { interactable: false };
    item.qualitySprite = { node: { active: true }, spriteFrame: null };
    item.gemSprite = { node: { active: true }, spriteFrame: null };
    item.emptyRing = { active: false };
    item.orderLabel = { string: '' };
    item.nameLabel = { string: '' };
    item.attrLabel = { string: '' };
    item.actionButton = { node: { active: false } };
    item.actionLabel = { string: '' };

    const clicked: number[] = [];
    const findGem = (id: string) => gemMap.get(id) ?? null;
    const emptySocket = { page: 1, equipId: 401113, order: 2, gemId: '' };
    item.setData(emptySocket, (s: { order: number }) => clicked.push(s.order), 2, findGem);
    assert.equal(item.orderLabel.string, '2');
    assert.equal(item.nameLabel.string, '2号插槽');
    assert.equal(item.attrLabel.string, '未镶嵌宝石（点击镶嵌）');
    assert.equal(item.actionLabel.string, '镶嵌');
    assert.equal(item.emptyRing.active, true);
    assert.equal(item.rowButton.interactable, true);
    item.onActionClick();
    assert.deepEqual(clicked, [2]);

    const occupiedSocket = { page: 1, equipId: 401113, order: 3, gemId: 'g-1' };
    item.setData(occupiedSocket, (s: { order: number }) => clicked.push(s.order), 3, findGem);
    assert.equal(item.orderLabel.string, '3');
    assert.equal(item.nameLabel.string, '紫水晶');
    assert.equal(item.attrLabel.string, '攻击 +15%');
    assert.equal(item.actionLabel.string, '替换');
    assert.equal(item.emptyRing.active, false);
    assert.equal(item.qualitySprite.node.active, true);
});

test('装备详情附加属性为空时展示空态卡片，有词条时切回属性行列表', () => {
    const { popup } = loadPopup<Record<string, any>>('RoleEquipInfoPopup', {
        '/RoleEquipGemItem': {},
        '/RoleStatRow': {
            RoleStatTone: { Normal: 'normal', Attack: 'attack', Life: 'life', Defense: 'defense', Gem: 'gem' },
            splitStatLine: (line: string) => ({ key: line.split(' ')[0] ?? '', value: line.split(' ')[1] ?? '' }),
        },
    });
    const calls: Array<{ line: string; tone: string; tag?: string }> = [];
    const makeRow = () => ({
        cleared: false,
        setLine(line: string, tone: string, tag?: string) { calls.push({ line, tone, tag }); },
        clear() { this.cleared = true; },
    });
    popup.extraEmptyCard = { active: false };
    popup.extraRowsRoot = { active: true };
    popup.extraRows = [makeRow(), makeRow(), makeRow(), makeRow()];

    popup.renderExtraRows({ effects: [], gemEffects: [] });
    assert.equal(popup.extraEmptyCard.active, true);
    assert.equal(popup.extraRowsRoot.active, false);

    popup.renderExtraRows({ effects: ['攻击 +10'], gemEffects: ['生命 +5%'] });
    assert.equal(popup.extraEmptyCard.active, false);
    assert.equal(popup.extraRowsRoot.active, true);
    assert.deepEqual(calls, [
        { line: '攻击 +10', tone: 'attack', tag: undefined },
        { line: '生命 +5%', tone: 'gem', tag: '宝石' },
    ]);
});

test('清空宝石首孔失败和部分成功时分别反馈，且停止后续卸下', async () => {
    for (const { outcomes, expected, reloads } of [
        { outcomes: ['offline'], expected: ROLE_TEXTS.offline, reloads: 0 },
        { outcomes: ['ok', 'failed'], expected: ROLE_TEXTS.gemPlanPartiallyCleared, reloads: 1 },
    ]) {
        const orders: number[] = [];
        let loads = 0;
        const { popup, tips } = loadPopup<{
            currentTab: string; currentPartId: number; btnDestroyGems: { interactable: boolean };
            port: Record<string, unknown>;
            onDestroyOrDownClick(): Promise<void>; refresh(): Promise<void>;
        }>('RoleEquipInfoPopup', {
            '/RoleEquipGemItem': {},
            '/RoleStatRow': {},
        });
        popup.port = {
            equipParts: () => [{ partId: 3, sockets: [1, 2, 3].map(order => ({ order, gemId: `gem-${order}` })) }],
            changeGem: async (change: { payload: { order: number } }) => {
                orders.push(change.payload.order);
                return outcomes[orders.length - 1];
            },
            load: async () => { loads++; },
        };
        popup.currentTab = 'gem';
        popup.currentPartId = 3;
        popup.btnDestroyGems = { interactable: true };
        popup.refresh = async () => {};
        await popup.onDestroyOrDownClick();
        assert.deepEqual(orders, outcomes.map((_, index) => index + 1));
        assert.deepEqual(tips, [expected]);
        assert.equal(loads, reloads);
        assert.equal(popup.btnDestroyGems.interactable, true);
    }
});

test('民兵激活连点只提交一次，关闭后忽略迟到结果', async () => {
    const owners: object[] = [];
    let finish: (status: Status) => void = () => assert.fail('升级请求未发出');
    const { popup, tips } = loadPopup<PopupStub & {
        isValid: boolean;
        detail: { activatable: boolean; canAfford: boolean };
        activateButton: { interactable: boolean };
        onActivateClick(): Promise<void>;
    }>('MilitiaTalentPage', {
        '/RoleSkinEvents': {},
        '/VScrollView': {},
        '/RefUtil': {},
        '/ItemDetailArtLoader': {},
        '/MilitiaRepository': {
            militiaRepository: { requestLevelUp: (caller: object) => {
                owners.push(caller);
                return new Promise<Status>(resolve => { finish = resolve; });
            } },
        },
        '/MilitiaTalentOverviewPage': {},
        '/MilitiaTalentItem': {},
        '/MilitiaTalentCostItem': {},
        '/TableNames': {},
    });
    const button = { interactable: true };
    popup.isValid = true;
    popup.activateButton = button;
    popup.detail = { activatable: true, canAfford: true };
    const pending = popup.onActivateClick();
    await popup.onActivateClick();
    assert.equal(owners.length, 1);
    assert.equal(owners[0], popup);
    assert.equal(button.interactable, false);
    popup.close();
    finish('ok');
    await pending;
    assert.deepEqual(tips, []);
});

test('民兵详情快速换选或收起后忽略旧详情图标', async () => {
    const pendingIcons = new Map<string, (frame: string) => void>();
    const { popup } = loadPopup<PopupStub & Record<string, any>>('MilitiaTalentPage', {
        '/RoleSkinEvents': {},
        '/VScrollView': {},
        '/RefUtil': {},
        '/MilitiaRepository': {},
        '/MilitiaTalentOverviewPage': {},
        '/MilitiaTalentItem': {},
        '/MilitiaTalentCostItem': {},
        '/TableNames': {},
        '/RoleArtLoader': {
            loadMilitiaTalentIcon: (key: string) => new Promise<string>(resolve => pendingIcons.set(key, resolve)),
        },
    });
    const detailNode = { active: false };
    const renderedCosts: Array<[string | null, number, number]> = [];
    popup.isValid = true;
    popup.detailOverlay = detailNode;
    popup.detailPlate = { height: 0 };
    popup.renderWaterAndDetail = () => {};
    popup.activateButton = { node: { active: false } };
    popup.skillName = { string: '' };
    popup.skillDesc = { string: '' };
    popup.skillIcon = { spriteFrame: null };
    popup.goldCost = { node: { active: false }, render() {} };
    popup.itemCost = { node: { active: false }, render: (frame: string | null, owned: number, need: number) => renderedCosts.push([frame, owned, need]) };
    popup.loadCostItemIcon = async (id: number) => `cost-${id}`;
    const showInfo = (iconKey: string, itemId: number): Promise<void> => popup.showInfo({
        iconKey, itemId, effectName: iconKey, effectDesc: '', activatable: itemId === 2,
        goldOwned: 0, goldNeed: 0, itemOwned: itemId, itemNeed: 3,
    });

    const first = showInfo('first', 1);
    assert.equal(popup.activateButton.node.active, false);
    const second = showInfo('second', 2);
    pendingIcons.get('second')!('icon-2');
    await second;
    pendingIcons.get('first')!('icon-1');
    await first;
    assert.equal(popup.skillName.string, 'second');
    assert.equal(popup.skillIcon.spriteFrame, 'icon-2');
    assert.deepEqual(renderedCosts.at(-1), ['cost-2', 2, 3]);

    const closing = showInfo('closing', 3);
    popup.hideInfo();
    pendingIcons.get('closing')!('icon-3');
    await closing;
    assert.equal(detailNode.active, false);
    assert.equal(popup.activateButton.node.active, false);
    assert.equal(popup.skillIcon.spriteFrame, null);
    assert.deepEqual(renderedCosts.at(-1), [null, 3, 3]);
});

test('天赋页皮肤入口由弹窗组合处理，关闭会话后解除监听', async () => {
    let opens = 0;
    class SkinPage extends PopupStub {
        static async open(): Promise<SkinPage> {
            opens++;
            return new SkinPage();
        }
    }
    const { popup } = loadPopup<PopupStub & { isPopupOpen: boolean; onSkinClick(): void }>('MilitiaTalentPage', {
        '/VScrollView': {}, '/RefUtil': {}, '/ItemDetailArtLoader': {}, '/MilitiaRepository': {},
        '/MilitiaTalentOverviewPage': {}, '/MilitiaTalentItem': {}, '/MilitiaTalentCostItem': {}, '/TableNames': {},
        '/RoleSkinEvents': { RoleSkinEvent },
    });
    const { exports, unresolved } = loadTsModule<{
        createRoleSkinPopupComposition(context: object, view: PopupStub): IPopupComposition | null;
    }>('assets/script/app/bootstrap/RoleSkinPopupComposition.ts', {
        modules: {
            '/EventMgr': { EventMgr }, '/FW': {}, '/PopupCompositionHost': { PopupSession },
            '/MilitiaTalentPage': { MilitiaTalentPage: popup.constructor }, '/RoleSkinPage': { RoleSkinPage: SkinPage },
            '/RoleSkinController': {}, '/RoleSkinEvents': { RoleSkinEvent, RoleSkinOutput },
        },
    });
    assert.deepEqual(unresolved, []);
    const composition = exports.createRoleSkinPopupComposition({}, popup);
    assert.ok(composition);
    popup.isPopupOpen = true;
    await composition.open(undefined);
    try {
        popup.onSkinClick();
        popup.onSkinClick();
        await tick();
        assert.equal(opens, 1);
        assert.equal(popup.popupOpenContext.cancelled, true);
    } finally {
        composition.dispose();
    }
    popup.onSkinClick();
    await tick();
    assert.equal(opens, 1);
});

