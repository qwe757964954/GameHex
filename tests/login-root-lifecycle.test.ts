import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as PostLoginContract from '../assets/script/app/loading/PostLoginContract';
import * as LoginProtocol from '../assets/script/app/login/LoginProtocol';
import { withTimeout } from '../assets/script/app/net/RequestGuard';
import { LoginStatus } from '../assets/script/app/generated/netProto/CmdInterface';
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve: (value?: unknown) => void = () => {}; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(block = '', storage = new Map<string, string>()) {
    const exports: Record<string, any> = {}, gate = deferred(), calls: string[] = [], writes: string[] = [], owners: object[] = [];
    let reconnect: (() => Promise<unknown>) | null = null;
    let loginStatus = LoginStatus.SUCCESS;
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/login/LoginRoot.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, require(name: string) {
        if (name === 'cc') return { sys: { localStorage: { getItem: (key: string) => storage.get(key) ?? null,
            removeItem: (key: string) => { storage.delete(key); },
            setItem: (key: string, value: string) => { writes.push(key); storage.set(key, value); } } } };
        if (name === '../loading/PostLoginContract') return PostLoginContract;
        if (name === './LoginProtocol') return LoginProtocol;
        if (name === './ProtocolCodec') return { ProtocolCodec: class { validate() { return { hasClientEnvelope: true, hasServerEnvelope: true, hasRoleLogin: true }; } } };
        if (name.endsWith('/CmdInterface')) return { LoginStatus };
        if (name.endsWith('/RequestGuard')) return { withTimeout };
        if (name.endsWith('/RequestRoleMsg')) return { RequestRoleLogin: class { constructor(public params: unknown, public caller: object, public callback: (v: unknown) => void) {} } };
        if (name.endsWith('/CenterPaymentService')) return { CenterPaymentService: { current: { configure() { calls.push('payment'); } } } };
        throw new Error(name);
    } });
    const step = async (name: string, value?: unknown) => { calls.push(name); if (block === name) await gate.promise; return value; };
    const config = { url: 'center', backstageurl: 'backstage', channelCode: 1, channel: 'test' };
    const session = { roleId: 1, time: 1, token: 't', gameSecret: 'secret', gamePaySecret: 'pay', selectServerId: 1, serverAddress: { name: 'One', host: 'localhost', port: 1234 } };
    const root = new exports.LoginRoot();
    root.configureGateway({
        bootstrap: () => step('bootstrap', { background: { gameConfig: config }, servers: [{ serverId: '1', name: 'one', status: 0 }] }),
        loginWithPlatform: () => step('platform', { code: 'code' }),
        loginAccount: () => step('account', { code: 'code' }), queryRecentServers: () => step('recent', { roleServerList: [], recentServerId: 5 }),
        loginServer: () => step('loginServer'), enterServer: () => step('enterServer', session), registerAccount: () => step('register'),
    });
    const net = {
        prepare: () => step('prepare'), connectServer: () => step('connect', true), closeSocket: () => calls.push('close'),
        removeCaller: (owner: object) => { owners.push(owner); calls.push('remove'); },
        sendNow: async (request: any) => { owners.push(request.caller); await step('role'); request.callback({ loginStatus }); return true; },
        configureReconnectLogin: (login: () => Promise<unknown>) => { reconnect = login; calls.push('reconnect'); },
    };
    return { root, net, gate, calls, writes, owners, setLoginStatus: (status: number) => { loginStatus = status; },
        get reconnect() { return reconnect; } };
}
test('login service stops every pending stage after disposal; late bootstrap/register never write state or credentials', async () => {
    for (const stage of ['bootstrap', 'account', 'recent', 'loginServer', 'enterServer', 'prepare', 'connect', 'role', 'register']) {
        const h = fixture(stage);
        if (stage !== 'bootstrap') await h.root.bootstrap();
        const pending = stage === 'bootstrap' ? h.root.bootstrap()
            : stage === 'register' ? h.root.register('a', 'p') : h.root.login('a', 'p', h.net);
        await tick(); assert.equal(h.calls[h.calls.length - 1], stage);
        h.root.dispose(); h.root.dispose(); const count = h.calls.length;
        h.gate.resolve(); const result = await pending;
        assert.equal(result.ok, false, stage); assert.equal(h.calls.length, count, stage);
        assert.deepEqual(h.writes, [], stage);
        if (stage === 'bootstrap') assert.equal(h.root.servers_.length, 0);
    }
});

