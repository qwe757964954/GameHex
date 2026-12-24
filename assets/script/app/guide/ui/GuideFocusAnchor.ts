import { _decorator, Component, Node } from 'cc';

const { ccclass, property } = _decorator;

export interface GuideFocusAnchorOptions {
    readonly alsoKey?: string;
    readonly handKey?: string;
    readonly hideHand?: boolean;
    readonly hideRing?: boolean;
    /** 同 key 多个锚点的排序值；不传按声明顺序递增。 */
    readonly priority?: number;
}

@ccclass('GuideFocusAnchor')
export class GuideFocusAnchor extends Component {
    @property({ tooltip: 'guideStep.focusNode 中的焦点标识' })
    key = '';
    @property({ tooltip: '同时挖孔的第二个焦点标识（空 = 只有一个孔）' })
    alsoKey = '';
    @property({ tooltip: '手指指向的焦点标识（空 = 跟主焦点）' })
    handKey = '';
    @property({ tooltip: '不要手指指示（纯展示区域）' })
    hideHand = false;
    @property({ tooltip: '不要光圈描边（只保留手指或纯展示）' })
    hideRing = false;

    private static sequence = 0;
    private claimed = false;
    private claimOrder = 0;
    private explicitPriority: number | null = null;

    /** 同一 key 命中多个锚点时取该值最大者；prefab 静态锚点为 0。 */
    get shownAt(): number {
        return this.claimOrder;
    }

    isActiveFor(key: string): boolean {
        return key !== '' && this.key === key && this.node?.activeInHierarchy === true;
    }

    setFocus(key: string, options: GuideFocusAnchorOptions = {}): this {
        if (key === '') {
            this.clearFocus();
            return this;
        }
        const alsoKey = options.alsoKey ?? '';
        const handKey = options.handKey ?? '';
        const hideHand = options.hideHand ?? false;
        const hideRing = options.hideRing ?? false;
        const priority = options.priority ?? null;
        const unchanged = this.claimed && this.key === key && this.alsoKey === alsoKey
            && this.handKey === handKey && this.hideHand === hideHand && this.hideRing === hideRing
            && this.explicitPriority === priority;
        if (unchanged) return this;
        this.key = key;
        this.alsoKey = alsoKey;
        this.handKey = handKey;
        this.hideHand = hideHand;
        this.hideRing = hideRing;
        this.claimed = true;
        this.explicitPriority = priority;
        this.claimOrder = priority ?? ++GuideFocusAnchor.sequence;
        return this;
    }

    clearFocus(): this {
        this.key = '';
        this.alsoKey = '';
        this.handKey = '';
        this.hideHand = false;
        this.hideRing = false;
        this.claimed = false;
        this.explicitPriority = null;
        this.claimOrder = 0;
        return this;
    }

    static attach(node: Node | null, key: string, options: GuideFocusAnchorOptions = {}): GuideFocusAnchor | null {
        if (!node?.isValid) return null;
        const anchor = node.getComponent(GuideFocusAnchor) ?? node.addComponent(GuideFocusAnchor);
        anchor.setFocus(key, options);
        return anchor;
    }

    static clearOn(node: Node | null): void {
        if (!node?.isValid) return;
        node.getComponent(GuideFocusAnchor)?.clearFocus();
    }

    static findIn(root: Node | null, key: string): GuideFocusAnchor | null {
        if (!root?.isValid || key === '') return null;
        let found: GuideFocusAnchor | null = null;
        for (const item of root.getComponentsInChildren(GuideFocusAnchor)) {
            if (!item.isActiveFor(key)) continue;
            if (!found || item.shownAt > found.shownAt) found = item;
        }
        return found;
    }
}