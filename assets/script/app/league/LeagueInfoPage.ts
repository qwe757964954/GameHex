import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { loadLeagueBannerFrames } from './LeagueBannerArt';
import { leagueRepository, type ILeagueRepository, type LeagueRequestResult } from './LeagueRepository';
import {
    buildLeagueInfoViewFromUnionView,
    type ILeagueInfoTexts,
    type ILeagueInfoView,
    type ILeagueUnionView,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const INFO_TEXTS: ILeagueInfoTexts = {
    levelSuffix: LEAGUE_TEXTS.hall.lvSuffix,
    leaderPrefix: LEAGUE_TEXTS.union.leaderPrefix,
    memberPrefix: LEAGUE_TEXTS.union.memberPrefix,
    idPrefix: LEAGUE_TEXTS.hall.idPrefix,
    contactPrefix: LEAGUE_TEXTS.hall.wxPrefix,
};

export interface ILeagueInfoParams {
    readonly union?: ILeagueUnionView | null;
}

@ccclass('LeagueInfoPage')
export class LeagueInfoPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueInfo';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Sprite, tooltip: 'Banner/ColorIcon：旗面（按 icon 换图）' })
    bannerColor: Sprite = null!;

    @property({ type: Label, tooltip: 'LeagueName：联盟名' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueLv：等级（`6级`）' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueLeader：盟主（`盟主:xxx`）' })
    leaderLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueId：联盟 ID' })
    idLabel: Label = null!;

    @property({ type: Label, tooltip: 'LeagueWx：联系微信号' })
    wxLabel: Label = null!;

    @property({ type: Label, tooltip: 'LabUser：成员数（`成员:46/51`）' })
    memberLabel: Label = null!;

    @property({ type: Label, tooltip: 'DecBox/Content：联盟宣言正文' })
    declarationLabel: Label = null!;

    @property({ type: Node, tooltip: 'BtnJoin：加入' })
    joinButton: Node = null!;

    private view: ILeagueInfoView | null = null;

    private bannerFrames: (SpriteFrame | null)[] | null = null;
    private bannerRevision = 0;

    private busy = false;

    protected onInit(): void {

        this.header.bindClose(() => this.onCloseClick());

        const join = this.joinButton.getComponent(Button);
        join.node.on(Button.EventType.CLICK, this.onJoinClick, this);
    }

    protected onOpen(userData?: ILeagueInfoParams): void {
        const view = buildLeagueInfoViewFromUnionView(userData?.union, INFO_TEXTS);
        if (!view) {
            FW.showTip(LEAGUE_TEXTS.info.notFound);
            this.close();
            return;
        }
        this.view = view;
        this.present(view);
    }

    protected onClose(): void {
        this.view = null;
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.info.title;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private present(view: ILeagueInfoView): void {
        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        this.leaderLabel.string = view.leaderText;
        this.idLabel.string = view.idText;
        this.wxLabel.string = view.wxText;
        this.memberLabel.string = view.memberText;
        this.declarationLabel.string = view.declaration;
        void this.applyBannerColor(view.icon);
    }

    private async applyBannerColor(colorIndex: number): Promise<void> {
        const revision = ++this.bannerRevision;
        if (!this.bannerFrames) {
            const frames = await loadLeagueBannerFrames();
            if (!this.alive || revision !== this.bannerRevision) return;
            this.bannerFrames = frames;
        }
        const frame = this.bannerFrames[colorIndex] ?? null;
        this.bannerColor.spriteFrame = frame;
    }

    private async onJoinClick(): Promise<void> {
        if (this.busy) return;
        const view = this.view;
        if (!view) return;

        this.busy = true;
        try {
            const result: LeagueRequestResult = await this.repository.join([view.id], this);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) return;
            FW.showTip(result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed);
        } finally {
            this.busy = false;
        }
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
