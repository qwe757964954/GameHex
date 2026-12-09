import { type Node, type UIOpacity, type Vec3 } from 'cc';
import { territoryBattleIntroDirVector, type TerritoryBattleIntroDir } from './TerritoryBattleIntro';
import { applyUiOpacity } from './TerritoryViewUtil';

/** 过场单件 HUD 句柄：开演时定格基准位置、方向与预绑的 UIOpacity。 */
export interface ITerritoryBattleIntroHud {
    readonly node: Node;
    readonly base: Vec3;
    readonly dir: { readonly x: number; readonly y: number };
    readonly opacity: UIOpacity;
}

/** 从预绑 UIOpacity 创建过场 HUD 句柄，避免运行时按节点名查找或 getComponent。 */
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

/** 写入单帧 HUD 推出偏移与透明度。 */
export function applyIntroHud(handle: ITerritoryBattleIntroHud, distance: number, opacity01: number): void {
    const node = handle.node;
    if (!node?.isValid) return;
    const x = handle.base.x + handle.dir.x * distance;
    const y = handle.base.y + handle.dir.y * distance;
    if (node.position.x !== x || node.position.y !== y) node.setPosition(x, y, node.position.z);
    applyUiOpacity(handle.opacity, opacity01);
}

/** 复原 HUD 基准位置与全不透明状态。 */
export function releaseIntroHud(handle: ITerritoryBattleIntroHud): void {
    const node = handle.node;
    if (!node?.isValid) return;
    node.setPosition(handle.base);
    applyUiOpacity(handle.opacity, 1);
}
