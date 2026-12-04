import { GAME_AUDIO } from '../../ResConst';
import { ZCAttackTrait, ZCCombatEventType } from '../model/ZCCombatCatalog';
import { ZCCombatAudioCue, type DeepReadonly, type ZCCombatAudioCueEvent, type ZCCombatEvent } from '../model/ZCGameTypes';
import { ZCOwner } from '../model/ZCMapConfig';
import { isZCActiveSkillCast } from '../model/ZCSkillAnnounceRules';

export interface IZCBattleAudioSource {
    readonly trait: ZCAttackTrait;
    readonly attackSkillId: number;
    /**
     * 这条攻击档案上登记的主动技能行（武将技 `empoweredSkillId` / 副轨 `secondarySkillId`）。
     *
     * 被动表现事件（冲锋护盾 / 召唤 / 践踏落点）也带 `skillId` 走在同一条 `combatEvents` 上，
     * 只按「skillId ≠ 普攻」判会让它们一起响技能音。缺省 / 空数组表示没有主动技能行。
     */
    readonly activeSkillIds?: readonly number[];
}

type ZCAudibleEvent = Readonly<Pick<ZCCombatEvent, 'id' | 'owner' | 'sourceUnitId' | 'type' | 'skillId' | 'startedAt' | 'empowered'>>
    & Partial<Pick<ZCCombatEvent, 'beamHold' | 'damage' | 'effectKey' | 'effectPrefabPath' | 'audioCue'>>;

/** 同一个 key 在这个秒数内只响一次，避免一排同职业单位同拍出手或一帧多条事件叠成噪音。*/
const MIN_CLIP_INTERVAL_SECONDS = 0.18;

const ATTACK_CLIP_BY_TRAIT: Readonly<Partial<Record<ZCAttackTrait, string>>> = {
    [ZCAttackTrait.Archer]: GAME_AUDIO.archerAttack,
    [ZCAttackTrait.Warrior]: GAME_AUDIO.warriorAttack,
    [ZCAttackTrait.Mage]: GAME_AUDIO.mageAttack,
    [ZCAttackTrait.Tank]: GAME_AUDIO.tankAttack,
};

const SKILL_CLIP_BY_TRAIT: Readonly<Partial<Record<ZCAttackTrait, string>>> = {
    [ZCAttackTrait.Archer]: GAME_AUDIO.archerSkill,
    [ZCAttackTrait.Warrior]: GAME_AUDIO.warriorSkill,
    [ZCAttackTrait.Mage]: GAME_AUDIO.mageSkill,
    [ZCAttackTrait.Tank]: GAME_AUDIO.tankSkill,
};

/**
 * 战斗音效。
 *
 * 1. 只播本机玩家一方（`event.owner === 'player'`），敌方 / NPC 的同职业、同技能一律静音。
 * 2. 普攻取 `<职业>普攻`；主动技能与强化技优先取 `<职业>技能`（优先于爆炸素材兜底）；
 *    仅真实命中爆炸 / 陷阱引爆 / 导弹命中播 `爆炸技能`，过滤 0 伤害余波、被动与持续波次。
 * 3. 同一 key 在 {@link MIN_CLIP_INTERVAL_SECONDS} 内只响一次，跨事件、跨单位合并。
 */
export class ZCBattleAudio {
    private seen = new Set<number>();
    private active = new Set<number>();
    private readonly lastPlayedAt = new Map<string, number>();

    reset(): void {
        this.seen.clear();
        this.active.clear();
        this.lastPlayedAt.clear();
    }

    present(
        events: readonly ZCAudibleEvent[],
        now: number,
        sourceOf: (id: number) => IZCBattleAudioSource | undefined,
        play: (key: string) => void,
        projectiles?: readonly ZCAudibleEvent[],
        cues?: readonly DeepReadonly<ZCCombatAudioCueEvent>[],
    ): void {
        if (!Number.isFinite(now)) return;
        if (cues && cues.length > 0) this.presentCues(cues, now, play);
        this.presentEvents(events, now, sourceOf, play);
        if (projectiles) this.presentEvents(projectiles, now, sourceOf, play);
        const previous = this.seen;
        this.seen = this.active;
        this.active = previous;
        this.active.clear();
    }

