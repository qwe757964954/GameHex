import type { ZCRuntimeRules } from '../ZCGameRuntimeConfig';

export interface ZCArtifactState {
    artifactReadyUses: number;
    artifactCharge: number;
    artifactCooldown: number;
    enemyFrozenSeconds: number;
}

export type ZCArtifactActivation =
    | { ok: true }
    | { ok: false; reason: 'cooldown' | 'not-ready' };

/** 神器的存量、充能、冷却和冻结；打谁由模型编排层决定，这里只管状态。*/
export class ZCArtifactSystem {
    static normalize(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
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
        state.enemyFrozenSeconds = Number.isFinite(state.enemyFrozenSeconds)
            ? Math.max(0, state.enemyFrozenSeconds)
            : 0;
    }

    static chargeFromDevelopment(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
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
     * 扣掉一次使用并进冷却。
     *
     * 🔴 **这里不产生伤害、也不冻结敌军**（2026-11-27 起）：那一击要等全屏水浪播完才正式生效
     * （用户：「神器技能的伤害判定需要在特效播放完才开始计算正式生效」）。所以本方法只负责
     * 「消耗 + 冷却」，真正的效果由 {@link applyEffect} 在结算那一拍调用
     * （`ZCGameModel.flushArtifactImpacts`）。冷却从**点击**那一刻开始算，不从结算算 ——
     * 否则连点两次会变成"第二次等第三次的冷却"。
     */
    static activate(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): ZCArtifactActivation {
        if (state.artifactCooldown > 0) return { ok: false, reason: 'cooldown' };
        if (state.artifactReadyUses <= 0) return { ok: false, reason: 'not-ready' };
        state.artifactReadyUses -= 1;
        state.artifactCooldown = rules.artifactCooldownSeconds;
        return { ok: true };
    }

    /**
     * 伤害与冻结真正生效的那一拍（特效播完时由模型调用）。
     *
     * 只做「上冻结」这一件事：掉血走 `ZCGameModel.damageUnit`（要过减伤、护盾、飘字、击杀奖励
     * 那一整套），放在这里会让系统层摸到模型规则边界。
     */
    static applyEffect(state: ZCArtifactState, rules: Readonly<ZCRuntimeRules>): void {
        state.enemyFrozenSeconds = rules.artifactFreezeSeconds;
    }

    static tick(state: ZCArtifactState, deltaSeconds: number): void {
        state.artifactCooldown = Math.max(0, state.artifactCooldown - deltaSeconds);
        state.enemyFrozenSeconds = Math.max(0, state.enemyFrozenSeconds - deltaSeconds);
    }
}
