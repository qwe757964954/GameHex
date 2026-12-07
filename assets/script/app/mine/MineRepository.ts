import type { ConfigService } from '../../core/config/ConfigService';
import {
    MINE_LEVEL_UP_TABLE,
    PVP_CARD_TABLE,
    ROLE_PROPERTY_TABLE,
} from '../../core/config/TableNames';
import { toCount } from '../../core/value/Coerce';
import { buildMineLevelUpTable } from '../card/CardMineUpgrade';
import { cardRepository } from '../card/CardRepository';
import type { UpgradeHeroResultEvent } from '../card/CardUpgradeResults';
import { resBarCellOfRefId, ResBarCell, type IResPropertyRow } from '../common/ResTypes';
import { ZCCardType } from '../zcds/model/ZCCombatCatalog';
import type { IMineTables } from './model/MineModel';

export interface IMineRepository {
    loadTables(configs: ConfigService): Promise<IMineTables>;
    loadLevel(heroId: number): Promise<number | null>;
    upgrade(heroId: number, caller: object): Promise<UpgradeHeroResultEvent>;
    applyLevel(heroId: number, level: number): void;
}

export async function loadTables(configs: ConfigService): Promise<IMineTables> {
    const [cards, mineRows, properties] = await Promise.all([
        configs.getTable<IRefpvpCard>(PVP_CARD_TABLE),
        configs.getTable<IRefmineLevelUp>(MINE_LEVEL_UP_TABLE),
        configs.getTable<IResPropertyRow>(ROLE_PROPERTY_TABLE),
    ]);
    const mineCard = cards.find(row => row.type === ZCCardType.Mine && row.enabled !== 0);
    if (!mineCard) {
        throw new Error('pvpCard 缺少金矿卡');
    }
    const cardId = String(mineCard.id);
    const heroId = Number(mineCard.id);
    const levels = buildMineLevelUpTable(mineRows);
    if (!levels.has(cardId)) {
        throw new Error('mineLevelUp 缺少金矿配置');
    }
    const propertyKeys = new Map<string, string>();
    for (const row of properties) {
        const cell = resBarCellOfRefId(toCount(row?.resId), properties);
        if (cell.kind === ResBarCell.RoleProperty && cell.key) {
            propertyKeys.set(String(cell.refId), cell.key);
        }
    }
    return {
        cardId,
        heroId,
        name: String(mineCard.name ?? ''),
        interval: Math.max(0, Number(mineCard.goldDigTime) || 0),
        levels,
        propertyKeys,
    };
}

export const mineRepository: IMineRepository = Object.freeze({
    loadTables,
    loadLevel(heroId: number): Promise<number | null> {
        return cardRepository.loadHeroLevel(heroId);
    },
    upgrade(heroId: number, caller: object): Promise<UpgradeHeroResultEvent> {
        return cardRepository.upgradeHero(heroId, caller);
    },
    applyLevel(heroId: number, level: number): void {
        cardRepository.applyHeroLevel(heroId, level);
    },
});
