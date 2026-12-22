import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus, toIdString } from '../assets/script/app/net/RequestGuard';
import { PLAYER_INFO_TEXTS } from '../assets/script/app/playerinfo/PlayerInfoTexts';
import * as PlayerInfoTable from '../assets/script/app/playerinfo/PlayerInfoTable';

class FakeUITransform {
    width: number;
    height: number;
    contentSize: { width: number; height: number };

    constructor(width = 0, height = 0) {
        this.width = width;
        this.height = height;
        this.contentSize = { width, height };
    }

    setContentSize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.contentSize = { width, height };
    }
}

class FakeNode {
    active = true;
    position = { x: 0, y: 0, z: 0 };
    components = new Map<unknown, unknown>();
    listeners: Array<{ type: string; callback: (...args: any[]) => void; target: unknown }> = [];

    constructor() {
        this.components.set(FakeUITransform, new FakeUITransform());
    }

    on(type: string, callback: (...args: any[]) => void, target?: unknown): void {
        this.listeners.push({ type, callback, target });
    }

    off(): void {}

    emit(type: string, ...args: any[]): void {
        for (const listener of this.listeners.filter((item) => item.type === type)) {
            listener.callback.call(listener.target, ...args);
        }
    }

    getComponent(type: unknown): unknown {
        return this.components.get(type) ?? null;
    }
}

class FakeEditBox {
    node = new FakeNode();
    string = '';
}

class StubChangeHeadItem {}

class FakeSlotNode extends FakeNode {
    item = {
        head: null as unknown,
        selected: false,
        locked: false,
        isNew: false,
        setHead(frame: unknown) { this.head = frame; },
        setSelected(selected: boolean) { this.selected = selected; },
        setLocked(locked: boolean) { this.locked = locked; },
        setNew(isNew: boolean) { this.isNew = isNew; },
    };

    getComponent(type: unknown): unknown {
        if (type === StubChangeHeadItem) return this.item;
        return super.getComponent(type);
    }
}

interface IPageHarness {
    PageClass: new () => any;
    createPage(): any;
    repo: any;
    audio: any;
    toasts: string[];
    commonTips: any[];
    headFrameCalls: string[];
    iconCalls: string[];
    removeCallerCalls: unknown[];
    coinIcon: { name: string };
    frames: Record<string, { name: string }>;
    setSelf(snapshot: any): void;
    setHeads(entries: any[]): void;
    setRenameCost(cost: any): void;
    setRenameResult(result: string): void;
    setChangeHeadResult(result: string): void;
    setRedeemResult(result: string): void;
    calls: {
        rename: Array<{ name: string; caller: unknown }>;
        changeHead: Array<{ resId: number; caller: unknown }>;
        redeem: Array<{ code: string; caller: unknown }>;
        loadSelf: number;
        loadHeads: unknown[];
        loadRenameCost: number;
    };
}

function makeAudio(): any {
    const state = { music: 60, sound: 80 };
    return {
        state,
        isMusicOn: () => state.music > 0,
        isSoundOn: () => state.sound > 0,
        getMusicVolume: () => state.music,
        getSoundVolume: () => state.sound,
        setMusicOn: (on: boolean) => { state.music = on ? (state.music > 0 ? state.music : 100) : 0; },
        setSoundOn: (on: boolean) => { state.sound = on ? (state.sound > 0 ? state.sound : 100) : 0; },
        setMusicVolume: (v: number) => { state.music = v; },
        setSoundVolume: (v: number) => { state.sound = v; },
    };
}

