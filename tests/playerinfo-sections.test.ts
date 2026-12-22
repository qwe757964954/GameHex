import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus } from '../assets/script/app/net/RequestGuard';
import { PLAYER_INFO_TEXTS } from '../assets/script/app/playerinfo/PlayerInfoTexts';
import * as PlayerInfoTable from '../assets/script/app/playerinfo/PlayerInfoTable';

const ROOT = 'assets/script/app/playerinfo';

class FakeNode {
    active = true;
    listeners: Array<{ type: string; callback: (...args: any[]) => void; target: unknown; useCapture: boolean }> = [];

    on(type: string, callback: (...args: any[]) => void, target?: unknown, useCapture = false): void {
        this.listeners.push({ type, callback, target, useCapture });
    }

    off(type: string, callback: (...args: any[]) => void, target?: unknown, useCapture = false): void {
        const index = this.listeners.findIndex(
            (item) => item.type === type && item.callback === callback && item.target === target && item.useCapture === useCapture,
        );
        if (index >= 0) this.listeners.splice(index, 1);
    }

    emit(type: string, ...args: any[]): void {
        for (const listener of this.listeners.filter((item) => item.type === type && !item.useCapture)) {
            listener.callback.call(listener.target, ...args);
        }
    }
}

class FakeEditBox {
    node = new FakeNode();
    string = '';
}

function makeCc(): Record<string, unknown> {
    return ccStub({
        Button: class { static EventType = { CLICK: 'click' }; },
        EditBox: class { static EventType = { EDITING_DID_ENDED: 'editing-did-ended' }; },
    });
}

