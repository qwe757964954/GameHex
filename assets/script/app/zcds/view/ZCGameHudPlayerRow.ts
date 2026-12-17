import { _decorator, Component, Label, Sprite, SpriteFrame, UITransform } from 'cc';
import { ZC_CLIENT_COLORS, ZC_HUD_DEAD_AVATAR_TINT, zcFactionColor } from './ZCTheme';
import { ZCOwner } from '../model/ZCMapConfig';

const { ccclass, property } = _decorator;

export interface IHudPlayerRowData {

    readonly owner: ZCOwner;

    readonly name: string;

    readonly head: SpriteFrame | null;

    readonly unitText: string | null;

    readonly buffA: SpriteFrame | null;
    readonly buffB: SpriteFrame | null;

    readonly dead: boolean;

    readonly basicInfoVisible?: boolean;
}

@ccclass('ZCGameHudPlayerRow')
export class ZCGameHudPlayerRow extends Component {

    private static readonly SELF_DISC_SIZE = 88;
    private static readonly SELF_HEAD_SIZE = 74;

    private static readonly OTHER_DISC_SIZE = 77;
    private static readonly OTHER_HEAD_SIZE = 66;

    @property({ type: Sprite, tooltip: 'HeadFrame：头像圆盘（图按席位换）' })
    headFrame: Sprite = null!;

    @property({ type: UITransform, tooltip: 'HeadFrame 的 UITransform（圆盘尺寸按席位换）' })
    discRect: UITransform = null!;

    @property({ type: Sprite, tooltip: 'HeadFrame/HeadIcon：玩家头像（icons/head 的键）' })
    headIcon: Sprite = null!;

    @property({ type: UITransform, tooltip: 'HeadIcon 的 UITransform（头像尺寸按席位换）' })
    headRect: UITransform = null!;

    @property({ type: Label, tooltip: 'NameText：玩家名（左对齐不换行，颜色按席位）' })
    nameText: Label = null!;

    @property({ type: Sprite, tooltip: 'Info/UnitIcon：兵力图标 zd_icon_shibing' })
    unitIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Info/UnitText：兵力 14/100' })
    unitText: Label = null!;

    @property({ type: Sprite, tooltip: 'Info/Buff1：第一个 buff' })
    buffA: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Info/Buff2：第二个 buff' })
    buffB: Sprite = null!;

    @property({ type: SpriteFrame, tooltip: 'zd_txk_01：我方圆盘' })
    disc01: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: 'zd_txk_02：2 号席位圆盘' })
    disc02: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: 'zd_txk_03：3 号席位圆盘' })
    disc03: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: 'zd_txk_04：4 号席位圆盘' })
    disc04: SpriteFrame = null!;

    private appliedDead: boolean | null = null;

    render(data: IHudPlayerRowData): void {

        const frame = this.discOf(data.owner);
        if (frame) this.headFrame.spriteFrame = frame;
        const isSelf = data.owner === ZCOwner.Player;
        const discSize = isSelf
            ? ZCGameHudPlayerRow.SELF_DISC_SIZE : ZCGameHudPlayerRow.OTHER_DISC_SIZE;
        const headSize = isSelf
            ? ZCGameHudPlayerRow.SELF_HEAD_SIZE : ZCGameHudPlayerRow.OTHER_HEAD_SIZE;
        this.discRect.setContentSize(discSize, discSize);
        this.headRect.setContentSize(headSize, headSize);

        const showBasic = data.basicInfoVisible !== false;
        this.headFrame.node.active = showBasic;
        this.nameText.node.active = showBasic;

        if (data.head) this.headIcon.spriteFrame = data.head;

        const dead = data.dead === true;
        if (dead !== this.appliedDead) {
            this.appliedDead = dead;
            const avatarTint = dead ? ZC_HUD_DEAD_AVATAR_TINT : ZC_CLIENT_COLORS.white;
            this.headFrame.color = avatarTint;
            this.headIcon.color = avatarTint;
        }

        this.nameText.string = data.name;
        this.nameText.color = zcFactionColor(data.owner);

        const hasUnits = showBasic && data.unitText !== null && data.unitText !== '';
        this.unitIcon.node.active = hasUnits;
        this.unitText.node.active = hasUnits;
        if (hasUnits) this.unitText.string = data.unitText;

        this.buffA.node.active = data.buffA !== null;
        if (data.buffA) this.buffA.spriteFrame = data.buffA;
        this.buffB.node.active = data.buffB !== null;
        if (data.buffB) this.buffB.spriteFrame = data.buffB;
    }

    private discOf(owner: ZCOwner): SpriteFrame | null {
        if (owner === ZCOwner.Player) return this.disc01;
        if (owner === ZCOwner.Enemy) return this.disc02;
        if (owner === ZCOwner.Enemy2) return this.disc03;
        return this.disc04;
    }
}