function makeHarness(): IPageHarness {
    const toasts: string[] = [];
    const commonTips: any[] = [];
    const headFrameCalls: string[] = [];
    const iconCalls: string[] = [];
    const removeCallerCalls: unknown[] = [];
    const coinIcon = { name: 'coinIcon' };
    const frames: Record<string, { name: string }> = {
        '70001': { name: 'frame70001' },
        '70002': { name: 'frame70002' },
    };
    const audio = makeAudio();
    let selfSnapshot: any = null;
    let headsEntries: any[] = [];
    let renameCost: any = null;
    let renameResult: string = NetRequestStatus.Ok;
    let changeHeadResult: string = NetRequestStatus.Ok;
    let redeemResult: string = NetRequestStatus.Ok;
    const calls = {
        rename: [] as Array<{ name: string; caller: unknown }>,
        changeHead: [] as Array<{ resId: number; caller: unknown }>,
        redeem: [] as Array<{ code: string; caller: unknown }>,
        loadSelf: 0,
        loadHeads: [] as unknown[],
        loadRenameCost: 0,
    };

    const repo = {
        loadSelf: async () => { calls.loadSelf += 1; return selfSnapshot; },
        loadHeads: async (owned: unknown) => { calls.loadHeads.push(owned); return headsEntries; },
        loadRenameCost: async () => { calls.loadRenameCost += 1; return renameCost; },
        rename: async (name: string, caller: unknown) => { calls.rename.push({ name, caller }); return renameResult; },
        changeHead: async (resId: number, caller: unknown) => { calls.changeHead.push({ resId, caller }); return changeHeadResult; },
        redeem: async (code: string, caller: unknown) => { calls.redeem.push({ code, caller }); return redeemResult; },
    };

    const cc = ccStub({
        Node: FakeNode,
        UITransform: FakeUITransform,
        Button: class { static EventType = { CLICK: 'click' }; },
        EditBox: class { static EventType = { EDITING_DID_ENDED: 'editing-did-ended' }; },
        Label: class {},
        Sprite: class {},
    });
    const commonStubs = {
        cc,
        '/Toast': { Toast: { show: (message: string) => toasts.push(message) } },
        '/CommonTips': { CommonTips: { open: async (options: any) => { commonTips.push(options); return null; } } },
        '/RequestGuard': { NetRequestStatus, toIdString },
        '/PlayerInfoTable': PlayerInfoTable,
        '/PlayerInfoTexts': { PLAYER_INFO_TEXTS },
    };

    class StubVolumeSlider {
        onChanged: ((value: number) => void) | null = null;
        lastValue = -1;
        setValue(value: number): void { this.lastValue = value; }
    }
    class StubHeadGridList {}
    class StubPanelHeader {}

    const audioExports = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoAudioSection.ts', {
        modules: {
            ...commonStubs,
            '/AudioMgr': { AudioMgr: { instance: audio } },
            '/VolumeSlider': { VolumeSlider: StubVolumeSlider },
        },
    });
    assert.deepEqual(audioExports.unresolved, []);
    const renameExports = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoRenameSection.ts', { modules: commonStubs });
    assert.deepEqual(renameExports.unresolved, []);
    const redeemExports = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoRedeemSection.ts', { modules: commonStubs });
    assert.deepEqual(redeemExports.unresolved, []);

    class FakePopupBase {
        isPopupOpen = true;
        node = { isValid: true };
        closeReasons: string[] = [];

        close(reason: string): void {
            this.closeReasons.push(reason);
            this.isPopupOpen = false;
        }
    }

    const pageExports = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoPage.ts', {
        modules: {
            ...commonStubs,
            '/CompactNumber': { formatPowerText: (value: number) => String(value) },
            '/PopupBase': { PopupBase: FakePopupBase },
            '/PopupDef': { PopupCloseReason: { Manual: 'manual', CloseButton: 'close-button', Force: 'force' } },
            '/PanelHeader': { PanelHeader: StubPanelHeader },
            '/HeadArt': { HeadArt: { loadHeadFrame: async (id: string) => { headFrameCalls.push(id); return frames[id] ?? null; } } },
            '/ItemDetailArtLoader': { loadItemIconArt: async (path: string) => { iconCalls.push(path); return coinIcon; } },
            '/GameNet': { GameNet: { instance: { removeCaller: (caller: unknown) => removeCallerCalls.push(caller) } } },
            '/ChangeHeadItem': { ChangeHeadItem: StubChangeHeadItem },
            '/HeadGridList': { HeadGridList: StubHeadGridList },
            '/VolumeSlider': { VolumeSlider: StubVolumeSlider },
            '/PlayerInfoAudioSection': { PlayerInfoAudioSection: audioExports.exports.PlayerInfoAudioSection },
            '/PlayerInfoRenameSection': { PlayerInfoRenameSection: renameExports.exports.PlayerInfoRenameSection },
            '/PlayerInfoRedeemSection': { PlayerInfoRedeemSection: redeemExports.exports.PlayerInfoRedeemSection },
            '/PlayerInfoRepository': { playerInfoRepository: repo },
        },
    });
    assert.deepEqual(pageExports.unresolved, []);

    const createPage = () => {
        const page = new pageExports.exports.PlayerInfoPage();
        page.header = { bindClose: () => undefined };
        page.headIcon = { spriteFrame: null };
        page.avatarLevelLabel = { string: '' };
        page.nameInput = new FakeEditBox();
        page.renameFreeButton = new FakeNode();
        page.renamePaidButton = new FakeNode();
        page.renameCostIcon = { spriteFrame: null };
        page.renameCostLabel = { string: '' };
        page.renameTipsLabel = { string: '' };
        page.powerLabel = { string: '' };
        page.levelLabel = { string: '' };
        page.expBg = new FakeNode();
        page.expBg.components.set(FakeUITransform, new FakeUITransform(244, 22));
        page.expFill = new FakeNode();
        page.expFill.position = { x: 2, y: -2, z: 0 };
        page.expFill.components.set(FakeUITransform, new FakeUITransform(120, 18));
        page.expLabel = { string: '' };
        page.uidLabel = { string: '' };
        page.serverLabel = { string: '' };
        const headGrid = {
            renderItem: null as any,
            onItemClick: null as any,
            refreshed: [] as number[],
            refreshList(total: number) { this.refreshed.push(total); },
        };
        page.headGrid = headGrid;
        page.musicSlider = new StubVolumeSlider();
        page.soundSlider = new StubVolumeSlider();
        page.musicSwitch = new FakeNode();
        page.musicSwitchOnBg = new FakeNode();
        page.musicSwitchOffBg = new FakeNode();
        page.musicSwitchOnThumb = new FakeNode();
        page.musicSwitchOffThumb = new FakeNode();
        page.soundSwitch = new FakeNode();
        page.soundSwitchOnBg = new FakeNode();
        page.soundSwitchOffBg = new FakeNode();
        page.soundSwitchOnThumb = new FakeNode();
        page.soundSwitchOffThumb = new FakeNode();
        page.redeemInput = new FakeEditBox();
        page.redeemButton = new FakeNode();
        page.logoutButton = new FakeNode();
        page.onInit();
        page.setRepository(repo);
        return page;
    };

    selfSnapshot = {
        isSelf: true, roleId: '9007199254740993', roleName: '旧名', img: 70001, platformImg: '', headFrame: 0,
        level: 5, exp: 30, expMax: 120, serverId: 2, serverName: '双线1区', power: 12345,
        battleLevel: 0, unionName: '', freeRenameCount: 2, equip: [],
    };
    headsEntries = [
        { id: 70001, icon: 'a', name: 'A', unlocked: true },
        { id: 70002, icon: 'b', name: 'B', unlocked: true },
    ];
    renameCost = { itemId: 10116, gemCost: 500, coinResId: 10, itemIconPath: 'icons/common/icon', coinIconPath: 'icons/resource/coin' };

    return {
        PageClass: pageExports.exports.PlayerInfoPage,
        createPage,
        repo,
        audio,
        toasts,
        commonTips,
        headFrameCalls,
        iconCalls,
        removeCallerCalls,
        coinIcon,
        frames,
        setSelf(snapshot: any) { selfSnapshot = snapshot; },
        setHeads(entries: any[]) { headsEntries = entries; },
        setRenameCost(cost: any) { renameCost = cost; },
        setRenameResult(result: string) { renameResult = result; },
        setChangeHeadResult(result: string) { changeHeadResult = result; },
        setRedeemResult(result: string) { redeemResult = result; },
        calls,
    };
}

