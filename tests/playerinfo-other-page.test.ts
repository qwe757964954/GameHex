import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus, toIdString } from '../assets/script/app/net/RequestGuard';
import { PLAYER_INFO_TEXTS } from '../assets/script/app/playerinfo/PlayerInfoTexts';
import * as PlayerInfoTable from '../assets/script/app/playerinfo/PlayerInfoTable';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';

class FakeNode {
    active = true;
    listeners: Array<{ type: string; callback: (...args: any[]) => void; target: unknown }> = [];

    on(type: string, callback: (...args: any[]) => void, target?: unknown): void {
        this.listeners.push({ type, callback, target });
    }

    emit(type: string, ...args: any[]): void {
        for (const listener of this.listeners.filter((item) => item.type === type)) {
            listener.callback.call(listener.target, ...args);
        }
    }
}

interface IHarness {
    PageClass: new () => any;
    createPage(): any;
    toasts: string[];
    chatOpens: any[];
    removeCallerCalls: unknown[];
    headFrameCalls: string[];
    headFrame: { id: string };
    repo: any;
    friendRepo: any;
    loadOtherCalls: Array<{ roleId: string; serverId: number; caller: unknown }>;
    friendCalls: Array<{ method: string; args: unknown[] }>;
    setOther(result: any): void;
    setSelfRoleId(id: string): void;
    setFriends(state: { friend?: boolean; black?: boolean; applied?: boolean }): void;
    setFriendResult(method: string, result: string): void;
    makeDeferred(method: string): () => void;
    closeReasons: string[];
    closeHandler: () => void;
}

