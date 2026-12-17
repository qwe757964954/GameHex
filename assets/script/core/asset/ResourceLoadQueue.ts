import type { ResourceScope } from './ResourceScope';

export class ResourceLoadCancelledError extends Error {
    constructor(message = '资源加载已取消') { super(message); this.name = 'ResourceLoadCancelledError'; }
}

export function isResourceLoadCancelled(error: unknown): boolean {
    return error instanceof Error && error.name === 'ResourceLoadCancelledError';
}

interface IQueuedResourceLoad {
    readonly priority: () => number;
    readonly start: () => void;
    readonly cancel: () => void;
}

export interface IResourceLoadQueueOptions {
    /** 预留给 Foreground 任务的最小并发槽数；并发上限为 1 时不生效。 */
    readonly reservedForegroundLoads?: number;
    /** 达到或超过该优先级视为前台任务，可使用全部并发槽。 */
    readonly foregroundPriority?: number;
}

export class ResourceLoadQueue {
    private readonly queued: IQueuedResourceLoad[] = [];
    private readonly pending = new Set<IQueuedResourceLoad>();
    private readonly reservedForegroundLoads: number;
    private readonly foregroundPriority: number;
    private active = 0;
    private disposed = false;

    constructor(private readonly maxConcurrentLoads: number, options: IResourceLoadQueueOptions = {}) {
        if (!Number.isSafeInteger(maxConcurrentLoads) || maxConcurrentLoads < 1) {
            throw new Error('无效的资源加载并发预算');
        }
        const reserved = options.reservedForegroundLoads ?? 0;
        if (!Number.isSafeInteger(reserved) || reserved < 0) {
            throw new Error('无效的资源并发保留槽');
        }
        this.reservedForegroundLoads = Math.min(reserved, maxConcurrentLoads - 1);
        this.foregroundPriority = options.foregroundPriority ?? Number.POSITIVE_INFINITY;
    }

    run<T>(load: () => Promise<T>, scope?: ResourceScope, priority: () => number = () => 0,
        hasUsers?: () => boolean): Promise<T> {
        if (this.disposed || scope?.disposed) return Promise.reject(new ResourceLoadCancelledError());
        return new Promise<T>((resolve, reject) => {
            let settled = false;
            let detach: () => void = () => {};
            const settle = (complete: () => void): void => {
                if (settled) return;
                settled = true;
                detach();
                this.pending.delete(task);
                complete();
            };
            const task: IQueuedResourceLoad = {
                priority,
                cancel: () => {
                    const index = this.queued.indexOf(task);
                    if (index >= 0) this.queued.splice(index, 1);
                    settle(() => reject(new ResourceLoadCancelledError()));
                },
                start: () => {
                    if (scope?.disposed || (hasUsers && !hasUsers())) { task.cancel(); return; }
                    this.active++;
                    let operation: Promise<T>;
                    try { operation = load(); }
                    catch (error) { operation = Promise.reject(error); }
                    void Promise.resolve(operation).then(
                        value => settle(() => resolve(value)),
                        error => settle(() => reject(error)),
                    ).then(() => {
                        this.active--;
                        this.dispatch();
                    });
                },
            };
            this.pending.add(task);
            if (scope) detach = scope.defer(task.cancel);
            this.queued.push(task);
            this.dispatch();
        });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const task of this.pending) task.cancel();
    }

    private dispatch(): void {
        while (!this.disposed && this.active < this.maxConcurrentLoads && this.queued.length) {
            let next = 0;
            for (let index = 1; index < this.queued.length; index++) {
                if (this.queued[index].priority() > this.queued[next].priority()) next = index;
            }
            const task = this.queued[next];
            if (this.reservedForegroundLoads > 0
                && task.priority() < this.foregroundPriority
                && this.active >= this.maxConcurrentLoads - this.reservedForegroundLoads) break;
            this.queued.splice(next, 1)[0].start();
        }
    }
}
