import { ZCTileState, ZCBuildingType, type ZCHexState, type ZCSnapshot } from '../ZCGameTypes';
import { cardTypeToBuilding, findCatalogCard, rarityRank, ZCCardType, type ZCDeckCard } from '../ZCCombatCatalog';
import { ZCOwner } from '../ZCMapConfig';
import type { ZCMatchConfig, ZCMatchMap } from '../ZCMatchConfig';
import {
    isZCNeutralResourceBuilding, neutralResourceItemOf, ZCNeutralResourceType,
    type IZCNeutralResourceItem,
} from '../ZCNeutralResourceGroup';
import { drawPvpTile, tileTypeFromLegacyHex, type ZCPvpSeatDrawRules, type ZCPvpTileType } from '../ZCPvpTileRules';
import { ZCArtifactSystem } from './ZCArtifactSystem';
import { ZCEconomySystem } from './ZCEconomySystem';
import type { IZCModelServices } from './ZCModelServices';
import { ZCTileSystem } from './ZCTileSystem';

export interface IZCDevelopmentContext extends Pick<IZCModelServices, 'rules' | 'unitCount' | 'spawnUnit'>,
    Pick<ZCMatchConfig, 'ownerBuildingLevels' | 'ownerWallSkills'> {
    goldOf(owner: ZCOwner): number;
    setGold(owner: ZCOwner, amount: number): void;

    onNeutralReward?(hexId: number, itemId: number, owner: ZCOwner, item: IZCNeutralResourceItem): void;

    drawRulesOf?(owner: ZCOwner): ZCPvpSeatDrawRules | null;
}

export interface IZCDevelopmentResult {
    readonly card: ZCDeckCard | null;
    readonly building: ZCBuildingType | null;
    readonly tier: number;
    readonly tileType: ZCPvpTileType;
    readonly pityTriggered: boolean;
}

export class ZCDevelopmentSystem {
    static develop(state: ZCSnapshot, owner: ZCOwner, hex: ZCHexState, deck: readonly ZCDeckCard[],
        config: ZCMatchConfig, random: () => number, context: IZCDevelopmentContext,
        forcedCard: ZCDeckCard | null = null): IZCDevelopmentResult {
        hex.captureOwner = null;
        hex.captureSeconds = 0;

        if (hex.owner === 'neutral') hex.owner = owner;

        const granted = this.grantNeutralResourceReward(state, owner, hex, context);
        if (granted) hex.neutralResourceId = null;
        const tileType = hex.tileType || tileTypeFromLegacyHex(hex);
        ZCTileSystem.finishDevelopment(hex, config);
        if (granted) {
            grantNeutralBuilding(state, owner, hex, granted);
            return { card: null, building: hex.building === ZCBuildingType.None ? null : hex.building, tier: hex.tier, tileType, pityTriggered: false };
        }
        const result = forcedCard
            ? { card: forcedCard, pityTriggered: false, nextAllRandomNonGoldDraws: state.allRandomNonGoldDraws[owner] }
            : drawPvpTile(deck, tileType, state.allRandomNonGoldDraws[owner], random, config.tiles, config.goldPity,
                context.drawRulesOf?.(owner) ?? null);
        state.allRandomNonGoldDraws[owner] = result.nextAllRandomNonGoldDraws;
        const card = result.card;
        const building = card ? cardTypeToBuilding(card.type) : null;
        if (!card || !building) {
            hex.state = ZCTileState.Developed;
            return { card, building, tier: 0, tileType, pityTriggered: result.pityTriggered };
        }
        const tier = rarityRank(card.rarity);
        hex.building = building;
        hex.state = ZCTileState.Developed;
        hex.tier = tier;
        hex.cardId = card.id;
        hex.maxHp = Math.round(card.baseHp + tier * card.cyclePerTierValue);
        hex.hp = hex.maxHp;
        hex.constructionTotalSeconds = Math.max(0, card.buildSeconds || 0);
        hex.constructionRemainingSeconds = hex.constructionTotalSeconds;
        state.spawnClocks[ZCEconomySystem.cycleKey(hex)] = 0;
        if (card.type !== ZCCardType.Captain) state.builtTypeCounts[owner][card.type] += 1;
        return { card, building, tier, tileType, pityTriggered: result.pityTriggered };
    }