function makeHarness(): IHarness {
    const toasts: string[] = [];
    const chatOpens: any[] = [];
    const removeCallerCalls: unknown[] = [];
    const headFrameCalls: string[] = [];
    const headFrame = { id: 'frame' };
    const loadOtherCalls: Array<{ roleId: string; serverId: number; caller: unknown }> = [];
    const friendCalls: Array<{ method: string; args: unknown[] }> = [];
    const closeReasons: string[] = [];
    let closeHandler: () => void = () => undefined;
    let otherResult: any = { status: NetRequestStatus.Ok, snapshot: null };
    let selfRoleId = '999';
    let friendState = { friend: false, black: false, applied: false };
    const friendResults: Record<string, string> = {};
    const deferreds: Record<string, Array<() => void>> = {};

    class FakePopupBase {
        isPopupOpen = true;
        node = { isValid: true };
        assets = { load: async (path: string) => `skin-${path}` };

        close(reason: string): void {
            this.isPopupOpen = false;
            closeReasons.push(reason);
        }
    }

    const repo = {
        loadOther: async (roleId: string, serverId: number, caller: unknown) => {
            loadOtherCalls.push({ roleId, serverId, caller });
            return otherResult;
        },
        loadSelf: async () => ({
            isSelf: true, roleId: selfRoleId, roleName: '我', img: 0, platformImg: '', headFrame: 0,
            level: 1, exp: 0, expMax: 0, serverId: 1, serverName: '', power: 0, battleLevel: 0,
            unionName: '', freeRenameCount: 0, equip: [],
        }),
    };

    const friendRepo = {
        load: async () => ({
            friendRows: friendState.friend ? [{ id: '9007199254740993', name: '甲' }] : [],
            blackRows: friendState.black ? [{ id: '9007199254740993', name: '甲' }] : [],
            appliedIds: new Set(friendState.applied ? ['9007199254740993'] : []),
        }),
        remove: async (...args: unknown[]) => {
            friendCalls.push({ method: 'remove', args });
            await new Promise<void>((resolve) => (deferreds.remove ??= []).push(resolve));
            return friendResults.remove ?? NetRequestStatus.Ok;
        },
        apply: async (...args: unknown[]) => {
            friendCalls.push({ method: 'apply', args });
            await new Promise<void>((resolve) => (deferreds.apply ??= []).push(resolve));
            return friendResults.apply ?? NetRequestStatus.Ok;
        },
        black: async (...args: unknown[]) => {
            friendCalls.push({ method: 'black', args });
            await new Promise<void>((resolve) => (deferreds.black ??= []).push(resolve));
            return friendResults.black ?? NetRequestStatus.Ok;
        },
        blackRemove: async (...args: unknown[]) => {
            friendCalls.push({ method: 'blackRemove', args });
            await new Promise<void>((resolve) => (deferreds.blackRemove ??= []).push(resolve));
            return friendResults.blackRemove ?? NetRequestStatus.Ok;
        },
    };

    const cc = ccStub({
        Button: class { static EventType = { CLICK: 'click' }; },
        Label: class {},
        Sprite: class {},
        Node: class {},
        sp: { Skeleton: class {}, SkeletonData: class {} },
    });

    const { exports, unresolved } = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoOtherPage.ts', {
        modules: {
            cc,
            '/PopupBase': { PopupBase: FakePopupBase },
            '/PopupDef': { PopupCloseReason: { Manual: 'manual', CloseButton: 'close-button', Force: 'force' } },
            '/ChatPage': { ChatPage: { open: async (params: unknown) => { chatOpens.push(params); return null; } } },
            '/ChatTable': { ChatChannel: { Private: 'private' } },
            '/Toast': { Toast: { show: (message: string) => toasts.push(message) } },
            '/PanelHeader': { PanelHeader: class {} },
            '/FriendRepository': { friendRepository: friendRepo },
            '/HeadArt': { HeadArt: { loadHeadFrame: async (id: string) => { headFrameCalls.push(id); return headFrame; } } },
            '/GameNet': { GameNet: { instance: { removeCaller: (caller: unknown) => removeCallerCalls.push(caller) } } },
            '/PlayerInfoTable': PlayerInfoTable,
            '/PlayerInfoTexts': { PLAYER_INFO_TEXTS },
            '/RequestGuard': { NetRequestStatus, toIdString },
            '/PlayerInfoRepository': { playerInfoRepository: repo },
            '/RoleArtLoader': {
                RoleBagArtKind: { Equip: 'equip' },
                loadRoleQualityFrame: async (quality: number) => `quality-${quality}`,
                loadRoleBagIconSprite: async (_kind: string, key: string) => `icon-${key}`,
            },
            '/RoleTypes': RoleTypes,
            '/RoleRepository': { roleRepository: { leadSkinModel: async (id: number) => id === 80001 ? 'assassin' : undefined } },
        },
    });
    assert.deepEqual(unresolved, []);

    const createPage = () => {
        const page = new exports.PlayerInfoOtherPage();
        page.header = { bindClose: (handler: () => void) => { closeHandler = handler; } };
        page.headIcon = { spriteFrame: null };
        page.levelBadgeLabel = { string: '' };
        page.nameLabel = { string: '' };
        page.uidLabel = { string: '' };
        page.serverLabel = { string: '' };
        page.attackLabel = { string: '' };
        page.battleLevelLabel = { string: '' };
        page.unionLabel = { string: '' };
        page.modelHost = null;
        page.equipSlots = [new FakeNode(), new FakeNode()];
        page.equipFrames = page.equipSlots.map(() => ({ spriteFrame: null }));
        page.equipIcons = page.equipSlots.map(() => ({ spriteFrame: null, node: { setScale() {} } }));
        page.equipLevels = page.equipSlots.map(() => ({ string: '' }));
        page.gemSprites = Array.from({ length: 2 * RoleTypes.ROLE_GEM_SOCKET_COUNT }, () => ({ spriteFrame: null }));
        page.emptyEquipFrame = 'empty-equip';
        page.emptyGemFrame = 'empty-gem';
        page.filledGemFrame = 'filled-gem';
        page.defaultHeroSkin = 'default-skin';
        page.heroSkeleton = { skeletonData: 'default-skin', setAnimation() {} };
        page.listHost = null;
        page.blackLabel = { string: '' };
        page.friendLabel = { string: '' };
        page.friendPlate = { spriteFrame: null };
        page.friendAddFrame = 'add-friend';
        page.friendPendingFrame = 'pending-friend';
        page.blackButton = new FakeNode();
        page.friendButton = new FakeNode();
        page.chatButton = new FakeNode();
        page.setRepository(repo);
        page.setFriendRepository(friendRepo);
        page.onInit();
        return page;
    };

    return {
        PageClass: exports.PlayerInfoOtherPage,
        createPage,
        toasts,
        chatOpens,
        removeCallerCalls,
        headFrameCalls,
        headFrame,
        repo,
        friendRepo,
        loadOtherCalls,
        friendCalls,
        setOther(result: any) { otherResult = result; },
        setSelfRoleId(id: string) { selfRoleId = id; },
        setFriends(state: { friend?: boolean; black?: boolean; applied?: boolean }) {
            friendState = { friend: !!state.friend, black: !!state.black, applied: !!state.applied };
        },
        setFriendResult(method: string, result: string) { friendResults[method] = result; },
        makeDeferred(method: string) {
            return () => {
                const list = deferreds[method] ?? [];
                const next = list.shift();
                next?.();
            };
        },
        closeReasons,
        get closeHandler() { return closeHandler; },
    };
}

