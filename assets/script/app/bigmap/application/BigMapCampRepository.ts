import { ResourceScope } from '../../../core/asset/ResourceScope';
import { type ScopedRequestOutcome, ScopedRequestStatus } from '../../net/ScopedNetSender';
import { withTimeout } from '../../net/RequestGuard';
import { isBigMapCampId, normalizeBigMapCampInfos, type IBigMapCampInfo } from '../model/BigMapCampInfo';
import { normalizeBigMapCampRoleInfos, type IBigMapCampRoleInfo, type IBigMapRoleEvent } from '../model/BigMapCampRoleInfo';
import {
    BIGMAP_CAMP_MOVE_TYPE,
    BigMapCampMoveStatus,
    isBigMapCampMoveSucceeded,
    normalizeBigMapCampMoveRequest,
    type BigMapCampMoveType,
    type IBigMapCampMoveRequest,
    type IBigMapCampMoveResult,
} from '../model/BigMapCampMove';

import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
export interface IBigMapCampGateway {
    dispose?(): void;
    fetchSimple(campIds: readonly number[]): Promise<unknown>;
    fetchDetail(campIds: readonly number[]): Promise<unknown>;

    fetchRoles(campId: number): Promise<unknown>;

    requestMove(body: IBigMapCampMoveRequest): Promise<ScopedRequestOutcome>;

}

export const BIGMAP_CAMP_REFRESH_SECONDS = 5;

export class BigMapCampRepository {
    private readonly snapshots = new Map<number, IBigMapCampInfo>();
    private readonly appliedRevisions = new Map<number, number>();
    private readonly updatedAt = new Map<number, number>();
    private readonly pending = new Map<string, Promise<boolean>>();
    private readonly simplePendingIds = new Set<number>();

    private readonly simpleTasks = new Set<Promise<boolean>>();

    private followUpIds: readonly number[] | null = null;
    private followUpQueued = false;

    private readonly roleSnapshots = new Map<number, readonly IBigMapCampRoleInfo[]>();
    private readonly roleRevisions = new Map<number, number>();

    private readonly roleUpdatedAt = new Map<number, number>();

    private movingCampId = 0;

    readonly scope: ResourceScope;
    private listeners: (() => void)[] = [];
    private revision = 0;

    constructor(
        private readonly gateway: IBigMapCampGateway,
        private readonly now = Date.now,
        scope?: ResourceScope,
    ) {
        this.scope = scope ?? new ResourceScope('bigmap-camp-repository');
        this.scope.defer(() => {
            this.gateway.dispose?.();
            this.listeners = [];
            this.snapshots.clear();
            this.pending.clear();
            this.simplePendingIds.clear();
            this.simpleTasks.clear();
            this.followUpIds = null;
            this.followUpQueued = false;
            this.appliedRevisions.clear();
            this.updatedAt.clear();
            this.roleSnapshots.clear();
            this.roleRevisions.clear();
            this.roleUpdatedAt.clear();
            this.movingCampId = 0;
        });
    }

    get(campId: number): IBigMapCampInfo | null {
        return this.snapshots.get(campId) ?? null;
    }

    occupiedCampIds(): readonly number[] {
        const ids: number[] = [];
        for (const info of this.snapshots.values()) if (info.opType === 1) ids.push(info.campId);
        return ids;
    }

    rolesOf(campId: number): readonly IBigMapCampRoleInfo[] | null {
        return this.roleSnapshots.get(campId) ?? null;
    }

    invalidate(campIds?: readonly number[]): void {
        if (this.scope.disposed) return;
        if (!campIds) {
            this.updatedAt.clear();
            this.roleUpdatedAt.clear();
            return;
        }
        for (const id of campIds) {
            if (!isBigMapCampId(id)) continue;
            this.updatedAt.delete(id);
            this.roleUpdatedAt.delete(id);
        }
    }

    refreshRoles(campId: number, force = false): Promise<boolean> {
        if (this.scope.disposed || !isBigMapCampId(campId)) return Promise.resolve(false);
        const key = `roles:${campId}`;
        const pending = this.pending.get(key);
        if (force) this.roleRevisions.set(campId, ++this.revision);
        if (pending) return force ? pending.then(() => this.refreshRoles(campId)) : pending;
        const revision = ++this.revision;
        const request = this.loadRoles(campId, revision).finally(() => this.pending.delete(key));
        this.pending.set(key, request);
        return request;
    }

