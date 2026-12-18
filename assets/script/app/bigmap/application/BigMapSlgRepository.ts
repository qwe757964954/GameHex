import { devLog } from '../../../framework/log/DevLog';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import { type ScopedRequestOutcome, ScopedRequestStatus } from '../../net/ScopedNetSender';
import { toCount, withTimeout } from '../../net/RequestGuard';
import {
    bigMapServerInstanceId, bigMapServerRecord, bigMapServerUint, normalizeBigMapBuild,
    normalizeBigMapBuildInfo, normalizeBigMapBuildQueue, normalizeBigMapGameInfo, projectBigMapServerBase,
    BigMapSlgActionKind, BigMapSlgRequestName, BigMapSlgResultStatus,
    type IBigMapServerBuild, type IBigMapServerBuildInfo, type IBigMapServerGameInfo,
} from '../model/BigMapServerState';
import type { IBigMapBaseState, IBigMapConfig } from '../model/BigMapTypes';

export { BigMapSlgActionKind, BigMapSlgRequestName, BigMapSlgResultStatus };
export type IBigMapSlgRequestName = BigMapSlgRequestName;

export type IBigMapSlgRequestBody = Readonly<Record<string, number | readonly number[]>>;

export type IBigMapSlgRequestOutcome = ScopedRequestOutcome;

export interface IBigMapSlgGateway {
    dispose?(): void;
    request(name: IBigMapSlgRequestName, body: IBigMapSlgRequestBody): Promise<IBigMapSlgRequestOutcome>;
}

export interface IBigMapSlgReward { readonly resId: number; readonly amount: number }

export type IBigMapSlgResult =
    | {
        readonly ok: true;
        readonly status: BigMapSlgResultStatus.Ok;
        readonly action: BigMapSlgActionKind;
        readonly rewards?: readonly IBigMapSlgReward[];
    }
    | {
        readonly ok: false;
        readonly status: Exclude<BigMapSlgResultStatus, BigMapSlgResultStatus.Ok>;
    };

export enum BigMapSlgInvalidateKind {
    Game = 'game',
    Build = 'build',
}

export class BigMapSlgRepository {
    readonly scope: ResourceScope;
    private info: IBigMapServerBuildInfo | null = null;
    private game: IBigMapServerGameInfo | null = null;
    private base: IBigMapBaseState | null = null;
    private readonly listeners = new Set<() => void>();
    private buildTask: Promise<boolean> | null = null;
    private actionTask: Promise<boolean> | null = null;
    private gameTask: Promise<boolean> | null = null;
    private refreshAgain = false;
    private refreshAfterWrite = false;
    private revision = 0;
    private isWriting = false;
    private isBuildDirty = false;
    private actionRecoverAt: number | null = null;
    private nextPollAt = 0;

    private hasSyncFailed = false;

    private snapshotReported = false;

    private firstSnapshotLogged = false;

    private readonly syncedFinishAt = new Map<number, number>();

    constructor(
        private readonly gateway: IBigMapSlgGateway,
        private readonly config: IBigMapConfig,
        private readonly now: () => number,
        private readonly timeoutMs = 5000,
        scope?: ResourceScope,
    ) {
        this.scope = scope ?? new ResourceScope('bigmap-slg-repository');
        this.scope.defer(() => {
            this.gateway.dispose?.();
            this.revision += 1;
            this.listeners.clear();
        });
    }

    invalidate(kind: BigMapSlgInvalidateKind): void {
        if (this.scope.disposed) return;
        this.revision += 1;
        if (this.isWriting) this.refreshAfterWrite = true;
        else void this.refreshBuildInfo(true);
        if (kind === BigMapSlgInvalidateKind.Game) {

            void this.refreshGame(true);
            void this.refreshAction();
        }
    }

    get ready(): boolean { return this.info !== null && !this.isBuildDirty; }
    get actionRemainingSeconds(): number | null {
        return this.actionRecoverAt === null ? null : Math.max(0, Math.ceil(this.actionRecoverAt - this.now()));
    }

    get campId(): number { return this.game?.campId ?? 0; }

