import { type Node, type UIOpacity, type Vec3 } from 'cc';
import { territoryBattleIntroDirVector, type TerritoryBattleIntroDir } from './TerritoryBattleIntro';
import { applyUiOpacity } from './TerritoryViewUtil';

export interface ITerritoryBattleIntroHud {
    readonly node: Node;
    readonly base: Vec3;
    readonly dir: { readonly x: number; readonly y: number };
    readonly opacity: UIOpacity;
}

export function acquireIntroHud(
    opacity: UIOpacity | null | undefined,
    dir: TerritoryBattleIntroDir,
): ITerritoryBattleIntroHud | null {
    if (!opacity?.isValid) return null;
    const node = opacity.node;
    if (!node?.isValid || !node.activeInHierarchy) return null;
    opacity.opacity = 255;
    return {
        node,
        base: node.position.clone(),
        dir: territoryBattleIntroDirVector(dir),
        opacity,
    };
}

export function applyIntroHud(handle: ITerritoryBattleIntroHud, distance: number, opacity01: number): void {
    const node = handle.node;
    if (!node?.isValid) return;
    const x = handle.base.x + handle.dir.x * distance;
    const y = handle.base.y + handle.dir.y * distance;
    if (node.position.x !== x || node.position.y !== y) node.setPosition(x, y, node.position.z);
    applyUiOpacity(handle.opacity, opacity01);
}

export function releaseIntroHud(handle: ITerritoryBattleIntroHud): void {
    const node = handle.node;
    if (!node?.isValid) return;
    node.setPosition(handle.base);
    applyUiOpacity(handle.opacity, 1);
}
