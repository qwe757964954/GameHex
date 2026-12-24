import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';

function createHarness(options: { failPreloadAt?: number } = {}) {
    let scopeReleases = 0;
    let preloadCalls = 0;
    const instances: any[] = [];

    class ProcedureBase {
        assets = {};
        configs = {};
        sessionAssets = { clear() {} };
        network = {};
        host = {};

        releaseResourceScope(): void {
            scopeReleases += 1;
        }

        protected onDestroy(): void {
            this.releaseResourceScope();
        }
    }

    class LoginComposition {
        disposed = 0;
        mounted = 0;
        preloadCount = 0;

        constructor(..._args: unknown[]) {
            instances.push(this);
        }

        async preload(_context: unknown): Promise<void> {
            this.preloadCount += 1;
            preloadCalls += 1;
            if (options.failPreloadAt === preloadCalls) throw new Error('login preload failed');
        }

        mount(): void {
            this.mounted += 1;
        }

        dispose(): void {
            this.disposed += 1;
        }
    }

    const noop = () => {};
    let pvpInfoClears = 0;
    let battleStartClears = 0;
    let battleResultResets = 0;
    const context = {
        exports: {} as { ProcedureLogin: new () => any },
        Error,
        require(name: string) {
            if (name.endsWith('/CenterPaymentService')) return { CenterPaymentService: { current: null } };
            if (name.endsWith('/ProcedureBase')) return { ProcedureBase };
            if (name.endsWith('/LoginComposition')) return { LoginComposition };
            if (name.endsWith('/GuideGateway')) return { resetGuideSessionSync: noop };
            if (name.endsWith('/FriendRepository')) return { friendRepository: { resetSession: noop } };
            if (name.endsWith('/ChatRepository')) return { chatRepository: { reset: noop } };
            if (name.endsWith('/MailRepository')) return { mailRepository: { resetSession: noop } };
            if (name.endsWith('/LimitTimeActRepository')) return { limitTimeActRepository: { reset: noop } };
            if (name.endsWith('/GameViewClickService')) return { resetGameViewClickSession: noop };
            if (name.endsWith('/NewTreasureSession')) return { newTreasureRepository: { resetSession: noop } };
            if (name.endsWith('/PvpInfoService')) return { clearLastPvpInfo: () => { pvpInfoClears += 1; } };
            if (name.endsWith('/BattleStartService')) return { clearLastBattleStart: () => { battleStartClears += 1; } };
            if (name.endsWith('/BattleResultService')) return { BattleResultService: { reset: () => { battleResultResets += 1; } } };
            throw new Error(`unexpected dependency: ${name}`);
        },
    };

    const code = ts.transpileModule(readFileSync('assets/script/app/procedure/ProcedureLogin.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, context);

    return {
        procedure: new context.exports.ProcedureLogin(),
        instances,
        get scopeReleases() { return scopeReleases; },
        get pvpInfoClears() { return pvpInfoClears; },
        get battleStartClears() { return battleStartClears; },
        get battleResultResets() { return battleResultResets; },
    };
}

test('登录流程缺少 ProcedurePreloadContext 直接拒绝且不创建组合', async () => {
    const h = createHarness();
    await assert.rejects(h.procedure.onPreload(), /缺少 ProcedurePreloadContext/);
    assert.equal(h.instances.length, 0);
});

test('登录流程重复预加载先释放旧组合，失败取消后再预加载可重新进入', async () => {
    const h = createHarness({ failPreloadAt: 2 });
    const scopeA = new ResourceScope('login-reload-a');
    await h.procedure.onPreload(undefined, { resources: scopeA, cancelled: false });
    assert.equal(h.instances.length, 1);
    assert.equal(h.instances[0].disposed, 0);

    const scopeB = new ResourceScope('login-reload-b');
    await assert.rejects(
        h.procedure.onPreload(undefined, { resources: scopeB, cancelled: false }),
        /login preload failed/,
    );
    assert.equal(h.instances[0].disposed, 1, '重复预加载必须先释放旧组合');
    assert.equal(h.instances.length, 2);
    h.procedure.onPreloadCancelled();
    assert.equal(h.instances[1].disposed, 1);

    const scopeC = new ResourceScope('login-reload-c');
    await h.procedure.onPreload(undefined, { resources: scopeC, cancelled: false });
    assert.equal(h.instances.length, 3);
    assert.equal(h.instances[2].preloadCount, 1);
    h.procedure.onEnter();
    assert.equal(h.instances[2].mounted, 1);
    assert.equal(h.pvpInfoClears, 1);
    assert.equal(h.battleStartClears, 1);
    assert.equal(h.battleResultResets, 1);
    h.procedure.onDestroy();
    assert.equal(h.instances[2].disposed, 1);
    assert.equal(h.scopeReleases, 1);

    scopeA.dispose();
    scopeB.dispose();
    scopeC.dispose();
});

function createMatchingHarness(options: { failPreloadAt?: number } = {}) {
    let scopeReleases = 0;
    let preloadCalls = 0;
    const instances: any[] = [];

    class ProcedureBase {
        assets = {};
        configs = {};
        sessionAssets = {};
        host = {};

        releaseResourceScope(): void {
            scopeReleases += 1;
        }

        protected onDestroy(): void {
            this.releaseResourceScope();
        }
    }

    class MatchingComposition {
        disposed = 0;
        mounted = 0;
        preloadCount = 0;
        params: unknown;

        constructor(..._args: unknown[]) {
            instances.push(this);
        }

        async preload(_context: unknown, params?: unknown): Promise<void> {
            this.preloadCount += 1;
            this.params = params;
            preloadCalls += 1;
            if (options.failPreloadAt === preloadCalls) throw new Error('matching preload failed');
        }

        mount(_params?: unknown): void {
            this.mounted += 1;
        }

        advanceTime(): void {}

        dispose(): void {
            this.disposed += 1;
        }
    }

    const context = {
        exports: {} as { ProcedureMatching: new () => any },
        Error,
        require(name: string) {
            if (name.endsWith('/ProcedureBase')) return { ProcedureBase };
            if (name.endsWith('/MatchingComposition')) return { MatchingComposition };
            throw new Error(`unexpected dependency: ${name}`);
        },
    };

    const code = ts.transpileModule(readFileSync('assets/script/app/procedure/ProcedureMatching.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, context);

    return {
        procedure: new context.exports.ProcedureMatching(),
        instances,
        get scopeReleases() { return scopeReleases; },
    };
}

test('匹配流程缺少 ProcedurePreloadContext 直接拒绝且不创建组合', async () => {
    const h = createMatchingHarness();
    await assert.rejects(h.procedure.onPreload(), /缺少 ProcedurePreloadContext/);
    assert.equal(h.instances.length, 0);
});

test('匹配流程重复预加载先释放旧组合，失败取消后再预加载可重新进入', async () => {
    const h = createMatchingHarness({ failPreloadAt: 2 });
    const scopeA = new ResourceScope('matching-reload-a');
    const paramsA = { pve: true };
    await h.procedure.onPreload(paramsA, { resources: scopeA, cancelled: false });
    assert.equal(h.instances.length, 1);
    assert.equal(h.instances[0].params, paramsA);
    assert.equal(h.instances[0].disposed, 0);

    const scopeB = new ResourceScope('matching-reload-b');
    await assert.rejects(
        h.procedure.onPreload(undefined, { resources: scopeB, cancelled: false }),
        /matching preload failed/,
    );
    assert.equal(h.instances[0].disposed, 1, '重复预加载必须先释放旧组合');
    assert.equal(h.instances.length, 2);
    h.procedure.onPreloadCancelled();
    assert.equal(h.instances[1].disposed, 1);

    const scopeC = new ResourceScope('matching-reload-c');
    await h.procedure.onPreload(undefined, { resources: scopeC, cancelled: false });
    assert.equal(h.instances.length, 3);
    assert.equal(h.instances[2].preloadCount, 1);
    h.procedure.onEnter();
    assert.equal(h.instances[2].mounted, 1);
    h.procedure.onDestroy();
    assert.equal(h.instances[2].disposed, 1);
    assert.equal(h.scopeReleases, 1);

    scopeA.dispose();
    scopeB.dispose();
    scopeC.dispose();
});