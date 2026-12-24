import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function loadHudTopBar(): any {
    const code = ts.transpileModule(readFileSync('assets/script/app/common/HudTopBar.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const exports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports,
        require: (id: string) => {
            if (id === 'cc') {
                return {
                    _decorator: { ccclass: () => (target: unknown) => target, property: () => () => undefined },
                    Component: class {},
                };
            }
            if (id.endsWith('/ResBar')) return { ResBar: class {} };
            if (id.endsWith('/MainResBar')) return { MainResBar: class {} };
            throw new Error(`Unexpected dependency: ${id}`);
        },
    });
    return exports.HudTopBar;
}

test('HudTopBar.renderEntries 把资源快照原样转给内部 ResBar', () => {
    const HudTopBar = loadHudTopBar();
    const bar = new HudTopBar();
    const received: unknown[] = [];
    bar.resBar = { renderEntries: (entries: unknown[]) => { received.push(entries); } };
    const entries = [{ key: 'grain', amount: 1200, valueText: '1.2K' }, { key: 'wood', amount: 30 }];
    bar.renderEntries(entries);
    assert.equal(received.length, 1);
    assert.equal(received[0], entries, '不复制/不改写，外部快照原样透传');
});

test('HudTopBar.setPortraitFrame 把头像帧转给玩家卡（含 null 清空）', () => {
    const HudTopBar = loadHudTopBar();
    const bar = new HudTopBar();
    const frames: unknown[] = [];
    bar.playerCard = { setPortraitFrame: (frame: unknown) => { frames.push(frame); } };
    const frame = { uuid: 'portrait' };
    bar.setPortraitFrame(frame);
    bar.setPortraitFrame(null);
    assert.deepEqual(frames, [frame, null]);
});

test('HudTopBar.prefab 根节点绑定 playerCard / resBar，内部 ResBar 默认非 itemMode（领地可直连 CmdRole）', () => {
    const objects = JSON.parse(readFileSync('assets/resources/ui/common/HudTopBar.prefab', 'utf8')) as Array<Record<string, any>>;
    const root = objects.find((item) => item.__type__ === 'cc.Node' && item._name === 'HudTopBar');
    assert.ok(root, '根节点必须是 HudTopBar');
    const comp = (root._components ?? []).map((ref: { __id__: number }) => objects[ref.__id__])
        .find((item: Record<string, any>) => 'playerCard' in item && 'resBar' in item);
    assert.ok(comp, '根节点必须挂 HudTopBar 组件');
    const playerCard = objects[comp.playerCard.__id__];
    assert.ok(playerCard && 'avatarIcon' in playerCard && 'powerLabel' in playerCard, 'playerCard 必须指向 MainResBar');
    const resBar = objects[comp.resBar.__id__];
    assert.ok(resBar && 'resKeys' in resBar, 'resBar 必须指向 ResBar');
    assert.equal(resBar.itemMode, false, '公共件默认非外部快照模式；大地图实例再覆写为 true');
    for (const key of ['slot0', 'slot1', 'slot2', 'slot3', 'slot4']) {
        assert.ok(resBar[key] && objects[resBar[key].__id__], `ResBar.${key} 必须已绑定`);
    }
});