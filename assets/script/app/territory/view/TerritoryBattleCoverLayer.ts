import { _decorator, Component, Node, UIOpacity, UITransform } from 'cc';
import type { ITerritoryBattleIntroCover } from './TerritoryBattleIntro';
import type { TerritoryCloudItemView } from './TerritoryCloudItemView';
import { applyUiOpacity } from './TerritoryViewUtil';

const { ccclass, property } = _decorator;

export type TerritoryBattleCoverPlacement = 'above' | 'below';

export interface ITerritoryBattleCoverPuffCache {
    readonly clouds: ITerritoryBattleIntroCover[];
    readonly items: TerritoryCloudItemView[];
}

@ccclass('TerritoryBattleCoverLayer')
export class TerritoryBattleCoverLayer extends Component {
    private static _instance: TerritoryBattleCoverLayer | null = null;

    @property({ type: UITransform, tooltip: '根节点 UITransform' })
    viewTransform: UITransform = null!;

    @property({ type: UIOpacity, tooltip: '整层淡入淡出用的 UIOpacity' })
    layerOpacity: UIOpacity = null!;

    @property({ type: Node, tooltip: 'Canvas/Procedure 节点：用于定位转场层在流程宿主之上或之下' })
    procedureAnchor: Node = null!;

    private owner: object | null = null;
    private onOverlayTakeover: (() => void) | null = null;
    private builtWidth = 0;
    private builtHeight = 0;
    private builtClouds: ITerritoryBattleIntroCover[] | null = null;
    private builtItems: TerritoryCloudItemView[] = [];

    static get instance(): TerritoryBattleCoverLayer | null {
        return TerritoryBattleCoverLayer._instance?.isValid ? TerritoryBattleCoverLayer._instance : null;
    }

    protected onLoad(): void {
        TerritoryBattleCoverLayer._instance = this;
    }

    protected onDestroy(): void {
        if (TerritoryBattleCoverLayer._instance === this) TerritoryBattleCoverLayer._instance = null;
        this.owner = null;
        this.onOverlayTakeover = null;
        this.builtWidth = 0;
        this.builtHeight = 0;
        this.builtClouds = null;
        this.builtItems = [];
    }

    registerOverlayTakeover(callback: (() => void) | null): void {
        this.onOverlayTakeover = callback;
    }

    claim(owner: object): void {
        if (this.owner && this.owner !== owner) {
            const takeover = this.onOverlayTakeover;
            this.onOverlayTakeover = null;
            this.owner = owner;
            takeover?.();
            return;
        }
        this.owner = owner;
    }

    isOwnedBy(owner: object): boolean {
        return this.owner === owner;
    }

    releaseOwnership(owner: object): void {
        if (this.owner === owner) this.owner = null;
    }

    getReusablePuffs(width: number, height: number): ITerritoryBattleCoverPuffCache | null {
        if (this.builtWidth !== width || this.builtHeight !== height) return null;
        const clouds = this.builtClouds;
        const items = this.builtItems;
        if (!clouds || items.length === 0 || items.length !== clouds.length) return null;
        for (let index = 0; index < items.length; index += 1) {
            const item = items[index];
            if (!item?.isValid || !item.node?.isValid || item.node.parent !== this.node) return null;
        }
        return { clouds, items };
    }

    storePuffs(
        width: number,
        height: number,
        clouds: ITerritoryBattleIntroCover[],
        items: readonly TerritoryCloudItemView[],
    ): void {
        this.builtWidth = width;
        this.builtHeight = height;
        this.builtClouds = clouds;
        this.builtItems = items.slice();
    }

    clearPuffs(): void {
        const items = this.builtItems;
        this.builtItems = [];
        this.builtClouds = null;
        this.builtWidth = 0;
        this.builtHeight = 0;
        for (let index = 0; index < items.length; index += 1) {
            const node = items[index]?.node;
            if (!node?.isValid) continue;
            node.removeFromParent();
            node.destroy();
        }
        if (this.node?.isValid) {
            const children = this.node.children.slice();
            for (let index = 0; index < children.length; index += 1) {
                const child = children[index];
                if (!child?.isValid) continue;
                child.removeFromParent();
                child.destroy();
            }
        }
        this.setOpacity(0);
        this.setVisible(false);
    }

    placeRelativeTo(anchor: Node | null, placement: TerritoryBattleCoverPlacement): void {
        const node = this.node;
        const parent = node?.parent;
        if (!node?.isValid || !parent?.isValid) return;
        const targetAnchor = anchor?.isValid
            ? anchor
            : (this.procedureAnchor?.isValid ? this.procedureAnchor : null);
        const last = Math.max(0, parent.children.length - 1);
        if (targetAnchor && targetAnchor.parent === parent) {
            const current = node.getSiblingIndex();
            const anchorIndex = targetAnchor.getSiblingIndex();
            const rawTarget = placement === 'below'
                ? (current < anchorIndex ? anchorIndex - 1 : anchorIndex)
                : (current < anchorIndex ? anchorIndex : anchorIndex + 1);
            const target = Math.max(0, Math.min(last, rawTarget));
            if (current !== target) node.setSiblingIndex(target);
            return;
        }
        const target = placement === 'below' ? 0 : last;
        if (node.getSiblingIndex() !== target) node.setSiblingIndex(target);
    }

    setOpacity(alpha: number): void {
        applyUiOpacity(this.layerOpacity, alpha);
    }

    setVisible(visible: boolean): void {
        if (this.node?.isValid) this.node.active = visible;
    }
}
