import { wallDurability } from '../../../core/combat/WallDurability';
import type { IPvpWallInfo } from '../../battle/PvpWallService';

interface IWallCost {
    readonly id: number;
    readonly number: number;
}

export interface IWallTables {
    readonly levels: readonly Pick<IRefpvpWall, 'level' | 'hp' | 'itemId' | 'number' | 'istupo'>[];
    readonly skills: readonly {
        id: number; level: number; itemId: number; number: number; modify?: readonly number[];
        openSkills: number; desc: string;
    }[];
    readonly skins: readonly {
        type: number; star: number; costs: readonly { resId: number; number: number }[];
        name: string; desc: string; desc2: string; modify2: readonly number[];
    }[];
    readonly modifiers: readonly { id: number; modify: readonly { data?: Readonly<Record<string, unknown>> }[] }[];
}

const TEXT = {
    defaultWallName: '默认城墙',
    skills: ['强化护盾', '伤害减免', '城墙击破爆炸', '伤害反弹'],
    fullLevel: '已满级',
    fullStar: '已满星',
    locked: '未激活',
    canActivate: '可激活',
    owned: '已拥有',
    equipped: '使用中',
    upgrade: '升1级',
    breakthrough: '突破',
    activate: '激活城墙',
    star: '升星',
    equip: '使用',
    skillUpgrade: '升级',
    skillLocked: '未解锁',
};

const UPGRADE_STONE_ID = 10060;
const BREAKTHROUGH_STONE_ID = 10061;
const SKILL_BOOK_ID = 10062;

export interface IWallAction {
    readonly text: string;
    readonly costs: readonly (IWallCost & { owned: number })[];
    readonly enabled: boolean;
    readonly affordable: boolean;
}

export class WallModel {
    private info: IPvpWallInfo;
    private readonly hpPcts = new Map<number, number>();
    private readonly skillBases: IWallTables['skills'];
    private readonly skinBases: IWallTables['skins'];
    previewType: number;
    selectedSkillId: number;

    constructor(private readonly tables: IWallTables, info: IPvpWallInfo) {
        this.info = info;
        this.previewType = info.wall.selectType;
        this.skillBases = tables.skills.filter(row => row.level === 1).sort((a, b) => a.id - b.id);
        this.skinBases = tables.skins.filter(row => row.star === 1).sort((a, b) => a.type - b.type);
        this.selectedSkillId = this.skillBases[0]?.id ?? 1;
        for (const row of tables.modifiers) {
            const hp = row.modify.reduce((sum, atom) => {
                const value = atom.data?.['城墙生命值提升百分比'];
                return sum + (typeof value === 'number' ? value : 0);
            }, 0);
            if (hp) this.hpPcts.set(row.id, hp);
        }
    }

    selectSkill(id: number): boolean {
        if (this.selectedSkillId === id || !this.skillBases.some(base => base.id === id)) return false;
        this.selectedSkillId = id;
        return true;
    }

    applyWall(wall: IPvpWallInfo['wall']): void {
        this.info = { ...this.info, wall };
    }

    applySkill(skill: Readonly<CmdPvpWallSkill>): void {
        this.info = { ...this.info, skills: [...this.info.skills.filter(row => row.id !== skill.id), skill] };
    }

    applySkin(skin: Readonly<CmdPvpWallSkinStar>): void {
        this.info = { ...this.info, skinStars: [...this.info.skinStars.filter(row => row.type !== skin.type), skin] };
    }

    private skinStar(type: number): number {
        return this.info.skinStars.find(row => row.type === type)?.star ?? 0;
    }

    // 客户端 pvpWallSkillLevel 省略 modify。服务端四组技能每组预留 100 个等级 ID。
    private skillHpBonus(id: number, level: number): number {
        const row = this.tables.skills.find(skill => skill.id === id && skill.level === level);
        if (!row) return 0;
        if (row.modify) return this.hpBonus(row.modify);
        return this.hpPcts.get(wallSkillModifierId(id, level)) ?? 0;
    }

    private hpBonus(ids: readonly number[] = []): number {
        return ids.reduce((sum, id) => sum + (this.hpPcts.get(id) ?? 0), 0);
    }

    private action(text: string, costs: readonly IWallCost[], counts: ReadonlyMap<string, number>, enabled = true): IWallAction {
        const facts = costs.map(cost => ({ ...cost, owned: counts.get(String(cost.id)) ?? 0 }));
        return { text, costs: facts, enabled, affordable: facts.every(cost => cost.owned >= cost.number) };
    }

    private buildMaterials(
        previewType: number,
        upgradeCostId: number,
        skinMaterialId: number | null,
        counts: ReadonlyMap<string, number>,
    ): readonly { readonly id: number; readonly count: number }[] {
        const ids = previewType === 0 || skinMaterialId === null
            ? [UPGRADE_STONE_ID, BREAKTHROUGH_STONE_ID, SKILL_BOOK_ID]
            : [upgradeCostId || UPGRADE_STONE_ID, SKILL_BOOK_ID, skinMaterialId];
        return Array.from(new Set(ids)).map(id => ({ id, count: counts.get(String(id)) ?? 0 }));
    }

