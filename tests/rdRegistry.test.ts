import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import * as RdTypes from '../assets/script/app/rd/RdTypes';

function transpileRegistry(): string {
    return ts.transpileModule(readFileSync('assets/script/app/rd/RdRegistry.ts', 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
    }).outputText;
}

function createRegistryHarness(options: {
    types?: Record<string, unknown>;
    omitClientClasses?: string[];
    failOnce?: string[];
} = {}) {
    const types: Record<string, any> = { ...RdTypes, ...(options.types ?? {}) };
    const omitted = new Set(options.omitClientClasses ?? []);
    const readyClasses: Record<string, unknown> = {};
    for (const [name, spec] of Object.entries(types.RD_CLIENT_VARS) as Array<[string, { impl: string }]>) {
        if (spec.impl !== 'ready' || omitted.has(name)) continue;
        const cls = class {};
        Object.defineProperty(cls, 'name', { value: name });
        Object.defineProperty(cls, '__cname', { value: name });
        readyClasses[name] = cls;
    }
    const serverClasses = new Map<string, unknown>();
    for (const [name, type] of Object.entries(types.RD_SERVER_VAR_TYPES) as Array<[string, number]>) {
        const cname = `RdServerVar_${type}`;
        const cls = class {
            static __cname: string = cname;
        };
        Object.defineProperty(cls, 'name', { value: cname });
        serverClasses.set(name, cls);
    }
    const stubClasses = new Map<string, unknown>();
    const makeStubVarClass = (name: string): unknown => {
        const cname = `RdStubVar_${name}`;
        const cls = class {
            static __cname: string = cname;
        };
        Object.defineProperty(cls, 'name', { value: cname });
        stubClasses.set(name, cls);
        return cls;
    };
    const registered = new Map<string, unknown>();
    const failOnce = new Set(options.failOnce ?? []);
    const failed = new Set<string>();
    const errors: string[] = [];
    const logs: string[] = [];
    const fw = {
        ExprMgr: {
            RegistVarClass(name: string, clazz: unknown): void {
                if (failOnce.has(name) && !failed.has(name)) {
                    failed.add(name);
                    throw new Error('boom');
                }
                registered.set(name, clazz);
            },
            ExprVarMgr: {
                GetVarClass(name: string): unknown {
                    return registered.get(name);
                },
            },
        },
    };
    const registryExports: Record<string, any> = {};
    runInNewContext(transpileRegistry(), {
        exports: registryExports,
        console: {
            log(): void {},
            warn(): void {},
            error(...args: unknown[]): void {
                errors.push(args.map((item) => String(item)).join(' '));
            },
        },
        require(name: string) {
            if (name === '../../framework/log/DevLog') {
                return { devLog: (message: string) => logs.push(message) };
            }
            if (name === '../../framework/FW') return { FW: fw };
            if (name === './RdTypes') return types;
            if (name === './RdClientVar') {
                return {
                    makeStubVarClass,
                    RdSetVar: class {
                        static __cname: string = 'RdSetVar';
                        GetScript(): string {
                            return '';
                        }
                    },
                };
            }
            if (name === './RdServerVar') return { buildServerVarClasses: () => serverClasses };
            if (name === './RdVars') return { RD_CLIENT_VAR_CLASSES: readyClasses };
            throw new Error(`Unexpected RdRegistry import: ${name}`);
        },
    });
    return {
        registerRdVars: registryExports.registerRdVars as () => string[],
        registered,
        stubClasses,
        errors,
        logs,
        types,
    };
}

test('注册中心：完整注册全部变量、自检通过、重复调用幂等', () => {
    const harness = createRegistryHarness();
    const done = harness.registerRdVars();
    assert.deepEqual([...done].sort(), [...RdTypes.RD_ALL_VAR_NAMES].sort());
    assert.equal(harness.errors.length, 0, harness.errors.join('\n'));
    assert.equal(harness.registered.size, RdTypes.RD_ALL_VAR_NAMES.length);
    assert.equal(harness.stubClasses.size, 35);
    assert.equal(harness.registered.size, 56);
    assert.ok(harness.logs.some((line) => line.includes('真实现 21，桩 35')), harness.logs.join('\n'));
    assert.equal(harness.registerRdVars().length, 0);
});

test('注册中心：缺失 ready 实现类时自检报错并回退为桩', () => {
    const harness = createRegistryHarness({ omitClientClasses: ['RDFriend'] });
    const done = harness.registerRdVars();
    assert.deepEqual([...done].sort(), [...RdTypes.RD_ALL_VAR_NAMES].sort());
    assert.ok(harness.errors.some((line) => line.includes('RDFriend') && line.includes('缺少实现类')), harness.errors.join('\n'));
    const clazz = harness.registered.get('RDFriend') as { __cname?: string };
    assert.equal(clazz?.__cname, 'RdStubVar_RDFriend');
});

test('注册中心：非法聚合表达式改注册为桩并报自检错误', () => {
    const harness = createRegistryHarness({
        types: {
            RD_SET_VARS: { ...RdTypes.RD_SET_VARS, RDTabGem: '[RDTabGem]' },
        },
    });
    const done = harness.registerRdVars();
    assert.ok([...done].includes('RDTabGem'));
    assert.ok(harness.errors.some((line) => line.includes('自引用')), harness.errors.join('\n'));
    const clazz = harness.registered.get('RDTabGem') as { __cname?: string };
    assert.equal(clazz?.__cname, 'RdStubVar_RDTabGem');
});

test('注册中心：真实类注册抛错时记录错误并由桩兜底', () => {
    const harness = createRegistryHarness({ failOnce: ['RDFriend'] });
    const done = harness.registerRdVars();
    assert.deepEqual([...done].sort(), [...RdTypes.RD_ALL_VAR_NAMES].sort());
    assert.ok(harness.errors.some((line) => line.includes('注册变量失败：RDFriend')), harness.errors.join('\n'));
    assert.ok(harness.errors.some((line) => line.includes('注册表自检未通过')), harness.errors.join('\n'));
    const clazz = harness.registered.get('RDFriend') as { __cname?: string };
    assert.equal(clazz?.__cname, 'RdStubVar_RDFriend');
});