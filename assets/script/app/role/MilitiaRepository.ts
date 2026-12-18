import { RefUtil } from '../../framework/ref/RefUtil';
import { readItemCounts } from '../card/ItemBag';
import { RequestArmyUpLevel } from '../generated/requestMsg/RequestArmyMsg';
import { CacheMgr } from '../cache/CacheMgr';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus, toCount } from '../net/RequestGuard';
import {
    buildMilitiaSnapshot,
    parseMilitiaLevelRows,
    parseMilitiaModifiers,
    talentAttrsOf,
    talentDescsOf,
    talentDetailOf,
} from './MilitiaTable';
import { type IMilitiaLevelRow, type IMilitiaModifierRow, type IMilitiaTalentDetail, type IMilitiaTalentSnapshot, MILITIA_ARMY_ID } from './MilitiaTypes';

export type MilitiaUpgradeResult = NetRequestStatus;

class MilitiaRepository {
    private rows: IMilitiaLevelRow[] = [];
    private modifiers = new Map<number, IMilitiaModifierRow>();

    async loadTables(): Promise<void> {
        const [levelRows, modifierRows] = await Promise.all([
            RefUtil.instance.getRefAllAsync('armyLevel'),
            RefUtil.instance.getRefAllAsync('skillAttrModifier'),
        ]);
        this.rows = parseMilitiaLevelRows((levelRows ?? []) as unknown[]);
        this.modifiers = parseMilitiaModifiers((modifierRows ?? []) as unknown[]);
    }

    level(): number {
        const cmd = CacheMgr.instance.getCmdArmyLevel(MILITIA_ARMY_ID) as { level?: unknown } | null;
        return toCount(cmd?.level as number);
    }

    gold(): number {
        const rows = CacheMgr.instance.getTlCmdRole() as Array<{ gold?: unknown }> | null;
        const first = rows?.[0];
        return first ? toCount(first.gold as number) : 0;
    }

    itemCount(itemId: number): number {
        return readItemCounts().get(String(itemId)) ?? 0;
    }

    snapshot(): IMilitiaTalentSnapshot {
        const level = this.level();
        const row = this.rows.find((r) => r.level === level);
        const itemOwned = row ? this.itemCount(row.costItemID) : 0;
        return buildMilitiaSnapshot(this.rows, level, this.modifiers, this.gold(), itemOwned);
    }

    overview(): { attrs: string[]; descs: string[] } {
        return {
            attrs: talentAttrsOf(this.rows, this.level(), this.modifiers),
            descs: talentDescsOf(this.rows, this.level()),
        };
    }

    detailOf(level: number): IMilitiaTalentDetail | null {
        const row = this.rows.find((r) => r.level === level);
        const itemOwned = row ? this.itemCount(row.costItemID) : 0;
        return talentDetailOf(this.rows, this.level(), level, this.gold(), itemOwned, this.modifiers);
    }

    async requestLevelUp(caller: object, armyId: number = MILITIA_ARMY_ID): Promise<MilitiaUpgradeResult> {
        return GameNet.sendRequest(() => new RequestArmyUpLevel({ armyId }, caller), { tag: 'MilitiaRepository' });
    }
}

export const militiaRepository = new MilitiaRepository();