    refreshRolesFor(campIds: readonly number[], force = false): Promise<boolean> {
        if (this.scope.disposed) return Promise.resolve(false);
        const window = BIGMAP_CAMP_REFRESH_SECONDS * 1000;
        const due = Array.from(new Set(campIds.filter(isBigMapCampId)))
            .filter((id) => force || this.now() - (this.roleUpdatedAt.get(id) ?? -Infinity) >= window);
        if (due.length === 0) return Promise.resolve(false);
        return Promise.all(due.map((id) => this.refreshRoles(id, force)))
            .then((results) => results.some(Boolean));
    }

    async moveCamp(
        campId: number,
        pos: number,
        moveType: BigMapCampMoveType = BIGMAP_CAMP_MOVE_TYPE.Normal,
    ): Promise<IBigMapCampMoveResult> {
        if (this.scope.disposed) {
            return { ok: false, status: BigMapCampMoveStatus.Disposed };
        }
        const request = normalizeBigMapCampMoveRequest(campId, pos, moveType);
        if (!request) {
            return { ok: false, status: BigMapCampMoveStatus.Invalid };
        }
        if (this.movingCampId !== 0) {
            return { ok: false, status: BigMapCampMoveStatus.Busy };
        }
        this.movingCampId = request.campId;
        try {
            const outcome = await withTimeout(
                this.gateway.requestMove(request),
                READ_TIMEOUT_MS,
                (): ScopedRequestOutcome => ({ status: ScopedRequestStatus.Unconfirmed }),
            );
            if (this.scope.disposed) {
                return { ok: false, status: BigMapCampMoveStatus.Disposed };
            }
            if (outcome.status === ScopedRequestStatus.Rejected) {

                return { ok: false, status: BigMapCampMoveStatus.Rejected };
            }
            if (outcome.status === ScopedRequestStatus.Offline) {
                return { ok: false, status: BigMapCampMoveStatus.Offline };
            }
            if (outcome.status !== ScopedRequestStatus.Ok || !isBigMapCampMoveSucceeded(outcome.response, request)) {
                return { ok: false, status: BigMapCampMoveStatus.Failed };
            }
            return { ok: true, status: BigMapCampMoveStatus.Ok };
        } catch {
            return { ok: false, status: BigMapCampMoveStatus.Failed };
        } finally {
            this.movingCampId = 0;
        }
    }

    applyRoleEvent(campId: number, event: IBigMapRoleEvent): boolean {
        if (this.scope.disposed) return false;
        let changed = false;
        for (const [oldCampId, roles] of this.roleSnapshots) {
            if (oldCampId === campId) continue;
            const next = roles.filter((role) => role.roleId !== event.role.roleId);
            if (next.length === roles.length) continue;
            this.roleSnapshots.set(oldCampId, next);
            this.roleRevisions.set(oldCampId, ++this.revision);
            changed = true;
        }
        if (isBigMapCampId(campId)) this.roleRevisions.set(campId, ++this.revision);
        const current = this.roleSnapshots.get(campId);
        if (!current) {
            if (changed) this.notify();
            return changed;
        }

        const next = current.filter((role) => role.roleId !== event.role.roleId && role.pos !== event.role.pos);
        next.push(event.role);
        next.sort((a, b) => a.pos - b.pos);
        this.roleSnapshots.set(campId, next);
        this.notify();
        return true;
    }

    onChanged(listener: () => void): () => void {
        this.listeners.push(listener);
        return () => {
            this.listeners = this.listeners.filter((item) => item !== listener);
        };
    }

    private notify(): void {
        for (const listener of this.listeners.slice()) {
            if (this.listeners.includes(listener)) listener();
        }
    }

    refreshSimple(campIds: readonly number[], fullBatch = false): Promise<boolean> {
        return this.refresh(campIds, false, fullBatch);
    }

    refreshDetail(campIds: readonly number[], force = false): Promise<boolean> {
        if (force) {
            const revision = ++this.revision;
            for (const id of campIds) this.appliedRevisions.set(id, revision);
            const key = `detail:${Array.from(new Set(campIds.filter(isBigMapCampId))).sort((a, b) => a - b).join(',')}`;
            const pending = this.pending.get(key);
            if (pending) return pending.then(() => this.refreshDetail(campIds));
        }
        return this.refresh(campIds, true);
    }

