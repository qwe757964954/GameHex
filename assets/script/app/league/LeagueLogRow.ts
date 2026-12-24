import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import type { ILeagueLogDisplay, ILeagueLogView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueLogRow')
export class LeagueLogRow extends Component {
    @property({ type: Label, tooltip: 'Card/Ctx：整句动态文案' })
    ctxLabel: Label = null;

    @property({ type: Label, tooltip: 'Card/Time：HH:mm 时刻' })
    timeLabel: Label = null;

    @property({ type: Node, tooltip: 'Card：动态卡片容器（普通行动态显示）' })
    card: Node = null!;

    @property({ type: Sprite, tooltip: 'Card/Tag：类型标签底图（加入 / 退出）' })
    tagSprite: Sprite = null!;

    @property({ type: SpriteFrame, tooltip: '「加入」标签贴图 alliance_hall_log_tag_join' })
    tagJoinFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '「退出」标签贴图 alliance_hall_log_tag_leave' })
    tagLeaveFrame: SpriteFrame = null!;

    @property({ type: Node, tooltip: 'Divider：日期分组标题（今天 / 昨天 / MM/DD）' })
    divider: Node = null!;

    @property({ type: Label, tooltip: 'Divider/DividerLabel：日期文案' })
    dividerLabel: Label = null!;

    render(view: ILeagueLogDisplay | null): void {
        if (!view) {
            this.hide();
            return;
        }
        const isDivider = 'divider' in view && view.divider === true;
        if (this.divider) this.divider.active = isDivider;
        if (this.card) this.card.active = !isDivider;
        if (isDivider) {
            if (this.dividerLabel) this.dividerLabel.string = (view as { label: string }).label;
            return;
        }
        const row = view as ILeagueLogView;
        this.ctxLabel.string = row.ctx;
        this.timeLabel.string = row.clockText;
        if (this.tagSprite) {
            const frame = row.tag === 'join' ? this.tagJoinFrame : this.tagLeaveFrame;
            if (frame) this.tagSprite.spriteFrame = frame;
        }
    }

    hide(): void {
        this.node.active = false;
    }
}