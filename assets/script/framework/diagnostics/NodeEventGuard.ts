import { Node } from 'cc';

type TNodeEventApi = (...args: unknown[]) => unknown;

interface INodeEventPrototype {
    on?: TNodeEventApi;
    off?: TNodeEventApi;
    __nodeEventGuardInstalled?: boolean;
}

interface INodeEventCarrier {
    _eventProcessor?: unknown;
    name?: unknown;
    parent?: unknown;
    isValid?: unknown;
}

function readCarrier(target: unknown): INodeEventCarrier | null {
    if (target === null || target === undefined) {
        return null;
    }
    return target as INodeEventCarrier;
}

function hasEventProcessor(target: unknown): boolean {
    const carrier = readCarrier(target);
    return !!carrier && !!carrier._eventProcessor;
}

function describeTarget(target: unknown): string {
    const carrier = readCarrier(target);
    if (!carrier) {
        return `target=${String(target)}`;
    }
    const name = typeof carrier.name === 'string' ? carrier.name : String(carrier.name);
    const parent = readCarrier(carrier.parent);
    const parentName = parent ? String(parent.name) : 'null';
    const valid = typeof carrier.isValid === 'boolean' ? String(carrier.isValid) : 'unknown';
    return `name=${name}, parent=${parentName}, isValid=${valid}`;
}

function reportMissingEventProcessor(api: 'on' | 'off', target: unknown, eventType: unknown): void {
    const header = `[NodeEventGuard] Node.${api} skipped: _eventProcessor missing, event=${String(eventType)}, ${describeTarget(target)}`;
    const stack = new Error(header).stack;
    console.error(stack ? `${header}\n${stack}` : header);
}

/** 诊断守卫：对缺少 _eventProcessor 的节点调 on/off 时打印节点与调用栈并安全返回，避免延迟销毁链每帧重复抛错。 */
export function installNodeEventGuard(): void {
    const nodeClass = Node as unknown as { prototype?: INodeEventPrototype } | null | undefined;
    const proto = nodeClass?.prototype;
    if (!proto || proto.__nodeEventGuardInstalled === true) {
        return;
    }
    const rawOn = proto.on;
    const rawOff = proto.off;
    if (typeof rawOn !== 'function' || typeof rawOff !== 'function') {
        return;
    }
    const callOn: TNodeEventApi = rawOn;
    const callOff: TNodeEventApi = rawOff;
    proto.on = function guardedOn(this: unknown, ...args: unknown[]): unknown {
        if (!hasEventProcessor(this)) {
            reportMissingEventProcessor('on', this, args[0]);
            return undefined;
        }
        return callOn.apply(this, args);
    };
    proto.off = function guardedOff(this: unknown, ...args: unknown[]): unknown {
        if (!hasEventProcessor(this)) {
            reportMissingEventProcessor('off', this, args[0]);
            return undefined;
        }
        return callOff.apply(this, args);
    };
    proto.__nodeEventGuardInstalled = true;
}