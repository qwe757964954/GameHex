import { _decorator, Component, Label, Sprite, UITransform, sp } from 'cc';
import { loadRedDotFrame, peekRedDotFrame, RED_DOT_SPINE_ANIMATION, redDotIconSize } from './RedDotArt';
import {
    normalizeRedDotType,
    RED_DOT_TYPE_DEFAULT,
    resolveRedDotState,
    type IRedDotState,
    type RedDotArtKey,
    type RedDotType,
} from './RedDotState';

const { ccclass, property } = _decorator;

@ccclass('RedDot')
export class RedDot extends Component {
    @property({ type: Sprite, tooltip: 'Icon：静态图（普通红点兜底 / 数字底 / 新红点）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Title：数字红点的数值（无数字时整节点隐藏）' })
    titleLabel: Label = null!;

    @property({ type: sp.Skeleton, tooltip: 'Spine：普通红点的「红点闪闪」（素材是 塔防/spine/reddot）' })
    spine: sp.Skeleton = null!;

    private dotType: RedDotType = RED_DOT_TYPE_DEFAULT;
    private count: number | boolean | null | undefined = 0;
    private state: IRedDotState = resolveRedDotState(0);
    private appliedArtKey: RedDotArtKey | null = null;
    private spinePlaying = false;
    private loadGeneration = 0;
    private iconTransform: UITransform | null = null;
    private applied = false;

    protected onLoad(): void {
        this.iconTransform = this.icon.getComponent(UITransform);
        if (this.applied) return;
        this.icon.node.active = false;
        this.spine.node.active = false;
        this.titleLabel.node.active = false;
    }

    protected onEnable(): void {
        if (!this.applied) return;
        if (this.state.visible && this.state.showSpine && this.spineAvailable()) {
            this.applySpine(true);
        }
    }

    protected onDisable(): void {
        this.spinePlaying = false;
    }

    protected onDestroy(): void {
        this.loadGeneration += 1;
    }

    setRedDot(count: number | boolean | null | undefined, type?: RedDotType | null): void {
        if (type !== null && type !== undefined) this.dotType = normalizeRedDotType(type);
        this.count = count;
        this.state = resolveRedDotState(count, this.dotType);
        this.applyState();
    }

    setRedDotType(type: RedDotType): void {
        this.dotType = normalizeRedDotType(type);
        this.state = resolveRedDotState(this.count, this.dotType);
        this.applyState();
    }

    getRedDotType(): RedDotType {
        return this.dotType;
    }

    hide(): void {
        this.setRedDot(0);
    }

    private applyState(): void {
        this.applied = true;
        const state = this.state;
        const useSpine = state.showSpine && this.spineAvailable();
        this.applyIcon(state, useSpine);
        this.applyTitle(state);
        this.spine.node.active = state.visible && useSpine;
        this.node.active = state.visible;
        this.applySpine(useSpine);
    }

    private applyIcon(state: IRedDotState, useSpine: boolean): void {
        const key = state.artKey;
        const show = state.visible && !useSpine && key !== null;
        this.icon.node.active = show;
        if (!show) {
            this.appliedArtKey = null;
            return;
        }
        const [width, height] = redDotIconSize(key);
        const transform = this.iconTransform ?? (this.iconTransform = this.icon.getComponent(UITransform));
        transform.setContentSize(width, height);
        if (this.appliedArtKey === key) return;
        const cached = peekRedDotFrame(key);
        if (cached) {
            this.appliedArtKey = key;
            this.icon.spriteFrame = cached;
            return;
        }
        this.appliedArtKey = key;
        const generation = this.loadGeneration;
        void loadRedDotFrame(key).then((frame) => {
            if (!this.isValid || generation !== this.loadGeneration) return;
            if (this.appliedArtKey !== key) return;
            if (frame) {
                this.icon.spriteFrame = frame;
            } else {
                this.appliedArtKey = null;
            }
        });
    }

    private applySpine(useSpine: boolean): void {
        const show = this.state.visible && useSpine;
        this.spine.node.active = show;
        if (!show) {
            this.spinePlaying = false;
            return;
        }
        if (!this.spine.node.activeInHierarchy) {
            this.spinePlaying = false;
            return;
        }
        if (this.spinePlaying) return;
        this.spinePlaying = true;
        this.spine.setAnimation(0, RED_DOT_SPINE_ANIMATION, true);
    }

    private applyTitle(state: IRedDotState): void {
        this.titleLabel.string = state.text;
        this.titleLabel.node.active = state.visible && state.text !== '';
    }

    private spineAvailable(): boolean {
        return !!this.spine.skeletonData;
    }
}