async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

test('★ onOpen：加载三路数据与图片，资料/改名/经验条/头像网格全量渲染，探针 getter 可用', async () => {
    const h = makeHarness();
    const page = h.createPage();
    await page.onOpen();

    assert.equal(h.calls.loadSelf, 1);
    assert.equal(h.calls.loadHeads[0], null);
    assert.equal(h.calls.loadRenameCost, 1);
    assert.deepEqual(h.headFrameCalls.slice().sort(), ['70001', '70002']);
    assert.deepEqual(h.iconCalls, ['icons/resource/coin']);
    assert.equal(page.headIcon.spriteFrame, h.frames['70001']);
    assert.equal(page.avatarLevelLabel.string, '5');
    assert.equal(page.powerLabel.string, `${PLAYER_INFO_TEXTS.powerKey}12345`);
    assert.equal(page.levelLabel.string, `${PLAYER_INFO_TEXTS.levelKey}5`);
    assert.equal(page.uidLabel.string, `${PLAYER_INFO_TEXTS.uidKey}9007199254740993`);
    assert.equal(page.serverLabel.string, `${PLAYER_INFO_TEXTS.serverKey}双线1区`);
    assert.equal(page.nameInputText, '旧名');
    assert.equal(page.renameFreeButton.active, true);
    assert.equal(page.renamePaidButton.active, false);
    assert.equal(page.renameTipsLabel.string, `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}2`);
    assert.equal(page.renameCostLabel.string, 'x500');
    assert.equal(page.renameCostIcon.spriteFrame, h.coinIcon);
    assert.equal(page.expLabel.string, '30/120');
    assert.equal(page.expFill.active, true);
    assert.equal(page.expFill.getComponent(FakeUITransform).contentSize.width, 60);
    assert.deepEqual(Array.from(page.headGrid.refreshed), [2]);
    assert.equal(page.selectedHeadId, 70001);
    assert.deepEqual({ ...page.volumes }, { music: 60, sound: 80, musicOn: true, soundOn: true });
    assert.equal(page.musicSlider.lastValue, 60);
    assert.equal(page.soundSlider.lastValue, 80);

    page.redeemInput.string = 'ABC';
    assert.equal(page.redeemCode, 'ABC');

    const slot = new FakeSlotNode();
    page.headGrid.renderItem(slot, 0);
    assert.equal(slot.item.head, h.frames['70001']);
    assert.equal(slot.item.selected, true);
    assert.equal(slot.item.locked, false);
    assert.equal(slot.item.isNew, false);
});

