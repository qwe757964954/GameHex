
import { ZCCombatEventType } from '../generated/refGen/ZCConfigEnums';

const DEFAULT_SKIN_ID = 0;
const DEFAULT_SKIN_MODEL = 'skel/主角铁拳/tqzj';

export interface RoleSkinTables {
    readonly skins: readonly IRefleadSkin[];
    readonly collect: readonly IRefleadSkinCollect[];
    readonly attacks: readonly Pick<IRefpvpSkill, 'skillId' | 'mode'>[];
}

export interface RoleSkinCardState {
    readonly id: number;
    readonly name: string;
    readonly model: string;
    readonly star: number;
    readonly equipped: boolean;
    readonly isDefault: boolean;
    readonly attack: string;
}

export interface RoleSkinState {
    readonly cards: readonly RoleSkinCardState[];
    readonly preview: RoleSkinCardState | null;
    readonly owned: number;
    readonly collectible: number;
    readonly attackRate: number;
    readonly hpRate: number;
    readonly canEquip: boolean;
}

export class RoleSkinModel {
    private readonly rows: readonly IRefleadSkin[];
    private readonly stars = new Map<number, number>();
    private selectedId = DEFAULT_SKIN_ID;
    private usage: CmdLeadSkinSelect | null = null;

    constructor(private readonly tables: RoleSkinTables, info: CmdLeadInfoRspMsg) {
        this.rows = [...tables.skins].sort((a, b) => a.sortId - b.sortId || a.id - b.id);
        this.applyInfo(info);
        this.select(this.usage?.skinId ?? DEFAULT_SKIN_ID);
    }

    applyInfo(info: CmdLeadInfoRspMsg): void {
        this.stars.clear();
        for (const row of info.leadSkinStarList ?? []) {
            if (!Number.isInteger(row.skinId) || row.skinId <= 0 || !Number.isInteger(row.star) || row.star <= 0) continue;
            this.stars.set(row.skinId, Math.min(5, Math.max(row.star, this.stars.get(row.skinId) ?? 0)));
        }
        this.usage = info.leadSkinSelect ?? null;
    }

    select(skinId: number): void {
        if (skinId === DEFAULT_SKIN_ID || this.rows.some(row => row.id === skinId)) this.selectedId = skinId;
    }

    equipRequest(): CmdLeadSelectSkinReqMsg | null {
        const leadId = this.usage?.leadId;
        const skinId = this.selectedId;
        const equippedId = this.usage?.skinId ?? DEFAULT_SKIN_ID;
        const available = skinId === DEFAULT_SKIN_ID || this.stars.has(skinId);
        return leadId > 0 && available && skinId !== equippedId ? { leadId, skinId } : null;
    }

    applyEquipment(usage: CmdLeadSkinSelect): void {
        this.usage = usage;
    }

    present(): RoleSkinState {
        const equippedId = this.usage?.skinId ?? DEFAULT_SKIN_ID;
        const cards: RoleSkinCardState[] = this.rows.map(row => {
            const mode = this.tables.attacks.find(attack => attack.skillId === row.attackSkillId)?.mode;
            return {
                id: row.id,
                name: row.advisorName,
                model: row.model,
                star: this.stars.get(row.id) ?? 0,
                equipped: equippedId === row.id,
                isDefault: false,
                attack: mode === ZCCombatEventType.Melee ? '近战普攻' : mode === ZCCombatEventType.Projectile ? '远程普攻' : '',
            };
        });
        const owned = this.stars.size;
        cards.unshift({
            id: DEFAULT_SKIN_ID,
            name: '默认皮肤',
            model: DEFAULT_SKIN_MODEL,
            star: 0,
            equipped: equippedId === DEFAULT_SKIN_ID,
            isDefault: true,
            attack: '主角铁拳',
        });
        const collect = this.tables.collect.reduce<IRefleadSkinCollect | null>((best, row) =>
            row.skinCount <= owned && (!best || row.skinCount > best.skinCount) ? row : best, null);
        return {
            cards,
            preview: cards.find(card => card.id === this.selectedId) ?? null,
            owned,
            collectible: this.rows.length,
            attackRate: collect?.attackRate ?? 0,
            hpRate: collect?.hpRate ?? 0,
            canEquip: this.equipRequest() !== null,
        };
    }
}
