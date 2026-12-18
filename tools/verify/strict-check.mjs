#!/usr/bin/env node
/**
 * strict-check.mjs —— 分层渐进式 TypeScript `strict: true` 门禁。
 *
 * 1) `assets/script/core/`：纯 TS 零外部依赖，直接全图通过 `tools/verify/tsconfig.strict.json`。
 * 2) `assets/script/platform/`：引用了老 `framework/` / `engine/`，使用
 *    `tools/verify/tsconfig.platform.strict.json` 编译并仅判定归属 `assets/script/platform/` 的错误，
 *    防止被尚未 strict 化的上游目录牵连，同时锁死适配层 0 strict 回归。
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

export const STRICT_TARGETS = [
    {
        name: 'core',
        config: 'tools/verify/tsconfig.strict.json',
        scopePrefixes: null, // 全图 0 错（core 不依赖任何外部层）
    },
    {
        name: 'platform',
        config: 'tools/verify/tsconfig.platform.strict.json',
        scopePrefixes: ['assets/script/platform/'],
    },
    {
        name: 'framework-core',
        config: 'tools/verify/tsconfig.framework-core.strict.json',
        scopePrefixes: [
            'assets/script/framework/audio/',
            'assets/script/framework/base/',
            'assets/script/framework/cache/',
            'assets/script/framework/collection/',
            'assets/script/framework/container/',
            'assets/script/framework/controller/',
            'assets/script/framework/dataBinder/',
            'assets/script/framework/event/',
            'assets/script/framework/expr/',
            'assets/script/framework/fsm/',
            'assets/script/framework/localstorage/',
            'assets/script/framework/log/',
            'assets/script/framework/pool/',
            'assets/script/framework/procedure/',
            'assets/script/framework/ref/',
            'assets/script/framework/task/',
            'assets/script/framework/ui/',
        ],
    },
    {
        name: 'app-models',
        config: 'tools/verify/tsconfig.app-models.strict.json',
        scopePrefixes: [
            'assets/script/app/adventure/model/',
            'assets/script/app/bigmap/model/',
            'assets/script/app/card/model/',
            'assets/script/app/guide/model/',
            'assets/script/app/mine/model/',
            'assets/script/app/rankMatch/model/',
            'assets/script/app/territory/model/',
            'assets/script/app/wall/model/',
        ],
    },
];

/** 编译器本身失败时不允许按目录过滤为零错。仅有定位的源文件诊断可按归属筛选。 */
export function compileTarget(target, execute = spawnSync) {
    const res = execute(
        process.execPath,
        [TSC_BIN, '--pretty', 'false', '--noEmit', '-p', path.join(ROOT, target.config)],
        { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    const errors = [];
    const out = [res.stdout, res.stderr].filter(Boolean).join('\n');
    if (res.error || res.status == null) {
        return { errors, failure: res.error?.message || res.signal || '编译器未正常结束' };
    }
    let located = 0;
    for (const raw of out.split(/\r?\n/)) {
        const line = raw.replace(/\\/g, '/').trim();
        if (!/error TS\d+:/.test(line)) continue;
        if (!/^.+\.[cm]?[jt]sx?\(\d+,\d+\):\s+error TS\d+:/.test(line)) {
            return { errors, failure: line };
        }
        located++;
        if (!target.scopePrefixes || target.scopePrefixes.some(prefix => line.startsWith(prefix))) errors.push(line);
    }
    if (res.status !== 0 && (!located || ![1, 2].includes(res.status))) {
        return { errors, failure: 'tsc exit ' + res.status + ' ' + out.slice(0, 300) };
    }
    return { errors, ignored: located - errors.length, failure: null };
}

export function runStrictTarget(target) {
    const { errors, failure } = compileTarget(target);
    return failure ? [failure] : errors;
}

export function runAllStrict() {
    let toolFailed = false;
    let totalErrors = 0;
    for (const target of STRICT_TARGETS) {
        const { errors, ignored, failure } = compileTarget(target);
        if (failure) {
            toolFailed = true;
            console.error(`[strict] ${target.name} 采集失败：${failure}`);
            continue;
        }
        if (ignored) console.log(`[strict] ${target.name} 归属外诊断 ${ignored} 条`);
        if (errors.length === 0) {
            console.log(`[strict] ✅ ${target.name} (${target.config}): 0 errors`);
        } else {
            totalErrors += errors.length;
            console.error(`[strict] ❌ ${target.name} (${target.config}): ${errors.length} errors`);
            for (const err of errors.slice(0, 30)) {
                console.error(`  ${err}`);
            }
        }
    }
    return toolFailed ? 2 : totalErrors === 0 ? 0 : 1;
}

const invokedDirectly = process.argv[1]
    && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exit(runAllStrict());
