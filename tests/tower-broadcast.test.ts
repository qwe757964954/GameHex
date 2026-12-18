import assert from 'node:assert/strict';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import * as towerEvents from '../assets/script/app/tower/TowerEvents';
import * as towerModel from '../assets/script/app/tower/TowerModel';
import * as towerRecruitModel from '../assets/script/app/tower/TowerRecruitModel';

interface ITowerOutput {
    readonly kind: string;
    readonly pending?: boolean;
}

test('TowerController coalesces CmdTowerDefenceActiveBroMsg during a pending refresh and refreshes immediately when idle', async () => {
    const outputs: ITowerOutput[] = [];
    const pushes = new Map<string, { caller: object; handler: (...args: unknown[]) => void }>();
    const requests: Array<{ resolve: (value: readonly object[]) => void }> = [];
    let loadTowersCalls = 0;
    let disposed = false;
    const tower = { id: 69001, level: 10, curQuality: 1, battle: 1 };

    class FakeControllerBase {
        protected readonly resources: { configs: { getTable(name: string): Promise<readonly object[]> } };
        constructor(context: { resources: { configs: { getTable(name: string): Promise<readonly object[]> } } }) {
            this.resources = context.resources;
        }
        get isDisposed(): boolean { return disposed; }
        protected own(stop: () => void): () => void { return stop; }
        protected listen(): void {}
        dispose(): void { disposed = true; }
    }

    const loaded = loadTsModule<{ TowerController: new (context: unknown, caller: object) => {
        start(): void;
        dispose(): void;
    } }>('assets/script/app/tower/TowerController.ts', {
        modules: {
            cc: ccStub({ SpriteFrame: class {} }),
            '/ControllerBase': { ControllerBase: FakeControllerBase },
            '/EventMgr': {
                EventMgr: {
                    instance: {
                        emit(event: string, output: ITowerOutput) {
                            if (event === towerEvents.TowerEvent.Output) outputs.push(output);
                        },
                        on() {},
                        offTarget() {},
                    },
                },
            },
            '/ItemBag': { readItemCounts: () => new Map() },
            '/CmdInterface': { CmdShopType: {} },
            '/MainRoleRow': { readRoleRow: () => ({ gold: 0, coin: 0 }) },
            '/CacheMgr': {
                CacheMgr: {
                    instance: {
                        setEventChange() {},
                        removeEventChange() {},
                    },
                },
            },
            '/GameNet': {
                GameNet: {
                    instance: {
                        addEvent(name: string, caller: object, handler: (...args: unknown[]) => void) {
                            pushes.set(name, { caller, handler });
                        },
                        removeCaller() {},
                    },
                },
            },
            '/RequestGuard': {
                NetRequestStatus: { Ok: 0, Failed: 1 },
                toCount: Number,
            },
            '/ScopedNetSender': {
                ScopedNetSender: class { dispose() {} },
                ScopedRequestStatus: {},
            },
            '/RequestShopMsg': { RequestShopBuy: {} },
            '/Timeouts': { WRITE_TIMEOUT_MS: 1000 },
            '/TowerRecruitModel': towerRecruitModel,
            '/RoleRepository': {
                roleRepository: {
                    loadTowers() {
                        loadTowersCalls += 1;
                        return new Promise<readonly object[]>(resolve => {
                            requests.push({ resolve });
                        });
                    },
                },
            },
            '/ZCModifierRuntime': { parseZCModifierCatalogs: () => ({}) },
            '/TowerModel': { ...towerModel, buildTowerView: () => null, buildTowerGrowthView: () => null },
            '/TowerEvents': towerEvents,
        },
    });
    assert.deepEqual(loaded.unresolved, []);

    const context = {
        resources: {
            configs: {
                async getTable(): Promise<readonly object[]> {
                    return [{}];
                },
            },
        },
    };
    const controller = new loaded.exports.TowerController(context, {});
    const flush = () => new Promise(resolve => setTimeout(resolve, 10));

    controller.start();
    await flush();
    assert.equal(loadTowersCalls, 1, 'start triggers the initial tower list request');
    assert.ok(pushes.has('CmdTowerDefenceActiveBroMsg'));
    const push = pushes.get('CmdTowerDefenceActiveBroMsg')!;

    push.handler.call(push.caller, {});
    await flush();
    assert.equal(loadTowersCalls, 1, 'broadcast arriving during a request must not overlap another read');
    requests[0].resolve([tower]);
    await flush();
    assert.equal(loadTowersCalls, 2, 'deferred broadcast triggers a second read after the first settles');
    assert.equal(outputs[outputs.length - 1].pending, true);

    requests[1].resolve([tower]);
    await flush();
    assert.equal(outputs[outputs.length - 1].pending, false);
    push.handler.call(push.caller, {});
    await flush();
    assert.equal(loadTowersCalls, 3, 'idle broadcast refreshes immediately');
    requests[2].resolve([tower]);
    await flush();
    assert.equal(outputs[outputs.length - 1].pending, false);
    controller.dispose();
});