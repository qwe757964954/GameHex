import type { ControllerBase, IControllerContext } from '../controller/ControllerBase';
import { EventMgr } from '../event/EventMgr';

/** 外部组合层端口；framework 不知道任何具体业务控制器。 */
export interface IPopupComposition {
    open(userData: unknown): void | Promise<void>;
    /** 业务关闭时立即停监听与输入，保留视觉资源到离场过渡结束再由 `dispose()` 释放。 */
    close?(): void;
    dispose(): void;
}
export type IPopupCompositionFactory<T extends object> = (view: T) => IPopupComposition | null;

/** 单弹窗组合会话基类：托管控制器生命周期、输出事件分发与关闭清理。 */
export abstract class PopupSession<
    TView extends object,
    TController extends Pick<ControllerBase, 'dispose'> & { start(): void | Promise<void>; releaseInputs?(): void },
    TOutput,
> implements IPopupComposition {
    private controller: TController | null = null;
    private closed = false;

    constructor(
        protected readonly context: IControllerContext,
        protected readonly view: TView,
        private readonly outputEvent: string,
    ) {}

    async open(userData: unknown): Promise<void> {
        if (this.controller) {
            throw new Error('弹窗会话不可重复启动');
        }
        this.closed = false;
        const controller = this.createController(userData);
        this.controller = controller;
        try {
            EventMgr.instance.on(this.outputEvent, this.handleOutput, this);
            await controller.start();
        } catch (error) {
            try {
                this.dispose();
            } catch (cleanupError) {
                console.error('[PopupSession] 初始化失败后的清理失败', cleanupError);
            }
            throw error;
        }
    }

    protected abstract createController(userData: unknown): TController;

    protected abstract handleOutput(output: TOutput): void;

    protected onDispose(): void {}

    /** 业务关闭：立即停输出监听与控制器输入，视觉资源留到离场淡出结束后由 `dispose()` 释放。 */
    close(): void {
        if (this.closed) return;
        const controller = this.controller;
        if (controller && typeof controller.releaseInputs !== 'function') {
            this.dispose();
            return;
        }
        this.closed = true;
        EventMgr.instance.offTarget(this);
        try {
            this.onDispose();
        } finally {
            controller?.releaseInputs?.();
        }
    }

    dispose(): void {
        const controller = this.controller;
        this.controller = null;
        if (!this.closed) {
            this.closed = true;
            EventMgr.instance.offTarget(this);
            try {
                this.onDispose();
            } finally {
                controller?.dispose();
            }
            return;
        }
        controller?.dispose();
    }
}
interface IPopupCompositionSession {
    readonly composition: IPopupComposition;
    readonly cancel: () => void;
}

/** 一次打开对应一次组合会话；关闭立即落定首屏等待，缓存节点也不复用旧业务状态。 */
export class PopupCompositionHost<T extends object> {
    private readonly sessions = new Map<T, IPopupCompositionSession>();
    private readonly pendingReleases = new Set<() => void>();
    private disposed = false;
    constructor(private readonly create: IPopupCompositionFactory<T>) {}
    async open(view: T, userData: unknown): Promise<boolean> {
        if (this.disposed) return false;
        this.close(view);
        const composition = this.create(view);
        if (!composition) return true;
        let cancel: () => void = () => {};
        const cancelled = new Promise<false>(resolve => { cancel = () => resolve(false); });
        const session = { composition, cancel };
        this.sessions.set(view, session);
        try {
            const ready = Promise.resolve(composition.open(userData)).then(() => this.sessions.get(view) === session);
            return await Promise.race([ready, cancelled]);
        } catch (error) {
            if (this.sessions.get(view) === session) this.close(view);
            throw error;
        }
    }
    /**
     * 关闭视图对应的组合会话。
     * `deferResources = true` 时立即停业务输入并返回幂等的视觉资源释放函数，供离场淡出结束后调用。
     */
    close(view: T, deferResources = false): () => void {
        const session = this.sessions.get(view);
        if (!session) return () => {};
        this.sessions.delete(view);
        session.cancel();
        if (deferResources && typeof session.composition.close === 'function') {
            session.composition.close();
            let released = false;
            const release = (): void => {
                if (released) return;
                released = true;
                this.pendingReleases.delete(release);
                session.composition.dispose();
            };
            this.pendingReleases.add(release);
            return release;
        }
        session.composition.dispose();
        return () => {};
    }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const view of Array.from(this.sessions.keys())) this.close(view);
        for (const release of Array.from(this.pendingReleases)) release();
    }
}