function otherSnapshot(extra: Record<string, unknown> = {}): any {
    return {
        isSelf: false,
        roleId: '9007199254740993',
        roleName: '甲',
        img: 0,
        platformImg: '',
        headFrame: 0,
        level: 12,
        exp: 0,
        expMax: 0,
        serverId: 3002,
        serverName: '',
        power: 2656,
        battleLevel: 66,
        unionName: '盟',
        freeRenameCount: 0,
        equip: [],
        ...extra,
    };
}

async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

test('★ onOpen：loadOther 挂 caller，img=0 不查头像图，资料与好友态全量渲染', async () => {
    const h = makeHarness();
    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot() });
    h.setFriends({ friend: true });
    const page = h.createPage();
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });

    assert.equal(h.loadOtherCalls.length, 1);
    assert.equal(h.loadOtherCalls[0].roleId, '9007199254740993');
    assert.equal(h.loadOtherCalls[0].serverId, 3002);
    assert.equal(h.loadOtherCalls[0].caller, page);
    assert.equal(h.headFrameCalls.length, 0, 'img=0 不应调用 loadHeadFrame');
    assert.equal(page.headIcon.spriteFrame, null);
    assert.equal(page.nameLabel.string, '甲');
    assert.equal(page.levelBadgeLabel.string, '12');
    assert.equal(page.uidLabel.string, '9007199254740993');
    assert.equal(page.serverLabel.string, '');
    assert.equal(page.attackLabel.string, '2656');
    assert.equal(page.battleLevelLabel.string, '66');
    assert.equal(page.unionLabel.string, '盟');
    assert.equal(page.friendLabel.string, PLAYER_INFO_TEXTS.otherFriendButtonActive);
    assert.equal(page.blackLabel.string, PLAYER_INFO_TEXTS.otherBlackButton);
    assert.equal(page.equipSlots.every((node: FakeNode) => node.active), true);
    assert.deepEqual({ ...page.socialState }, { isFriend: true, isBlack: false, isApplied: false });
    assert.deepEqual(Array.from(page.otherListData), []);
});

test('★ onOpen：img>0 加载头像图；offline/failed 文案与自动关闭；空 roleId 不发请求', async () => {
    const h = makeHarness();
    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot({ img: 70123, skinId: 80001, equip: [{ slot: 1, equipId: 501, icon: 'x', quality: 3, level: 2, gemCount: 1, gemOrders: [3] }] }) });
    const page = h.createPage();
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    assert.deepEqual(h.headFrameCalls, ['70123']);
    assert.equal(page.headIcon.spriteFrame, h.headFrame);
    assert.equal(page.equipOf(1)?.equipId, 501);
    assert.equal(page.equipOf(2), undefined);
    assert.equal(page.equipFrames[0].spriteFrame, 'quality-3');
    assert.equal(page.equipIcons[0].spriteFrame, 'icon-x');
    assert.equal(page.equipLevels[0].string, 'Lv.2');
    assert.deepEqual(page.gemSprites.slice(0, 5).map(gem => gem.spriteFrame), ['empty-gem', 'empty-gem', 'filled-gem', 'empty-gem', 'empty-gem']);
    assert.equal(page.equipFrames[1].spriteFrame, 'empty-equip');
    assert.equal(page.friendPlate.spriteFrame, 'add-friend');
    assert.equal(page.heroSkeleton.skeletonData, 'skin-assassin');

    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot() });
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    assert.equal(page.heroSkeleton.skeletonData, 'default-skin');
    assert.equal(page.equipFrames[0].spriteFrame, 'empty-equip');
    assert.equal(page.equipIcons[0].spriteFrame, null);
    assert.equal(page.equipLevels[0].string, '');

    const offline = h.createPage();
    h.setOther({ status: NetRequestStatus.Offline, snapshot: null });
    await offline.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.offlineTip);
    assert.deepEqual(h.closeReasons.slice(-1), ['manual']);

    const failed = h.createPage();
    h.setOther({ status: NetRequestStatus.Failed, snapshot: null });
    await failed.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherLoadFailed);

    const empty = h.createPage();
    const before = h.loadOtherCalls.length;
    await empty.onOpen({ roleId: '', serverId: 3002 });
    assert.equal(h.loadOtherCalls.length, before);
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherLoadFailed);
});

test('★ onClose：关闭时调用 GameNet.removeCaller 并清空状态', async () => {
    const h = makeHarness();
    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot() });
    h.setFriends({ friend: true, applied: true });
    const page = h.createPage();
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    page.onClose('manual');
    assert.equal(h.removeCallerCalls.includes(page), true);
    assert.deepEqual({ ...page.socialState }, { isFriend: false, isBlack: false, isApplied: false });
    assert.equal(page.snapshot, null);
    assert.equal(page.headFrame, null);
});

