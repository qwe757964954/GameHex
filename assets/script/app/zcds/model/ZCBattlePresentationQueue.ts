import {
    HEX_PULSE_WAVE_SECONDS
} from '../../../core/hex/HexFlipPresentation';
import type { ZCAttackTrait } from './ZCCombatCatalog';
import { type ZCArtifactCast, type ZCArtifactChargeGain, type ZCBuildingDestruction, type ZCBuildingShake, type ZCBuildingType, type ZCCardReveal, type ZCCombatAudioCueEvent, type ZCFloatText, type ZCFloatTextKind, type ZCHexActivation, type ZCHitFx, type ZCHitFxSurface, type ZCMonsterDeath, type ZCNeutralReward, type ZCSkillAnnounce, ZCCombatTargetKind, ZCExtraFloatTextKind } from './ZCGameTypes';
import type { ZCFaction, ZCOwner } from './ZCMapConfig';

const FLOAT_TEXT_CAP = 96;
export const ZC_PORTAL_FLIGHT_SECONDS = 0.6;
const CARD_REVEAL_CAP = 24;
const HEX_ACTIVATION_CAP = 24;

const HIT_FX_CAP = 64;

const BUILDING_SHAKE_CAP = 32;

const EMPTY_BUILDING_SHAKES: readonly Readonly<ZCBuildingShake>[] = [];

const BUILDING_DESTRUCTION_CAP = 16;

const EMPTY_BUILDING_DESTRUCTIONS: readonly Readonly<ZCBuildingDestruction>[] = [];

const MONSTER_DEATH_CAP = 8;

const EMPTY_MONSTER_DEATHS: readonly Readonly<ZCMonsterDeath>[] = [];

const AUDIO_CUE_CAP = 64;

const EMPTY_AUDIO_CUES: readonly Readonly<ZCCombatAudioCueEvent>[] = [];

const NEUTRAL_REWARD_CAP = 16;

const ARTIFACT_CHARGE_GAIN_CAP = 16;

export const ZC_ARTIFACT_CHARGE_GAIN_SECONDS = 1;

const EMPTY_ARTIFACT_CHARGE_GAINS: readonly ZCArtifactChargeGain[] = [];

const SKILL_ANNOUNCE_LIVE_CAP = 3;

export const ZC_SKILL_ANNOUNCE_HOLD_SECONDS = 1.66;
export const ZC_SKILL_ANNOUNCE_SECONDS = 2.3;

export const ZC_ARTIFACT_CAST_SECONDS = 2.2;

const ARTIFACT_CAST_CAP = 3;

const EMPTY_ARTIFACT_CASTS: readonly Readonly<ZCArtifactCast>[] = [];

export const ZC_NEUTRAL_REWARD_FLY_SECONDS = 0.6;

export const ZC_NEUTRAL_REWARD_RISE_SECONDS = 0.6;

export const ZC_NEUTRAL_REWARD_COIN_STAGGER = 0.04;

export const ZC_NEUTRAL_REWARD_COIN_COUNT = 6;

const ZC_NEUTRAL_REWARD_COIN_TOTAL_SECONDS =
    ZC_NEUTRAL_REWARD_FLY_SECONDS
    + ZC_NEUTRAL_REWARD_COIN_STAGGER * (ZC_NEUTRAL_REWARD_COIN_COUNT - 1)
    + ZC_NEUTRAL_REWARD_RISE_SECONDS;

const ZC_NEUTRAL_REWARD_ARTIFACT_TOTAL_SECONDS = ZC_NEUTRAL_REWARD_FLY_SECONDS + 0.2;
export const ZC_NEUTRAL_REWARD_TOTAL_SECONDS = Math.max(
    ZC_NEUTRAL_REWARD_COIN_TOTAL_SECONDS,
    ZC_NEUTRAL_REWARD_ARTIFACT_TOTAL_SECONDS,
);

export const ZC_HEX_PULSE_SECONDS = 0.7;

export const ZC_HEX_SHRINK_SECONDS = ZC_HEX_PULSE_SECONDS;

export const ZC_HEX_BUILDING_SECONDS = 0.36;

export const ZC_CARD_START_SECONDS = ZC_HEX_PULSE_SECONDS;

export const ZC_CARD_REVEAL_SECONDS = 1.156;

export const ZC_HEX_ACTIVATION_SECONDS = ZC_CARD_START_SECONDS + ZC_CARD_REVEAL_SECONDS;

