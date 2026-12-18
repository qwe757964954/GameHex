#!/usr/bin/env node
/**
 * run-tiers.mjs —— 测试体系三层分级执行器（Tier-0 / Tier-1 / Tier-2）。
 *
 * 解决痛点：全仓 810+ 测试文件混跑时，策划配表文案改动或美术图集扩容会把代码架构回归
 * 淹没在数百条快照红灯里。本工具按职责将测试分为三层，支持分别运行或 --list 审计分类：
 *
 * - tier0：代码与架构硬护栏（0 红硬阻断，秒级：5 道静态代码门禁 + 纯代码/MVC/路由架构测试）
 * - tier1：核心领域模型、协议、资源与控制器生命周期单测（纯逻辑，不依赖策划数值快照）
 * - tier2：美术图集容量、Prefab 绑定、资源复用与策划配表/批次快照对账（随导表/合图运行）
 *
 * 用法：
 *   node tools/verify/run-tiers.mjs tier0 [--staged] [--list]
 *   node tools/verify/run-tiers.mjs tier1 [--list]
 *   node tools/verify/run-tiers.mjs tier2 [--list]
 *   node tools/verify/run-tiers.mjs summary
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runAllGuards, buildGuardSteps } from './run-guards.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TSX_BIN = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

/** Tier-0 纯代码与架构边界守卫测试（不依赖美术图集容量或策划配表快照，必须 0 红）。 */
const TIER0_ARCH_TESTS = [
    'tests/verify-gate.test.ts',
    'tests/verify-route.test.ts',
    'tests/ast-guard.test.ts',
    'tests/constant-guard.test.ts',
    'tests/function-body-layout.test.ts',
    'tests/isolated-compile-import.test.ts',
    'tests/definition-integrity.test.ts',
    'tests/view-intent-events.test.ts',
    'tests/callback-owner.test.ts',
    'tests/flow-architecture.test.ts',
    'tests/main-page-ownership.test.ts',
    'tests/bigmap-mvc-boundary.test.ts',
    'tests/territory-mvc-boundary.test.ts',
];

/** Tier-2 归类规则：美术图集、Prefab 绑定、资源复用、策划配表/批次快照对账。 */
const TIER2_NAME_RE = /(?:auto-atlas|asset-reuse|prefab|sprite-frame|art|batch\d+|config-enum|ref-contract|skill-plan|card-upgrade|popup-fullscreen-widget|bundle-scope|routed-resource|hang\.test)/i;

export function classifyTests(root = ROOT) {
    const testsDir = path.join(root, 'tests');
    const all = fs.existsSync(testsDir)
        ? fs.readdirSync(testsDir)
            .filter((name) => name.endsWith('.test.ts'))
            .map((name) => `tests/${name}`)
            .sort()
        : [];

    const tier0Set = new Set(TIER0_ARCH_TESTS.filter((f) => fs.existsSync(path.join(root, f))));
    const tier0 = [...tier0Set].sort();
    const tier1 = [];
    const tier2 = [];

    for (const file of all) {
        if (tier0Set.has(file)) continue;
        if (TIER2_NAME_RE.test(file)) tier2.push(file);
        else tier1.push(file);
    }

    return { total: all.length, tier0, tier1, tier2 };
}

function runTestBatch(files, label) {
    if (files.length === 0) {
        console.log(`[tiers] ${label}: 0 个测试文件`);
        return 0;
    }
    const batchSize = 60;
    let bad = 0;
    for (let i = 0; i < files.length; i += batchSize) {
        const chunk = files.slice(i, i + batchSize);
        const batchNo = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(files.length / batchSize);
        console.log(`\n[tiers] ${label} 批次 ${batchNo}/${totalBatches}（${chunk.length} 文件）`);
        const res = spawnSync(
            process.execPath,
            [TSX_BIN, '--require', path.join(ROOT, 'tools', 'cocos-easing-loader.cjs'), '--test', ...chunk],
            { cwd: ROOT, stdio: 'inherit', timeout: 180000 },
        );
        if (res.status !== 0) bad++;
    }
    return bad === 0 ? 0 : 1;
}

export function runCli(argv = process.argv.slice(2)) {
    const tier = argv[0] || 'summary';
    const listOnly = argv.includes('--list');
    const useStaged = argv.includes('--staged');
    const classified = classifyTests(ROOT);

    if (tier === 'summary') {
        console.log(`[tiers] 全仓测试分级总览（共 ${classified.total} 个 .test.ts）：`);
        console.log(`  Tier-0 代码与架构硬护栏 : 5 道静态门禁 + ${classified.tier0.length} 个架构测试（0 红阻断）`);
        console.log(`  Tier-1 核心逻辑与生命周期: ${classified.tier1.length} 个测试文件`);
        console.log(`  Tier-2 资源/图集/配表对账: ${classified.tier2.length} 个测试文件`);
        return 0;
    }

    if (!['tier0', 'tier1', 'tier2'].includes(tier)) {
        console.error(`未知分级：${tier}（支持 summary / tier0 / tier1 / tier2）`);
        return 2;
    }

    const files = classified[tier];
    if (listOnly) {
        console.log(`[tiers] ${tier} 共 ${files.length} 个文件：`);
        for (const f of files) console.log(`  ${f}`);
        return 0;
    }

    if (tier === 'tier0') {
        const codeSteps = buildGuardSteps(['--code-only', ...(useStaged ? ['--staged'] : [])]);
        const codeExit = runAllGuards(codeSteps);
        const testExit = runTestBatch(files, 'Tier-0 架构守卫测试');
        const ok = codeExit === 0 && testExit === 0;
        console.log(ok ? '\n[tiers] ✅ Tier-0 代码与架构硬护栏全部通过' : '\n[tiers] ❌ Tier-0 未通过');
        return ok ? 0 : 1;
    }

    return runTestBatch(files, tier === 'tier1' ? 'Tier-1 核心逻辑单测' : 'Tier-2 资源/配表对账');
}

const invokedDirectly = process.argv[1]
    && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exit(runCli(process.argv.slice(2)));
