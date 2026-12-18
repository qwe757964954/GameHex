import { TERRITORY_TEXTS } from './TerritoryTexts';
import type { TerritoryCampaignStage } from './TerritoryCampaignConfig';
import { type TerritorySite, TERRITORY_SITE_TYPE, isTerritoryChestSite } from './TerritoryMapConfig';
import { territoryLevelBubbleText } from './TerritoryLevelBubble';


export type TerritoryPatrolChestNames = ReadonlyMap<number, string>;

const EMPTY_PATROL_NAMES: TerritoryPatrolChestNames = new Map();

export interface ITerritoryPrerequisiteBlocker {
    readonly cellId: number;
    readonly isChest: boolean;
    readonly label: string | undefined;
    readonly chestName?: string;
}

function chestBlockerText(blocker: Pick<ITerritoryPrerequisiteBlocker, 'chestName'>): string {
    return blocker.chestName ? TERRITORY_TEXTS.prerequisitePatrolLocked(blocker.chestName)
        : TERRITORY_TEXTS.prerequisiteChestLocked;
}

export function territoryPrerequisiteBlockText(
    blockers: readonly ITerritoryPrerequisiteBlocker[],
): string {
    for (const blocker of blockers) {
        if (blocker.isChest) return chestBlockerText(blocker);
        if (blocker.label) return TERRITORY_TEXTS.prerequisiteStageLocked(blocker.label);
    }
    return '';
}

function blockerProfileOf(
    cellId: number,
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames,
): ITerritoryPrerequisiteBlocker {
    let site: TerritorySite | null = null;
    for (let j = 0; j < sites.length; j++) {
        if (sites[j].footprint.includes(cellId)) {
            site = sites[j];
            break;
        }
    }
    const stage = stageByCell.get(cellId)
        ?? (site ? stageByCell.get(site.cellId) : undefined);
    const chestName = site && site.type === TERRITORY_SITE_TYPE.PatrolChest && site.battleId !== undefined
        ? patrolNames.get(site.battleId)
        : undefined;
    return {
        cellId,
        isChest: !!site && isTerritoryChestSite(site),
        label: territoryLevelBubbleText(site, stage),
        chestName,
    };
}

export interface ITerritoryPrerequisiteFocus {
    readonly cellId: number;
    readonly isChest: boolean;
    readonly text: string;
}

function focusTextOf(profile: ITerritoryPrerequisiteBlocker): string {
    if (profile.isChest) return chestBlockerText(profile);
    return profile.label ? TERRITORY_TEXTS.prerequisiteStageLocked(profile.label) : '';
}

export function territoryPrerequisiteFocus(
    blockerCellIds: readonly number[],
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames = EMPTY_PATROL_NAMES,
): ITerritoryPrerequisiteFocus | null {
    let first: ITerritoryPrerequisiteFocus | null = null;
    for (let i = 0; i < blockerCellIds.length; i++) {
        const profile = blockerProfileOf(blockerCellIds[i], sites, stageByCell, patrolNames);
        if (profile.isChest) {
            return { cellId: profile.cellId, isChest: true, text: focusTextOf(profile) };
        }
        if (profile.label) {
            return { cellId: profile.cellId, isChest: false, text: focusTextOf(profile) };
        }
        if (!first) first = { cellId: profile.cellId, isChest: false, text: '' };
    }
    return first;
}

export function territoryPrerequisiteText(
    blockerCellIds: readonly number[],
    sites: readonly TerritorySite[],
    stageByCell: ReadonlyMap<number, TerritoryCampaignStage>,
    patrolNames: TerritoryPatrolChestNames = EMPTY_PATROL_NAMES,
): string {
    return territoryPrerequisiteFocus(blockerCellIds, sites, stageByCell, patrolNames)?.text ?? '';
}
