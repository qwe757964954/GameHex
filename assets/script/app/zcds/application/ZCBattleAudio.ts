import { GAME_AUDIO } from '../../ResConst';
import { ZCAttackTrait, ZCCombatEventType } from '../model/ZCCombatCatalog';
import { ZCCombatAudioCue, type DeepReadonly, type ZCCombatAudioCueEvent, type ZCCombatEvent } from '../model/ZCGameTypes';
import { ZCOwner } from '../model/ZCMapConfig';
import { isZCActiveSkillCast } from '../model/ZCSkillAnnounceRules';

export interface IZCBattleAudioSource {
    readonly trait: ZCAttackTrait;
    readonly attackSkillId: number;

    readonly activeSkillIds?: readonly number[];
}

type ZCAudibleEvent = Readonly<Pick<ZCCombatEvent, 'id' | 'owner' | 'sourceUnitId' | 'type' | 'skillId' | 'startedAt' | 'empowered'>>
    & Partial<Pick<ZCCombatEvent, 'beamHold' | 'damage' | 'effectKey' | 'effectPrefabPath' | 'audioCue'>>;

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

        if (event.owner !== ZCOwner.Player) return '';
        if (event.audioCue === ZCCombatAudioCue.Mute) return '';
        if (event.beamHold || event.effectKey === 'hit') return '';
        if (event.audioCue === ZCCombatAudioCue.Explosion) return GAME_AUDIO.explosion;

        const source = sourceOf(event.sourceUnitId);
        if (event.audioCue === ZCCombatAudioCue.Skill) return source ? this.skillClipOf(source) : '';
        if (event.audioCue === ZCCombatAudioCue.Attack) return source ? this.attackClipOf(source) : '';

        if (source && event.skillId > 0) {
            if (event.empowered || isZCActiveSkillCast(event, source)) {
                return this.skillClipOf(source);
            }
            if (event.skillId === source.attackSkillId) {

                if (event.type === ZCCombatEventType.Area && event.damage === 0) return '';
                return this.attackClipOf(source);
            }
        }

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