    static captureEmptyTile(hex: ZCHexState, owner: ZCOwner): { changed: boolean; terrainChanged: boolean } {

        if (hex.building !== ZCBuildingType.None) return { changed: false, terrainChanged: false };
        const isRuins = hex.state === ZCTileState.Ruins;
        if (hex.owner === owner && !isRuins) return { changed: false, terrainChanged: false };
        const changedOwner = hex.owner !== owner;
        const developmentResolved = hex.developmentResolved;
        hex.owner = owner;
        hex.state = developmentResolved ? ZCTileState.Developed : ZCTileState.Occupied;

        if (neutralResourceItemOf(hex.neutralResourceId)?.resourceType === ZCNeutralResourceType.Monster) {
            return { changed: true, terrainChanged: changedOwner || isRuins };
        }
        hex.cardId = null;
        hex.developmentResolved = developmentResolved;
        hex.tier = 0;
        hex.hp = 0;
        hex.maxHp = 0;
        hex.wallHp = 0;
        hex.wallMaxHp = 0;
        delete hex.wallLevel;
        hex.wallBreachedEdge = null;
        hex.constructionRemainingSeconds = 0;
        hex.constructionTotalSeconds = 0;
        return { changed: true, terrainChanged: changedOwner || isRuins };
    }

    static claimAdjacentNeutralResources(state: ZCSnapshot, map: ZCMatchMap,
        owners: readonly ZCOwner[], context: IZCDevelopmentContext,
        onClaim: (hexId: number, itemId: number, owner: ZCOwner) => void): void {
        const pending: { hex: ZCHexState; claimant: ZCOwner }[] = [];
        const canClaim = (hex: ZCHexState) => {
            if (!hex.neutralResourceId || hex.developmentResolved || !map.hexes[hex.id]?.playable) return false;
            const item = neutralResourceItemOf(hex.neutralResourceId);
            return !item?.feature && item?.resourceType !== ZCNeutralResourceType.Tower;
        };
        for (const hex of state.hexes) {
            if (!canClaim(hex)) continue;
            const claimant = owners.find(owner => map.hexes[hex.id].neighbors.some(id => {
                const neighbor = state.hexes[id];
                return neighbor?.owner === owner && neighbor.developmentResolved;
            }));
            if (claimant) pending.push({ hex, claimant });
        }

        for (let index = 0; index < pending.length; index++) {
            const { hex, claimant } = pending[index];
            if (!hex.neutralResourceId) continue;
            hex.owner = claimant;
            hex.captureOwner = null;
            hex.captureSeconds = 0;
            const itemId = hex.neutralResourceId;
            const item = this.grantNeutralResourceReward(state, claimant, hex, context);

            if (item) grantNeutralBuilding(state, claimant, hex, item);
            ZCTileSystem.finishDevelopment(hex, context);

            hex.neutralResourceId = null;
            onClaim(hex.id, itemId, claimant);
            for (const id of map.hexes[hex.id].neighbors) {
                const neighbor = state.hexes[id];
                if (canClaim(neighbor)) pending.push({ hex: neighbor, claimant });
            }
        }
    }

    private static grantNeutralResourceReward(state: ZCSnapshot, owner: ZCOwner,
        hex: ZCHexState, context: IZCDevelopmentContext): IZCNeutralResourceItem | null {
        const item = neutralResourceItemOf(hex.neutralResourceId);
        if (!item) return null;

        context.onNeutralReward?.(hex.id, item.id, owner, item);
        if (item.gold > 0) context.setGold(owner, context.goldOf(owner) + item.gold);
        if (owner === ZCOwner.Player && item.artifactCharge > 0) {
            state.artifactCharge = Math.max(0, state.artifactCharge) + item.artifactCharge;
            ZCArtifactSystem.normalize(state, context.rules);
        }
        if (!item.cardId || item.unitCount <= 0) return item;

        const card = findCatalogCard(item.cardId);
        if (!card?.unitId) return item;
        for (let i = 0; i < item.unitCount; i += 1) {
            if (context.unitCount(owner) >= context.rules.unitCapPerSide) break;
            context.spawnUnit(owner, card, Math.max(1, rarityRank(card.rarity)), hex.id);
        }
        return item;
    }
}

function grantNeutralBuilding(
    state: ZCSnapshot, owner: ZCOwner, hex: ZCHexState, item: IZCNeutralResourceItem,
): void {
    if (!isZCNeutralResourceBuilding(item)) return;
    const card = item.cardId ? findCatalogCard(item.cardId) : null;
    const building = card ? cardTypeToBuilding(card.type) : null;
    if (!card || !building) return;
    const tier = 1;
    hex.building = building;
    hex.tier = tier;
    hex.cardId = card.id;
    hex.maxHp = Math.round(card.baseHp + tier * card.cyclePerTierValue);
    hex.hp = hex.maxHp;
    hex.constructionTotalSeconds = Math.max(0, card.buildSeconds || 0);
    hex.constructionRemainingSeconds = hex.constructionTotalSeconds;

    state.spawnClocks[ZCEconomySystem.cycleKey(hex)] = 0;
    if (card.type !== ZCCardType.Captain) state.builtTypeCounts[owner][card.type] += 1;
}
