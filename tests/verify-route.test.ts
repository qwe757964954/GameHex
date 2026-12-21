/**
 * `tools/verify/verify.mjs` 的**路由解析守卫**。
 *
 * 为什么要专门钉它：这张「规范路由与最小验证」表 2026-10-31 刚从 `AGENTS.md` 整体搬到
 * `docs/agent/` 下，搬的同时表头措辞也改了（第一列从「涉及模块 / 目录」变成
 * 「命中路径（glob，机器读）」）。老解析器**靠匹配表头文字**来定位表格 ⇒ 命中数掉到 0 ⇒
 * 路由整体静默失效、只剩兜底推导在跑，而工具照样打印 PASS。
 *
 * 本用例钉三件事：表能解析出来、路径 glob 能命中源码文件、以及**改表头措辞不影响解析**。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli, parseRoutes, parseRows, matchRoute, routeSources, selectTests, findStaleRouteEntries } from '../tools/verify/verify.mjs';

const ROOT = join(__dirname, '..');
const TABLE = join(ROOT, 'docs', 'agent', '规范路由与最小验证.md');

test('路由真源解析成功：规范表能解析出行，且不止「兜底推导」在兜着', () => {
    const { ok, rows, sources } = parseRoutes();
    assert.equal(ok, true, '路由表必须能解析出行，否则 check 的「零新增」是降级口径');
    assert.ok(rows.length >= 30, `路由行数应 ≥30，实际 ${rows.length}`);
    const bindings = readFileSync(TABLE, 'utf8').split(/\r?\n/).filter((line) =>
        line.trimStart().startsWith('|') && /tests\/[\w./-]+\.test\.ts/.test(line));
    assert.equal(rows.length, bindings.length, '主表须连续，空行或跨行说明会让部分绑定被跳过');
    assert.deepEqual(sources, [`docs/agent/规范路由与最小验证.md(${rows.length})`],
        '只有主表可以提供路由');
});

test('规范表第一列的路径 glob 能命中源码改动文件', () => {
    const { rows } = parseRoutes();
    const bigmap = rows.find((r) => r.paths.includes('assets/script/app/bigmap/**'));
    assert.ok(bigmap, '规范表必须有绑定 `assets/script/app/bigmap/**` 的行');
    assert.ok(bigmap.tests.includes('tests/bigmap-world.test.ts'),
        `该行必须绑定 bigmap 用例，实际：${bigmap.tests.join(', ')}`);

    assert.equal(matchRoute(bigmap, 'assets/script/app/bigmap/view/BigMapPage.ts'), true);
    assert.equal(matchRoute(bigmap, 'assets/script/app/bigmap/model/BigMapBase.ts'), true);
    assert.equal(matchRoute(bigmap, 'assets/script/app/league/LeaguePage.ts'), false);
});

test('解析走结构识别：表头措辞被改写后仍能解析出同样的行数', () => {
    const original = readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const before = parseRows(original);

    const renamed = original.map((line) =>
        line.includes('功能 / 改动范围') ? line.replace('功能 / 改动范围', '随便换个列名') : line);
    assert.notEqual(renamed.join('\n'), original.join('\n'), '前置：表头确实被改了');
    const after = parseRows(renamed);

    assert.equal(after.length, before.length, '表头措辞不应影响解析结果');
    assert.deepEqual(after.map((r) => r.tests), before.map((r) => r.tests), '绑定用例不应随表头措辞变化');
});

test('规范表不存在零命中 glob 或缺失测试文件', () => {
    assert.deepEqual(findStaleRouteEntries(), [], '路由表第一列路径/glob 必须命中现存文件，绑定的测试文件必须存在');
});

test('改动文件能被路由到用例：bigmap 源码 ⇒ bigmap 用例集', () => {
    const selection = selectTests(['assets/script/app/bigmap/view/BigMapPage.ts']);
    assert.equal(selection.routeOk, true);
    assert.ok(selection.tests.some((t) => t.startsWith('tests/bigmap')),
        `应路由到 bigmap 用例，实际：${selection.tests.slice(0, 5).join(', ')}`);
});

test('非规范文档不得污染路由真源（排除测试基线红清单、reports、design、history）', () => {
    const srcs = routeSources();
    assert.ok(!srcs.includes('docs/agent/测试基线红清单.md'), '测试基线红清单不得混入路由真源');
    assert.ok(srcs.every((s) => !s.startsWith('docs/reports/')), '历史报告不得混入路由真源');
    assert.ok(srcs.every((s) => !s.startsWith('docs/design/')), '设计方案不得混入路由真源');
    assert.ok(srcs.every((s) => !s.startsWith('docs/history/')), '归档文档不得混入路由真源');
});

test('仅改门禁脚本时 CLI 仍选中门禁与路由测试', (t) => {
    const previous = process.env.VERIFY_CHANGED_FILES;
    const lines: string[] = [];
    t.mock.method(console, 'log', (...args: unknown[]) => { lines.push(args.join(' ')); });
    try {
        process.env.VERIFY_CHANGED_FILES = 'tools/verify/strict-check.mjs';
        assert.equal(runCli(['node', 'verify.mjs', 'route']), 0);
        const output = lines.join('\n');
        assert.match(output, /tools\/verify\/strict-check\.mjs/);
        assert.match(output, /tests\/verify-gate\.test\.ts/);
        assert.match(output, /tests\/verify-route\.test\.ts/);
    } finally {
        if (previous === undefined) delete process.env.VERIFY_CHANGED_FILES;
        else process.env.VERIFY_CHANGED_FILES = previous;
    }
});

test('只有主表参与路由，匹配范围限于第一列完整路径', () => {
    const main = 'docs/agent/规范路由与最小验证.md';
    assert.deepEqual(routeSources(), [main]);
    assert.ok(selectTests([main]).tests.includes('tests/verify-route.test.ts'));
    const { rows } = parseRoutes();
    const view = rows.find(row => row.paths.includes('app/*/view/**'));
    assert.ok(view);
    assert.equal(matchRoute(view, 'assets\\script\\app\\card\\view\\nested\\X.ts'), true);
    for (const file of ['assets/script/app/a/b/view/X.ts', 'assets/script/app/card/viewer/X.ts',
        'other/assets/script/app/card/view/X.ts', 'tests/view-intent-events.test.ts', 'docs/AI架构与代码规范.md']) {
        assert.equal(matchRoute(view, file), false, file);
    }
});

test('主表承诺的用例在单文件选测中不能漏选', () => {
    const { rows } = parseRoutes();
    const examples = [
        ['card/view/HeroObtainPage', 'view-intent-events'],
        ['territory/view/TerritoryBattleCover', 'territory-mvc-boundary'],
        ['main/MainTerritoryMap', 'territory-mvc-boundary'],
        ['bootstrap/LeagueCreatePopupComposition', 'league-edit-composition'],
    ];
    for (const [name, expected] of examples) {
        const file = 'assets/script/app/' + name + '.ts';
        const binding = rows.find(row => row.tests.includes('tests/' + expected + '.test.ts') && matchRoute(row, file));
        assert.ok(binding, file + ' 必须命中 ' + expected);
        const selected = selectTests([file]).tests;
        for (const entry of binding.tests) {
            assert.ok(selected.includes(entry), file + ' 漏选 ' + entry);
        }
    }
});

test('地图编辑器 JS 与 HTML 都能从 CLI 命中布局验证', (t) => {
    const previous = process.env.VERIFY_CHANGED_FILES;
    const logs: string[] = [];
    t.mock.method(console, 'log', (...args: unknown[]) => {
        logs.push(args.join(' '));
    });
    try {
        process.env.VERIFY_CHANGED_FILES = 'tools/map-editor/bigmap-app.js\ntools/map-editor/bigmap.html';
        assert.equal(runCli(['node', 'verify.mjs', 'route']), 0);
        const output = logs.join('\n');
        assert.match(output, /改动 2 个文件/);
        for (const name of ['bigmap-layout', 'bigmap-format', 'bigmap-active-layout']) {
            assert.ok(output.includes('tests/' + name + '.test.ts'), name);
        }
    } finally {
        if (previous === undefined) delete process.env.VERIFY_CHANGED_FILES;
        else process.env.VERIFY_CHANGED_FILES = previous;
    }
});
