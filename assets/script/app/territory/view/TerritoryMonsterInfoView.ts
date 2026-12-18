import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import {
    TERRITORY_MONSTER_ATTACK_NAME,
    TERRITORY_MONSTER_NAME_FALLBACK,
    type ITerritoryMonsterInfo,
} from '../model/TerritoryMonsterInfo';

const { ccclass, property } = _decorator;

const TAP_SUPPRESS_SECONDS = 0;

@ccclass('TerritoryMonsterInfoView')
export class TerritoryMonsterInfoView extends Component {
    @property({ type: Sprite, group: '节点引用', tooltip: 'PortraitFrame/Portrait：守护怪头像（`monsterCard.headIcon`）' })
    private portraitSprite: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'PortraitFrame/Portrait：没有头像时整块收起（只留立绘框）' })
    private portraitNode: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'PortraitFrame/Name：怪物名' })
    private nameLabel: Label = null!;

    @property({ type: [Label], group: '节点引用', tooltip: 'Stats/Row0..Row4 的 Value（顺序：血量/攻击/攻速/射程/移速）' })
    private statValues: Label[] = [];

    @property({ type: Label, group: '节点引用', tooltip: 'Count：本关守护数量（与卡下「数量：44」同源）' })
    private countLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Skills/Skill0：技能栏唯一一格（普通攻击），点它弹说明' })
    private skillNode: Node = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'SkillTip：技能说明气泡（初始收起，点技能格弹）' })
    private tipNode: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'SkillTip/TipTitle：技能名（恒为「普通攻击」）' })
    private tipTitle: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'SkillTip/TipDesc：说明文案（卡牌普攻的 pvpSkill.desc，缺省退回卡名 + 普攻）' })
    private tipDesc: Label = null!;

    private attackName = TERRITORY_MONSTER_ATTACK_NAME;
    private attackDescription = '';

    private tapSuppress = false;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.closeByTap, this);
        this.skillNode.on(Button.EventType.CLICK, this.showAttackTip, this);
    }

    get isOpen(): boolean {
        return this.node.active;
    }

    show(info: ITerritoryMonsterInfo | null, portrait: SpriteFrame | null, countText = ''): void {
        if (!info) {
            this.hide();
            return;
        }
        this.node.active = true;
        this.nameLabel.string = info.name || TERRITORY_MONSTER_NAME_FALLBACK;
        this.portraitSprite.spriteFrame = portrait;
        this.portraitNode.active = portrait !== null;
        for (let index = 0; index < this.statValues.length; index += 1) {
            const value = this.statValues[index];
            if (!value) continue;
            value.string = info.stats[index] ?? '';
            value.node.active = (info.stats[index] ?? '') !== '';
        }
        this.countLabel.string = countText;
        this.countLabel.node.active = countText !== '';
        this.attackName = info.attackName || TERRITORY_MONSTER_ATTACK_NAME;
        this.attackDescription = info.attackDescription || '';
        this.tipNode.active = false;
        this.skillNode.active = true;
    }

    hide(): void {
        this.tipNode.active = false;
        this.tapSuppress = false;
        this.node.active = false;
    }

    private showAttackTip(): void {
        this.tapSuppress = true;
        this.scheduleOnce(this.resetTapSuppress, TAP_SUPPRESS_SECONDS);
        this.tipTitle.string = this.attackName;
        this.tipDesc.string = this.attackDescription;
        this.tipNode.active = this.attackDescription !== '';
    }

    private resetTapSuppress(): void {
        this.tapSuppress = false;
    }

    private closeByTap(): void {
        if (this.tapSuppress) {
            this.tapSuppress = false;
            return;
        }
        this.hide();
    }
}
