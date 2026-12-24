import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueJoinEvent, LeagueJoinIntent } from './LeagueJoinEvents';
import type { ILeagueRankView, ILeagueUnionView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueUnionRow')
export class LeagueUnionRow extends Component {
    @property({ type: Label, tooltip: 'Name：联盟名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'LevelPill/LabLv：等级' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'Leader：盟主' })
    leaderLabel: Label = null;

    @property({ type: Label, tooltip: 'Member：成员数' })
    memberLabel: Label = null;

    @property({ type: Sprite, tooltip: 'Banner/ColorIcon：旗面（联盟大厅成员列表）' })
    bannerColor: Sprite = null;

    @property({ type: Sprite, tooltip: 'Emblem：徽章（联盟入口列表，按 view.icon 换图）' })
    emblem: Sprite | null = null;

    @property({ type: Label, tooltip: 'PowerRibbon/PowerLabel：排行=战力；入口列表=经验' })
    experienceLabel: Label | null = null;

    @property({ type: Label, tooltip: 'StatusFull：已满员' })
    fullLabel: Label | null = null;

    @property({ type: Node, tooltip: 'BtnJoin：加入按钮' })
    joinButton: Node | null = null;

    @property({ type: Sprite, tooltip: 'CardBg：排行卡底（按名次换 金/银/铜/普通 4 档）' })
    cardBg: Sprite | null = null;

    @property({ type: Sprite, tooltip: 'RankMedal：1/2/3 名勋章' })
    rankMedal: Sprite | null = null;

    @property({ type: Node, tooltip: 'RankNumber：4 名及以后的圆牌 + 数字' })
    rankNumber: Node | null = null;

    @property({ type: Label, tooltip: 'RankNumber/RankLabel：名次数字' })
    rankNumberLabel: Label | null = null;

    @property({ type: [SpriteFrame], tooltip: '排行卡底 4 档：金 / 银 / 铜 / 普通' })
    cardFrames: SpriteFrame[] = [];

    @property({ type: [SpriteFrame], tooltip: '排行勋章 3 枚：1 / 2 / 3 名' })
    medalFrames: SpriteFrame[] = [];

    private current: ILeagueUnionView | null = null;

    private bannerSeq = 0;

    get unionId(): string {
        return this.current?.id ?? '';
    }

    protected onLoad(): void {
        if (this.joinButton) this.joinButton.on(Button.EventType.CLICK, this.onJoinClick, this);
    }

    protected onDestroy(): void {
        if (this.joinButton && this.joinButton.isValid) {
            this.joinButton.off(Button.EventType.CLICK, this.onJoinClick, this);
        }
    }

    render(view: ILeagueUnionView | null, emblemFrame: SpriteFrame | null = null): void {
        this.current = view;
        this.bannerSeq += 1;

        if (!view) {
            this.hide();
            return;
        }

        const rank = typeof (view as ILeagueRankView).rank === 'number' ? (view as ILeagueRankView).rank : 0;
        const rankMode = rank > 0;

        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        this.leaderLabel.string = view.leaderText;
        this.memberLabel.string = view.memberText;
        if (this.experienceLabel) {
            this.experienceLabel.string = rankMode ? (view as ILeagueRankView).powerText : view.experienceText;
        }
        if (this.fullLabel) this.fullLabel.node.active = !rankMode && view.full;
        if (this.joinButton) this.joinButton.active = !rankMode && !view.full;

        this.applyRank(rank, rankMode);

        if (this.bannerColor) this.bannerColor.spriteFrame = null;
        if (this.emblem) this.emblem.spriteFrame = emblemFrame;
    }

    private applyRank(rank: number, rankMode: boolean): void {
        if (this.cardBg) {
            this.cardBg.node.active = rankMode;
            if (rankMode) {
                const frames = this.cardFrames;
                const index = rank <= 3 ? rank - 1 : frames.length - 1;
                this.cardBg.spriteFrame = frames[index] ?? null;
            }
        }
        const hasMedal = rankMode && rank <= this.medalFrames.length;
        if (this.rankMedal) {
            this.rankMedal.node.active = hasMedal;
            if (hasMedal) this.rankMedal.spriteFrame = this.medalFrames[rank - 1] ?? null;
        }
        const showNumber = rankMode && !hasMedal;
        if (this.rankNumber) this.rankNumber.active = showNumber;
        if (showNumber && this.rankNumberLabel) this.rankNumberLabel.string = String(rank);
    }

    get bannerToken(): number {
        return this.bannerSeq;
    }

    applyBanner(frame: SpriteFrame | null, token: number): void {
        if (token !== this.bannerSeq || !this.bannerColor) return;
        this.bannerColor.spriteFrame = frame;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private onJoinClick(): void {
        const view = this.current;
        if (!view) return;
        EventMgr.instance.emit(LeagueJoinEvent.Intent, { kind: LeagueJoinIntent.Join, union: view });
    }
}