
import { ZCCombatEventType } from '../generated/refGen/ZCConfigEnums';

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
    readonly attack: string;
}

export interface RoleSkinState {
    readonly cards: readonly RoleSkinCardState[];
    readonly preview: RoleSkinCardState | null;
    readonly owned: number;
    readonly attackRate: number;
    readonly hpRate: number;
    readonly canEquip: boolean;
}

export class RoleSkinModel {
    private readonly rows: readonly IRefleadSkin[];
    private readonly stars = new Map<number, number>();
    private selectedId: number | undefined;
    private usage: CmdLeadSkinSelect | null = null;

    constructor(private readonly tables: RoleSkinTables, info: CmdLeadInfoRspMsg) {
        this.rows = [...tables.skins].sort((a, b) => a.sortId - b.sortId || a.id - b.id);
        this.applyInfo(info);
    }

    applyInfo(info: CmdLeadInfoRspMsg): void {
        this.stars.clear();
        for (const row of info.leadSkinStarList ?? []) {
            if (!Number.isInteger(row.skinId) || row.skinId <= 0 || !Number.isInteger(row.star) || row.star <= 0) continue;
            this.stars.set(row.skinId, Math.min(5, Math.max(row.star, this.stars.get(row.skinId) ?? 0)));
        }
        this.usage = info.leadSkinSelect ?? null;
        this.selectedId ??= this.rows.some(row => row.id === this.usage?.skinId) ? this.usage?.skinId : this.rows[0]?.id;
    }

    select(skinId: number): void {
        if (this.rows.some(row => row.id === skinId)) this.selectedId = skinId;
    }

    equipRequest(): CmdLeadSelectSkinReqMsg | null {
        const leadId = this.usage?.leadId;
        const skinId = this.selectedId;
        return leadId > 0 && this.stars.has(skinId) && skinId !== this.usage?.skinId ? { leadId, skinId } : null;
    }

    applyEquipment(usage: CmdLeadSkinSelect): void {
        this.usage = usage;
    }

    present(): RoleSkinState {
        const cards = this.rows.map(row => {
            const mode = this.tables.attacks.find(attack => attack.skillId === row.attackSkillId)?.mode;
            return {
                id: row.id,
                name: row.advisorName,
                model: row.model,
                star: this.stars.get(row.id) ?? 0,
                equipped: this.usage?.skinId === row.id,
                attack: mode === ZCCombatEventType.Melee ? '近战普攻' : mode === ZCCombatEventType.Projectile ? '远程普攻' : '',
            };
        });
        const owned = this.stars.size;
        const collect = this.tables.collect.reduce<IRefleadSkinCollect | null>((best, row) =>
            row.skinCount <= owned && (!best || row.skinCount > best.skinCount) ? row : best, null);
        return {
            cards,
            preview: cards.find(card => card.id === this.selectedId) ?? null,
            owned,
            attackRate: collect?.attackRate ?? 0,
            hpRate: collect?.hpRate ?? 0,
            canEquip: this.equipRequest() !== null,
        };
    }
}
