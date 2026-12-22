import { rallyCountdownRemain, rallyJoinSlots } from './RallyRules';
import {
    RallyBroReason,
    RallyTeamPhase,
    RallyTeamState,
    RallyUnitType,
    type IRallyConfig,
    type IRallyMember,
    type IRallyTeam,
} from './RallyTypes';
import type { IRallyTeamBro } from './RallyProtocol';

export type RallyTeamEffect =
    | { readonly kind: 'started' }
    | { readonly kind: 'closed'; readonly reason: RallyBroReason }
    | { readonly kind: 'removed' }
    | { readonly kind: 'updated' };

export interface IRallyTeamModelDeps {
    readonly config: IRallyConfig;
    readonly selfRoleId: string;
    readonly now: () => number;
}

export class RallyTeamModel {
    private current: IRallyTeam | null = null;
    private readonly listeners = new Set<() => void>();

    constructor(private readonly deps: IRallyTeamModelDeps) {}

    get team(): IRallyTeam | null {
        return this.current;
    }

    get phase(): RallyTeamPhase {
        if (!this.current) return RallyTeamPhase.Idle;
        return this.current.state === RallyTeamState.Fighting ? RallyTeamPhase.Fighting : RallyTeamPhase.Gathering;
    }

    get selfRoleId(): string {
        return this.deps.selfRoleId;
    }

    get isLeader(): boolean {
        return !!this.current && this.current.leaderId === this.deps.selfRoleId;
    }

    get isMember(): boolean {
        return this.memberOf(this.deps.selfRoleId) !== null;
    }

    get selfMember(): IRallyMember | null {
        return this.memberOf(this.deps.selfRoleId);
    }

    get isAutoJoinSeat(): boolean {
        return this.selfMember?.unitType === RallyUnitType.AutoJoin;
    }

    memberOf(roleId: string): IRallyMember | null {
        return this.current?.members.find((member) => member.roleId === roleId) ?? null;
    }

    get capacity(): number {
        return this.current?.capacity ?? 0;
    }

    get memberSlots(): number {
        return rallyJoinSlots(this.capacity);
    }

    get freeSlots(): number {
        const team = this.current;
        return team ? Math.max(0, team.capacity - team.members.length) : 0;
    }

    remainSeconds(): number {
        const team = this.current;
        if (!team || team.state === RallyTeamState.Fighting) return 0;
        return rallyCountdownRemain(team.countdownEndAt, this.deps.now());
    }

    canStart(): boolean {
        return !!this.current && this.isLeader && this.current.state === RallyTeamState.Gathering
            && this.deps.config.battle.allowImmediateBattle;
    }

    canDisband(): boolean {
        return !!this.current && this.isLeader && this.current.state === RallyTeamState.Gathering;
    }

    canQuit(): boolean {
        return !!this.current && !this.isLeader && this.isMember && this.current.state === RallyTeamState.Gathering;
    }

    canKick(memberId: string): boolean {
        const team = this.current;
        if (!team || !this.isLeader || team.state !== RallyTeamState.Gathering) return false;
        if (!memberId || memberId === this.deps.selfRoleId || memberId === team.leaderId) return false;
        return team.members.some((member) => member.roleId === memberId);
    }

    canInvite(): boolean {
        const team = this.current;
        return !!team && this.isLeader && team.state === RallyTeamState.Gathering && team.members.length < team.capacity;
    }

    acceptTeam(team: IRallyTeam): void {
        this.current = team;
        this.emit();
    }

    applyBro(bro: IRallyTeamBro): RallyTeamEffect | null {
        const current = this.current;
        if (!current || bro.teamId !== current.teamId) return null;
        if (bro.reason === RallyBroReason.Disband || bro.reason === RallyBroReason.Timeout) {
            this.current = null;
            this.emit();
            return { kind: 'closed', reason: bro.reason };
        }
        if (bro.reason === RallyBroReason.Start) {
            const next = bro.team ?? { ...current, state: RallyTeamState.Fighting, countdownEndAt: 0 };
            if (next.members.length && !next.members.some(member => member.roleId === this.deps.selfRoleId)) {
                this.clear();
                return { kind: 'removed' };
            }
            this.current = {
                ...next, state: RallyTeamState.Fighting,
                members: next.members.length ? next.members : current.members,
            };
            this.emit();
            return { kind: 'started' };
        }
        if (current.state === RallyTeamState.Fighting) return null;
        if (bro.reason === RallyBroReason.Join || bro.reason === RallyBroReason.LeaderChanged) {
            if (!bro.team) return null;
            this.current = bro.team;
            this.emit();
            return { kind: 'updated' };
        }
        if (bro.reason === RallyBroReason.Leave) {
            const team = bro.team ?? current;
            const hasSelf = team.members.length === 0
                || team.members.some((member) => member.roleId === this.deps.selfRoleId);
            if (!hasSelf) {
                this.current = null;
                this.emit();
                return { kind: 'removed' };
            }
            if (!bro.team) return null;
            this.current = bro.team;
            this.emit();
            return { kind: 'updated' };
        }
        return null;
    }

    clear(): void {
        if (!this.current) return;
        this.current = null;
        this.emit();
    }

    onChanged(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    dispose(): void {
        this.current = null;
        this.listeners.clear();
    }

    private emit(): void {
        for (const listener of this.listeners) listener();
    }
}