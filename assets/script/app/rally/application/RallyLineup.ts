import type { ZCFormation } from '../../card/FormationModel';

export function rallyFormationAttr(roleId: Long, formations: readonly ZCFormation[] | null): CmdBattleRoleAttr | null {
    const selected = formations && formations.find(formation => formation.selected);
    if (!selected || !selected.heroIds.length) return null;
    return { roleId, cards: Array.from(selected.heroIds) };
}

export type RallyLineupProvider = () => CmdBattleRoleAttr | null;

let lineupProvider: RallyLineupProvider | null = null;

export function setRallyLineupProvider(provider: RallyLineupProvider | null): () => void {
    lineupProvider = provider;
    return () => {
        if (lineupProvider === provider) lineupProvider = null;
    };
}

export function resolveRallyLineupAttr(): CmdBattleRoleAttr | null {
    if (!lineupProvider) return null;
    try {
        return lineupProvider();
    } catch {
        return null;
    }
}