export const ZC_CARD_START_RATIO = ZC_CARD_START_SECONDS / ZC_HEX_ACTIVATION_SECONDS;

export const ZC_CARD_AXIS_RATIO = ZC_CARD_REVEAL_SECONDS / ZC_HEX_ACTIVATION_SECONDS;

export const ZC_CARD_FADE_START_PROGRESS = 0.62;

export const ZC_HEX_NEIGHBOR_SPAWN_SECONDS = HEX_PULSE_WAVE_SECONDS;

export interface IZCFloatTextOptions {
    readonly now: number;
    readonly kind: ZCFloatTextKind;
    readonly owner: ZCOwner;

    readonly takenFromPlayer?: true;

    readonly dealtByPlayer?: true;
    readonly value: number;
    readonly appliedDamage?: number;
    readonly x: number;
    readonly y: number;
    readonly durationSeconds: number;
}

export interface IZCHitFxOptions {
    readonly now: number;
    readonly trait: ZCAttackTrait;
    readonly owner: ZCFaction;

    readonly surface?: ZCHitFxSurface;

    readonly targetScale?: number;
    readonly x: number;
    readonly y: number;
    readonly durationSeconds: number;
}

export interface IZCCardRevealOptions {
    readonly monsterClaim?: boolean;
    readonly randomTile?: boolean;
    readonly now: number;
    readonly owner: ZCOwner;
    readonly hexId: number;
    readonly cardId: string;
    readonly building: ZCBuildingType;
    readonly tier: number;
    readonly cardName: string;
    readonly unitId: string | null;
    readonly luckText: string;
    readonly x: number;
    readonly y: number;
}

export interface IZCSkillAnnounceOptions {
    readonly now: number;
    readonly cardId: string;
    readonly skillId: number;
    readonly skillName: string;
    readonly x: number;
    readonly y: number;
}

export interface IZCNeutralRewardOptions {
    readonly now: number;
    readonly hexId: number;

    readonly itemId: number;
    readonly owner: ZCOwner;
    readonly gold: number;
    readonly artifactCharge: number;
}

export class ZCBattlePresentationQueue {
    private readonly floatingTexts: ZCFloatText[] = [];
    private readonly hitFxQueue: ZCHitFx[] = [];
    private readonly cardRevealQueue: ZCCardReveal[] = [];
    private readonly hexActivationQueue: ZCHexActivation[] = [];

    private buildingShakeQueue: ZCBuildingShake[] = [];

    private buildingDestructionQueue: ZCBuildingDestruction[] = [];

    private monsterDeathQueue: ZCMonsterDeath[] = [];

    private audioCueQueue: ZCCombatAudioCueEvent[] = [];
    private neutralRewardQueue: ZCNeutralReward[] = [];

    private readonly artifactChargeGainQueue: ZCArtifactChargeGain[] = [];

    private readonly skillAnnounceQueue: ZCSkillAnnounce[] = [];

    private readonly artifactCastQueue: ZCArtifactCast[] = [];
    private nextFloatTextId = 1;
    private nextHitFxId = 1;
    private nextCardRevealId = 1;
    private nextHexActivationId = 1;
    private nextBuildingShakeId = 1;
    private nextBuildingDestructionId = 1;
    private nextMonsterDeathId = 1;
    private nextAudioCueId = 1;
    private nextNeutralRewardId = 1;
    private nextArtifactChargeGainId = 1;
    private nextSkillAnnounceId = 1;
    private nextArtifactCastId = 1;

    get floatTexts(): readonly Readonly<ZCFloatText>[] { return this.floatingTexts; }
    get hitFxs(): readonly Readonly<ZCHitFx>[] { return this.hitFxQueue; }
    get cardReveals(): readonly Readonly<ZCCardReveal>[] { return this.cardRevealQueue; }
    get hexActivations(): readonly Readonly<ZCHexActivation>[] { return this.hexActivationQueue; }
    get neutralRewards(): readonly Readonly<ZCNeutralReward>[] { return this.neutralRewardQueue; }
    get artifactChargeGains(): readonly Readonly<ZCArtifactChargeGain>[] {
        return this.artifactChargeGainQueue.length ? this.artifactChargeGainQueue : EMPTY_ARTIFACT_CHARGE_GAINS;
    }
    get skillAnnounces(): readonly Readonly<ZCSkillAnnounce>[] { return this.skillAnnounceQueue; }
    get artifactCasts(): readonly Readonly<ZCArtifactCast>[] { return this.artifactCastQueue.length ? this.artifactCastQueue : EMPTY_ARTIFACT_CASTS; }

