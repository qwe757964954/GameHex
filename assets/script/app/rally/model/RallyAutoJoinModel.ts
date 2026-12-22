import {
    rallyAutoJoinOpen,
    rallyAutoJoinMaxCount,
    rallyStaminaCost,
    rallyAutoJoinPrepaid,
    rallyAutoJoinRefund,
} from './RallyRules';
import {
    RallyAutoJoinReason,
    RallyAutoJoinState,
    type IRallyAutoJoinServerState,
    type IRallyAutoJoinType,
    type IRallyConfig,
} from './RallyTypes';

export interface IRallyAutoJoinModelDeps {
    readonly config: IRallyConfig;
    readonly now: () => number;
    readonly monsterCost?: (targetId: number) => number;
}

export interface IRallyAutoJoinTypeOption {
    readonly typeId: number;
    readonly name: string;
    readonly staminaCost: number;
    readonly queueCount: number;
    readonly queueMax: number;
}

export interface IRallyAutoJoinDraftView {
    readonly joinTypes: readonly number[];
    readonly count: number;
    readonly hasLineup: boolean;
}

export interface IRallyAutoJoinEffect {
    readonly reason: number;
    readonly state: IRallyAutoJoinServerState;
}

export class RallyAutoJoinModel {
    private server: IRallyAutoJoinServerState | null = null;
    private receivedAt = 0;
    private joinTypes: number[] = [];
    private count = 0;
    private attr: CmdBattleRoleAttr | null = null;
    private readonly listeners = new Set<() => void>();

    private readonly typeCosts = new Map<number, number>();
    private participating = false;

    constructor(private readonly deps: IRallyAutoJoinModelDeps) {
        const monsterCost = deps.monsterCost;
        if (!monsterCost) return;
        for (const target of deps.config.targets.values()) {
            if (!rallyAutoJoinOpen(target) || target.openRally === 0) continue;
            const cost = rallyStaminaCost(monsterCost(target.targetId), target);
            this.typeCosts.set(target.targetType, Math.max(cost, this.typeCosts.get(target.targetType) ?? 0));
        }
    }

    get inBattle(): boolean {
        return this.participating;
    }

    get state(): IRallyAutoJoinServerState | null {
        return this.server;
    }

    get isOpen(): boolean {
        return this.server !== null && this.server.state === RallyAutoJoinState.Open;
    }

    get usedCount(): number {
        return this.server?.usedCount ?? 0;
    }

    get totalCount(): number {
        return this.server?.totalCount ?? 0;
    }

    get prepaidStamina(): number {
        return this.server?.prepaidStamina ?? 0;
    }

    get closeReason(): number {
        return this.server?.closeReason ?? 0;
    }

    get draft(): IRallyAutoJoinDraftView {
        return { joinTypes: [...this.joinTypes], count: this.count, hasLineup: this.attr !== null };
    }

    get lineupAttr(): CmdBattleRoleAttr | null {
        return this.attr;
    }

    remainSeconds(): number {
        const server = this.server;
        if (!server || server.state !== RallyAutoJoinState.Open) return 0;
        const elapsed = Math.max(0, Math.floor(this.deps.now() - this.receivedAt));
        return Math.max(0, server.remainSeconds - elapsed);
    }

    typeOptions(): readonly IRallyAutoJoinTypeOption[] {
        const options: IRallyAutoJoinTypeOption[] = [];
        const seen = new Set<number>();
        const serverTypes = this.server?.joinTypes ?? [];
        for (const configType of this.deps.config.battle.autoJoinTypes) {
            const runtime = serverTypes.find((item) => item.typeId === configType.typeId);
            options.push(optionOf(configType.typeId, configType.name || runtime?.name || '', runtime, this.typeCosts.get(configType.typeId)));
            seen.add(configType.typeId);
        }
        for (const runtime of serverTypes) {
            if (seen.has(runtime.typeId)) continue;
            options.push(optionOf(runtime.typeId, runtime.name, runtime));
        }
        return options;
    }

    selectedCost(): number {
        let cost = 0;
        for (const type of this.typeOptions()) {
            if (this.joinTypes.includes(type.typeId)) cost = Math.max(cost, type.staminaCost);
        }
        return cost;
    }

    maxSelectable(stamina: number): number {
        const battle = this.deps.config.battle;
        return rallyAutoJoinMaxCount({
            maxCount: battle.autoJoinMaxCount,
            staminaCap: battle.autoJoinStaminaCap,
            singleCost: this.selectedCost(),
            stamina,
        });
    }

    prepaidPreview(): number {
        return rallyAutoJoinPrepaid(this.count, this.selectedCost(), this.deps.config.battle.autoJoinStaminaCap);
    }

    refundPreview(): number {
        const server = this.server;
        const battle = this.deps.config.battle;
        if (!server || !battle.autoJoinRefundUnused || !battle.staminaRefundBeforeStart) return 0;
        return rallyAutoJoinRefund(server.prepaidStamina, server.usedCount, server.totalCount);
    }

    canStart(stamina: number, targetAllowed: boolean): boolean {
        const battle = this.deps.config.battle;
        if (!battle.autoJoinEnabled || !targetAllowed || this.isOpen) return false;
        if (this.joinTypes.length === 0 || this.attr === null) return false;
        const max = this.maxSelectable(stamina);
        return this.count >= 1 && this.count <= max;
    }

    canStop(): boolean {
        return this.isOpen;
    }

    applyState(state: IRallyAutoJoinServerState): void {
        this.server = state;
        this.receivedAt = this.deps.now();
        this.emit();
    }

    applyBro(effect: IRallyAutoJoinEffect): void {
        if (effect.reason === RallyAutoJoinReason.Joined) this.participating = true;
        if (effect.reason === RallyAutoJoinReason.Settled) this.participating = false;
        this.applyState(effect.state);
    }

    toggleType(typeId: number): boolean {
        if (this.isOpen) return false;
        if (!this.typeOptions().some((type) => type.typeId === typeId)) return false;
        const index = this.joinTypes.indexOf(typeId);
        if (index >= 0) this.joinTypes.splice(index, 1);
        else this.joinTypes.push(typeId);
        this.emit();
        return true;
    }

    setCount(count: number, stamina: number): void {
        if (this.isOpen) return;
        const max = this.maxSelectable(stamina);
        const next = Number.isFinite(count) ? Math.floor(count) : 0;
        this.count = Math.min(max, Math.max(0, next));
        this.emit();
    }

    setLineup(attr: CmdBattleRoleAttr | null): boolean {
        if (this.isOpen) return false;
        this.attr = attr;
        this.emit();
        return true;
    }

    clear(): void {
        this.participating = false;
        this.server = null;
        this.receivedAt = 0;
        this.joinTypes = [];
        this.count = 0;
        this.attr = null;
        this.emit();
    }

    onChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    dispose(): void {
        this.participating = false;
        this.server = null;
        this.joinTypes = [];
        this.attr = null;
        this.listeners.clear();
    }

    private emit(): void {
        for (const listener of this.listeners) listener();
    }
}

function optionOf(typeId: number, name: string, runtime: IRallyAutoJoinType | undefined, fallbackCost = 0): IRallyAutoJoinTypeOption {
    return {
        typeId,
        name,
        staminaCost: runtime && runtime.staminaCost > 0 ? runtime.staminaCost : fallbackCost,
        queueCount: runtime?.queueCount ?? 0,
        queueMax: runtime?.queueMax ?? 0,
    };
}