function makeAudioMgr(): any {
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

function loadSection<T>(file: string, extraModules: Record<string, unknown>): T {
    const { exports, unresolved } = loadTsModule<T>(`${ROOT}/${file}`, {
        modules: {
            cc: makeCc(),
            '/PlayerInfoTable': PlayerInfoTable,
            '/PlayerInfoTexts': { PLAYER_INFO_TEXTS },
            ...extraModules,
        },
    });
    assert.deepEqual(unresolved, [], `${file} 存在未桩模块`);
    return exports;
}

async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

test('★ RenameSection：present 全量刷新按钮/剩余次数/消耗图标与数量', () => {
    const toasts: string[] = [];
    const tips: unknown[] = [];
    const { PlayerInfoRenameSection } = loadSection<{ PlayerInfoRenameSection: new (view: any, host: any) => any }>('PlayerInfoRenameSection.ts', {
        '/Toast': { Toast: { show: (message: string) => toasts.push(message) } },
        '/CommonTips': { CommonTips: { open: async (options: unknown) => { tips.push(options); return null; } } },
        '/RequestGuard': { NetRequestStatus },
    });

    const editBox = new FakeEditBox();
    const freeButton = new FakeNode();
    const paidButton = new FakeNode();
    const costLabel = { string: '' };
    const costIcon = { spriteFrame: null as unknown };
    const tipsLabel = { string: '' };
    const icon = { name: 'coin-icon' };
    const section = new PlayerInfoRenameSection(
        { editBox, freeButton, paidButton, costLabel, costIcon, tipsLabel },
        {
            isAlive: () => true,
            getRepo: () => ({ rename: async () => NetRequestStatus.Ok }),
            getCaller: () => ({}),
            getCurrentName: () => '旧名',
            getCost: () => ({ itemId: 10116, gemCost: 500, coinResId: 10, itemIconPath: '', coinIconPath: '' }),
            onRenamed: async () => undefined,
        },
    );
    section.setCoinIcon(icon);
    section.present('旧名', 2, { itemId: 10116, gemCost: 500, coinResId: 10, itemIconPath: '', coinIconPath: '' });

    assert.equal(editBox.string, '旧名');
    assert.equal(freeButton.active, true);
    assert.equal(paidButton.active, false);
    assert.equal(tipsLabel.string, `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}2`);
    assert.equal(costLabel.string, 'x500');
    assert.equal(costIcon.spriteFrame, icon);

    section.present('旧名', 0, { itemId: 10116, gemCost: 300, coinResId: 10, itemIconPath: '', coinIconPath: '' });
    assert.equal(freeButton.active, false);
    assert.equal(paidButton.active, true);
    assert.equal(tipsLabel.string, `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}0`);
    assert.equal(costLabel.string, 'x300');
    assert.deepEqual(toasts, []);
    assert.deepEqual(tips, []);
});

test('★ RenameSection：编辑结束清洗非法字符，页面失效时不改输入框', () => {
    const { PlayerInfoRenameSection } = loadSection<{ PlayerInfoRenameSection: new (view: any, host: any) => any }>('PlayerInfoRenameSection.ts', {
        '/Toast': { Toast: { show: () => undefined } },
        '/CommonTips': { CommonTips: { open: async () => null } },
        '/RequestGuard': { NetRequestStatus },
    });
    let alive = true;
    const editBox = new FakeEditBox();
    const section = new PlayerInfoRenameSection(
        {
            editBox,
            freeButton: new FakeNode(),
            paidButton: new FakeNode(),
            costLabel: { string: '' },
            costIcon: { spriteFrame: null },
            tipsLabel: { string: '' },
        },
        {
            isAlive: () => alive,
            getRepo: () => ({ rename: async () => NetRequestStatus.Ok }),
            getCaller: () => ({}),
            getCurrentName: () => '',
            getCost: () => null,
            onRenamed: async () => undefined,
        },
    );
    section.bind();

    editBox.string = ' 新 名@#';
    editBox.node.emit('editing-did-ended');
    assert.equal(editBox.string, '新名');

    alive = false;
    editBox.string = 'A B';
    editBox.node.emit('editing-did-ended');
    assert.equal(editBox.string, 'A B');
});

test('★ RenameSection：免费改名校验、成功重载、离线与失败文案、重复点击拦截', async () => {
    const toasts: string[] = [];
    const calls: Array<{ name: string; caller: unknown }> = [];
    const { PlayerInfoRenameSection } = loadSection<{ PlayerInfoRenameSection: new (view: any, host: any) => any }>('PlayerInfoRenameSection.ts', {
        '/Toast': { Toast: { show: (message: string) => toasts.push(message) } },
        '/CommonTips': { CommonTips: { open: async () => null } },
        '/RequestGuard': { NetRequestStatus },
    });

    let alive = true;
    let result: string = NetRequestStatus.Ok;
    let renamed = 0;
    let pending: Array<() => void> = [];
    const caller = { id: 'caller' };
    const editBox = new FakeEditBox();
    const freeButton = new FakeNode();
    const section = new PlayerInfoRenameSection(
        {
            editBox,
            freeButton,
            paidButton: new FakeNode(),
            costLabel: { string: '' },
            costIcon: { spriteFrame: null },
            tipsLabel: { string: '' },
        },
        {
            isAlive: () => alive,
            getRepo: () => ({
                rename: async (name: string, c: unknown) => {
                    calls.push({ name, caller: c });
                    await new Promise<void>((resolve) => pending.push(resolve));
                    return result;
                },
            }),
            getCaller: () => caller,
            getCurrentName: () => '旧名',
            getCost: () => null,
            onRenamed: async () => { renamed += 1; },
        },
    );
    section.bind();

    editBox.string = '***';
    freeButton.emit('click');
    await flush();
    assert.equal(calls.length, 0);
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.renameEmpty);

    editBox.string = '旧名';
    freeButton.emit('click');
    await flush();
    assert.equal(calls.length, 0);
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.renameSame);

    editBox.string = '新名字';
    freeButton.emit('click');
    freeButton.emit('click');
    await flush();
    assert.equal(calls.length, 1, '在途期间重复点击必须被拦截');
    assert.equal(calls[0].name, '新名字');
    assert.equal(calls[0].caller, caller);
    pending.pop()?.();
    await flush();
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.renameSuccess);
    assert.equal(renamed, 1);

    result = NetRequestStatus.Offline;
    editBox.string = '离线名';
    freeButton.emit('click');
    await flush();
    pending.pop()?.();
    await flush();
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.offlineTip);
    assert.equal(renamed, 1);

    result = NetRequestStatus.Failed;
    editBox.string = '失败名';
    freeButton.emit('click');
    await flush();
    alive = false;
    pending.pop()?.();
    await flush();
    assert.equal(toasts.length, 0, '页面已失效时不应再弹提示');
    alive = true;

    editBox.string = '失败名2';
    freeButton.emit('click');
    await flush();
    pending.pop()?.();
    await flush();
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.renameRequestFailed);
});

