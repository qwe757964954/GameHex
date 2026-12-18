import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { HeadArt } from '../HeadArt';
import { CL_NOT_IN_RANK, numAbbrOf, type ICelebrationRankEntry } from './CelebrationRepository';

const { ccclass, property } = _decorator;

export class OSAvatarLoader {
    private appliedId = '';

    private generation = 0;

    constructor(private readonly getSprite: () => Sprite) {}

    apply(avatarId: string): void {
        if (avatarId === this.appliedId) return;
        this.appliedId = avatarId;
        const generation = ++this.generation;
        this._setFrame(null);

        if (!avatarId) return;

        void HeadArt.loadHeadFrame(avatarId).then((frame) => {
            if (generation !== this.generation) return;
            this._setFrame(frame);
        });
    }

    private _setFrame(frame: SpriteFrame | null): void {
        const sprite = this.getSprite();
        if (!sprite.isValid) return;
        sprite.spriteFrame = frame;
        sprite.node.active = !!frame;
    }
}

@ccclass('OSDetailRow')
export class OSDetailRow extends Component {
    @property({ type: Label, tooltip: 'RankNum：名次数字（FGUI rank/lab，标签 页 0..3）' })
    rankNum: Label = null!;

    @property({ type: Label, tooltip: 'RankNone：未上榜（FGUI rank/n10，标签 页 4）' })
    rankNone: Label = null!;

    @property({ type: Label, tooltip: 'NameText：玩家名（FGUI userName）' })
    nameText: Label = null!;

    @property({ type: Sprite, tooltip: 'HeadFrame/icon：头像（异步加载，走 HeadArt.loadHeadFrame）' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'PowerText：战力（numAbbr）' })
    powerText: Label = null!;

    private _avatar: OSAvatarLoader = null!;

    protected onLoad(): void {
        this._avatar = new OSAvatarLoader(() => this.headIcon);
    }

    render(entry: ICelebrationRankEntry): void {
        const notInRank = entry.rank === CL_NOT_IN_RANK;
        this.rankNum.node.active = !notInRank;
        this.rankNone.node.active = notInRank;
        this.rankNum.string = notInRank ? '' : String(entry.rank);
        this.nameText.string = entry.roleName;
        this.powerText.string = numAbbrOf(entry.power);

        this._avatar.apply(entry.usedSkinResId > 0 ? String(entry.usedSkinResId) : '');
    }
}