    pushFloatText(input: Readonly<IZCFloatTextOptions>): ZCFloatText | null {
        if (!Number.isFinite(input.value) || (input.value <= 0 && input.kind !== ZCExtraFloatTextKind.Miss)) return null;
        const text: ZCFloatText = {
            id: this.nextFloatTextId++,
            kind: input.kind,
            owner: input.owner,
            ...(input.takenFromPlayer ? { takenFromPlayer: true as const } : {}),
            ...(input.dealtByPlayer ? { dealtByPlayer: true as const } : {}),
            value: Math.max(0, Math.round(input.value)),
            ...(input.appliedDamage === undefined ? {} : { appliedDamage: input.appliedDamage }),
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: input.durationSeconds,
        };
        this.floatingTexts.push(text);
        while (this.floatingTexts.length > FLOAT_TEXT_CAP) this.floatingTexts.shift();
        return text;
    }

    pushHitFx(input: Readonly<IZCHitFxOptions>): ZCHitFx | null {
        if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
        if (!Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0) return null;
        const fx: ZCHitFx = {
            id: this.nextHitFxId++,
            trait: input.trait,
            owner: input.owner,

            surface: input.surface ?? ZCCombatTargetKind.Unit,

            targetScale: Number.isFinite(input.targetScale) && (input.targetScale as number) > 0
                ? (input.targetScale as number) : 1,
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: input.durationSeconds,
        };
        this.hitFxQueue.push(fx);
        while (this.hitFxQueue.length > HIT_FX_CAP) this.hitFxQueue.shift();
        return fx;
    }

    pushSkillAnnounce(input: Readonly<IZCSkillAnnounceOptions>): ZCSkillAnnounce | null {
        if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
        if (!input.cardId || !input.skillName) return null;
        this.pruneSkillAnnounces(input.now);
        if (this.skillAnnounceQueue.length >= SKILL_ANNOUNCE_LIVE_CAP) return null;
        const announce: ZCSkillAnnounce = {
            id: this.nextSkillAnnounceId++,
            cardId: input.cardId,
            skillId: input.skillId,
            skillName: input.skillName,
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: ZC_SKILL_ANNOUNCE_SECONDS,
        };
        this.skillAnnounceQueue.push(announce);
        return announce;
    }

    private pruneSkillAnnounces(now: number): void {
        const queue = this.skillAnnounceQueue;
        let write = 0;
        for (const item of queue) {
            if (now >= item.startedAt + item.durationSeconds) continue;
            queue[write] = item;
            write += 1;
        }
        queue.length = write;
    }

    pushArtifactCast(input: {
        readonly now: number;
        readonly owner: ZCOwner;
        readonly artifactName: string;
    }): ZCArtifactCast | null {
        const name = input.artifactName.trim();
        if (!name || !Number.isFinite(input.now)) return null;
        const queue = this.artifactCastQueue;
        let write = 0;
        for (const item of queue) {
            if (input.now >= item.startedAt + item.durationSeconds) continue;
            queue[write] = item;
            write += 1;
        }
        queue.length = write;
        const cast: ZCArtifactCast = {
            id: this.nextArtifactCastId++,
            owner: input.owner,
            artifactName: name,
            startedAt: input.now,
            durationSeconds: ZC_ARTIFACT_CAST_SECONDS,
        };
        queue.push(cast);
        while (queue.length > ARTIFACT_CAST_CAP) queue.shift();
        return cast;
    }

    removeFloatText(id: number): number {
        const index = this.floatingTexts.findIndex((text) => text.id === id);
        if (index < 0) return 0;
        const text = this.floatingTexts[index];
        this.floatingTexts.splice(index, 1);
        return text.appliedDamage ?? text.value;
    }

    pushCardReveal(input: Readonly<IZCCardRevealOptions>): void {
        this.cardRevealQueue.push({
            id: this.nextCardRevealId++,
            cardId: input.cardId,
            ...(input.monsterClaim ? { monsterClaim: true } : {}),
            ...(input.randomTile ? { randomTile: true } : {}),
            owner: input.owner,
            building: input.building,
            tier: input.tier,
            cardName: input.cardName,
            unitId: input.unitId,
            luckText: input.luckText,
            hexId: input.hexId,
            x: input.x,
            y: input.y,

            startedAt: input.now + ZC_CARD_START_SECONDS,
            durationSeconds: ZC_CARD_REVEAL_SECONDS,
        });
        while (this.cardRevealQueue.length > CARD_REVEAL_CAP) this.cardRevealQueue.shift();
    }

