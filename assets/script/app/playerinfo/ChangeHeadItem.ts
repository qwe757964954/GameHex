import { _decorator, Component, Node, Sprite, SpriteFrame } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { RedDot } from '../common/RedDot';

const { ccclass, property } = _decorator;

/** 已解锁时的正常色。 */
const COLOR_NORMAL = COMMON_THEME_COLORS.white;
/** 未解锁时压暗。 */
const COLOR_LOCKED = COMMON_THEME_COLORS.darkLockedTint;

/**
 * 「更换头像」列表里的一格。
 *
 * 槽位由 `HeadGridList` 复用，每次重绑都会重新写入头像 / 选中 / 解锁 / 红点状态。
 * 这一格没有 `cc.Button`，点击走 `TOUCH_END`。
 */
@ccclass('ChangeHeadItem')
export class ChangeHeadItem extends Component {
    @property({ type: Sprite, tooltip: 'HeadIcon：头像图（运行时塞入）' })
    headIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像底框 73×73' })
    headFrame: Sprite = null!;

    @property({ type: Node, tooltip: 'SelectedFrame：选中框（设计期隐藏）' })
    selectedFrame: Node = null!;

    @property({ type: RedDot, tooltip: 'RedDot：新头像红点（可选：独立换头像页绑定，合并版个人页可留空）' })
    redDot: RedDot | null = null;

    /** 点这一格（参数 = 数据下标，由 `HeadGridList` 重绑时写入 `dataIndex`）。 */
    onClicked: ((dataIndex: number) => void) | null = null;

    /** 当前承载的数据下标（-1 = 未被绑定）。 */
    dataIndex = -1;

    protected onLoad(): void {
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    // ============================================================
    // 对外
    // ============================================================

    /** 塞头像图（`null` = 清空，不保留上一格的图）。 */
    setHead(frame: SpriteFrame | null): void {
        this.headIcon.spriteFrame = frame;
    }

    /** 选中态。槽位复用，必须每次重写。 */
    setSelected(selected: boolean): void {
        this.selectedFrame.active = selected;
    }

    /** 解锁态：未解锁压暗。每次重写。 */
    setLocked(locked: boolean): void {
        const c = locked ? COLOR_LOCKED : COLOR_NORMAL;
        this.headIcon.color = c;
        this.headFrame.color = c;
    }

    /** 新头像红点。每次重写。 */
    setNew(isNew: boolean): void {
        if (this.redDot) this.redDot.setRedDot(isNew);
    }

    // ============================================================
    // 内部
    // ============================================================

    private onTouchEnd(): void {
        if (this.dataIndex < 0) return;
        this.onClicked?.(this.dataIndex);
    }
}