    get maxClearedMonsterLevel(): number { return this.game?.maxMonsterLevel ?? 0; }
    projectBase(): IBigMapBaseState | null { return this.base; }
    serverInstanceId(id: number): number | null { return this.hasInstance(id) ? id : null; }
    queueInstanceId(slotIndex: number): number | null {
        return this.info?.queues.find((queue) => queue.queueId === slotIndex + 1)?.instanceId ?? null;
    }
    onChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    async initialize(): Promise<boolean> {
        const [game, builds, action] = await Promise.all([
            this.refreshGame(), this.refreshBuildInfo(), this.refreshAction(),
        ]);
        const ok = !this.scope.disposed && game && builds && action;

        this.hasSyncFailed = !ok;
        return ok;
    }

    refreshGame(force = false): Promise<boolean> {
        if (this.scope.disposed) return Promise.resolve(false);
        if (this.gameTask) return force ? this.gameTask.then(() => this.refreshGame()) : this.gameTask;
        this.gameTask = this.loadGame().finally(() => { this.gameTask = null; });
        return this.gameTask;
    }

    private async loadGame(): Promise<boolean> {
        const response = await this.fetch(BigMapSlgRequestName.CmdSlgGameInfoReqMsg, {});
        if (this.scope.disposed) return false;
        const info = normalizeBigMapGameInfo(response?.info);
        if (!info) return false;
        this.game = info;
        this.emit();
        return true;
    }

    refreshBuildInfo(invalidated = false): Promise<boolean> {
        if (this.scope.disposed) return Promise.resolve(false);
        if (this.buildTask) {
            if (invalidated) this.refreshAgain = true;
            return this.buildTask;
        }
        this.buildTask = this.loadBuildInfo().finally(() => { this.buildTask = null; });
        return this.buildTask;
    }

    private reportProjectRejected(info: IBigMapServerBuildInfo): void {
        if (this.snapshotReported) return;
        this.snapshotReported = true;
        const maxQueue = this.config.queue.maxBuildQueue;
        const cellCount = this.config.queue.plotRows * this.config.queue.plotCols;
        const problems: string[] = [];
        if (info.unlockQueue > maxQueue) problems.push(`unlockQueue=${info.unlockQueue} > 上限 ${maxQueue}`);
        for (const build of info.builds) {
            const known = this.config.buildings.has(build.buildingId);
            const levels = this.config.levels.get(build.buildingId);
            const levelOk = levels?.has(Math.max(1, build.level)) ?? false;
            problems.push(`#${build.instanceId} buildingId=${build.buildingId}${known ? '' : '(不在 baseBuilding 表)'}`
                + ` position=${build.position}${build.position >= cellCount ? `(≥格数 ${cellCount})` : ''}`
                + ` level=${build.level}${levelOk ? '' : '(等级表缺该级)'}`);
        }
        console.warn(`[BigMap] 基地快照投影失败：${problems.join('；') || '(无建筑)'}`
            + ` —— 本端格数 ${cellCount}（plotRows×plotCols）、队列上限 ${maxQueue}`);
    }

    private async loadBuildInfo(): Promise<boolean> {
        let applied = false;
        do {
            this.refreshAgain = false;
            applied = false;
            const revision = this.revision;
            const response = await this.fetch(BigMapSlgRequestName.CmdSlgBuildInfoReqMsg, {});
            if (this.scope.disposed) return false;
            const info = normalizeBigMapBuildInfo(response?.info);
            if (!info) this.reportSnapshotRejected(response);
            if (info && revision === this.revision && !this.isWriting) {
                applied = this.apply(info);
                if (!applied) this.reportProjectRejected(info);
            }
        } while (this.refreshAgain && !this.scope.disposed);
        if (!applied && (!this.info || this.isBuildDirty)) this.hasSyncFailed = true;
        return applied;
    }

    private reportSnapshotRejected(response: Record<string, unknown> | null): void {
        if (this.snapshotReported) return;
        this.snapshotReported = true;
        if (!response) {
            console.warn('[BigMap] CmdSlgBuildInfoReqMsg 没有回包（超时 / 未连接 / 服务端无此协议），'
                + '基地信息无法就绪 ⇒ 建造不会发出');
            return;
        }
        const info = bigMapServerRecord(response.info);
        const builds = Array.isArray(info?.builds) ? info.builds.length : `非数组(${typeof info?.builds})`;
        const queues = Array.isArray(info?.queues) ? info.queues.length : `非数组(${typeof info?.queues})`;
        console.warn(`[BigMap] CmdSlgBuildInfoReqMsg 回包被丢弃：unlockQueue=${String(info?.unlockQueue)} `
            + `builds=${builds} queues=${queues}。`
            + '整包拒绝的常见原因：unlockQueue 非法 / builds·queues 不是数组 / '
            + '某条 build 的 buildingId 不在本端配置、position 越界或重复 / state≠0 却不在 queues 里');
    }

