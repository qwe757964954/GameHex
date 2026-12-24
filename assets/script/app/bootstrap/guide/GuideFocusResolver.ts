import { UITransform, type Node } from 'cc';
import type { PopupManager } from '../../../framework/ui/PopupManager';
import { CardLineupPage } from '../../card/CardLineupPage';
import { CardUpgradePage } from '../../card/CardUpgradePage';
import { LINEUP_GUIDE_FOCUS } from '../../guide/model/GuideLineupConfig';
import { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT } from '../../guide/model/GuidePresentation';
import type { IGuideFocusTarget } from '../../guide/ui/GuideDialogView';
import { GuideFocusAnchor } from '../../guide/ui/GuideFocusAnchor';
import { CHEST_GUIDE_FOCUS } from '../../main/ChestGuideConfig';
import { LevelInfoPanel } from '../../main/LevelInfoPanel';
import { MainTab, MainTabHost } from '../../main/MainTabHost';
import type { MainTerritoryMap } from '../../main/MainTerritoryMap';
import type { IGuideHudRefs } from './GuideHudGate';

/** 会以全屏空白接收层拦截地图点击的调试浮层白名单。 */
const DEBUG_POPUP_PREFABS: readonly string[] = ['ui/gm/GMPanel'];

interface IGuideWorldRect {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
}

export type IGuideFocusPopupLookup = Pick<PopupManager, 'openedPopups' | 'get' | 'close'>;

export interface IGuideFocusResolveContext {
    readonly root: Node | null;
    readonly canvas: Node | null;
    readonly territoryView: MainTerritoryMap | null;
    readonly hudRefs: IGuideHudRefs | null;
    readonly popupManager: IGuideFocusPopupLookup;
}

/** 检查焦点是否属于战斗页面（战斗引导由对局独立处理）。 */
export function isBattleFocus(focusNode: string): boolean {
    return focusNode.startsWith('Battle/') || focusNode.startsWith('BattleResult/');
}

/** 检查 node 是否位于 ancestor 子树内（含自身）。 */
export function isInsideNode(node: Node, ancestor: Node): boolean {
    for (let cur: Node | null = node; cur; cur = cur.parent) {
        if (cur === ancestor) return true;
    }
    return false;
}

function popupPrefabPathOf(popup: unknown): string {
    const ctor = (popup as { constructor?: { prefabPath?: unknown } } | null)?.constructor;
    return ctor && typeof ctor.prefabPath === 'string' ? ctor.prefabPath : '';
}

export function isDebugPopup(popup: unknown): boolean {
    return DEBUG_POPUP_PREFABS.includes(popupPrefabPathOf(popup));
}

function worldRectOf(node: Node | null): IGuideWorldRect | null {
    if (!node || !UITransform) return null;
    const host = node as unknown as { getComponent?: (type: unknown) => UITransform | null };
    if (typeof host.getComponent !== 'function') return null;
    const transform = host.getComponent(UITransform);
    if (!transform || typeof transform.getBoundingBoxToWorld !== 'function') return null;
    const box = transform.getBoundingBoxToWorld();
    if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y)) return null;
    if (!(box.width > 0) || !(box.height > 0)) return null;
    return { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
}

