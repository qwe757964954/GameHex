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

/**
 * 红点组件：FGUI `组件_公用_红点`（`com_rd`）的 Cocos 版。
 * 对外只有一个入口 `setRedDot(count, type?)`，判定口径全在 `RedDotState.resolveRedDotState`，
 * 本类只负责把结果落到节点上。
 *
 * 节点结构（`ui/common/RedDot.prefab`，根 30×30）：
 *   Icon   静态图（普通兜底 / 数字底 / 新红点）
 *   Spine  sp.Skeleton，普通红点的「红点闪闪」（33×38.4，骨架自然尺寸）
 *   Title  数字红点的数值
 * 子节点顺序即渲染顺序，Title 必须排最后。
 *
 * 行为对齐老端：`count <= 0` 整块不显示（boolean 也接得住）；普通红点播 spine，
 * spine 不可用时回退静态图而不是留白；数字原样写，不截断。
 * 每次落地都绝对赋值三个子节点，对象池 / 虚拟列表复用时不会留残影。
 */
@ccclass('RedDot')
export class RedDot extends Component {
    @property({ type: Sprite, tooltip: 'Icon：静态图（普通红点兜底 / 数字底 / 新红点）' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Title：数字红点的数值（无数字时整节点隐藏）' })
    titleLabel: Label = null!;

    @property({ type: sp.Skeleton, tooltip: 'Spine：普通红点的「红点闪闪」（素材是 塔防/spine/reddot）' })
    spine: sp.Skeleton = null!;

    private dotType: RedDotType = RED_DOT_TYPE_DEFAULT;
    /** 最近一次的原始入参（`setRedDotType` 只换类型时要拿它重算，不能丢计数）。 */
    private count: number | boolean | null | undefined = 0;
    private state: IRedDotState = resolveRedDotState(0);
    /** 当前 Icon 上挂的是哪张图（避免每次 apply 都重新 load）。 */
    private appliedArtKey: RedDotArtKey | null = null;
    /** spine 是否已经在播（避免每次 apply 都把动画打回第一帧）。 */
    private spinePlaying = false;
    private loadGeneration = 0;
    private iconTransform: UITransform | null = null;
    /** 是否已经落过一次状态（父链未激活时先写过红点的场合，onLoad 要补一遍）。 */
    private applied = false;

    protected onLoad(): void {
        this.iconTransform = this.icon.getComponent(UITransform);
        // 宿主可能在节点进激活树之前就写过红点（入口先被引导藏起、再按快照刷新）：
        // 子节点状态已在 `applyState` 落好，此处不重入 `applyState`，spine 补播交由 `onEnable`。
        if (this.applied) return;
        // 默认收起三个子节点，但不动根节点：根节点显隐归宿主 / `setRedDot`。
        // 不在 onLoad 里调 `setRedDot(0)`，否则根节点被置成 inactive，
        // 宿主再写 `node.active = true` 就会带着上一帧的子节点状态复现残影。
        this.icon.node.active = false;
        this.spine.node.active = false;
        this.titleLabel.node.active = false;
    }

    protected onEnable(): void {
        if (!this.applied) return;
        // 首次进入激活树或父链隐藏后二次恢复时统一补播 spine，避免状态与动画脱节。
        if (this.state.visible && this.state.showSpine && this.spineAvailable()) {
            this.applySpine(true);
        }
    }

    protected onDisable(): void {
        this.spinePlaying = false;
    }

    protected onDestroy(): void {
        // 让在途的帧加载结果作废，避免往已销毁的节点上写
        this.loadGeneration += 1;
    }

    // ============================================================
    // 对外 API
    // ============================================================

    /**
     * 唯一入口：设置红点，对齐老端 `GObjRD.OnRDUpdate(rdNum, rdType?)`。
     *
     * @param count `<= 0`（含 `false` / `null` / `undefined`）整块不显示；`number` 与 `boolean` 都接受。
     * @param type  红点类型；省略 = 沿用上次设过的（首次 = 普通红点）。
     */
    setRedDot(count: number | boolean | null | undefined, type?: RedDotType | null): void {
        if (type !== null && type !== undefined) this.dotType = normalizeRedDotType(type);
        this.count = count;
        this.state = resolveRedDotState(count, this.dotType);
        this.applyState();
    }

    /** 只改类型（计数不变），对齐老端 `SetRDType`。 */
    setRedDotType(type: RedDotType): void {
        this.dotType = normalizeRedDotType(type);
        this.state = resolveRedDotState(this.count, this.dotType);
        this.applyState();
    }

    getRedDotType(): RedDotType {
        return this.dotType;
    }

    /** 收起红点（等价 `setRedDot(0)`）。 */
    hide(): void {
        this.setRedDot(0);
    }

    // ============================================================
    // 落地
    // ============================================================

    private applyState(): void {
        this.applied = true;
        const state = this.state;
        const useSpine = state.showSpine && this.spineAvailable();
        this.applyIcon(state, useSpine);
        this.applyTitle(state);
        this.spine.node.active = state.visible && useSpine;
        // 先写完子节点状态再切换根节点 active，避免首次激活触发 onLoad/onEnable 时读取到半更新状态。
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
        // 宿主可能在父链未激活时就来写红点（先收入口、再刷红点），此时 onLoad 还没跑，
        // `iconTransform` 为空 —— 这里补一次，避免在隐藏入口上直接抛 TypeError。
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
            // 期间组件销毁 / 已切到别的图 / 被别的实例顶掉 ⇒ 丢掉这次结果
            if (!this.isValid || generation !== this.loadGeneration) return;
            if (this.appliedArtKey !== key) return;
            if (frame) {
                this.icon.spriteFrame = frame;
            } else {
                // 加载失败时保留现有帧（避免留白），但复位 key 允许下次刷新重试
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
        // 还没进激活树（父链被藏起）时先不起播：等 onEnable 补播，
        // 否则 `sp.Skeleton` 尚未初始化，setAnimation 静默不生效且会被「已在播」挡住。
        if (!this.spine.node.activeInHierarchy) {
            this.spinePlaying = false;
            return;
        }
        if (this.spinePlaying) return;
        this.spinePlaying = true;
        this.spine.setAnimation(0, RED_DOT_SPINE_ANIMATION, true);
    }

    private applyTitle(state: IRedDotState): void {
        // 绝对赋值：先写文案再定显隐，复用时不会读到上一帧的字符串
        this.titleLabel.string = state.text;
        this.titleLabel.node.active = state.visible && state.text !== '';
    }

    /**
     * spine 能不能用。`skeletonData` 由 prefab 依赖带进来，正常情况下 onLoad 时就有值；
     * 判空只为素材没挂上时能干净地回退到静态图。
     */
    private spineAvailable(): boolean {
        return !!this.spine.skeletonData;
    }
}
