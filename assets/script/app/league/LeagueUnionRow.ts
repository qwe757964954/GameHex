import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueJoinEvent, LeagueJoinIntent } from './LeagueJoinEvents';
import type { ILeagueUnionView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueUnionRow')
export class LeagueUnionRow extends Component {
    @property({ type: Label, tooltip: 'lab_name：联盟名' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_lv：等级' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_topuser：盟主' })
    leaderLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_usercount：成员' })
    memberLabel: Label = null;

    @property({ type: Sprite, tooltip: 'banner/ColorIcon：旗面（联盟大厅成员列表）' })
    bannerColor: Sprite = null;

    @property({ type: Sprite, tooltip: 'Emblem：徽章（联盟入口列表，按 view.icon 换图）' })
    emblem: Sprite | null = null;

    @property({ type: Label, tooltip: 'PowerRibbon/PowerLabel：联盟经验' })
    experienceLabel: Label | null = null;

    @property({ type: Label, tooltip: 'StatusFull：已满员' })
    fullLabel: Label | null = null;

    @property({ type: Node, tooltip: 'BtnJoin：加入按钮' })
    joinButton: Node | null = null;

    private current: ILeagueUnionView | null = null;

    private bannerSeq = 0;

    get unionId(): string {
        return this.current?.id ?? '';
    }

    protected onLoad(): void {
        if (this.joinButton) this.joinButton.on(Button.EventType.CLICK, this.onJoinClick, this);
    }

    protected onDestroy(): void {
        if (this.joinButton) this.joinButton.off(Button.EventType.CLICK, this.onJoinClick, this);
    }

    render(view: ILeagueUnionView | null, emblemFrame: SpriteFrame | null = null): void {
        this.current = view;
        this.bannerSeq += 1;

        if (!view) {
            this.hide();
            return;
        }

        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        this.leaderLabel.string = view.leaderText;
        this.memberLabel.string = view.memberText;
        if (this.experienceLabel) this.experienceLabel.string = view.experienceText;
        if (this.fullLabel) this.fullLabel.node.active = view.full;
        if (this.joinButton) this.joinButton.active = !view.full;

        if (this.bannerColor) this.bannerColor.spriteFrame = null;
        if (this.emblem) this.emblem.spriteFrame = emblemFrame;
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
