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

export enum WallTab { Upgrade = 'upgrade', Skin = 'skin' }

const TEXT = {
    skills: ['城墙生命值提升', '城墙受到伤害降低', '城墙击破爆炸', '城墙伤害反弹'],
    fullLevel: '已满级', fullStar: '已满星', locked: '未解锁', owned: '已拥有', equipped: '上阵中',
    upgrade: '升 1 级', breakthrough: '突破', activate: '激活', star: '升 1 星', equip: '上阵',
};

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
    private readonly upgradeMaterials: readonly number[];
    private readonly skinMaterials: readonly number[];
    tab: WallTab = WallTab.Upgrade;
    previewType: number;

    constructor(private readonly tables: IWallTables, info: IPvpWallInfo) {
        this.info = info;
        this.previewType = info.wall.selectType;
        this.skillBases = tables.skills.filter(row => row.level === 1).sort((a, b) => a.id - b.id);
        this.skinBases = tables.skins.filter(row => row.star === 1).sort((a, b) => a.type - b.type);
        const skillMaterials = this.skillBases.map(row => row.itemId);
        this.upgradeMaterials = Array.from(new Set(tables.levels.map(row => row.itemId).filter(Boolean).concat(skillMaterials)));
        this.skinMaterials = Array.from(new Set(this.skinBases.flatMap(row => row.costs.map(cost => cost.resId)).concat(skillMaterials)));
        for (const row of tables.modifiers) {
            const hp = row.modify.reduce((sum, atom) => {
                const value = atom.data?.['城墙生命值提升百分比'];
                return sum + (typeof value === 'number' ? value : 0);
            }, 0);
            if (hp) this.hpPcts.set(row.id, hp);
        }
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

    present(counts: ReadonlyMap<string, number>) {
        const { wall, skills } = this.info;
        const current = this.tables.levels.find(row => row.level === wall.level);
        const next = this.tables.levels.find(row => row.level === wall.level + 1);
        const costRow = current?.itemId ? current : next;
        const skillRows = this.skillBases.map((base, index) => {
            const level = skills.find(row => row.id === base.id)?.level ?? 0;
            const unlocked = wall.level >= base.openSkills;
            const currentSkill = this.tables.skills.find(row => row.id === base.id && row.level === level);
            const maxLevel = this.tables.skills.reduce((max, row) => row.id === base.id ? Math.max(max, row.level) : max, 0);
            const nextSkill = this.tables.skills.find(row => row.id === base.id && row.level === level + 1);
            return {
                id: base.id, level, maxLevel, name: TEXT.skills[index] ?? base.desc, unlockLevel: base.openSkills,
                current: currentSkill?.desc ?? '', next: nextSkill?.desc ?? '', unlocked,
                action: this.action(!unlocked ? TEXT.locked : nextSkill ? '升级' : TEXT.fullLevel,
                    unlocked && nextSkill ? [{ id: nextSkill.itemId, number: nextSkill.number }] : [],
                    counts, unlocked && !!nextSkill),
            };
        });
        const skillHp = skills.reduce((sum, skill) => sum + this.skillHpBonus(skill.id, skill.level), 0);
        const cards = this.skinBases.map(base => {
            const star = this.skinStar(base.type);
            const equipped = base.type === wall.selectType;
            const owned = base.type === 0 || star > 0;
            return { type: base.type, star, equipped, owned, name: base.name,
                status: equipped ? TEXT.equipped : owned ? TEXT.owned : TEXT.locked };
        });
        const skinHp = cards.reduce((sum, card) => sum + this.hpBonus(
            this.tables.skins.find(row => row.type === card.type && row.star === card.star)?.modify2), 0);
        const active = this.tables.skins.find(row => row.type === wall.selectType && row.star === this.skinStar(wall.selectType));
        const preview = cards.find(card => card.type === this.previewType) ?? cards[0];
        const skinNow = this.tables.skins.find(row => row.type === preview.type && row.star === preview.star);
        const skinNext = this.tables.skins.find(row => row.type === preview.type && row.star === preview.star + 1);
        const materials = this.tab === WallTab.Upgrade ? this.upgradeMaterials : this.skinMaterials;
        return {
            tab: this.tab, wall, skillRows, cards, preview, skinHp, skillHp,
            materials: materials.map(id => ({ id, count: counts.get(String(id)) ?? 0 })),
            hp: current ? wallDurability(current.hp, skillHp + skinHp) : null,
            nextHp: next ? wallDurability(next.hp, skillHp + skinHp) : null,
            baseHp: current?.hp ?? null,
            activeBuff: active?.desc ?? '无加成',
            upgrade: this.action(next ? costRow?.istupo ? TEXT.breakthrough : TEXT.upgrade : TEXT.fullLevel,
                next && costRow?.itemId ? [{ id: costRow.itemId, number: costRow.number }] : [], counts, !!next),
            skinNow, skinNext: preview.type === 0 ? null : skinNext,
            upgradeSkin: this.action(preview.star ? skinNext ? TEXT.star : TEXT.fullStar : TEXT.activate,
                skinNext?.costs.map(cost => ({ id: cost.resId, number: cost.number })) ?? [],
                counts, preview.type !== 0 && !!skinNext),
            equip: this.action(TEXT.equip, [], counts, preview.owned && !preview.equipped),
        };
    }
}

export type WallViewState = ReturnType<WallModel['present']>;

export function wallSkillModifierId(skillId: number, level: number): number {
    return 36761000 + skillId * 100 + level;
}
