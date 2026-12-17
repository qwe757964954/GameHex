import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeSource, checkChanges, loadBaseline } from '../tools/verify/ast-guard.mjs';

const ROOT = join(__dirname, '..');

test('A1/A2 分层依赖：拦静态与动态 core 越层及 framework 反向依赖，放行合法依赖', () => {
    const coreBad = analyzeSource('assets/script/core/demo/BadCore.ts', `
        import { Node } from 'cc';
        import { Foo } from '../../app/foo/Foo';
        const dyn = import('cc');
        const req = require('../../platform/net/X');
        export const x = [Node, Foo, dyn, req];
    `);
    assert.deepEqual(coreBad.map((v) => v.rule), ['A1', 'A1', 'A1', 'A1']);

    const coreGood = analyzeSource('assets/script/core/demo/GoodCore.ts', `
        import { MS_PER_SEC } from '../time/TimeMs';
        export const t = MS_PER_SEC;
    `);
    assert.deepEqual(coreGood, []);

    const fwBad = analyzeSource('assets/script/framework/ui/BadFw.ts', `
        import { MainPage } from '../../app/main/MainPage';
        const lazy = import('../../app/procedure/ProcedureBattle');
        export const p = [MainPage, lazy];
    `);
    assert.deepEqual(fwBad.map((v) => v.rule), ['A2', 'A2']);

    const fwGood = analyzeSource('assets/script/framework/ui/GoodFw.ts', `
        import { Node } from 'cc';
        import { TimeMs } from '../../core/time/TimeMs';
        import { ProcedureManager } from '../procedure/ProcedureManager';
        export const ok = [Node, TimeMs, ProcedureManager];
    `);
    assert.deepEqual(fwGood, []);
});

test('A3/A4/A5 类型与引用红线：拦 as any、!. 与 .inst?.，放行 null! 声明与普通可选链', () => {
    const hits = analyzeSource('assets/script/app/demo/Types.ts', `
        class Demo {
            label: string = null!;
            run(x: unknown, y?: { name: string }) {
                const a = x as any;
                const b = y!.name;
                const c = EventMgr.instance?.emit('x');
                const d = PopupManager.inst?.close();
                const pm = ProcedureManager.instance?.currentProcedure;
                const safe = y?.name;
                return [a, b, c, d, pm, safe];
            }
        }
    `);
    assert.deepEqual(hits.map((v) => v.rule), ['A3', 'A4', 'A5', 'A5']);
});

test('A6/A7/A8 生命周期、事件监听与热路径：精准拦截且不误伤合法写法', () => {
    const hits = analyzeSource('assets/script/app/demo/View.ts', `
        class DemoView {
            onInit() {
                this.closeBtn.node.on('click', () => this.close());
                EventMgr.instance.on('ev', this.onEv.bind(this));
                EventMgr.instance.on('evMissingTarget', this.onEv);
                this.okBtn.node.on('click', this.onOk, this);
                EventMgr.instance.on('ev2', this.onEv, this);
            }
            onDestroy() {
                this.unscheduleAllCallbacks();
            }
            onDisable() {
                this.unschedule(this.tick);
            }
            update(dt: number) {
                const list = this.items.filter((x) => x > 0);
                return list.map((x) => x * 2);
            }
            buildSnapshot() {
                return this.items.filter((x) => x > 0).map((x) => x * 2);
            }
        }
    `);
    assert.deepEqual(hits.map((v) => v.rule), ['A7', 'A7', 'A7', 'A6', 'A8', 'A8']);
});

test('增量门禁：无行号指纹抗空行偏移，基线存量放行而新增必拦', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ast-guard-'));
    try {
        const rel = 'assets/script/app/demo/Sample.ts';
        const full = join(dir, rel);
        mkdirSync(join(dir, 'assets/script/app/demo'), { recursive: true });

        const v1 = `export function f(x: unknown) {\n    return x as any;\n}\n`;
        writeFileSync(full, v1, 'utf8');
        const baseHits = analyzeSource(rel, v1);
        const baseline = new Set(baseHits.map((h) => h.fingerprint));

        // 插入空行改变行号，指纹不变 → 0 新增
        const v2 = `\n\n\nexport function f(x: unknown) {\n    return x as any;\n}\n`;
        writeFileSync(full, v2, 'utf8');
        assert.equal(checkChanges([rel], baseline, dir).added.length, 0);

        // 再多加一条 as any → 捕获 1 条新增
        const v3 = `export function f(x: unknown) {\n    const a = x as any;\n    return a as any;\n}\n`;
        writeFileSync(full, v3, 'utf8');
        const res = checkChanges([rel], baseline, dir);
        assert.equal(res.added.length, 1);
        assert.equal(res.added[0].rule, 'A3');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('仓库 AST 守卫基线文件存在且可解析', () => {
    const baselineFile = join(ROOT, 'tools/verify/ast-guard-baseline.json');
    assert.ok(existsSync(baselineFile), 'tools/verify/ast-guard-baseline.json 必须存在');
    const set = loadBaseline(baselineFile);
    assert.ok(set instanceof Set, 'loadBaseline 应返回指纹 Set');
});
