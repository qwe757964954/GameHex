import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkGraphics, loadAllowlist } from '../tools/verify/graphics-guard.mjs';

function makeTempProject(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'graphics-guard-'));
    for (const [rel, content] of Object.entries(files)) {
        const full = join(dir, rel);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, content, 'utf8');
    }
    return dir;
}

const EMPTY_ALLOWLIST = {
    version: 1,
    prefabNodes: {},
    tsFiles: {},
    ellipseMasks: {},
};

test('真实仓库满足 graphics-guard 全部硬规则（0 违规、0 过期白名单）', () => {
    const allowlist = loadAllowlist();
    const { errors, warnings } = checkGraphics(undefined, allowlist);
    assert.deepEqual(errors, [], `存在 Graphics 违规：\n${errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`);
    assert.deepEqual(warnings, [], `白名单存在未收缩条目：\n${warnings.map((w) => w.message).join('\n')}`);
});

test('G1：同节点双 UIRenderer 与孤儿 cc.Graphics 必须阻断', () => {
    const conflictPrefab = JSON.stringify([
        { __type__: 'cc.Prefab', data: { __id__: 1 } },
        { __type__: 'cc.Node', _name: 'Root', _components: [{ __id__: 2 }, { __id__: 3 }], _parent: null },
        { __type__: 'cc.Graphics', node: { __id__: 1 } },
        { __type__: 'cc.Sprite', node: { __id__: 1 } },
        { __type__: 'cc.Graphics', node: { __id__: 1 } },
    ]);
    const dir = makeTempProject({
        'assets/ui/Bad.prefab': conflictPrefab,
    });
    try {
        const { errors } = checkGraphics(dir, EMPTY_ALLOWLIST);
        const g1 = errors.filter((e) => e.code === 'G1');
        assert.equal(g1.length, 2, '同时捕获双渲染器冲突与孤儿 cc.Graphics');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('G2 / G3 / G4：未登记 Graphics、绘制热路径 new Color 与椭圆 Mask 必须阻断', () => {
    const prefab = JSON.stringify([
        { __type__: 'cc.Prefab', data: { __id__: 1 } },
        { __type__: 'cc.Node', _name: 'Panel', _components: [{ __id__: 2 }], _parent: null },
        { __type__: 'cc.Graphics', node: { __id__: 1 } },
        { __type__: 'cc.Node', _name: 'AvatarMask', _components: [{ __id__: 4 }, { __id__: 5 }], _parent: { __id__: 1 } },
        { __type__: 'cc.Mask', _type: 1, node: { __id__: 3 } },
        { __type__: 'cc.Graphics', node: { __id__: 3 } },
    ]);
    const script = [
        "import { Color, Graphics, Node } from 'cc';",
        'export function draw(n: Node) {',
        '    const g = n.addComponent(Graphics);',
        '    g.fillColor = new Color(255, 0, 0, 255);',
        '}',
    ].join('\n');
    const dir = makeTempProject({
        'assets/ui/NewPanel.prefab': prefab,
        'assets/script/app/demo/BadView.ts': script,
    });
    try {
        const { errors } = checkGraphics(dir, EMPTY_ALLOWLIST);
        const codes = new Set(errors.map((e) => e.code));
        assert.ok(codes.has('G2'), '阻断未登记 Prefab/TS Graphics');
        assert.ok(codes.has('G3'), '阻断绘制路径裸 new Color');
        assert.ok(codes.has('G4'), '阻断新增 GRAPHICS_ELLIPSE 头像 Mask');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
