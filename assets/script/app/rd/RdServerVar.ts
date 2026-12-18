import { CmdRedDotType } from '../generated/netProto/CmdInterface';
import { CacheMgr } from '../cache/CacheMgr';
import { RD_SERVER_VAR_TYPES, normalizeRdCount } from './RdTypes';
import { RdVarBase } from './RdVarBase';

const RD_CACHE_NAME = 'CmdRedDotCache';

export function readServerRedDot(type: CmdRedDotType): number {
    try {
        const row = CacheMgr.instance.getCmdRedDotCache(type);
        if (!row) return 0;
        return normalizeRdCount(row.number);
    } catch (error) {
        console.warn(`[RdServerVar] 读 CmdRedDotCache(${String(type)}) 失败`, error);
        return 0;
    }
}

export abstract class RdServerVar extends RdVarBase {
    static __cname: string = 'RdServerVar';

    abstract GetRedDotType(): CmdRedDotType;

    protected OnEnter(): void {
        this.listenCache(RD_CACHE_NAME);

        this.MarkDirty();
    }

    protected OnComputeResult(): number {
        return readServerRedDot(this.GetRedDotType());
    }
}

export function makeServerVarClass(type: number): new () => RdServerVar {
    const cname = `RdServerVar_${type}`;
    class GeneratedRdServerVar extends RdServerVar {
        static __cname: string = cname;
        GetRedDotType(): CmdRedDotType {
            return type as CmdRedDotType;
        }
    }
    Object.defineProperty(GeneratedRdServerVar, 'name', { value: cname });
    return GeneratedRdServerVar;
}

export function buildServerVarClasses(): Map<string, new () => RdServerVar> {
    const out = new Map<string, new () => RdServerVar>();
    for (const varName of Object.keys(RD_SERVER_VAR_TYPES)) {
        out.set(varName, makeServerVarClass(RD_SERVER_VAR_TYPES[varName]));
    }
    return out;
}
