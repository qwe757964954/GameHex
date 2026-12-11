import { _decorator, Button, Color, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../../common/CommonTheme';
import { AdventureEvent } from '../application/AdventureEvents';

const { ccclass, property } = _decorator;

/** 未解锁卡片的压暗色：与底栏页签 / 角色页导航同一份，不另调一个灰。 */
const CARD_LOCKED_TINT = COMMON_THEME_COLORS.tabDisabledTint;

/**
 * 挑战页入口卡片：负责单卡压暗/挂锁渲染与点击意图派发。
 * 锁态仍照常派发意图，由组合层统一拦截并提示解锁条件。
 */
@ccclass('AdventureCard')
export class AdventureCard extends Component {
    @property(Button) button: Button = null!;
    @property(Node) lockIcon: Node = null!;
    @property({ tooltip: '对应 open 表 url（与 MainFeatureKeys.FEATURE_URL 一致）' })
    featureUrl = '';

    /** 压暗前的原色（首次取色时抓一次，之后都按它还原）。 */
    private readonly baseColors = new Map<Sprite | Label, Color>();
    private tintTargets: Array<Sprite | Label> | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    setLocked(locked: boolean): void {
        for (const target of this.resolveTintTargets()) {
            let base = this.baseColors.get(target);
            if (!base) {
                base = target.color.clone();
                this.baseColors.set(target, base);
            }
            target.color = locked ? CARD_LOCKED_TINT : base;
        }
        this.lockIcon.active = locked;
    }

    private resolveTintTargets(): readonly (Sprite | Label)[] {
        if (this.tintTargets) return this.tintTargets;
        const targets: Array<Sprite | Label> = [];
        // 锁图自己不压暗：压成一样的灰会让「有锁」这件事反而看不出来。
        for (const sprite of this.node.getComponentsInChildren(Sprite)) {
            if (!isInside(sprite.node, this.lockIcon)) targets.push(sprite);
        }
        for (const label of this.node.getComponentsInChildren(Label)) {
            if (!isInside(label.node, this.lockIcon)) targets.push(label);
        }
        this.tintTargets = targets;
        return targets;
    }

    private onClick(): void {
        EventMgr.instance.emit(AdventureEvent.SelectEntry, this.featureUrl);
    }
}

/** `node` 是否在 `ancestor` 子树内（含自身）；用于把锁图排除出压暗范围。 */
function isInside(node: Node, ancestor: Node): boolean {
    for (let current: Node | null = node; current; current = current.parent) {
        if (current === ancestor) return true;
    }
    return false;
}
