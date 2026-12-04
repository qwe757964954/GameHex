import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { LoginController } from '../assets/script/app/login/LoginController';
import { LoginIntent, LoginUiEvent, type LoginOutput } from '../assets/script/app/login/LoginEvents';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { createControllerContext } from './helpers/controller-context';

test('LoginPage restores optional status binding, emits intents and fully renders button state', () => {
    class Label { string = ''; color: unknown; node = { active: true }; }
    class Sprite { spriteFrame: unknown = null; node = { active: true }; }
    const status = new Label();
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/login/LoginPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require(name: string) {
        if (name === 'cc') return { _decorator: { ccclass: () => (v: unknown) => v, property: () => () => {} },
            Component: class { node = { getChildByName: () => ({ getComponent: () => status }) }; },
            Button: { EventType: { CLICK: 'click' } }, Label, Sprite, SpriteFrame: class {}, Color: class {},
            EditBox: { InputFlag: { SENSITIVE: 0, PASSWORD: 1 } } };
        if (name === '../common/PanelHeader') return { PanelHeader: class {} };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name === './LoginEvents') return { LoginIntent, LoginUiEvent };
        if (name === './LoginTheme') return { LOGIN_THEME_COLORS: { statusText: {} } };
        if (name === './LoginProtocol') return { ServerStatus: { Recommend: 0, Maintenance: 1, Full: 2, New: 10 } };
        if (name === './ServerSelectItem') return { serverStatusText: () => '流畅' };
        throw new Error(name);
    } });
    const page = new exports.LoginPage();
    const handlers = new Map<string, () => void>();
    const makeBtn = () => ({ interactable: true, on: (_event: string, fn: () => void) => handlers.set('btn', fn), getComponent: function() { return this; }, getComponentInChildren: () => new Label() });
    ['serverButton', 'loginButton', 'registerButton'].forEach((key) => {
        page[key] = makeBtn();
    });
    const hiddenFrame = { name: 'hidden' }, visibleFrame = { name: 'visible' };
    Object.assign(page, { accountInput: { string: '' }, passwordInput: { string: '', inputMode: 0 }, passwordEye: new Sprite(), passwordHiddenFrame: hiddenFrame, passwordVisibleFrame: visibleFrame,
        serverStatusDot: { node: { active: true }, spriteFrame: null }, serverStatusLabel: new Label(), versionLabel: new Label(), serverButtonLabel: new Label(),
        serverDotNormalFrame: { name: 'normal' }, serverDotFullFrame: { name: 'full' }, serverDotMaintenanceFrame: { name: 'maintenance' } });
    const events: any[] = [], owner = {};
    EventMgr.instance.on(LoginUiEvent.Intent, (event, source) => events.push({ ...event, source }), owner);
    try {
        page.onLoad(); assert.equal(page.statusLabel, status);
        page.restoreCredentials({ account: 'a', password: 'secret' }); handlers.get('btn')();
        assert.equal(events.length, 1); assert.equal(events[0].source, undefined); assert.equal(events[0].password, 'secret');
        page.agreementCheck = { active: true };
        page.render({ version: '1', status: 'ready', busy: true, server: null, agreed: false, showPassword: false, platformLoginVisible: false, accountPasswordVisible: true, gmVisible: true, loginButtonText: '登录中…' });
        assert.equal(status.string, 'ready');
        assert.equal(page.passwordEye.spriteFrame, hiddenFrame);
        assert.equal(page.serverStatusLabel.node.active, false);
        assert.equal(page.serverStatusDot.node.active, false);
        assert.equal(page.agreementCheck.active, false);
        page.render({ version: '1', status: 'done', busy: false, server: { serverId: '1', name: '植物1服', serverOpenTime: 0, status: 2 }, agreed: true, showPassword: true, platformLoginVisible: false, accountPasswordVisible: true, gmVisible: true, loginButtonText: '登录' });
        assert.equal(page.agreementCheck.active, true);
        assert.equal(page.serverButtonLabel.string, '植物1服');
        assert.equal(page.serverStatusLabel.string, '流畅');
        assert.deepEqual(page.serverStatusDot.spriteFrame, { name: 'full' });
        assert.equal(page.passwordEye.spriteFrame, visibleFrame);
        page.onToggleAgreement();
        assert.equal(events[events.length - 1].agreed, false);
    } finally { EventMgr.instance.offTarget(owner); }
});

test('login failures only show a tip and leave successful bootstrap status intact', async () => {
    const owner = {}, tips: string[] = [], states: any[] = [];
    const controller = new LoginController(createControllerContext(), {
        service: { servers_: [], selectedServerId_: null, recentServerIds_: [], recentServerId_: null, protocolReady_: true, hasSavedSession_: false,
            restoreAccount: () => ({ account: '', password: '' }), bootstrap: async () => ({ ok: true }),
            restoreAgreement: () => false, saveAgreement() {},
            login: async () => ({ ok: false, reason: '请输入账号和密码' }), register: async () => ({ ok: false }),
            loginWithPlatform: async () => ({ ok: false }), setSelectedServer() {}, dispose() {} },
        config: {
            loadVersion: async () => ({ version: '1', url: '', index: '' })
        },
        clock: {
            schedule: () => () => {}
        },
        channel: { platformLoginVisible: false, gmVisible: true },
    });
    EventMgr.instance.on(LoginUiEvent.Output, (output: LoginOutput, source: object) => {
        if (source !== controller) return;
        if (output.kind === 'render') states.push(output.state);
        else if (output.kind === 'tip') tips.push(output.message);
    }, owner);
    try {
        await controller.start();
        // 先勾选协议
        EventMgr.instance.emit(LoginUiEvent.Intent, { kind: 'toggle-agreement', agreed: true });
        // 再提交空账号密码登录
        EventMgr.instance.emit(LoginUiEvent.Intent, { kind: 'login', account: '', password: '' });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(tips, ['请输入账号和密码']); assert.equal(states[states.length - 1].status, '服务器列表已就绪');
    } finally { EventMgr.instance.offTarget(owner); controller.dispose(); }
});