test('★ onOpen：ownedResIds 透传给 loadHeads；refresh() 重新拉取并刷新探针与界面', async () => {
    const h = makeHarness();
    const page = h.createPage();
    const owned = new Set([70002]);
    await page.onOpen({ ownedResIds: owned });
    assert.equal(h.calls.loadHeads[0], owned);

    h.setSelf({
        isSelf: true, roleId: '9007199254740993', roleName: '新名', img: 70002, platformImg: '', headFrame: 0,
        level: 8, exp: 90, expMax: 120, serverId: 2, serverName: '', power: 999, battleLevel: 0,
        unionName: '', freeRenameCount: 0, equip: [],
    });
    h.setRenameCost({ itemId: 10116, gemCost: 300, coinResId: 10, itemIconPath: '', coinIconPath: '' });
    await page.refresh();

    assert.equal(h.calls.loadSelf, 2);
    assert.equal(page.nameInputText, '新名');
    assert.equal(page.selectedHeadId, 70002);
    assert.equal(page.headIcon.spriteFrame, h.frames['70002']);
    assert.equal(page.renameFreeButton.active, false);
    assert.equal(page.renamePaidButton.active, true);
    assert.equal(page.renameTipsLabel.string, `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}0`);
    assert.equal(page.renameCostLabel.string, 'x300');
    assert.equal(page.expLabel.string, '90/120');
    assert.equal(page.expFill.getComponent(FakeUITransform).contentSize.width, 180);
    assert.equal(page.powerLabel.string, `${PLAYER_INFO_TEXTS.powerKey}999`);
});

