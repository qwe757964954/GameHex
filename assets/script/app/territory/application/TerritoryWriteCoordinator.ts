import {
    TERRITORY_REQUEST_STATUS,
    TerritoryRequestStatus,
    type TerritoryRequestTransportFailure,
} from '../model/TerritoryRequestStatus';

export type TerritorySendStatus = TerritoryRequestStatus.Ok | TerritoryRequestTransportFailure;

export enum TERRITORY_WRITE_KIND {
    Unlock = 'unlock',
    Pass = 'pass',
    Sweep = 'sweep',
    IdleReward = 'idleReward',
    MonsterBox = 'monsterBox',
}

export interface ITerritoryWriteTicket {
    readonly id: number;
    readonly kind: TERRITORY_WRITE_KIND;
    readonly cellId: number;
    readonly pending: Set<number> | null;
    readonly loadId: number;
    readonly requestId: number;
    readonly exitBusy: (() => void) | null;
    readonly sentAt: number;
    readonly handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean;
}

export interface ITerritoryWriteHooks {
    emitStateChange(): void;
    setBusy(busy: boolean, text?: string, approach?: boolean): void;
    currentLoadId(): number;
    chapterLabel(): string | number;
}

export interface ITerritoryWriteBegin {
    readonly kind: TERRITORY_WRITE_KIND;
    readonly cellId: number;
    readonly pending: Set<number> | null;
    readonly busyText: string | null;
    readonly send: () => TerritorySendStatus;
    readonly handle: (result: unknown, ticket: ITerritoryWriteTicket) => boolean;
    readonly approachBusy?: boolean;
}

export class TerritoryWriteCoordinator {
    readonly pendingFixedResourceCells = new Set<number>();
    readonly pendingRandomResourceCells = new Set<number>();
    readonly pendingMonsterBoxCells = new Set<number>();
    readonly writeTickets: ITerritoryWriteTicket[] = [];
    startingBattle = false;
    battleWriteCell: number | null = null;
    battleHandoff = false;
    interactionId = 0;
    interactionCell: number | null = null;
    busyCount = 0;
    private writeTicketSeq = 0;
    private readonly busyReleases = new Set<() => void>();

    hasPendingWrites(): boolean {
        return this.pendingFixedResourceCells.size > 0
            || this.pendingRandomResourceCells.size > 0
            || this.pendingMonsterBoxCells.size > 0;
    }

    hasInFlightWrites(): boolean {
        return this.busyCount > 0 || this.startingBattle || this.hasPendingWrites();
    }

    blockReason(): string {
        if (this.busyCount > 0) return `有写请求在途（busy=${this.busyCount}）`;
        if (this.pendingFixedResourceCells.size > 0) {
            return `固定资源格在途（${Array.from(this.pendingFixedResourceCells).join(',')}）`;
        }
        if (this.pendingRandomResourceCells.size > 0) {
            return `随机格在途（${Array.from(this.pendingRandomResourceCells).join(',')}）`;
        }
        if (this.pendingMonsterBoxCells.size > 0) {
            return `怪物宝箱在途（${Array.from(this.pendingMonsterBoxCells).join(',')}）`;
        }
        if (this.startingBattle) return '战斗正在开始';
        return '';
    }