test('agreement only restores explicit consent and persists both choices across login service instances', () => {
    const storage = new Map<string, string>([['login_session', '{}'], ['account_num', 'saved']]);
    const first = fixture('', storage);
    assert.equal(first.root.restoreAgreement(), false);
    first.root.saveAgreement(true);
    first.root.dispose();
    const second = fixture('', storage);
    assert.equal(second.root.restoreAgreement(), true);
    second.root.saveAgreement(false);
    second.root.dispose();
    assert.equal(fixture('', storage).root.restoreAgreement(), false);
    for (const invalid of ['', '1', 'false', 'corrupt']) {
        storage.set('login_agreed', invalid);
        assert.equal(fixture('', storage).root.restoreAgreement(), false, invalid);
    }
});
test('successful login preserves connection and reconnect owner after controller/service disposal', async () => {
    const h = fixture(); await h.root.bootstrap();
    assert.equal((await h.root.login('a', 'p', h.net)).ok, true);
    assert.equal(h.root.recentServerId_, 5, '登录查询到的最近服 id 要留给选服列表打「上次登录」');
    assert.ok(h.writes.includes('login_session'));
    h.root.dispose(); assert.equal(h.calls.includes('close'), false);
    assert.equal(h.owners[0], h.root);
    assert.equal((await h.reconnect()).ok, true);
    assert.equal(h.owners[h.owners.length - 1], h.net);
});

test('角色重登录只接受明确成功，封禁结束本次会话', async () => {
    const h = fixture();
    await h.root.bootstrap();
    assert.equal((await h.root.login('a', 'p', h.net)).ok, true);
    h.setLoginStatus(0);
    assert.equal((await h.reconnect()).ok, false);
    h.setLoginStatus(LoginStatus.WEI_HU);
    assert.equal((await h.reconnect()).ok, false);
    h.setLoginStatus(LoginStatus.BAN);
    assert.equal((await h.reconnect()).requiresLogin, true);
});

test('存量登录身份只保留展示字段，并回填已保存的账号密码', () => {
    const storage = new Map([['account_num', 'demo'], ['password_num', 'old'], ['login_session', JSON.stringify({
        roleId: '1234567890123456789', selectServerId: 2, token: 'secret', gameSecret: 'secret',
        serverAddress: { name: 'Two', host: 'private' },
    })]]);
    const { root } = fixture('', storage);
    assert.deepEqual({ ...root.restoreAccount() }, { account: 'demo', password: 'old' });
    assert.equal(storage.get('password_num'), 'old');
    assert.deepEqual(JSON.parse(storage.get('login_session') ?? 'null'), {
        roleId: '1234567890123456789', selectServerId: 2, serverAddress: { name: 'Two' },
    });
    storage.set('login_session', JSON.stringify({ roleId: 0, selectServerId: 1, token: 'secret' }));
    root.restoreAccount();
    assert.equal(storage.has('login_session'), false);
    storage.set('login_session', '{bad');
    fixture('', storage).root.restoreAccount();
    assert.equal(storage.has('login_session'), false);
});

test('注册与账号登录默认保存账号密码供重启回填，渠道登录不写账号密码', async () => {
    for (const platform of [false, true]) {
        const storage = new Map<string, string>();
        const { root, net } = fixture('', storage);
        await root.bootstrap();
        root.configurePlatformLogin({ fetchCode: async () => 'dummy' });
        if (!platform) {
            assert.equal((await root.register('demo', 'canary')).ok, true);
            assert.equal(storage.get('account_num'), 'demo');
            assert.equal(storage.get('password_num'), 'canary');
        }
        const result = await (platform ? root.loginWithPlatform(net) : root.login('demo', 'canary', net));
        assert.equal(result.ok, true);
        assert.equal(result.session.token, 't', '活动会话仍可重连');
        assert.deepEqual(JSON.parse(storage.get('login_session') ?? 'null'), {
            roleId: 1, selectServerId: 1, serverAddress: { name: 'One' },
        });
        assert.equal(storage.has('account_num'), !platform);
        assert.equal(storage.has('password_num'), !platform);
        assert.deepEqual({ ...fixture('', storage).root.restoreAccount() },
            platform ? { account: '', password: '' } : { account: 'demo', password: 'canary' });
    }
});