    pushHexActivation(now: number, hexId: number, hasCardReveal: boolean, cardRarity = 0, owner?: ZCOwner): void {
        this.hexActivationQueue.push({
            id: this.nextHexActivationId++,
            hexId,
            owner,
            hasCardReveal,

            cardRarity: Number.isFinite(cardRarity) ? cardRarity : 0,
            startedAt: now,

            durationSeconds: ZC_HEX_ACTIVATION_SECONDS,
        });
        while (this.hexActivationQueue.length > HEX_ACTIVATION_CAP) this.hexActivationQueue.shift();
    }

    pushNeutralReward(input: Readonly<IZCNeutralRewardOptions>): ZCNeutralReward | null {
        if (!Number.isFinite(input.gold) || input.gold < 0) return null;
        if (!Number.isFinite(input.artifactCharge) || input.artifactCharge < 0) return null;
        const reward: ZCNeutralReward = {
            id: this.nextNeutralRewardId++,
            hexId: input.hexId,
            itemId: input.itemId,
            owner: input.owner,
            gold: Math.round(input.gold),
            artifactCharge: Math.round(input.artifactCharge),
            startedAt: input.now,
            durationSeconds: ZC_NEUTRAL_REWARD_TOTAL_SECONDS,
        };
        this.neutralRewardQueue.push(reward);
        while (this.neutralRewardQueue.length > NEUTRAL_REWARD_CAP) this.neutralRewardQueue.shift();
        return reward;
    }

    pushArtifactChargeGain(input: { readonly now: number; readonly hexId: number; readonly amount: number }): ZCArtifactChargeGain | null {
        if (!Number.isFinite(input.now) || !Number.isFinite(input.hexId)) return null;
        if (!Number.isFinite(input.amount) || input.amount <= 0) return null;
        const gain: ZCArtifactChargeGain = {
            id: this.nextArtifactChargeGainId++,
            hexId: input.hexId,
            amount: input.amount,
            startedAt: input.now,
            durationSeconds: ZC_ARTIFACT_CHARGE_GAIN_SECONDS,
        };
        this.artifactChargeGainQueue.push(gain);
        while (this.artifactChargeGainQueue.length > ARTIFACT_CHARGE_GAIN_CAP) this.artifactChargeGainQueue.shift();
        return gain;
    }

    pushBuildingShake(hexId: number, stretch?: number): void {
        if (!Number.isFinite(hexId)) return;
        this.buildingShakeQueue.push(stretch === undefined
            ? { id: this.nextBuildingShakeId++, hexId }
            : { id: this.nextBuildingShakeId++, hexId, stretch });
        while (this.buildingShakeQueue.length > BUILDING_SHAKE_CAP) this.buildingShakeQueue.shift();
    }

    drainBuildingShakes(): readonly Readonly<ZCBuildingShake>[] {
        if (!this.buildingShakeQueue.length) return EMPTY_BUILDING_SHAKES;
        const drained = this.buildingShakeQueue;
        this.buildingShakeQueue = [];
        return drained;
    }

    pushBuildingDestruction(hexId: number): void {
        if (!Number.isFinite(hexId)) return;
        this.buildingDestructionQueue.push({ id: this.nextBuildingDestructionId++, hexId });
        while (this.buildingDestructionQueue.length > BUILDING_DESTRUCTION_CAP) this.buildingDestructionQueue.shift();
    }

    drainBuildingDestructions(): readonly Readonly<ZCBuildingDestruction>[] {
        if (!this.buildingDestructionQueue.length) return EMPTY_BUILDING_DESTRUCTIONS;
        const drained = this.buildingDestructionQueue;
        this.buildingDestructionQueue = [];
        return drained;
    }

    pushMonsterDeath(hexId: number): void {
        if (!Number.isFinite(hexId)) return;
        this.monsterDeathQueue.push({ id: this.nextMonsterDeathId++, hexId });
        while (this.monsterDeathQueue.length > MONSTER_DEATH_CAP) this.monsterDeathQueue.shift();
    }

