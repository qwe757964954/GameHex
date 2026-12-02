import { GAME_AUDIO, GAME_AUDIO_ROOT } from '../../ResConst';
import { ZC_ATTACK_TRAIT_NAMES, ZCCombatEventType, type ZCAttackTrait } from '../model/ZCCombatCatalog';
import type { ZCCombatEvent } from '../model/ZCGameTypes';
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
    & Partial<Pick<ZCCombatEvent, 'beamHold' | 'damage' | 'effectKey' | 'effectPrefabPath'>>;

/** 同一个 key 在这个秒数内只响一次，避免一排同职业单位同拍出手或一帧多条事件叠成噪音。*/
const MIN_CLIP_INTERVAL_SECONDS = 0.18;

/**
 * 战斗音效。
 *
 * 1. 只播本机玩家一方（`event.owner === 'player'`），敌方 / NPC 的同职业、同技能一律静音。
 * 2. 普攻取 `<职业>普攻`；主动技能取 `<职业>技能`，只在真正施法那一拍播
 *    （`empowered` 武将技 / `activeSkillIds` 内的技能行），命中余韵、末端爆炸、被动表现都不播。
 * 3. 同一 key 在 {@link MIN_CLIP_INTERVAL_SECONDS} 内只响一次，跨事件、跨单位合并。
 */
export class ZCBattleAudio {
    private seen = new Set<number>();
    private active = new Set<number>();
    private readonly lastPlayedAt = new Map<string, number>();
    present(events: readonly ZCAudibleEvent[], now: number, sourceOf: (id: number) => IZCBattleAudioSource | undefined,
        play: (key: string) => void, projectiles?: readonly ZCAudibleEvent[]): void {
        this.presentEvents(events, now, sourceOf, play);
        if (projectiles) this.presentEvents(projectiles, now, sourceOf, play);
        const previous = this.seen;
        this.seen = this.active;
        this.active = previous;
        this.active.clear();
    }

    private presentEvents(events: readonly ZCAudibleEvent[], now: number, sourceOf: (id: number) => IZCBattleAudioSource | undefined,
        play: (key: string) => void): void {
        for (const event of events) {
            if (event.startedAt > now) continue;
            if (this.active.has(event.id)) continue;
            this.active.add(event.id);
            if (this.seen.has(event.id)) continue;
            const key = this.clipOf(event, sourceOf);
            if (!key || now - (this.lastPlayedAt.get(key) ?? -Infinity) < MIN_CLIP_INTERVAL_SECONDS) continue;
            this.lastPlayedAt.set(key, now);
            play(key);
        }
    }

    private clipOf(event: ZCAudibleEvent, sourceOf: (id: number) => IZCBattleAudioSource | undefined): string {
        // 只播玩家这方，敌方 / NPC 的同职业技能不响。
        if (event.owner !== ZCOwner.Player) return '';
        if (event.beamHold || event.effectKey === 'hit') return '';
        if (event.type === ZCCombatEventType.Area && (event.effectPrefabPath?.includes('爆炸') || event.effectPrefabPath?.includes('导弹技能命中'))) {
            return GAME_AUDIO.explosion;
        }
        const source = sourceOf(event.sourceUnitId);
        if (!source || event.skillId <= 0) return '';
        // 武将技多数卡沿用普攻的技能行、只放大表现，只能靠 `empowered` 认。
        if (event.empowered) return this.skillClipOf(source);
        if (event.skillId === source.attackSkillId) {
            // 普攻只认出手那一拍，命中爆炸 / 落点这类 0 伤害的地面表现不重复响。
            if (event.type === ZCCombatEventType.Area && event.damage === 0) return '';
            return `${GAME_AUDIO_ROOT}/${ZC_ATTACK_TRAIT_NAMES[source.trait]}普攻`;
        }
        // 其它技能行与大招通报共用「主动技能真施法」判据，避免被动表现误触发。
        return isZCActiveSkillCast(event, source) ? this.skillClipOf(source) : '';
    }

    private skillClipOf(source: IZCBattleAudioSource): string {
        return `${GAME_AUDIO_ROOT}/${ZC_ATTACK_TRAIT_NAMES[source.trait]}技能`;
    }
}
