import { _decorator, Component, Node, Sprite, SpriteFrame } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { RedDot } from '../common/RedDot';

const { ccclass, property } = _decorator;

const COLOR_NORMAL = COMMON_THEME_COLORS.white;
const COLOR_LOCKED = COMMON_THEME_COLORS.darkLockedTint;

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

    setHead(frame: SpriteFrame | null): void {
        this.headIcon.spriteFrame = frame;
    }

    setSelected(selected: boolean): void {
        this.selectedFrame.active = selected;
    }

    setLocked(locked: boolean): void {
        const c = locked ? COLOR_LOCKED : COLOR_NORMAL;
        this.headIcon.color = c;
        this.headFrame.color = c;
    }

    setNew(isNew: boolean): void {
        if (this.redDot) this.redDot.setRedDot(isNew);
    }
}
