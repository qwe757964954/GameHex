/**
 * 过场里**一件 HUD 的写节点工具**（位置 / 透明度 / 收工复位）。
 *
 * `UIOpacity` 是 prefab 的既有配置：这里只取，不补。节点上没有就跳过这一件（返回 `null`），
 * 不在过场里临时改结构 —— 页面只接线、预制体管结构，收工时也就不用区分"这个组件是谁加的"。
 */

import { Node, UIOpacity } from 'cc';
import type { Vec3 } from 'cc';
import { territoryBattleIntroDirVector, type TerritoryBattleIntroDir } from '../model/TerritoryBattleIntro';

/** 一件要推出去的 HUD：基准位置 + 方向 + 透明度组件（全部在进过场那一刻定下来）。 */
export interface ITerritoryBattleIntroHud {
    readonly node: Node;
    /** 开演那一刻的 `position`（Widget 之后会改它，所以必须存副本）。 */
    readonly base: Vec3;
    readonly dir: { readonly x: number; readonly y: number };
    readonly opacity: UIOpacity;
}

/**
 * 把一件 HUD 包成过场可用的句柄（`UIOpacity` 必须由 prefab 提供）。
 *
 * @param node 已确认有效的节点
 * @param dir 往哪边飞（见 `TERRITORY_BATTLE_INTRO_TARGETS`）
 */
export function acquireIntroHud(node: Node, dir: TerritoryBattleIntroDir): ITerritoryBattleIntroHud | null {
    if (!node?.isValid) return null;
    const opacity = node.getComponent(UIOpacity);
    if (!opacity) return null;
    opacity.opacity = 255;
    return {
        node,
        base: node.position.clone(),
        dir: territoryBattleIntroDirVector(dir),
        opacity,
    };
}

/**
 * 写一帧：沿方向推出 `distance` 像素、整件 HUD 的不透明度写 `opacity01`。
 *
 * 位移写成"基准 + 方向 × 距离"（不是累加）：`hold` 段的帧反复写同一个值也不会漂，
 * 中途任何一帧读到的位置只由 `distance` 决定。
 */
export function applyIntroHud(handle: ITerritoryBattleIntroHud, distance: number, opacity01: number): void {
    const node = handle.node;
    if (!node?.isValid) return;
    const x = handle.base.x + handle.dir.x * distance;
    const y = handle.base.y + handle.dir.y * distance;
    if (node.position.x !== x || node.position.y !== y) node.setPosition(x, y, node.position.z);
    if (!handle.opacity.isValid) return;
    const clamped = opacity01 <= 0 ? 0 : opacity01 >= 1 ? 1 : opacity01;
    const target = Math.round(clamped * 255);
    if (handle.opacity.opacity !== target) handle.opacity.opacity = target;
}

/** 收工：位置回基准、透明度回 255（`UIOpacity` 是 prefab 的，不删）。 */
export function releaseIntroHud(handle: ITerritoryBattleIntroHud): void {
    const node = handle.node;
    if (!node?.isValid) return;
    node.setPosition(handle.base);
    if (!handle.opacity.isValid) return;
    handle.opacity.opacity = 255;
}
