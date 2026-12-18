import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import type { ILeagueUnionView } from './LeagueTable';

const { ccclass, property } = _decorator;

@ccclass('LeagueUnionRow')
export class LeagueUnionRow extends Component {
    @property({ type: Label, tooltip: 'lab_name：联盟名（25px 居中）' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_lv：等级（已带「级」后缀）' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_topuser：盟主:xxxx' })
    leaderLabel: Label = null;

    @property({ type: Label, tooltip: 'lab_usercount：成员:45/46' })
    memberLabel: Label = null;

    @property({ type: Sprite, tooltip: 'banner/ColorIcon：旗面（按 view.icon 换图）' })
    bannerColor: Sprite = null!;

    private current: ILeagueUnionView | null = null;

    private bannerSeq = 0;

    get unionId(): string {
        return this.current?.id ?? '';
    }

    render(view: ILeagueUnionView | null): void {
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

        this.bannerColor.spriteFrame = null;
    }

    get bannerToken(): number {
        return this.bannerSeq;
    }

    applyBanner(frame: SpriteFrame | null, token: number): void {
        if (token !== this.bannerSeq) return;
        this.bannerColor.spriteFrame = frame;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }
}
