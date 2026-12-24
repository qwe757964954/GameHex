import { RefUtil } from '../../framework/ref/RefUtil';
import { cardRepository } from '../card/CardRepository';
import { UpgradeHeroResult } from '../card/CardUpgradeResults';
import { readItemCounts } from '../card/ItemBag';
import { CacheMgr } from '../cache/CacheMgr';
import { NetRequestStatus, toCount } from '../net/RequestGuard';
import {
    buildMilitiaSnapshot,
    parseMilitiaLevelRows,
    parseMilitiaModifiers,
    rowOfLevel,
    talentAttrsOf,
    talentDescsOf,
    talentDetailOf,
} from './MilitiaTable';
import {
    type IMilitiaLevelRow,
    type IMilitiaModifierRow,
    type IMilitiaTalentDetail,
    type IMilitiaTalentSnapshot,
    LEAD_LEVEL_ID,
    MILITIA_DEFAULT_LEVEL,
} from './MilitiaTypes';

export type MilitiaUpgradeResult = NetRequestStatus;

class MilitiaRepository {
    private rows: IMilitiaLevelRow[] = [];
    private modifiers = new Map<number, IMilitiaModifierRow>();

    async loadTables(): Promise<void> {
        const [levelRows, modifierRows] = await Promise.all([
            RefUtil.instance.getRefAllAsync('leadLevel'),
            RefUtil.instance.getRefAllAsync('skillAttrModifier'),
            cardRepository.loadHeroLevel(LEAD_LEVEL_ID),
        ]);
        this.rows = parseMilitiaLevelRows((levelRows ?? []) as unknown[]);
        this.modifiers = parseMilitiaModifiers((modifierRows ?? []) as unknown[]);
    }

    level(): number {
        const level = toCount(cardRepository.getCachedHeroLevel(LEAD_LEVEL_ID));
        return level > 0 ? level : MILITIA_DEFAULT_LEVEL;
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
        const row = rowOfLevel(this.rows, level);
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
        const row = rowOfLevel(this.rows, level - 1) ?? rowOfLevel(this.rows, level);
        const itemOwned = row ? this.itemCount(row.costItemID) : 0;
        return talentDetailOf(this.rows, this.level(), level, this.gold(), itemOwned, this.modifiers);
    }

    async requestLevelUp(caller: object, heroId: number = LEAD_LEVEL_ID): Promise<MilitiaUpgradeResult> {
        const result = await cardRepository.upgradeHero(heroId, caller);
        if (result.kind === UpgradeHeroResult.Success) {
            cardRepository.applyHeroLevel(result.heroId, result.level);
            return NetRequestStatus.Ok;
        }
        return result.kind === UpgradeHeroResult.Offline ? NetRequestStatus.Offline : NetRequestStatus.Failed;
    }
}

export const militiaRepository = new MilitiaRepository();
