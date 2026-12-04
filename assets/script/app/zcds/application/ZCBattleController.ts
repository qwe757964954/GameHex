import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext, type IControllerResources } from '../../../framework/controller/ControllerBase';
import type { ProcedurePreloadContext } from '../../../framework/procedure/ProcedureBase';
import type { ZCBattleStart } from '../../battle/BattleStartModel';
import type { ICmdGoodsLike } from '../../common/RewardEntries';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { buildZCBattleEntry } from './ZCBattleEntryBuilder';
import { ZC_BATTLE_EVENTS, type IZCBattleResult } from './ZCBattleEvents';
import type { IZCGameEntry, ZCGameEntryParams } from './ZCGameEntry';
import type { IZCGamePreparedResources } from './ZCGamePreparedResources';

export enum ZCBattlePhase {
    Idle = 'idle',
    SpawnSelection = 'spawn-selection',
    Playing = 'playing',
    SettlementPresentation = 'settlement-presentation',
    Settlement = 'settlement',
    Leaving = 'leaving',
}

/** 对局运行阶段端口；仅暴露阶段查询与合法状态迁移，与会话资源生命周期解耦。*/
export interface IZCBattlePhase {
    readonly currentPhase: ZCBattlePhase;
    readonly isPlaying: boolean;
    readonly isLeaving: boolean;
    readonly isSettled: boolean;
    startSpawnSelection(): boolean;
    startPlaying(): boolean;
    beginSettlementPresentation(): boolean;
    openSettlement(): boolean;
    leave(): boolean;
}

/** 单局阶段状态机；纯 TS 实现，可脱离会话控制器单独驱动与单测。*/
export class ZCBattlePhaseState implements IZCBattlePhase {
    private phase: ZCBattlePhase = ZCBattlePhase.Idle;

    get currentPhase(): ZCBattlePhase {
        return this.phase;
    }

    get isPlaying(): boolean {
        return this.phase === ZCBattlePhase.Playing;
    }

    get isLeaving(): boolean {
        return this.phase === ZCBattlePhase.Leaving;
    }

    get isSettled(): boolean {
        return this.phase === ZCBattlePhase.Settlement || this.phase === ZCBattlePhase.Leaving;
    }

    startSpawnSelection(): boolean {
        return this.transition(ZCBattlePhase.Idle, ZCBattlePhase.SpawnSelection);
    }

    startPlaying(): boolean {
        if (this.phase === ZCBattlePhase.SpawnSelection) {
            return this.transition(ZCBattlePhase.SpawnSelection, ZCBattlePhase.Playing);
        }
        return this.transition(ZCBattlePhase.Idle, ZCBattlePhase.Playing);
    }

    beginSettlementPresentation(): boolean {
        return this.transition(ZCBattlePhase.Playing, ZCBattlePhase.SettlementPresentation);
    }

    /** 撤退可从 playing 直接进入结算；正常终局从演出阶段进入。*/
    openSettlement(): boolean {
        if (this.phase === ZCBattlePhase.Playing) {
            return this.transition(ZCBattlePhase.Playing, ZCBattlePhase.Settlement);
        }
        return this.transition(ZCBattlePhase.SettlementPresentation, ZCBattlePhase.Settlement);
    }

    leave(): boolean {
        if (this.phase === ZCBattlePhase.Leaving) return false;
        this.phase = ZCBattlePhase.Leaving;
        return true;
    }

    private transition(from: ZCBattlePhase, to: ZCBattlePhase): boolean {
        if (this.phase !== from) return false;
        this.phase = to;
        return true;
    }
}

export interface IZCBattleRuntime {
    shutdown(): void;
    destroy(): void;
}

/** 组合层注入给单局会话的服务契约；资源取消归属由 `resources.scope` 表达。*/
export interface IZCBattleControllerOptions {
    prepare(resources: IControllerResources, params?: ZCGameEntryParams): Promise<IZCGamePreparedResources>;
    /**
     * @param goods 本局服务端下发的物品；领地巡逻宝箱要带进存档，回图时重播开箱与读条。
     */
    resolvePveResult?(
        pve: NonNullable<ZCGameEntryParams['pve']>,
        victory: boolean,
        goods?: readonly ICmdGoodsLike[],
    ): void;
    readonly buildEntry?: (prepared: IZCGamePreparedResources, params?: ZCGameEntryParams) => IZCGameEntry;
}

export interface IZCBattleSessionInput {
    readonly owner: ResourceScope;
    readonly params?: ZCGameEntryParams;
    readonly battle?: Promise<ZCBattleStart | null>;
}
/** 组合层返回的运行期归属句柄；会话先持有、再启动，最后统一释放。*/
export interface IZCBattleMountedRuntime<T extends IZCBattleRuntime> {
    readonly runtime: T;
    start(entry: IZCGameEntry, resources: IControllerResources): void;
    dispose(): void;
}
export interface IZCBattleRuntimeOptions<T extends IZCBattleRuntime> {
    readonly createRuntime: (entry: IZCGameEntry, resources: IControllerResources) => IZCBattleMountedRuntime<T>;
}