    present(counts: ReadonlyMap<string, number>) {
        const { wall, skills } = this.info;
        const current = this.tables.levels.find(row => row.level === wall.level);
        const next = this.tables.levels.find(row => row.level === wall.level + 1);
        const costRow = current?.itemId ? current : next;
        const isBreakthrough = !!(next && costRow?.istupo);
        const skillRows = this.skillBases.map((base, index) => {
            const level = skills.find(row => row.id === base.id)?.level ?? 0;
            const unlocked = wall.level >= base.openSkills;
            const currentSkill = this.tables.skills.find(row => row.id === base.id && row.level === level);
            const maxLevel = this.tables.skills.reduce((max, row) => row.id === base.id ? Math.max(max, row.level) : max, 0);
            const nextSkill = this.tables.skills.find(row => row.id === base.id && row.level === level + 1);
            const action = this.action(
                !unlocked ? TEXT.skillLocked : nextSkill ? TEXT.skillUpgrade : TEXT.fullLevel,
                unlocked && nextSkill ? [{ id: nextSkill.itemId, number: nextSkill.number }] : [],
                counts,
                unlocked && !!nextSkill,
            );
            return {
                id: base.id,
                level,
                maxLevel,
                name: TEXT.skills[index] ?? base.desc,
                unlockLevel: base.openSkills,
                current: currentSkill?.desc ?? '',
                next: nextSkill?.desc ?? '',
                previewDesc: base.desc,
                unlocked,
                selected: base.id === this.selectedSkillId,
                canUpgrade: action.enabled && action.affordable,
                action,
            };
        });
        const selectedSkill = skillRows.find(row => row.id === this.selectedSkillId) ?? skillRows[0];
        const unlockedSkillCount = skillRows.filter(row => row.unlocked).length;
        const skillHp = skills.reduce((sum, skill) => sum + this.skillHpBonus(skill.id, skill.level), 0);
        const cards = this.skinBases.map(base => {
            const star = this.skinStar(base.type);
            const equipped = base.type === wall.selectType;
            const owned = base.type === 0 || star > 0;
            const nextStarRow = base.type === 0
                ? undefined
                : this.tables.skins.find(row => row.type === base.type && row.star === star + 1);
            const nextAffordable = !!nextStarRow && nextStarRow.costs.every(
                cost => (counts.get(String(cost.resId)) ?? 0) >= cost.number,
            );
            const canActivate = !owned && nextAffordable;
            const canStarUp = owned && base.type !== 0 && nextAffordable;
            return {
                type: base.type,
                star,
                level: wall.level,
                equipped,
                owned,
                name: base.type === 0 ? TEXT.defaultWallName : base.name,
                status: equipped ? TEXT.equipped : owned ? TEXT.owned : canActivate ? TEXT.canActivate : TEXT.locked,
                canActivate,
                canStarUp,
                hasRedDot: canActivate || canStarUp,
            };
        });
        const skinHp = cards.reduce((sum, card) => sum + this.hpBonus(
            this.tables.skins.find(row => row.type === card.type && row.star === card.star)?.modify2,
        ), 0);
        const active = this.tables.skins.find(row => row.type === wall.selectType && row.star === this.skinStar(wall.selectType));
        const preview = cards.find(card => card.type === this.previewType) ?? cards[0];
        const previewFirstStar = this.tables.skins.find(row => row.type === preview.type && row.star === 1) ?? null;
        const skinNow = this.tables.skins.find(row => row.type === preview.type && row.star === preview.star) ?? null;
        const skinNext = preview.type === 0
            ? null
            : this.tables.skins.find(row => row.type === preview.type && row.star === preview.star + 1) ?? null;
        const skinMaterialId = previewFirstStar?.costs[0]?.resId ?? null;
        const previewFirstStarHp = preview.owned ? 0 : this.hpBonus(previewFirstStar?.modify2);
        const hp = current ? wallDurability(current.hp, skillHp + skinHp) : null;
        const nextHp = next ? wallDurability(next.hp, skillHp + skinHp) : null;
        const activatedHp = current ? wallDurability(current.hp, skillHp + skinHp + previewFirstStarHp) : null;
        const upgrade = this.action(
            next ? (isBreakthrough ? TEXT.breakthrough : TEXT.upgrade) : TEXT.fullLevel,
            next && costRow?.itemId ? [{ id: costRow.itemId, number: costRow.number }] : [],
            counts,
            !!next,
        );
        const upgradeSkin = this.action(
            preview.star ? (skinNext ? TEXT.star : TEXT.fullStar) : TEXT.activate,
            skinNext?.costs.map(cost => ({ id: cost.resId, number: cost.number })) ?? [],
            counts,
            preview.type !== 0 && !!skinNext,
        );
        return {
            wall,
            skillRows,
            selectedSkill,
            unlockedSkillCount,
            cards,
            preview,
            previewFirstStar,
            skinHp,
            skillHp,
            materials: this.buildMaterials(preview.type, costRow?.itemId ?? UPGRADE_STONE_ID, skinMaterialId, counts),
            hp,
            nextHp,
            activatedHp,
            baseHp: current?.hp ?? null,
            activeBuff: active?.desc ?? '无加成',
            isBreakthrough,
            upgrade,
            skinNow,
            skinNext,
            upgradeSkin,
            equip: this.action(TEXT.equip, [], counts, preview.owned && !preview.equipped),
        };
    }
}

export type WallViewState = ReturnType<WallModel['present']>;

export function wallSkillModifierId(skillId: number, level: number): number {
    return 36761000 + skillId * 100 + level;
}
