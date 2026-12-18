import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

/**
 * zcds 治理护栏（2026-12-17 审查收口）。
 *
 * 只锁住已经落地的硬约束，不锁死等价写法：
 *  - 除 ZCTheme.ts 外不得直接 new Color（动态色走 ZCTheme 的复用 scratch）；
 *  - model/ 不直接读写 localStorage / globalThis（由应用层注入）；
 *  - view/、model/ 的可视计时只用帧时钟，不用 Date.now()。
 *
 * 用 AST 而不是文本正则，避免注释/字符串里的示例造成假阳性。
 */

const ZCDS_ROOT = 'assets/script/app/zcds';
const MODEL_ROOT = join(ZCDS_ROOT, 'model');
const VIEW_ROOT = join(ZCDS_ROOT, 'view');
const THEME_FILE = 'assets/script/app/zcds/view/ZCTheme.ts';

function listTs(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name).replace(/\\/g, '/');
        if (entry.isDirectory()) out.push(...listTs(full));
        else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(full);
    }
    return out.sort();
}

interface IHit {
    readonly file: string;
    readonly line: number;
    readonly text: string;
}

function scan(file: string, matches: (node: ts.Node, sourceFile: ts.SourceFile) => boolean): IHit[] {
    const source = readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const hits: IHit[] = [];
    const visit = (node: ts.Node): void => {
        if (matches(node, sourceFile)) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
            hits.push({ file: relative('.', file).replace(/\\/g, '/'), line: line + 1, text: node.getText(sourceFile) });
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return hits;
}

const isIdentifier = (node: ts.Node, name: string): boolean => ts.isIdentifier(node) && node.text === name;

test('zcds 主题色收口：除 ZCTheme.ts 外没有直接 new Color', () => {
    const files = listTs(ZCDS_ROOT);
    assert.ok(files.length >= 170, `zcds 源文件数量异常：${files.length}`);
    const hits = files
        .filter(file => file !== THEME_FILE)
        .flatMap(file => scan(file, node => ts.isNewExpression(node) && isIdentifier(node.expression, 'Color')));
    assert.deepEqual(hits, [], `以下位置绕过 ZCTheme 直接 new Color：${JSON.stringify(hits)}`);
});

test('zcds Model 不直接访问 localStorage / globalThis', () => {
    const files = listTs(MODEL_ROOT);
    assert.ok(files.length >= 50, `zcds model 源文件数量异常：${files.length}`);
    const hits = files.flatMap(file => scan(file, node =>
        (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && (node.text === 'localStorage' || node.text === 'globalThis')));
    assert.deepEqual(hits, [], `以下位置 Model 直接访问平台全局对象：${JSON.stringify(hits)}`);
});

test('zcds 视图与模型可视计时只用帧时钟，不调用 Date.now()', () => {
    const files = [...listTs(VIEW_ROOT), ...listTs(MODEL_ROOT)];
    assert.ok(files.length >= 140, `zcds view/model 源文件数量异常：${files.length}`);
    const hits = files.flatMap(file => scan(file, node =>
        ts.isCallExpression(node)
        && ts.isPropertyAccessExpression(node.expression)
        && isIdentifier(node.expression.expression, 'Date')
        && node.expression.name.text === 'now'));
    assert.deepEqual(hits, [], `以下位置可视层直接读系统时钟：${JSON.stringify(hits)}`);
});