test('★ 改名接线：免费按钮直发请求并触发 reload；付费按钮经确认弹窗后发请求', async () => {
    const h = makeHarness();
    const page = h.createPage();
    await page.onOpen();

    page.nameInput.string = '新名字';
    page.renameFreeButton.emit('click');
    await flush();
    assert.equal(h.calls.rename.length, 1);
    assert.equal(h.calls.rename[0].name, '新名字');
    assert.equal(h.calls.rename[0].caller, page);
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.renameSuccess);
    assert.equal(h.calls.loadSelf, 2);

    page.nameInput.string = '付费名';
    page.renamePaidButton.emit('click');
    await flush();
    assert.equal(h.commonTips.length, 1);
    assert.equal(h.commonTips[0].userData.content, '本次改名需要花费500钻石，是否确认修改？');
    h.commonTips[0].userData.onSure();
    await flush();
    assert.equal(h.calls.rename.length, 2);
    assert.equal(h.calls.rename[1].name, '付费名');
    assert.equal(h.calls.rename[1].caller, page);

    h.setRenameResult(NetRequestStatus.Failed);
    page.nameInput.string = '失败名';
    page.renameFreeButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.renameRequestFailed);
});

test('★ 兑换码与音量接线：redeemCode 探针、请求挂 caller、开关/滑动条联动 volumes', async () => {
    const h = makeHarness();
    const page = h.createPage();
    await page.onOpen();

    page.redeemInput.string = '  CODE  ';
    assert.equal(page.redeemCode, '  CODE  ');
    page.redeemButton.emit('click');
    await flush();
    assert.equal(h.calls.redeem.length, 1);
    assert.equal(h.calls.redeem[0].code, 'CODE');
    assert.equal(h.calls.redeem[0].caller, page);
    assert.equal(page.redeemInput.string, '');
    assert.equal(page.redeemCode, '');
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.redeemSuccess);

    h.setRedeemResult(NetRequestStatus.Offline);
    page.redeemInput.string = 'OFFLINE';
    page.redeemButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.offlineTip);

    page.musicSwitch.emit('click');
    assert.equal(page.volumes.music, 0);
    assert.equal(page.volumes.musicOn, false);
    assert.equal(page.musicSlider.lastValue, 0);
    assert.equal(page.musicSwitchOffBg.active, true);

    page.musicSwitch.emit('click');
    assert.equal(page.volumes.music, 100);
    assert.equal(page.volumes.musicOn, true);

    page.musicSlider.onChanged?.(35);
    assert.equal(h.audio.state.music, 35);
    assert.equal(page.volumes.music, 35);

    page.soundSlider.onChanged?.(0);
    assert.equal(page.volumes.sound, 0);
    assert.equal(page.volumes.soundOn, false);
    assert.equal(page.soundSwitchOffBg.active, true);

    page.soundSwitch.emit('click');
    assert.equal(page.volumes.sound, 100);
    assert.equal(page.volumes.soundOn, true);
});

test('★ 换头像接线：成功更新 selectedHeadId 与顶部头像，锁定/离线分支提示正确，onClose 取消 caller 并复位', async () => {
    const h = makeHarness();
    const page = h.createPage();
    await page.onOpen();

    page.headGrid.onItemClick(1);
    await flush();
    assert.equal(h.calls.changeHead.length, 1);
    assert.deepEqual(h.calls.changeHead[0], { resId: 70002, caller: page });
    assert.equal(page.selectedHeadId, 70002);
    assert.equal(page.headIcon.spriteFrame, h.frames['70002']);

    h.setChangeHeadResult(NetRequestStatus.Offline);
    page.headGrid.onItemClick(0);
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.offlineTip);
    assert.equal(page.selectedHeadId, 70002);

    h.setHeads([{ id: 70003, icon: 'c', name: 'C', unlocked: false }]);
    h.setSelf({
        isSelf: true, roleId: '9007199254740993', roleName: '旧名', img: 70002, platformImg: '', headFrame: 0,
        level: 5, exp: 0, expMax: 0, serverId: 2, serverName: '', power: 0, battleLevel: 0,
        unionName: '', freeRenameCount: 1, equip: [],
    });
    const lockedPage = h.createPage();
    await lockedPage.onOpen();
    const changeCallsBefore = h.calls.changeHead.length;
    lockedPage.headGrid.onItemClick(0);
    await flush();
    assert.equal(h.calls.changeHead.length, changeCallsBefore);
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.changeHeadLocked);

    page.onClose('manual');
    assert.equal(h.removeCallerCalls.includes(page), true);
    assert.equal(page.selectedHeadId, 0);
    assert.equal(page.nameInputText, '旧名');
});