test('★ RenameSection：付费改名走确认弹窗，确认后才发请求', async () => {
    const tips: any[] = [];
    const calls: string[] = [];
    const { PlayerInfoRenameSection } = loadSection<{ PlayerInfoRenameSection: new (view: any, host: any) => any }>('PlayerInfoRenameSection.ts', {
        '/Toast': { Toast: { show: () => undefined } },
        '/CommonTips': { CommonTips: { open: async (options: any) => { tips.push(options); return null; } } },
        '/RequestGuard': { NetRequestStatus },
    });
    const editBox = new FakeEditBox();
    const paidButton = new FakeNode();
    const section = new PlayerInfoRenameSection(
        {
            editBox,
            freeButton: new FakeNode(),
            paidButton,
            costLabel: { string: '' },
            costIcon: { spriteFrame: null },
            tipsLabel: { string: '' },
        },
        {
            isAlive: () => true,
            getRepo: () => ({ rename: async (name: string) => { calls.push(name); return NetRequestStatus.Ok; } }),
            getCaller: () => ({}),
            getCurrentName: () => '旧名',
            getCost: () => ({ itemId: 10116, gemCost: 500, coinResId: 10, itemIconPath: '', coinIconPath: '' }),
            onRenamed: async () => undefined,
        },
    );
    section.bind();
    editBox.string = '付费新名';
    paidButton.emit('click');
    await flush();
    assert.equal(tips.length, 1);
    assert.equal(tips[0].userData.content, '本次改名需要花费500钻石，是否确认修改？');
    assert.equal(calls.length, 0);
    tips[0].userData.onSure();
    tips[0].userData.onSure();
    await flush();
    assert.deepEqual(calls, ['付费新名']);
});

test('★ RedeemSection：空码拦截、trim 提交、成功清空、失败文案与在途拦截', async () => {
    const toasts: string[] = [];
    const calls: Array<{ code: string; caller: unknown }> = [];
    const { PlayerInfoRedeemSection } = loadSection<{ PlayerInfoRedeemSection: new (input: any, button: any, host: any) => any }>('PlayerInfoRedeemSection.ts', {
        '/Toast': { Toast: { show: (message: string) => toasts.push(message) } },
        '/RequestGuard': { NetRequestStatus },
    });
    let alive = true;
    let result: string = NetRequestStatus.Ok;
    let pending: Array<() => void> = [];
    const caller = { id: 'page' };
    const editBox = new FakeEditBox();
    const button = new FakeNode();
    const section = new PlayerInfoRedeemSection(editBox, button, {
        isAlive: () => alive,
        getRepo: () => ({
            redeem: async (code: string, c: unknown) => {
                calls.push({ code, caller: c });
                await new Promise<void>((resolve) => pending.push(resolve));
                return result;
            },
        }),
        getCaller: () => caller,
    });
    section.bind();

    editBox.string = '   ';
    button.emit('click');
    await flush();
    assert.equal(calls.length, 0);
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.redeemEmpty);

    editBox.string = '  CODE-1  ';
    button.emit('click');
    button.emit('click');
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].code, 'CODE-1');
    assert.equal(calls[0].caller, caller);
    pending.pop()?.();
    await flush();
    assert.equal(editBox.string, '');
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.redeemSuccess);

    result = NetRequestStatus.Offline;
    editBox.string = 'OFFLINE';
    button.emit('click');
    await flush();
    pending.pop()?.();
    await flush();
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.offlineTip);
    assert.equal(editBox.string, 'OFFLINE');

    result = NetRequestStatus.Failed;
    editBox.string = 'FAILED';
    button.emit('click');
    await flush();
    alive = false;
    pending.pop()?.();
    await flush();
    assert.equal(toasts.length, 0);
    assert.equal(editBox.string, 'FAILED');

    alive = true;
    section.reset();
    button.emit('click');
    await flush();
    pending.pop()?.();
    await flush();
    assert.equal(toasts.pop(), PLAYER_INFO_TEXTS.redeemFailed);
});

