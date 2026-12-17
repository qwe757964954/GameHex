import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { easing } from 'cc';
import { assetPath } from './helpers/asset-paths';

const prefab = JSON.parse(readFileSync(assetPath('ui/ZCGameHUD.prefab'), 'utf8')) as Array<Record<string, any>>;
const nodes = prefab.filter((item) => item.__type__ === 'cc.Node');
const nodeNamed = (name: string) => nodes.find((node) => node._name === name);
const components = (node: Record<string, any>) => node._components.map((ref: { __id__: number }) => prefab[ref.__id__]);

test('参与席位由顶栏居中的横向 Layout 排列', () => {
    const layout = nodeNamed('ScoreLayout');
    const top = nodeNamed('TopInfoPanel');
    assert.ok(layout && top);
    assert.equal(layout._parent.__id__, prefab.indexOf(top));
    assert.ok(components(layout).some((component: Record<string, any>) => component.__type__ === 'cc.Layout'));
    const widget = components(layout).find((component: Record<string, any>) => component.__type__ === 'cc.Widget');
    assert.ok(widget);
    assert.ok(widget._alignFlags & 16, 'Widget 水平居中');
    assert.deepEqual(layout._children.map((ref: { __id__: number }) => prefab[ref.__id__]._name),
        ['Score1', 'Score2', 'Score3', 'Score4']);
});

test('Score 自身绘制九宫格底图，并按领先状态改变真实尺寸', () => {
    for (const name of ['Score1', 'Score2', 'Score3', 'Score4']) {
        const node = nodeNamed(name);
        assert.ok(node);
        assert.ok(components(node).some((component: Record<string, any>) => component.__type__ === 'cc.Sprite' && component._type === 1));
        assert.deepEqual(node._children.map((ref: { __id__: number }) => prefab[ref.__id__]._name), ['Value', 'Cross']);
    }
    const source = readFileSync('assets/script/app/zcds/view/ZCGameHudScoreSlot.ts', 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const loaded = { exports: {} as Record<string, any> };
    class UITransformStub {}
    new Function('require', 'module', 'exports', compiled)((name: string) => {
        assert.equal(name, 'cc');
        return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
            Component: class {}, Label: class {}, Sprite: class {}, UITransform: UITransformStub, easing,
        };
    }, loaded, loaded.exports);
    const Slot = loaded.exports.ZCGameHudScoreSlot;
    const slot = new Slot();
    const rect = { width: 94, height: 66, setContentSize(width: number, height: number) {
        this.width = width; this.height = height;
    } };
    (slot as unknown as { node: unknown }).node = {
        scale: { x: 1, y: 1, z: 1 },
        setScale(x: number, y?: number, z?: number) { this.scale = { x, y: y ?? x, z: z ?? 1 }; },
        getComponent: (cid: unknown) => (cid === UITransformStub ? rect : null),
    };
    slot.value = {
        enabled: true, string: '', fontSize: 32, lineHeight: 39, isBold: false,
        node: {
            scale: { x: 1, y: 1, z: 1 },
            setScale(x: number, y?: number, z?: number) { this.scale = { x, y: y ?? x, z: z ?? 1 }; },
        },
    };
    slot.cross = { enabled: false };
    // 普通尺寸 / 字号来自 prefab：onLoad 从节点 UITransform 与 Value Label 读。
    (slot as unknown as { onLoad(): void }).onLoad();
    slot.render({ value: 7, finished: false, leading: true });
    assert.deepEqual([rect.width, rect.height, slot.value.string], [110, 77, '7']);
    slot.render({ value: 7, finished: false, leading: true });
    assert.deepEqual([rect.width, rect.height], [110, 77]);
    slot.render({ value: 0, finished: true, leading: false });
    // 尺寸变化由 update(dt) 推进到落位。
    (slot as unknown as { update(dt: number): void }).update(1);
    assert.deepEqual([rect.width, rect.height, slot.value.enabled, slot.cross.enabled], [94, 66, false, true]);
});
