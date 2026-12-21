#!/usr/bin/env node
/**
 * run-guards.mjs —— 非短路护栏统一执行器。
 *
 * 存在理由：
 *   过去 `package.json` 的 `verify:guards` 用 `&&` 串联所有检查；一旦某个美术资产用例失败，
 *   后续的根目录卫生、函数体换行、常量治理、AST 红线与 core strict 编译全部被静默短路跳过。
 *   本脚本逐项运行全部护栏并输出汇总表，任一失败返回非 0，绝不因某项失败跳过其余检查。
 *
 * 用法：
 *   node tools/verify/run-guards.mjs --code-only [--staged]
 *   node tools/verify/run-guards.mjs [--staged] -- tsx --test tests/a.test.ts ...
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const TSX_BIN = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

export function buildGuardSteps(argv = []) {
    const sepIdx = argv.indexOf('--');
    const ownArgs = sepIdx >= 0 ? argv.slice(0, sepIdx) : argv;
    const tailArgs = sepIdx >= 0 ? argv.slice(sepIdx + 1) : [];

    const codeOnly = ownArgs.includes('--code-only');
    const useStaged = ownArgs.includes('--staged') || process.env.VERIFY_STAGED === '1';
    const stagedFlags = useStaged ? ['--staged'] : [];

    const steps = [
        {
            name: 'root-hygiene',
            label: '根目录卫生',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'check-root-hygiene.mjs')],
        },
        {
            name: 'tmp-hygiene',
            label: 'tmp 目录卫生',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'check-tmp-hygiene.mjs')],
        },
        {
            name: 'tools-hygiene',
            label: 'tools 目录卫生',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'check-tools-hygiene.mjs')],
        },
        {
            name: 'function-body-layout',
            label: '函数体换行',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'verify', 'function-body-layout.mjs'), 'check', ...stagedFlags],
        },
        {
            name: 'constant-guard',
            label: '常量治理',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'verify', 'constant-guard.mjs'), 'check', ...stagedFlags],
        },
        {
            name: 'ast-guard',
            label: 'AST 红线',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'verify', 'ast-guard.mjs'), 'check', ...stagedFlags],
        },
        {
            name: 'graphics-guard',
            label: 'Graphics 治理门禁',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'verify', 'graphics-guard.mjs'), 'check', ...stagedFlags],
        },
        {
            name: 'strict-types',
            label: 'core/platform 严格类型',
            cmd: process.execPath,
            args: [path.join(ROOT, 'tools', 'verify', 'strict-check.mjs')],
        },
    ];

    if (!codeOnly && tailArgs.length > 0) {
        if (tailArgs[0] === 'tsx') {
            steps.push({
                name: 'guard-tests',
                label: '护栏单测集',
                cmd: process.execPath,
                args: [TSX_BIN, ...tailArgs.slice(1)],
            });
        } else {
            steps.push({
                name: 'guard-tests',
                label: '护栏单测集',
                cmd: tailArgs[0],
                args: tailArgs.slice(1),
                shell: true,
            });
        }
    }

    return steps;
}

export function runAllGuards(steps, executor = null) {
    const results = [];
    for (const step of steps) {
        console.log(`\n[guards] === ${step.label} (${step.name}) ===`);
        const res = executor
            ? executor(step)
            : spawnSync(step.cmd, step.args, {
                cwd: ROOT,
                stdio: 'inherit',
                shell: Boolean(step.shell),
            });
        const code = res.status == null ? 2 : res.status;
        results.push({ name: step.name, label: step.label, code });
    }

    console.log('\n[guards] ──── 护栏汇总（全部已执行，无短路跳过） ────');
    let failed = 0;
    let toolError = 0;
    for (const r of results) {
        const tag = r.code === 0 ? '✅ PASS' : `❌ FAIL (exit ${r.code})`;
        console.log(`  ${tag}  ${r.label} (${r.name})`);
        if (r.code === 2) toolError++;
        else if (r.code !== 0) failed++;
    }

    if (failed === 0 && toolError === 0) {
        console.log('[guards] ✅ 全部护栏通过');
        return 0;
    }
    return failed > 0 ? 1 : 2;
}

export function runCli(argv = process.argv.slice(2)) {
    const steps = buildGuardSteps(argv);
    return runAllGuards(steps);
}

const invokedDirectly = process.argv[1]
    && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exit(runCli(process.argv.slice(2)));