test('★ 好友/拉黑操作：挂 caller、结果分支、已申请反馈与在途拦截', async () => {
    const h = makeHarness();
    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot() });
    h.setFriends({ friend: true });
    const page = h.createPage();
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });

    const releaseRemove = h.makeDeferred('remove');
    page.friendButton.emit('click');
    page.friendButton.emit('click');
    await flush();
    assert.equal(h.friendCalls.length, 1, '在途期间重复点击不应重复请求');
    assert.equal(h.friendCalls[0].method, 'remove');
    assert.equal(h.friendCalls[0].args.length, 2);
    assert.deepEqual(Array.from(h.friendCalls[0].args[0] as string[]), ['9007199254740993']);
    assert.equal(h.friendCalls[0].args[1], page);
    const loadsBefore = h.loadOtherCalls.length;
    releaseRemove();
    await flush();
    assert.equal(h.loadOtherCalls.length, loadsBefore + 1, '删好友成功应 reload');

    h.setFriends({ black: true });
    const blackPage = h.createPage();
    await blackPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    blackPage.friendButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherBlackTargetFriend);
    const releaseBlackRemove = h.makeDeferred('blackRemove');
    blackPage.blackButton.emit('click');
    await flush();
    assert.equal(h.friendCalls[1].method, 'blackRemove');
    assert.deepEqual(h.friendCalls[1].args, ['9007199254740993', blackPage]);
    releaseBlackRemove();
    await flush();

    h.setFriends({ applied: true });
    const appliedPage = h.createPage();
    await appliedPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    assert.equal(appliedPage.friendLabel.string, PLAYER_INFO_TEXTS.otherFriendButtonApplied);
    assert.equal(appliedPage.friendPlate.spriteFrame, 'pending-friend');
    const callsBeforeApplied = h.friendCalls.length;
    appliedPage.friendButton.emit('click');
    await flush();
    assert.equal(h.friendCalls.length, callsBeforeApplied);
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherFriendButtonApplied);

    h.setFriends({});
    const applyPage = h.createPage();
    await applyPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    const releaseApply = h.makeDeferred('apply');
    applyPage.friendButton.emit('click');
    await flush();
    assert.equal(h.friendCalls[h.friendCalls.length - 1].method, 'apply');
    assert.deepEqual(h.friendCalls[h.friendCalls.length - 1].args, ['9007199254740993', applyPage]);
    releaseApply();
    await flush();

    h.setFriends({});
    const blackApplyPage = h.createPage();
    await blackApplyPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    const releaseBlack = h.makeDeferred('black');
    blackApplyPage.blackButton.emit('click');
    await flush();
    assert.equal(h.friendCalls[h.friendCalls.length - 1].method, 'black');
    assert.deepEqual(h.friendCalls[h.friendCalls.length - 1].args, ['9007199254740993', blackApplyPage]);
    releaseBlack();
    await flush();

    h.setFriendResult('apply', NetRequestStatus.Failed);
    h.setFriends({});
    const failedPage = h.createPage();
    await failedPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    const releaseFailed = h.makeDeferred('apply');
    const loadsBeforeFailed = h.loadOtherCalls.length;
    failedPage.friendButton.emit('click');
    await flush();
    releaseFailed();
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherActionFailed);
    assert.equal(h.loadOtherCalls.length, loadsBeforeFailed);
});

test('★ 私聊：拦截自己/非好友/已拉黑，好友态关闭当前页后带私聊参数打开 ChatPage', async () => {
    const h = makeHarness();
    h.setOther({ status: NetRequestStatus.Ok, snapshot: otherSnapshot() });
    h.setFriends({ friend: true });
    const page = h.createPage();
    await page.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    page.chatButton.emit('click');
    await flush();
    assert.equal(h.chatOpens.length, 1);
    assert.equal(h.chatOpens[0].userData.channel, 'private');
    assert.equal(h.chatOpens[0].userData.roleId, '9007199254740993');
    assert.deepEqual(h.closeReasons.slice(-1), ['manual']);

    h.setFriends({ friend: true });
    h.setSelfRoleId('9007199254740993');
    const selfPage = h.createPage();
    await selfPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    selfPage.chatButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherNotChatSelf);

    h.setSelfRoleId('999');
    h.setFriends({});
    const strangerPage = h.createPage();
    await strangerPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    strangerPage.chatButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherNotPrivateChat);

    h.setFriends({ friend: true, black: true });
    const blockedPage = h.createPage();
    await blockedPage.onOpen({ roleId: '9007199254740993', serverId: 3002 });
    blockedPage.chatButton.emit('click');
    await flush();
    assert.equal(h.toasts.pop(), PLAYER_INFO_TEXTS.otherNotPrivateChat);
    assert.equal(h.chatOpens.length, 1);
});