    refreshAction(): Promise<boolean> {
        if (this.scope.disposed) return Promise.resolve(false);
        if (this.actionTask) return this.actionTask;
        this.actionTask = this.loadAction().finally(() => { this.actionTask = null; });
        return this.actionTask;
    }

    private async loadAction(): Promise<boolean> {
        const response = await this.fetch(BigMapSlgRequestName.CmdSlgActionUpdateReqMsg, {});
        const remaining = bigMapServerUint(bigMapServerRecord(response?.info)?.nextRevertTime);
        if (this.scope.disposed || remaining === null) return false;

        this.actionRecoverAt = remaining > 0 ? this.now() + remaining : 0;
        this.emit();
        return true;
    }

    tick(): void {
        if (this.scope.disposed || this.now() < this.nextPollAt) return;
        this.nextPollAt = this.now() + 5;
        if (this.actionRecoverAt === null || (this.actionRecoverAt > 0 && this.now() >= this.actionRecoverAt)) void this.refreshAction();
        this.syncFinishedQueue();
    }

    private syncFinishedQueue(): void {
        if (!this.info) return;
        const now = this.now();
        for (const queue of this.info.queues) {
            const build = this.info.builds.find((entry) => entry.instanceId === queue.instanceId);
            if (!build || build.finishAt <= 0 || now < build.finishAt) continue;
            if (this.syncedFinishAt.get(build.instanceId) === build.finishAt) continue;
            const instanceId = build.instanceId;
            const finishAt = build.finishAt;
            this.syncedFinishAt.set(instanceId, finishAt);
            void this.refreshBuildInfo(true).then((applied) => {
                if (applied) return;
                if (this.syncedFinishAt.get(instanceId) === finishAt) this.syncedFinishAt.delete(instanceId);
            });
            return;
        }
    }

    build(buildingId: number, position: number, instant = false): Promise<IBigMapSlgResult> {
        if (!this.config.buildings.has(buildingId) || !this.validPosition(position)) return this.invalid();

        devLog(`[BigMap] 提交建造 ${buildingId}@${position}，ready=${this.ready}`
            + `（info=${this.info ? '有' : '无'} dirty=${this.isBuildDirty}）`);
        return this.write(BigMapSlgRequestName.CmdSlgBuildReqMsg, { buildingId, position, instant: instant ? 1 : 0 }, (rsp) => {
            const build = normalizeBigMapBuild(rsp.build);
            return build && build.buildingId === buildingId && build.position === position && this.applyBuildResponse(build, rsp.queue);
        }, BigMapSlgActionKind.Built);
    }

    upgrade(instanceId: number, instant = false): Promise<IBigMapSlgResult> {
        if (!this.hasInstance(instanceId)) return this.invalid();
        return this.write(BigMapSlgRequestName.CmdSlgBuildUpgradeReqMsg, { buildInstId: instanceId, instant: instant ? 1 : 0 }, (rsp) => {
            const build = normalizeBigMapBuild(rsp.build);
            return build && build.instanceId === instanceId && this.applyBuildResponse(build, rsp.queue);
        }, BigMapSlgActionKind.Upgraded);
    }

    cancel(instanceId: number): Promise<IBigMapSlgResult> {
        if (!this.hasInstance(instanceId)) return this.invalid();
        return this.write(BigMapSlgRequestName.CmdSlgBuildCancelReqMsg, { buildInstId: instanceId }, (rsp) => {
            if (!this.info || bigMapServerInstanceId(rsp.buildInstId) !== instanceId) return false;
            const build = rsp.build == null ? null : normalizeBigMapBuild(rsp.build);
            if (rsp.build != null && (!build || build.instanceId !== instanceId)) return false;
            const old = this.info.builds.find((item) => item.instanceId === instanceId);
            if (!old || (!build && old.state !== 1)) return false;

            const builds = this.info.builds.filter((item) => item.instanceId !== instanceId);
            if (build) builds.push(build);
            return this.apply({ ...this.info, builds, queues: this.info.queues.filter((queue) => queue.instanceId !== instanceId) });
        }, BigMapSlgActionKind.Cancelled);
    }