function worldRectsOverlap(a: IGuideWorldRect, b: IGuideWorldRect): boolean {
    return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/** 将焦点标识按当前页面状态映射为当前可交互的有效焦点键。 */
export function resolveEffectiveFocusKey(
    key: string,
    completeCond: string,
    context: Pick<IGuideFocusResolveContext, 'root' | 'territoryView' | 'popupManager'>,
): string {
    if (key.startsWith('Map/') && !context.territoryView) return 'Main/TerritoryEntry';
    const levelItem = /^LevelList\/Item_(\d+)$/.exec(key);
    if (levelItem && context.territoryView && !context.popupManager.get(LevelInfoPanel)) {
        return `Map/Level_${levelItem[1]}`;
    }
    if ((key.startsWith('CardList/') || key.startsWith('CardDetail/')) && !context.popupManager.get(CardUpgradePage)) {
        if (!context.root?.isValid || !context.root.getComponent(CardLineupPage)) return 'Main/CardEntry';
        if (key.startsWith('CardDetail/')) {
            const cardId = /^(?:cardLevelUp|cardDetailBackTapped):(\d+)$/.exec(completeCond)?.[1];
            if (cardId) return `CardList/Card_${cardId}`;
        }
    }
    if (key === LINEUP_GUIDE_FOCUS && (!context.root?.isValid || !context.root.getComponent(CardLineupPage))) {
        return 'Main/CardEntry';
    }
    return key;
}

/** 按有效焦点键查找实际 UI / 地图目标节点、形状及多孔配置。 */
export function lookupGuideFocusTarget(key: string, context: IGuideFocusResolveContext): IGuideFocusTarget | null {
    if (key === 'Main/CardEntry' || key === 'Main/TerritoryEntry') {
        const tab = context.canvas?.isValid ? context.canvas.getComponentInChildren(MainTabHost)?.getGuideTabNode(
            key === 'Main/TerritoryEntry' ? MainTab.Territory : MainTab.Hero) : null;
        return tab ? { node: tab, shape: 'rect' } : null;
    }
    if (key === 'Main/TaskEntry') {
        const entry = context.hudRefs?.taskEntry ?? null;
        return entry?.isValid ? { node: entry, shape: 'rect' } : null;
    }
    if (key === CHEST_GUIDE_FOCUS.entry) {
        const entry = context.hudRefs?.chestEntry ?? null;
        return entry?.isValid && entry.activeInHierarchy ? { node: entry, shape: 'rect' } : null;
    }
    const mapNode = context.territoryView?.getGuideFocusNode(key) ?? null;
    if (mapNode) {
        const levelFallback = context.territoryView?.isGuideFocusLevelFallback?.(key) === true;
        const handOffsetY = key === 'Map/Chest_Rescue' && !levelFallback
            ? RESCUE_CHEST_GUIDE_HAND_LIFT
            : key === 'Map/Tile_1' ? FIRST_TILE_GUIDE_HAND_LIFT : 0;
        const hideRing = key === 'Map/Chest_Rescue' && !levelFallback;
        return {
            node: mapNode,
            shape: 'hex',
            extra: context.territoryView?.getGuideFocusExtraNodes(key) ?? [],
            ...(levelFallback ? { levelFallback: true } : {}),
            ...(handOffsetY ? { handOffsetY } : {}),
            ...(hideRing ? { hideRing: true } : {}),
        };
    }
    if (!context.canvas?.isValid) return null;
    const card = /^CardList\/Card_(\d+)$/.exec(key);
    if (card && context.root?.isValid) context.root.getComponent(CardLineupPage)?.revealGuideCard(card[1]);
    const anchor = GuideFocusAnchor.findIn(context.canvas, key);
    if (!anchor) return null;
    const alsoCard = anchor.alsoKey ? /^CardList\/Card_(\d+)$/.exec(anchor.alsoKey) : null;
    if (alsoCard && context.root?.isValid) context.root.getComponent(CardLineupPage)?.revealGuideCard(alsoCard[1]);
    const also = anchor.alsoKey ? GuideFocusAnchor.findIn(context.canvas, anchor.alsoKey) : null;
    const hand = anchor.handKey ? GuideFocusAnchor.findIn(context.canvas, anchor.handKey) : null;
    return {
        node: anchor.node,
        shape: 'rect',
        holes: also ? [also.node] : undefined,
        hand: hand && hand.node !== anchor.node ? hand.node : undefined,
        hideHand: anchor.hideHand || undefined,
        hideRing: anchor.hideRing || undefined,
    };
}

/** 调试浮层压住地图引导焦点时自动收起，防止其全屏空白层吞掉孔内点击。 */
export function dismissDebugPopupOverFocus(
    focusNode: string,
    territoryView: MainTerritoryMap | null,
    popupManager: IGuideFocusPopupLookup | null,
): void {
    if (!focusNode.startsWith('Map/')) return;
    if (!popupManager || typeof popupManager.close !== 'function' || !popupManager.openedPopups?.length) return;
    const focusRect = worldRectOf(territoryView?.getGuideFocusNode(focusNode) ?? null);
    if (!focusRect) return;
    for (const popup of popupManager.openedPopups) {
        if (!isDebugPopup(popup)) continue;
        const popupRect = worldRectOf(popup.node ?? null);
        if (!popupRect || !worldRectsOverlap(focusRect, popupRect)) continue;
        console.warn(
            `[GuideComposition] 调试面板 ${popupPrefabPathOf(popup)} 压住了引导焦点（${focusNode}），已自动收起：`
            + '它的全屏空白接收层会把这一下点击吃掉，引导会停在这一步动不了',
        );
        popupManager.close(popup);
    }
}
