import { _decorator, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { LeaguePosition, type ILeagueMemberView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

/** 在线 / 离线文字颜色（效果图：在线绿、离线灰）。 */
const ONLINE_TIME_COLOR = new Color(54, 150, 78, 255);
const OFFLINE_TIME_COLOR = new Color(122, 132, 142, 255);

@ccclass('LeagueMemberRow')
export class LeagueMemberRow extends Component {
    @property({ type: Label, tooltip: 'Name：成员名（左对齐）' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'LevelBadge/LevelLabel：等级（纯数字，无后缀）' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'PowerBar/PowerLabel：战力（纯数字）' })
    powerLabel: Label = null;

    @property({ type: Label, tooltip: 'Time：「在线」或「N分/小时/天前」' })
    timeLabel: Label = null;

    @property({ type: Label, tooltip: 'Contribute：今日贡献/累计贡献' })
    contributeLabel: Label = null;

    @property({ type: Label, tooltip: 'PositionTag/PositionLabel：职务字（盟主 / 副盟主）' })
    positionLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'Avatar：头像（宿主按 view.img 取图后调 applyAvatar）' })
    avatarSprite: Sprite = null!;

    @property({ type: Node, tooltip: 'PositionTag：职务飘带容器（仅盟主 / 副盟主显示）' })
    positionTag: Node = null!;

    @property({ type: Sprite, tooltip: 'PositionTag/TagBg：飘带底图（按职务换图）' })
    positionTagBg: Sprite | null = null;

    @property({ type: SpriteFrame, tooltip: '盟主飘带贴图 alliance_hall_tag_leader' })
    tagLeaderFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '副盟主飘带贴图 alliance_hall_tag_vice' })
    tagViceFrame: SpriteFrame = null!;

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
        this.timeLabel.color = view.online ? ONLINE_TIME_COLOR : OFFLINE_TIME_COLOR;
        this.contributeLabel.string = view.contributeText;

        const showPosition = this.isLeaderOrAdmin(view);
        const isAdmin = view.position === LeaguePosition.ADMIN;
        this.positionTag.active = showPosition;
        this.positionLabel.node.active = showPosition;
        this.positionLabel.string = showPosition
            ? (isAdmin ? LEAGUE_TEXTS.position.admin : LEAGUE_TEXTS.position.leader)
            : '';
        if (this.positionTagBg && showPosition) {
            const frame = isAdmin ? this.tagViceFrame : this.tagLeaderFrame;
            if (frame) this.positionTagBg.spriteFrame = frame;
        }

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