    dispose(): void {
        this.scope.dispose();
    }

    private refresh(campIds: readonly number[], isDetail: boolean, fullBatch = false): Promise<boolean> {
        if (this.scope.disposed) return Promise.resolve(false);
        const ids = Array.from(new Set(campIds.filter(isBigMapCampId))).sort((a, b) => a - b);
        if (ids.length === 0) return Promise.resolve(false);

        const stale = ids.filter((id) => this.now() - (this.updatedAt.get(id) ?? -Infinity)
            >= BIGMAP_CAMP_REFRESH_SECONDS * 1000);

        if (!isDetail && stale.length === 0) return Promise.resolve(false);
        let due = isDetail || fullBatch ? ids : stale;
        let key = `${isDetail ? 'detail' : 'simple'}:${due.join(',')}`;
        const pending = this.pending.get(key);
        if (pending) return pending;
        if (!isDetail) {

            if (fullBatch && due.some((id) => this.simplePendingIds.has(id))) {
                this.scheduleSimpleFollowUp(ids);
                return Promise.resolve(false);
            }
            due = due.filter((id) => !this.simplePendingIds.has(id));
            if (due.length === 0) return Promise.resolve(false);
            key = `simple:${due.join(',')}`;
            for (const id of due) this.simplePendingIds.add(id);
        }
        const revision = ++this.revision;
        const request = this.load(due, isDetail, revision).finally(() => {
            this.pending.delete(key);
            if (!isDetail) for (const id of due) this.simplePendingIds.delete(id);
        });
        this.pending.set(key, request);
        if (!isDetail) {
            this.simpleTasks.add(request);
            const release = (): void => { this.simpleTasks.delete(request); };
            void request.then(release, release);
        }
        return request;
    }

    private scheduleSimpleFollowUp(ids: readonly number[]): void {
        this.followUpIds = ids;
        if (this.followUpQueued) return;
        this.followUpQueued = true;
        void this.waitSimpleIdle().then(() => {
            this.followUpQueued = false;
            const next = this.followUpIds;
            this.followUpIds = null;
            if (next == null || this.scope.disposed) return;
            void this.refresh(next, false, true);
        });
    }

    private async waitSimpleIdle(): Promise<void> {
        while (this.simpleTasks.size > 0) await Promise.all([...this.simpleTasks]);
    }

    private async loadRoles(campId: number, revision: number): Promise<boolean> {
        try {
            const response = await withTimeout(this.gateway.fetchRoles(campId), READ_TIMEOUT_MS, () => null);
            if (this.scope.disposed) return false;
            const infos = normalizeBigMapCampRoleInfos(response, campId);

            if (!infos) return false;
            if (revision < (this.roleRevisions.get(campId) ?? 0)) return false;
            this.roleSnapshots.set(campId, infos);
            this.roleRevisions.set(campId, revision);

            this.roleUpdatedAt.set(campId, this.now());
            return true;
        } catch {
            return false;
        }
    }

    private async load(ids: readonly number[], isDetail: boolean, revision: number): Promise<boolean> {
        try {
            const response = await withTimeout(
                isDetail ? this.gateway.fetchDetail(ids) : this.gateway.fetchSimple(ids),
                READ_TIMEOUT_MS, () => null,
            );
            if (this.scope.disposed) return false;
            const infos = normalizeBigMapCampInfos(response, isDetail);
            if (!infos) return false;
            const requested = new Set(ids);
            let received = false;
            for (const info of infos) {
                if (!requested.has(info.campId)) continue;
                received = true;
                if (revision < (this.appliedRevisions.get(info.campId) ?? 0)) continue;
                this.snapshots.set(info.campId, this.merge(info));
                this.appliedRevisions.set(info.campId, revision);
                this.updatedAt.set(info.campId, this.now());
            }
            return received;
        } catch {
            return false;
        }
    }

    private merge(next: IBigMapCampInfo): IBigMapCampInfo {
        const old = this.snapshots.get(next.campId);
        if (next.detailed || !old) return next;
        return {
            ...old,
            campId: next.campId,
            opType: next.opType,

            occupyRoleId: next.opType === 1 ? old.occupyRoleId : '',
            occupyRoleName: next.opType === 1 ? old.occupyRoleName : '',
        };
    }
}