    hasTicketOf(kind: TERRITORY_WRITE_KIND): boolean {
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].kind === kind) return true;
        }
        return false;
    }

    beginWrite(input: ITerritoryWriteBegin, hooks: ITerritoryWriteHooks): void {
        if (input.pending) {
            if (input.pending.has(input.cellId)) return;
            input.pending.add(input.cellId);
        }
        const ticket: ITerritoryWriteTicket = {
            id: ++this.writeTicketSeq,
            kind: input.kind,
            cellId: input.cellId,
            pending: input.pending,
            loadId: hooks.currentLoadId(),
            requestId: this.interactionId,
            exitBusy: input.busyText === null ? null : this.enterBusy(input.busyText, Boolean(input.approachBusy), hooks),
            sentAt: Date.now(),
            handle: input.handle,
        };
        this.writeTickets.push(ticket);
        hooks.emitStateChange();
        const status = input.send();
        if (status === TerritoryRequestStatus.Ok) return;
        this.finishWrite(ticket.id, {
            failed: status === TerritoryRequestStatus.Offline
                ? TERRITORY_REQUEST_STATUS.offline
                : TERRITORY_REQUEST_STATUS.failed,
        }, hooks);
    }

    finishNewest(kind: TERRITORY_WRITE_KIND, result: unknown, hooks: ITerritoryWriteHooks): void {
        for (let index = this.writeTickets.length - 1; index >= 0; index--) {
            const ticket = this.writeTickets[index];
            if (ticket.kind === kind) {
                this.finishWrite(ticket.id, result, hooks);
                return;
            }
        }
    }

    finishWrite(ticketId: number, result: unknown, hooks: ITerritoryWriteHooks): void {
        let index = -1;
        for (let i = 0; i < this.writeTickets.length; i += 1) {
            if (this.writeTickets[i].id === ticketId) {
                index = i;
                break;
            }
        }
        if (index < 0) return;
        const ticket = this.writeTickets.splice(index, 1)[0];
        if (ticket.pending) ticket.pending.delete(ticket.cellId);
        const loadId = hooks.currentLoadId();
        if (ticket.loadId !== loadId || ticket.requestId !== this.interactionId) {
            console.info(
                `[TerritoryModel] 第 ${hooks.chapterLabel()} 章格子 ${ticket.cellId} 的写回包被竞态作废`
                + `（交互号 ${ticket.requestId} → ${this.interactionId}），结果不记账`,
            );
            if (ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === loadId) hooks.emitStateChange();
            return;
        }
        let chained = false;
        try { chained = ticket.handle(result, ticket); }
        finally {
            if (!chained && ticket.exitBusy) ticket.exitBusy();
            if (ticket.loadId === loadId) hooks.emitStateChange();
        }
    }

    enterBusy(text: string, approach: boolean, hooks: ITerritoryWriteHooks): () => void {
        const release = () => {
            if (!this.busyReleases.delete(release)) return;
            this.busyCount -= 1;
            if (this.busyCount === 0) hooks.setBusy(false);
        };
        const wasIdle = this.busyCount === 0;
        this.busyCount += 1;
        this.busyReleases.add(release);
        if (wasIdle) hooks.setBusy(true, text, approach);
        return release;
    }

    expireTimedOut(now: number, hooks: ITerritoryWriteHooks, timeoutMs: number): void {
        if (this.writeTickets.length === 0) return;
        for (let i = this.writeTickets.length - 1; i >= 0; i--) {
            const ticket = this.writeTickets[i];
            if (!ticket) continue;
            const elapsed = now - ticket.sentAt;
            if (elapsed < timeoutMs) continue;
            console.warn(`[TerritoryModel] ${ticket.kind} 回包超时（等待 ${Math.round(elapsed)}ms，格子 ${ticket.cellId}），按失败收尾`);
            this.finishWrite(ticket.id, { failed: TERRITORY_REQUEST_STATUS.failed }, hooks);
        }
    }

    cancelInteraction(): void {
        this.interactionId += 1;
        this.startingBattle = false;
        this.battleWriteCell = null;
        this.interactionCell = null;
    }

    nextInteraction(cellId: number): number {
        this.interactionId += 1;
        this.interactionCell = cellId;
        this.startingBattle = false;
        this.battleWriteCell = null;
        this.battleHandoff = false;
        return this.interactionId;
    }

    clearPending(): void {
        this.pendingFixedResourceCells.clear();
        this.pendingRandomResourceCells.clear();
        this.pendingMonsterBoxCells.clear();
    }

    releaseAll(): void {
        for (const release of Array.from(this.busyReleases)) release();
        this.writeTickets.length = 0;
    }

    resetForLoad(): void {
        for (const ticket of this.writeTickets) ticket.exitBusy?.();
        this.writeTickets.length = 0;
        this.clearPending();
        this.startingBattle = false;
        this.battleWriteCell = null;
        this.battleHandoff = false;
    }
}