    drainMonsterDeaths(): readonly Readonly<ZCMonsterDeath>[] {
        if (!this.monsterDeathQueue.length) return EMPTY_MONSTER_DEATHS;
        const drained = this.monsterDeathQueue;
        this.monsterDeathQueue = [];
        return drained;
    }

    pushAudioCue(input: Omit<ZCCombatAudioCueEvent, 'id'>): void {
        if (!Number.isFinite(input.startedAt)) return;
        this.audioCueQueue.push({ id: this.nextAudioCueId++, ...input });
        while (this.audioCueQueue.length > AUDIO_CUE_CAP) this.audioCueQueue.shift();
    }

    drainAudioCues(): readonly Readonly<ZCCombatAudioCueEvent>[] {
        if (!this.audioCueQueue.length) return EMPTY_AUDIO_CUES;
        const drained = this.audioCueQueue;
        this.audioCueQueue = [];
        return drained;
    }

    activationOf(hexId: number): Readonly<ZCHexActivation> | null {
        for (let index = this.hexActivationQueue.length - 1; index >= 0; index -= 1) {
            const activation = this.hexActivationQueue[index];
            if (activation.hexId === hexId) return activation;
        }
        return null;
    }

    prune(now: number): void {
        for (let index = this.floatingTexts.length - 1; index >= 0; index -= 1) {
            const text = this.floatingTexts[index];
            if (now >= text.startedAt + text.durationSeconds) this.floatingTexts.splice(index, 1);
        }
        for (let index = this.hitFxQueue.length - 1; index >= 0; index -= 1) {
            const fx = this.hitFxQueue[index];
            if (now >= fx.startedAt + fx.durationSeconds) this.hitFxQueue.splice(index, 1);
        }
        for (let index = this.cardRevealQueue.length - 1; index >= 0; index -= 1) {
            const reveal = this.cardRevealQueue[index];
            if (now >= reveal.startedAt + reveal.durationSeconds) this.cardRevealQueue.splice(index, 1);
        }
        for (let index = this.hexActivationQueue.length - 1; index >= 0; index -= 1) {
            const activation = this.hexActivationQueue[index];
            if (now >= activation.startedAt + activation.durationSeconds) this.hexActivationQueue.splice(index, 1);
        }
        for (let index = this.neutralRewardQueue.length - 1; index >= 0; index -= 1) {
            const reward = this.neutralRewardQueue[index];
            if (now >= reward.startedAt + reward.durationSeconds) this.neutralRewardQueue.splice(index, 1);
        }
        for (let index = this.artifactChargeGainQueue.length - 1; index >= 0; index -= 1) {
            const gain = this.artifactChargeGainQueue[index];
            if (now >= gain.startedAt + gain.durationSeconds) this.artifactChargeGainQueue.splice(index, 1);
        }
        for (let index = this.skillAnnounceQueue.length - 1; index >= 0; index -= 1) {
            const announce = this.skillAnnounceQueue[index];
            if (now >= announce.startedAt + announce.durationSeconds) this.skillAnnounceQueue.splice(index, 1);
        }
        for (let index = this.artifactCastQueue.length - 1; index >= 0; index -= 1) {
            const cast = this.artifactCastQueue[index];
            if (now >= cast.startedAt + cast.durationSeconds) this.artifactCastQueue.splice(index, 1);
        }
    }

    reset(): void {
        this.floatingTexts.length = 0;
        this.hitFxQueue.length = 0;
        this.cardRevealQueue.length = 0;
        this.hexActivationQueue.length = 0;
        this.buildingShakeQueue.length = 0;

        this.buildingDestructionQueue.length = 0;
        this.monsterDeathQueue.length = 0;
        this.audioCueQueue.length = 0;
        this.neutralRewardQueue.length = 0;
        this.artifactChargeGainQueue.length = 0;
        this.skillAnnounceQueue.length = 0;
        this.artifactCastQueue.length = 0;

        this.nextFloatTextId = 1;
        this.nextHitFxId = 1;
        this.nextCardRevealId = 1;
        this.nextHexActivationId = 1;
        this.nextBuildingShakeId = 1;
        this.nextBuildingDestructionId = 1;
        this.nextMonsterDeathId = 1;
        this.nextAudioCueId = 1;
        this.nextNeutralRewardId = 1;
        this.nextArtifactChargeGainId = 1;
        this.nextSkillAnnounceId = 1;
        this.nextArtifactCastId = 1;
    }
}
