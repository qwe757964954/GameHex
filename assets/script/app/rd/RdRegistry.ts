import { devLog } from '../../framework/log/DevLog';
import { FW } from '../../framework/FW';
import {
    RD_ALL_VAR_NAMES,
    RD_CLIENT_VARS,
    RD_EXTRA_VAR_NAMES,
    RD_SERVER_VAR_TYPES,
    RD_SET_VARS,
    validateRdAggregation,
    validateRdRegistryTables,
} from './RdTypes';
import { makeStubVarClass, RdSetVar } from './RdClientVar';
import { buildServerVarClasses } from './RdServerVar';
import { RD_CLIENT_VAR_CLASSES } from './RdVars';

function makeSetVarClass(varName: string, script: string): new () => RdSetVar {
    const cname = `RdSetVar_${varName}`;
    class GeneratedRdSetVar extends RdSetVar {
        static __cname: string = cname;
        GetScript(): string {
            return script;
        }
    }
    Object.defineProperty(GeneratedRdSetVar, 'name', { value: cname });
    return GeneratedRdSetVar;
}

let registered = false;

export function registerRdVars(): string[] {
    if (registered) return [];

    const done: string[] = [];
    const stubNames = new Set<string>();
    const problems: string[] = validateRdRegistryTables({
        serverTypes: RD_SERVER_VAR_TYPES,
        clientVars: RD_CLIENT_VARS,
        extraNames: RD_EXTRA_VAR_NAMES,
        setVars: RD_SET_VARS,
        clientClasses: RD_CLIENT_VAR_CLASSES,
    });

    const register = (name: string, clazz: unknown): boolean => {
        if (done.includes(name)) {
            problems.push(`重复注册变量：${name}`);
            return false;
        }
        try {
            if (typeof clazz !== 'function') throw new Error('注册项不是构造函数');
            FW.ExprMgr.RegistVarClass(name, clazz as never);
            if ((FW.ExprMgr.ExprVarMgr.GetVarClass(name) as unknown) !== clazz) {
                throw new Error('注册后未在变量表中找到该类');
            }
            done.push(name);
            return true;
        } catch (error) {
            problems.push(`注册变量失败：${name}（${error instanceof Error ? error.message : String(error)}）`);
            return false;
        }
    };

    for (const [name, clazz] of buildServerVarClasses()) {
        register(name, clazz);
    }

    for (const [name, clazz] of Object.entries(RD_CLIENT_VAR_CLASSES)) {
        register(name, clazz);
    }

    for (const [name, script] of Object.entries(RD_SET_VARS)) {
        const errors = validateRdAggregation(name, script);
        if (errors.length > 0) {
            if (register(name, makeStubVarClass(name))) stubNames.add(name);
            continue;
        }
        register(name, makeSetVarClass(name, script));
    }

    for (const name of RD_EXTRA_VAR_NAMES) {
        if (done.includes(name)) continue;
        if (register(name, makeStubVarClass(name))) stubNames.add(name);
    }

    for (const name of Object.keys(RD_CLIENT_VARS)) {
        if (done.includes(name)) continue;
        if (register(name, makeStubVarClass(name))) stubNames.add(name);
    }

    for (const name of RD_ALL_VAR_NAMES) {
        if (done.includes(name)) continue;
        if (register(name, makeStubVarClass(name))) stubNames.add(name);
    }

    const realNames = done.filter((name) => !stubNames.has(name));
    devLog(
        `[RdRegistry] 已注册红点变量 ${done.length} 个（真实现 ${realNames.length}，桩 ${stubNames.size}）：` +
            realNames.join(','),
    );
    if (problems.length > 0) {
        console.error(`[RdRegistry] 注册表自检未通过（${problems.length} 项）：\n${problems.join('\n')}`);
    }
    registered = true;
    return done;
}