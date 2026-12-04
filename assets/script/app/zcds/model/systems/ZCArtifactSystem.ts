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

/** 神器的存量、充能、冷却和冻结；打谁由模型编排层决定，这里只管状态。*/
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

    /**
     * 扣掉一次使用并进冷却。这里不产生伤害、也不冻结敌军：那一击要等全屏水浪播完才生效，
     * 真正效果由 applyEffect 在结算那一拍调用（ZCGameModel.flushArtifactImpacts）。
     * 冷却从点击那一刻算，不从结算算，否则连点两次会变成「第二次等第三次的冷却」。
     */
    static activate(state: ZCArtifactChargeState, rules: Readonly<ZCArtifactChargeRules>): ZCArtifactActivation {
        if (state.artifactCooldown > 0) return { ok: false, reason: 'cooldown' };
        if (state.artifactReadyUses <= 0) return { ok: false, reason: 'not-ready' };
        state.artifactReadyUses -= 1;
        state.artifactCooldown = rules.artifactCooldownSeconds;
        return { ok: true };
    }

    /**
     * 伤害与冻结真正生效的那一拍（特效播完时由模型调用）。这里只上冻结：
     * 掉血走 ZCGameModel.damageUnit（要过减伤、护盾、飘字、击杀奖励整套），放这里会让系统层摸到模型边界。
     */
    static applyEffect(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
        state.enemyFrozenSeconds = rules.artifactFreezeSeconds;
    }

    static tick(state: ZCArtifactState, deltaSeconds: number): void {
        state.artifactCooldown = Math.max(0, state.artifactCooldown - deltaSeconds);
        state.enemyFrozenSeconds = Math.max(0, state.enemyFrozenSeconds - deltaSeconds);
    }
}