    private presentCues(
        cues: readonly DeepReadonly<ZCCombatAudioCueEvent>[],
        now: number,
        play: (key: string) => void,
    ): void {
        for (const cue of cues) {
            if (cue.owner !== ZCOwner.Player) continue;
            if (!Number.isFinite(cue.startedAt) || cue.startedAt > now) continue;
            this.tryPlay(this.clipForCue(cue.kind, cue.trait), now, play);
        }
    }

    private presentEvents(
        events: readonly ZCAudibleEvent[],
        now: number,
        sourceOf: (id: number) => IZCBattleAudioSource | undefined,
        play: (key: string) => void,
    ): void {
        for (const event of events) {
            if (!Number.isFinite(event.startedAt) || event.startedAt > now) continue;
            if (this.active.has(event.id)) continue;
            this.active.add(event.id);
            if (this.seen.has(event.id)) continue;
            this.tryPlay(this.clipOf(event, sourceOf), now, play);
        }
    }

    private tryPlay(key: string, now: number, play: (key: string) => void): void {
        if (!key) return;
        const last = this.lastPlayedAt.get(key);
        if (last !== undefined && now - last < MIN_CLIP_INTERVAL_SECONDS) return;
        this.lastPlayedAt.set(key, now);
        play(key);
    }

    private clipForCue(kind: Exclude<ZCCombatAudioCue, ZCCombatAudioCue.Mute>, trait: ZCAttackTrait): string {
        if (kind === ZCCombatAudioCue.Explosion) return GAME_AUDIO.explosion;
        if (kind === ZCCombatAudioCue.Skill) return SKILL_CLIP_BY_TRAIT[trait] ?? '';
        return ATTACK_CLIP_BY_TRAIT[trait] ?? '';
    }

    private clipOf(event: ZCAudibleEvent, sourceOf: (id: number) => IZCBattleAudioSource | undefined): string {
        // 只播玩家这方，敌方 / NPC 的同职业技能不响。
        if (event.owner !== ZCOwner.Player) return '';
        if (event.audioCue === ZCCombatAudioCue.Mute) return '';
        if (event.beamHold || event.effectKey === 'hit') return '';
        if (event.audioCue === ZCCombatAudioCue.Explosion) return GAME_AUDIO.explosion;

        const source = sourceOf(event.sourceUnitId);
        if (event.audioCue === ZCCombatAudioCue.Skill) return source ? this.skillClipOf(source) : '';
        if (event.audioCue === ZCCombatAudioCue.Attack) return source ? this.attackClipOf(source) : '';

        // 优先识别职业主动/强化技能（即使复用普攻爆炸特效也先播职业技能音）。
        if (source && event.skillId > 0) {
            if (event.empowered || isZCActiveSkillCast(event, source)) {
                return this.skillClipOf(source);
            }
            if (event.skillId === source.attackSkillId) {
                // 普攻只认出手那一拍，命中爆炸 / 落点这类 0 伤害的地面表现不重复响。
                if (event.type === ZCCombatEventType.Area && event.damage === 0) return '';
                return this.attackClipOf(source);
            }
        }
        // 兜底：仅对区域型有效爆炸兜底，过滤显式 0 伤害余波。
        if (event.type === ZCCombatEventType.Area
            && event.damage !== 0
            && (event.effectPrefabPath?.includes('爆炸') || event.effectPrefabPath?.includes('导弹技能命中'))) {
            return GAME_AUDIO.explosion;
        }
        return '';
    }

    private attackClipOf(source: IZCBattleAudioSource): string {
        return ATTACK_CLIP_BY_TRAIT[source.trait] ?? '';
    }

    private skillClipOf(source: IZCBattleAudioSource): string {
        return SKILL_CLIP_BY_TRAIT[source.trait] ?? '';
    }
}
