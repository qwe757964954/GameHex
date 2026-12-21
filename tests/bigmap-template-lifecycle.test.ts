import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function createViewHarness(
    bindings: Record<string, object | null> | null = { groundTemplate: {}, decorTemplate: {}, markerTemplate: {} },
) {
    class Component { unschedule(): void {} }
    class Color {}
    class Templates {}
    let clones = 0;
    let destroyed = 0;
    const root = { parent: null, active: true, getComponent: () => bindings, destroy: () => { destroyed++; } };
    const exports: Record<string, unknown> = {};
    const source = readFileSync('assets/script/app/bigmap/view/BigMapWorldView.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true,
    } }).outputText;
    runInNewContext(code, { exports, require(name: string) {
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/BigMapEvents')) return mvcEvents;
        if (name === 'cc') return { _decorator: { ccclass: () => (value: unknown) => value,
            property: () => () => undefined }, Component, Color, instantiate: () => { clones++; return root; } };
        if (name === './BigMapWorldLayout') return { buildBigMapWorldLayout: () => ({}) };
        if (name === './BigMapWorldTemplates') return { BigMapWorldTemplates: Templates };
        if (name === './BigMapTheme') return {
            createBigMapScratchColor: () => new Color(),
            BIGMAP_TERRAIN_TINT: {},
            BIGMAP_TERRAIN_FILL: {},
            BIGMAP_TRANSPARENT_TERRAIN_FILL: {},
            BIGMAP_WORLD_COLORS: { transparentGrid: {}, fallbackGrid: {}, cityUnavailable: {}, monsterRespawning: {} },
        };
        return {};
    } });
    const View = exports.BigMapWorldView as new () => {
        templatesPrefab: object | null; groundTemplate: object; decorTemplate: object; markerTemplate: object;
        ensureTemplates(): void; onDestroy(): void;
    };
    const view = new View();
    view.templatesPrefab = {};
    return { view, root, bindings, clones: () => clones, destroyed: () => destroyed };
}

test('模板实例不挂入页面，重复构建复用，销毁视图时释放', () => {
    const h = createViewHarness();
    h.view.ensureTemplates();
    h.view.ensureTemplates();
    assert.equal(h.clones(), 1);
    assert.equal(h.root.parent, null);
    assert.equal(h.root.active, false);
    assert.equal(h.view.groundTemplate, h.bindings.groundTemplate);
    assert.equal(h.view.decorTemplate, h.bindings.decorTemplate);
    assert.equal(h.view.markerTemplate, h.bindings.markerTemplate);
    h.view.onDestroy();
    assert.equal(h.destroyed(), 1);
});

test('模板预制体缺组件或模板节点时释放实例并抛错', () => {
    const noComponent = createViewHarness(null);
    assert.throws(() => noComponent.view.ensureTemplates(), /缺少 BigMapWorldTemplates 组件/);
    assert.equal(noComponent.destroyed(), 1);
    const noGround = createViewHarness({ groundTemplate: null, decorTemplate: {}, markerTemplate: {} });
    assert.throws(() => noGround.view.ensureTemplates(), /缺少地块\/装饰\/据点模板节点/);
    assert.equal(noGround.destroyed(), 1);
});

test('切走世界页时子节点已销毁，onDestroy 不再访问其事件处理器', () => {
    const h = createViewHarness();
    const view = h.view as unknown as { viewport: object; onDestroy(): void };
    view.viewport = { off() { throw new Error('子节点事件处理器已被 Cocos 销毁'); } };
    assert.doesNotThrow(() => view.onDestroy());
});
