import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';

export enum ZCArtifactEffectType {
    FreezeDamage = 1,
    MoveSpeed = 2,
    Attack = 3,
}

export interface ZCArtifactChargeState {
    artifactReadyUses: number;
    artifactCharge: number;
    artifactCooldown: number;
}

export interface ZCArtifactState extends ZCArtifactChargeState {
    enemyFrozenSeconds: number;
}

export interface IZCAiArtifactState extends ZCArtifactChargeState {
    pendingAt: number[];
    effectUntil: number;
}

type ZCArtifactChargeRules = Pick<ZCRuntimeRules, 'artifactChargePerDevelopment' | 'artifactChargeFull'
    | 'artifactMaxStored' | 'artifactCooldownSeconds'>;

export type ZCArtifactActivation =
    | { ok: true }
    | { ok: false; reason: 'cooldown' | 'not-ready' };

export class ZCArtifactSystem {
    static normalize(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
        this.normalizeCharge(state, rules);
        state.enemyFrozenSeconds = Number.isFinite(state.enemyFrozenSeconds)
            ? Math.max(0, state.enemyFrozenSeconds)
            : 0;
    }

    static normalizeCharge(state: ZCArtifactChargeState, rules: Readonly<ZCArtifactChargeRules>): void {
        state.artifactReadyUses = Number.isFinite(state.artifactReadyUses)
            ? Math.max(0, Math.min(rules.artifactMaxStored, Math.floor(state.artifactReadyUses)))
            : 0;
        state.artifactCharge = Number.isFinite(state.artifactCharge)
            ? Math.max(0, state.artifactCharge)
            : 0;
        while (state.artifactCharge >= rules.artifactChargeFull
            && state.artifactReadyUses < rules.artifactMaxStored) {
            state.artifactReadyUses += 1;
            state.artifactCharge -= rules.artifactChargeFull;
        }
        if (state.artifactReadyUses >= rules.artifactMaxStored) state.artifactCharge = 0;
        state.artifactCharge = Math.min(state.artifactCharge, rules.artifactChargeFull);
        state.artifactCooldown = Number.isFinite(state.artifactCooldown)
            ? Math.max(0, Math.min(state.artifactCooldown, rules.artifactCooldownSeconds))
            : 0;
    }

    static chargeFromDevelopment(state: ZCArtifactChargeState, rules: Readonly<ZCArtifactChargeRules>): void {
        if (state.artifactReadyUses >= rules.artifactMaxStored) {
            state.artifactCharge = 0;
            return;
        }
        state.artifactCharge += rules.artifactChargePerDevelopment;
        if (state.artifactCharge < rules.artifactChargeFull) return;
        state.artifactReadyUses = Math.min(rules.artifactMaxStored, state.artifactReadyUses + 1);
        state.artifactCharge = 0;
    }

    static activate(state: ZCArtifactChargeState, rules: Readonly<ZCArtifactChargeRules>): ZCArtifactActivation {
        if (state.artifactCooldown > 0) return { ok: false, reason: 'cooldown' };
        if (state.artifactReadyUses <= 0) return { ok: false, reason: 'not-ready' };
        state.artifactReadyUses -= 1;
        state.artifactCooldown = rules.artifactCooldownSeconds;
        return { ok: true };
    }

    static applyEffect(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
        state.enemyFrozenSeconds = rules.artifactFreezeSeconds;
    }

    static tick(state: ZCArtifactState, deltaSeconds: number): void {
        state.artifactCooldown = Math.max(0, state.artifactCooldown - deltaSeconds);
        state.enemyFrozenSeconds = Math.max(0, state.enemyFrozenSeconds - deltaSeconds);
    }
}
