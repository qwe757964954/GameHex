import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

export enum LeagueAdButtonPage {
    Free = 'free',
    Coin = 'coin',
}

@ccclass('LeagueAdButton')
export class LeagueAdButton extends Component {
    @property({ type: Sprite, tooltip: 'n10：底图 TY_btn10（两页共用）' })
    bg: Sprite = null;

    @property({ type: Node, tooltip: 'n7：浅色条 white_jiao8（仅「免费」页）' })
    freeBar: Node = null;

    @property({ type: Label, tooltip: 'lab_adv：免费次数文案（仅「免费」页）' })
    freeLabel: Label = null;

    @property({ type: Node, tooltip: 'n9：小视频角标 img_video（仅「免费」页）' })
    freeVideo: Node = null;

    @property({ type: Node, tooltip: 'icon：货币图标容器（仅「金币」页，内含 cc.Sprite）' })
    costIcon: Node = null;

    @property({ type: Label, tooltip: 'labCost：单价（仅「金币」页）' })
    costLabel: Label = null;

    @property({ type: Node, tooltip: 'com_rd：红点（老端只受 hasDonateRD 管；本端恒关）' })
    redDot: Node = null;

    private iconSprite: Sprite | null = null;

    setPage(page: LeagueAdButtonPage): void {
        const free = page === LeagueAdButtonPage.Free;
        this.freeBar.active = free;
        this.freeLabel.node.active = free;
        this.freeVideo.active = free;
        this.costIcon.active = !free;
        this.costLabel.node.active = !free;
    }

    setCost(cost: number): void {
        this.costLabel.string = Number.isFinite(cost) ? String(Math.trunc(cost)) : '0';
    }

    setFreeLabel(text: string): void {
        this.freeLabel.string = text;
    }

    setCostIcon(frame: SpriteFrame | null): void {
        if (!frame) return;
        if (!this.iconSprite) this.iconSprite = this.costIcon.getComponent(Sprite);
        this.iconSprite.spriteFrame = frame;
    }

    setRedDot(visible: boolean): void {
        this.redDot.active = !!visible;
    }
}
