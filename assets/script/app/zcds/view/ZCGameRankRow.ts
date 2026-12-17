import { _decorator, Component, Label, Sprite, type SpriteFrame } from 'cc';
import { type IRankSeat, RANK_PLAYING_TEXT } from '../model/ZCRankBoard';

const { ccclass, property } = _decorator;

@ccclass('ZCGameRankRow')
export class ZCGameRankRow extends Component {
    @property({ type: Sprite, tooltip: 'Bg：行底板（本机玩家自己 phb_list_01，其余 phb_list_02）' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Badge：名次徽章（前三名显 icon_01/02/03，第 4 名起关掉改显数字）' })
    badgeIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'RankText：第 4 名起显示的纯数字名次（与徽章同位，互斥显示）' })
    rankText: Label = null!;

    @property({ type: Sprite, tooltip: 'Head：头像圆框底 common_txk（运行时叠玩家头像）' })
    headFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Head/HeadIcon：玩家头像（icons/head 的键；空则留框）' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'NameText：玩家昵称' })
    nameText: Label = null!;

    @property({ type: Sprite, tooltip: 'TileIcon：地块图标 icon_tile' })
    tileIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'CountBg：右侧底板（正常 di_01 / 比赛中 di_02）' })
    countBg: Sprite = null!;

    @property({ type: Label, tooltip: 'CountText：地块数（白色 24px + 黑描边，与 PlayingText 互斥）' })
    countText: Label = null!;

    @property({ type: Label, tooltip: 'PlayingText：「比赛中…」（深藏青 32px，与 CountText 互斥）' })
    playingText: Label = null!;

    render(seat: IRankSeat, frames: IRankRowFrames): void {

        this.bg.spriteFrame = frames.rowBg[seat.isSelf ? 'first' : 'normal'];

        const hasBadge = seat.rank <= 3;
        this.badgeIcon.enabled = hasBadge;
        this.rankText.enabled = !hasBadge;
        if (hasBadge) {
            this.badgeIcon.spriteFrame = frames.rankBadge[seat.rank];
            this.rankText.string = '';
        } else {
            this.rankText.string = String(seat.rank);
        }

        if (seat.headKey) {
            this.headIcon.spriteFrame = frames.head[seat.headKey] ?? this.headIcon.spriteFrame;
        }
        this.nameText.string = seat.name;
        this.tileIcon.spriteFrame = frames.tileIcon;

        const playing = seat.isPlaying;
        this.countBg.spriteFrame = playing ? frames.countBg.playing : frames.countBg.normal;
        this.countText.enabled = !playing;
        this.playingText.enabled = playing;
        this.countText.string = playing ? '' : String(seat.territoryCount);
        this.playingText.string = playing ? RANK_PLAYING_TEXT : '';
    }
}

export interface IRankRowFrames {
    readonly rowBg: { readonly first: SpriteFrame | null; readonly normal: SpriteFrame | null };
    readonly rankBadge: Readonly<Record<number, SpriteFrame | null>>;
    readonly head: Readonly<Record<string, SpriteFrame>>;
    readonly tileIcon: SpriteFrame | null;
    readonly countBg: { readonly normal: SpriteFrame | null; readonly playing: SpriteFrame | null };
}
