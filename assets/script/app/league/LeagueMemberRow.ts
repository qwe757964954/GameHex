import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { LeaguePosition, type ILeagueMemberView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

@ccclass('LeagueMemberRow')
export class LeagueMemberRow extends Component {
    @property({ type: Label, tooltip: 'lab_name：成员名（26px 左对齐）' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_lv：等级（纯数字，无后缀）' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_power：战力（纯数字）' })
    powerLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_time：「在线」或「N分/小时/天前」' })
    timeLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_usercount：今日贡献/累计贡献' })
    contributeLabel: Label = null;

    @property({ type: Label, tooltip: 'n15：职务字（盟主 / 副盟主）' })
    positionLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'icon：头像（宿主按 view.img 取图后调 applyAvatar）' })
    avatarSprite: Sprite = null!;

    @property({ type: Node, tooltip: 'n14：职务标底图（仅盟主 / 副盟主显示）' })
    positionTag: Node = null!;

    private current: ILeagueMemberView | null = null;

    private avatarSeq = 0;

    get roleId(): string {
        return this.current?.roleId ?? '';
    }

    get hasPosition(): boolean {
        return this.current != null && this.isLeaderOrAdmin(this.current);
    }

    render(view: ILeagueMemberView | null): void {
        this.current = view;
        this.avatarSeq += 1;

        if (!view) {
            this.hide();
            return;
        }

        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        this.powerLabel.string = view.powerText;
        this.timeLabel.string = view.timeText;
        this.contributeLabel.string = view.contributeText;

        const showPosition = this.isLeaderOrAdmin(view);
        const isAdmin = view.position === LeaguePosition.ADMIN;
        this.positionTag.active = showPosition;
        this.positionLabel.node.active = showPosition;
        this.positionLabel.string = showPosition
            ? (isAdmin ? LEAGUE_TEXTS.position.admin : LEAGUE_TEXTS.position.leader)
            : '';

        this.avatarSprite.spriteFrame = null;
    }

    get avatarToken(): number {
        return this.avatarSeq;
    }

    applyAvatar(frame: SpriteFrame | null, token: number): void {
        if (token !== this.avatarSeq) return;
        this.avatarSprite.spriteFrame = frame;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private isLeaderOrAdmin(view: ILeagueMemberView): boolean {
        return view.position === LeaguePosition.LEADER || view.position === LeaguePosition.ADMIN;
    }
}