test('★ AudioSection：音量/开关全量渲染，开关与滑动条双向更新 AudioMgr', () => {
    const audio = makeAudioMgr();
    const { PlayerInfoAudioSection } = loadSection<{ PlayerInfoAudioSection: new (view: any) => any }>('PlayerInfoAudioSection.ts', {
        '/AudioMgr': { AudioMgr: { instance: audio } },
        '/VolumeSlider': { VolumeSlider: class {} },
    });
    const makeSlider = () => ({
        onChanged: null as ((value: number) => void) | null,
        lastValue: -1,
        lastNotify: null as boolean | null,
        setValue(value: number, notify = false) { this.lastValue = value; this.lastNotify = notify; },
    });
    const nodes = {
        musicSwitch: new FakeNode(),
        musicSwitchOnBg: new FakeNode(),
        musicSwitchOffBg: new FakeNode(),
        musicSwitchOnThumb: new FakeNode(),
        musicSwitchOffThumb: new FakeNode(),
        soundSwitch: new FakeNode(),
        soundSwitchOnBg: new FakeNode(),
        soundSwitchOffBg: new FakeNode(),
        soundSwitchOnThumb: new FakeNode(),
        soundSwitchOffThumb: new FakeNode(),
    };
    const musicSlider = makeSlider();
    const soundSlider = makeSlider();
    const section = new PlayerInfoAudioSection({ ...nodes, musicSlider, soundSlider });
    section.bind();
    section.present();

    assert.equal(nodes.musicSwitchOnBg.active, true);
    assert.equal(nodes.musicSwitchOffBg.active, false);
    assert.equal(nodes.musicSwitchOnThumb.active, true);
    assert.equal(nodes.musicSwitchOffThumb.active, false);
    assert.equal(musicSlider.lastValue, 60);
    assert.equal(musicSlider.lastNotify, false);
    assert.equal(soundSlider.lastValue, 80);
    assert.deepEqual({ ...section.volumes }, { music: 60, sound: 80, musicOn: true, soundOn: true });

    nodes.musicSwitch.emit('click');
    assert.equal(audio.state.music, 0);
    assert.equal(nodes.musicSwitchOnBg.active, false);
    assert.equal(nodes.musicSwitchOffBg.active, true);
    assert.equal(musicSlider.lastValue, 0);
    assert.equal(section.volumes.musicOn, false);

    nodes.musicSwitch.emit('click');
    assert.equal(audio.state.music, 100);
    assert.equal(nodes.musicSwitchOnBg.active, true);

    nodes.soundSwitch.emit('click');
    assert.equal(audio.state.sound, 0);
    assert.equal(nodes.soundSwitchOffBg.active, true);
    assert.equal(soundSlider.lastValue, 0);

    musicSlider.onChanged?.(35);
    assert.equal(audio.state.music, 35);
    assert.equal(musicSlider.lastValue, 35);

    soundSlider.onChanged?.(0);
    assert.equal(audio.state.sound, 0);
    assert.equal(section.volumes.soundOn, false);
});