    move(instanceId: number, position: number): Promise<IBigMapSlgResult> {
        if (!this.hasInstance(instanceId) || !this.validPosition(position)) return this.invalid();
        return this.write(BigMapSlgRequestName.CmdSlgBuildMoveReqMsg, { buildInstId: instanceId, position }, (rsp) => {
            const build = normalizeBigMapBuild(rsp.build);
            return build && build.instanceId === instanceId && build.position === position && this.replaceBuild(build);
        }, BigMapSlgActionKind.Moved);
    }

    collect(instanceIds: readonly number[]): Promise<IBigMapSlgResult> {
        if (instanceIds.length === 0 || instanceIds.some((id) => !this.hasInstance(id))) return this.invalid();
        const requested = new Set(instanceIds);
        let rewards: IBigMapSlgReward[] = [];
        return this.write(BigMapSlgRequestName.CmdSlgBuildCollectReqMsg, { buildInstIds: instanceIds }, (rsp) => {
            if (!Array.isArray(rsp.tlCmdGoods)) return false;
            const parsed: IBigMapSlgReward[] = [];
            for (const item of rsp.tlCmdGoods) {
                const row = bigMapServerRecord(item);
                const resId = toCount(row?.resId);
                const amount = toCount(row?.number);
                if (!row || !Number.isSafeInteger(resId) || resId <= 0
                    || !Number.isSafeInteger(amount) || amount < 0 || row.number == null
                    || (typeof row.number === 'string' && !/^\d+$/.test(row.number))) return false;
                if (amount > 0) parsed.push({ resId, amount });
            }
            rewards = parsed;

            if (rsp.builds == null) return true;
            if (!Array.isArray(rsp.builds) || !this.info) return false;
            const updated = new Map<number, IBigMapServerBuild>();
            for (const item of rsp.builds) {
                const build = normalizeBigMapBuild(item);
                if (!build || !requested.has(build.instanceId)) return false;
                updated.set(build.instanceId, build);
            }
            if (updated.size === 0) return true;
            return this.apply({ ...this.info,
                builds: this.info.builds.map((build) => updated.get(build.instanceId) ?? build) });
        }, BigMapSlgActionKind.Collected).then((result) => result.ok ? { ...result, rewards } : result);
    }

    unlockQueue(queueId: number): Promise<IBigMapSlgResult> {
        if (!this.info || queueId !== this.info.unlockQueue + 1 || queueId > this.config.queue.maxBuildQueue) return this.invalid();
        return this.write(BigMapSlgRequestName.CmdSlgBuildUnlockQueueReqMsg, { queueId }, (rsp) => {
            const count = bigMapServerUint(rsp.unlockQueue);
            return this.info && count === queueId && this.apply({ ...this.info, unlockQueue: count });
        }, BigMapSlgActionKind.Unlocked);
    }

    dispose(): void {
        this.scope.dispose();
    }

    private validPosition(position: number): boolean {
        return Number.isInteger(position) && position >= 0 && position < this.config.queue.plotRows * this.config.queue.plotCols;
    }
    private hasInstance(id: number): boolean {
        return bigMapServerInstanceId(id) !== null && !!this.info?.builds.some((build) => build.instanceId === id);
    }
    private fail(status: Exclude<BigMapSlgResultStatus, BigMapSlgResultStatus.Ok>): IBigMapSlgResult {
        return { ok: false, status };
    }
    private invalid(): Promise<IBigMapSlgResult> {
        return Promise.resolve(this.fail(BigMapSlgResultStatus.Invalid));
    }

    private async request(name: IBigMapSlgRequestName, body: IBigMapSlgRequestBody): Promise<IBigMapSlgRequestOutcome> {
        if (this.scope.disposed) return { status: ScopedRequestStatus.Offline };
        try {
            return await withTimeout(this.gateway.request(name, body), this.timeoutMs,
                (): IBigMapSlgRequestOutcome => ({ status: ScopedRequestStatus.Unconfirmed }));
        } catch {
            return { status: ScopedRequestStatus.Unconfirmed };
        }
    }

