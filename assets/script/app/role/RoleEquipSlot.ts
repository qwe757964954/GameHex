import { _decorator, Button, CCInteger, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { ROLE_TEXTS } from './RoleTexts';
import { ROLE_EQUIP_ICON_SCALE, roleEquipIconScale } from './RoleTypes';

const { ccclass, property } = _decorator;

@ccclass('RoleEquipSlot')
export class RoleEquipSlot extends Component {
    @property({ type: CCInteger, tooltip: '部位号：1-6（顺序与 `RoleEquipRedDotTable` 一致）' })
    partId = 1;

    @property({ type: Sprite, tooltip: '装备品质框' })
    private frameSprite: Sprite = null!;

    @property({ type: Sprite, tooltip: '装备图标' })
    private iconSprite: Sprite = null!;

    @property({ type: Label, tooltip: '装备等级（空位隐藏）' })
    private levelLabel: Label = null!;

    @property({ type: Node, tooltip: 'RankTag：左上角阶数牌（空位或阶数<=0 隐藏）' })
    private rankTag: Node = null!;

    @property({ type: Label, tooltip: 'RankTag/RankLabel：阶数文字（{rank}阶）' })
    private rankLabel: Label = null!;

    @property({ type: Button, tooltip: 'com_goods：格子本体按钮（点开该部位详情）' })
    goodsButton: Button = null!;

    @property({ type: RedDot, tooltip: 'com_rd：本格红点（任一部位可强化 / 升品 / 洗炼）' })
    redDot: RedDot = null!;

    @property({ type: Node, tooltip: '宝石孔容器' })
    private gemGroup: Node = null!;

    @property({ type: [Button], tooltip: '按孔位 1–5 排列的按钮' })
    private gemButtons: Button[] = [];

    @property({ type: [Sprite], tooltip: '按孔位 1–5 排列的图标' })
    private gemSprites: Sprite[] = [];

    @property({ type: SpriteFrame, tooltip: '空宝石孔的默认图' })
    private emptyGemFrame: SpriteFrame = null!;

    protected onLoad(): void {
        this.iconSprite.node.setScale(ROLE_EQUIP_ICON_SCALE, ROLE_EQUIP_ICON_SCALE, 1);
        this.goodsButton.node.on(Button.EventType.CLICK, this.onEquipClick, this);
        for (const button of this.gemButtons) {
            button.node.on(Button.EventType.CLICK, this.onGemClick, this);
        }
    }

    private onEquipClick(): void {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.EquipPart, partId: this.partId });
    }

    private onGemClick(button: Button): void {
        const order = this.gemButtons.indexOf(button) + 1;
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Socket, partId: this.partId, order });
    }

    setRedDot(value: number | boolean): void {
        this.redDot.setRedDot(value);
    }

    renderGems(frames: readonly (SpriteFrame | null)[]): void {
        this.gemGroup.active = frames.length > 0;
        for (let index = 0; index < this.gemSprites.length; index++) {
            this.gemSprites[index].spriteFrame = frames[index] ?? this.emptyGemFrame;
            this.gemButtons[index].interactable = index < frames.length;
        }
    }

    render(frame: SpriteFrame | null, icon: SpriteFrame | null, level: number, hasEquip: boolean, iconKey = '', rank = 0): void {
        const iconScale = roleEquipIconScale(iconKey);
        this.iconSprite.node.setScale(iconScale, iconScale, 1);

        this.frameSprite.spriteFrame = frame;
        this.frameSprite.node.active = hasEquip;

        this.iconSprite.spriteFrame = icon;
        this.iconSprite.node.active = hasEquip && icon != null;

        const text = hasEquip && level > 0 ? `Lv.${level}` : '';
        this.levelLabel.string = text;
        this.levelLabel.node.active = text !== '';

        const rankText = hasEquip && rank > 0 ? ROLE_TEXTS.equipRank(rank) : '';
        this.rankLabel.string = rankText;
        this.rankTag.active = rankText !== '';
    }
}