/** 单局会话持有对局阶段、运行期与显示资源；取消、初始化失败与正常离开走同一收尾路径。*/
export class ZCBattleController<T extends IZCBattleRuntime> extends ControllerBase {
    readonly phase: IZCBattlePhase = new ZCBattlePhaseState();
    private mountedRuntime: IZCBattleMountedRuntime<T> | null = null;
    private prepared: IZCGamePreparedResources | null = null;
    private params: ZCGameEntryParams | undefined;
    private resultRecorded = false;
    readonly ready: Promise<IZCGamePreparedResources>;
    private detachOwner: (() => void) | null = null;
    private adopted = false;
    get current(): T | null { return this.mountedRuntime?.runtime ?? null; }
    constructor(context: IControllerContext, private readonly services: IZCBattleControllerOptions, input: IZCBattleSessionInput) {
        super(context, 'battle-session');
        if (input.owner.disposed) {
            // 来源作用域已释放时直接收敛终态，避免经 defer() 在半构造期同步重入 dispose()。
            this.phase.leave();
            this.params = undefined;
            super.dispose();
            this.ready = Promise.reject(new Error('对局准备已取消'));
            void this.ready.catch(() => {});
            return;
        }
        this.params = input.params;
        this.listen(ZC_BATTLE_EVENTS.PVE_RESULT, this.onPveResult);
        this.listen(ZC_BATTLE_EVENTS.RUNTIME_DESTROYED, this.onRuntimeDestroyed);
        this.ready = this.prepareResources(input.battle);
        // 后台失败立即收尾，同时让接管方仍可等待原始错误。
        void this.ready.catch(() => {});
        if (!this.isDisposed) {
            this.detachOwner = input.owner.defer(() => this.dispose());
        }
    }

    private async prepareResources(battle?: Promise<ZCBattleStart | null>): Promise<IZCGamePreparedResources> {
        try {
            if (this.isDisposed) throw new Error('对局准备已取消');
            const result = battle ? await battle : undefined;
            if (this.isDisposed) throw new Error('对局准备已取消');
            if (battle) this.params = Object.assign({}, this.params, { battle: result });
            const prepared = await this.services.prepare(this.resources, this.params);
            if (this.isDisposed) throw new Error('对局准备已取消');
            this.prepared = prepared;
            return prepared;
        } catch (error) {
            this.dispose();
            throw error;
        }
    }
    async adopt(params: ZCGameEntryParams | undefined, context: ProcedurePreloadContext): Promise<void> {
        if (this.adopted) throw new Error('对局会话不可重复接管');
        if (context.cancelled || context.resources.disposed) { this.dispose(); return; }
        if (this.isDisposed) {
            // 已失败的准备保留原始错误，不退化成重复加载。
            await this.ready;
            throw new Error('对局准备已取消');
        }
        this.adopted = true;
        if (this.detachOwner) {
            this.detachOwner();
            this.detachOwner = null;
        }
        this.detachOwner = context.resources.defer(() => this.dispose());
        const entryParams = Object.assign({}, params);
        delete entryParams.session;
        this.params = Object.assign({}, this.params, entryParams);
        try {
            await this.ready;
        } catch (error) {
            if (context.cancelled || context.resources.disposed) return;
            throw error;
        }
    }
    mount(options: IZCBattleRuntimeOptions<T>): void {
        const prepared = this.prepared;
        if (!prepared) throw new Error('对局没有可挂载的预加载资源');
        this.prepared = null;
        try {
            const buildEntry = this.services.buildEntry ?? buildZCBattleEntry;
            const entry = buildEntry(prepared, this.params);
            const mounted = options.createRuntime(entry, this.resources);
            this.mountedRuntime = mounted;
            mounted.start(entry, this.resources);
        } catch (error) {
            try { this.dispose(); }
            catch (cleanupError) { if (ZCDC_LOG_WARNINGS) console.error('[ZCBattleController] 初始化失败后的清理失败', cleanupError); }
            throw error;
        }
    }
    private onPveResult({ victory, goods }: IZCBattleResult): void {
        const pve = this.params ? this.params.pve : undefined;
        if (!this.current || !pve || this.resultRecorded) return;
        this.resultRecorded = true;
        this.services.resolvePveResult?.(pve, victory, goods);
    }
    private onRuntimeDestroyed(): void {
        if (this.mountedRuntime) this.dispose();
    }
    dispose(): void {
        this.phase.leave();
        this.releaseInputs();
        if (this.detachOwner) {
            this.detachOwner();
            this.detachOwner = null;
        }
        const mounted = this.mountedRuntime;
        this.mountedRuntime = null;
        this.prepared = null;
        this.params = undefined;
        try {
            mounted?.dispose();
        } finally {
            super.dispose();
        }
    }
}