    private async fetch(name: IBigMapSlgRequestName, body: IBigMapSlgRequestBody): Promise<Record<string, unknown> | null> {
        const outcome = await this.request(name, body);
        return outcome.status === ScopedRequestStatus.Ok ? bigMapServerRecord(outcome.response) : null;
    }

    private async write(name: BigMapSlgRequestName, body: IBigMapSlgRequestBody,
        apply: (rsp: Record<string, unknown>) => unknown, action: BigMapSlgActionKind): Promise<IBigMapSlgResult> {
        if (this.scope.disposed) {
            return this.fail(BigMapSlgResultStatus.Disposed);
        }
        if (!this.ready) {

            void this.refreshBuildInfo(true);
            return this.fail(this.hasSyncFailed ? BigMapSlgResultStatus.SyncFailed : BigMapSlgResultStatus.Loading);
        }
        if (this.isWriting) {
            return this.fail(BigMapSlgResultStatus.Busy);
        }
        this.isWriting = true;
        this.revision += 1;
        try {
            const outcome = await this.request(name, body);
            if (this.scope.disposed) {
                return this.fail(BigMapSlgResultStatus.Disposed);
            }
            if (outcome.status === ScopedRequestStatus.Rejected) {

                return this.fail(BigMapSlgResultStatus.Rejected);
            }
            if (outcome.status === ScopedRequestStatus.Offline) {
                return this.fail(BigMapSlgResultStatus.Offline);
            }
            const response = outcome.status === ScopedRequestStatus.Ok ? bigMapServerRecord(outcome.response) : null;
            if (!response || !apply(response)) {

                this.isBuildDirty = true;
                this.revision += 1;
                this.refreshAfterWrite = true;
                return this.fail(BigMapSlgResultStatus.Failed);
            }
            this.revision += 1;
            this.emit();
            return { ok: true, status: BigMapSlgResultStatus.Ok, action };
        } finally {
            this.isWriting = false;
            if (this.refreshAfterWrite && !this.scope.disposed) {
                this.refreshAfterWrite = false;
                void this.refreshBuildInfo(true);
            }
        }
    }

    private replaceBuild(build: IBigMapServerBuild): boolean {
        return !!this.info && this.apply({ ...this.info,
            builds: [...this.info.builds.filter((item) => item.instanceId !== build.instanceId), build] });
    }

    private applyBuildResponse(build: IBigMapServerBuild, rawQueue: unknown): boolean {
        if (!this.info) return false;

        const queue = build.state === 0 ? null : normalizeBigMapBuildQueue(rawQueue);
        if (build.state !== 0 && (!queue || queue.instanceId !== build.instanceId || queue.type !== build.state)) return false;
        const queues = this.info.queues.filter((item) => item.instanceId !== build.instanceId && item.queueId !== queue?.queueId);
        if (queue) queues.push(queue);
        return this.apply({ ...this.info, queues, builds: [...this.info.builds.filter((item) => item.instanceId !== build.instanceId), build] });
    }

    private apply(info: IBigMapServerBuildInfo): boolean {

        const validated = normalizeBigMapBuildInfo({ unlockQueue: info.unlockQueue,
            builds: info.builds.map((build) => ({ ...build, buildInstId: build.instanceId, finishTime: build.finishAt })),
            queues: info.queues.map((queue) => ({ ...queue, buildInstId: queue.instanceId })),
        });
        if (!validated) return false;
        const base = projectBigMapServerBase(validated, this.config, this.now());
        if (!base) return false;
        this.info = validated;
        this.base = base;
        this.isBuildDirty = false;

        this.hasSyncFailed = false;

        if (!this.firstSnapshotLogged) {
            this.firstSnapshotLogged = true;
            devLog(`[BigMap] 基地快照已就绪：unlockQueue=${validated.unlockQueue}`
                + ` builds=${validated.builds.length} queues=${validated.queues.length}`);
        }
        this.emit();
        return true;
    }
    private emit(): void {
        for (const listener of this.listeners) listener();
    }
}
