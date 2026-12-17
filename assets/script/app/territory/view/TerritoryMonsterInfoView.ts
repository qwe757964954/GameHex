/**
 * 「巡逻宝箱」面板里的小卡详情浮层 —— 长相与战斗里点兵营弹出的 `ZCBarracksInfo` 一致：
 * 左边立绘框（卡面 + 名牌），右边五行属性，底部一格技能（只放普通攻击），点面板自身收起。
 *
 * 纯展示：数据由 `buildTerritoryMonsterInfo` 装配后经 `show()` 灌进来，
 * 本组件不读配置、不碰模型，也不发业务意图（开/关都是面板内部交互）。
 */
import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import {
    TERRITORY_MONSTER_ATTACK_NAME,
    TERRITORY_MONSTER_NAME_FALLBACK,
    type ITerritoryMonsterInfo,
} from '../model/TerritoryMonsterInfo';

const { ccclass, property } = _decorator;

/** 点技能格收起说明的延迟：只压住同一帧冒泡上来的「点浮层收起」。 */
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

    /** 当前牌的技能文案（`show()` 全量刷新，点技能格不再读模型）。 */
    private attackName = TERRITORY_MONSTER_ATTACK_NAME;
    /** 由模型装配好的 `pvpSkill.desc`（缺省时为「卡名 + 普攻」兜底）。 */
    private attackDescription = '';

    /**
     * 技能格被点过的那一帧：触摸从技能格冒泡到本节点时，本节点 prefab 上的 `cc.Button`
     * 也会派发 CLICK（「点浮层收起」），不压一下就会刚弹出说明就被收掉。
     */
    private tapSuppress = false;

    protected onLoad(): void {
        // 点自己收起：浮层没有关闭按钮（与战斗里那张面板一样，点别处就走）。
        this.node.on(Button.EventType.CLICK, this.closeByTap, this);
        // 技能格要弹说明 —— CLICK 由它自己节点上的 cc.Button 派发，所以绑在 skillNode 上。
        this.skillNode.on(Button.EventType.CLICK, this.showAttackTip, this);
    }

    /** 是否正显示（面板用它判「要不要先关掉再刷新」）。 */
    get isOpen(): boolean {
        return this.node.active;
    }

    /**
     * 幂等渲染：每拍全量赋值。
     *
     * `portrait` 缺失只收整块头像（立绘框还在），`info` 缺失则整层收起 ——
     * 绝不把上一只怪的名字/数值留在牌上。
     */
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
        // 换牌先收说明：别把上一只怪的说明留在新牌上。
        this.tipNode.active = false;
        this.skillNode.active = true;
    }

    hide(): void {
        this.tipNode.active = false;
        this.tapSuppress = false;
        this.node.active = false;
    }

    /** 点技能格 → 弹说明（标题 / 描述都来自模型，本组件只写字符串）。 */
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
