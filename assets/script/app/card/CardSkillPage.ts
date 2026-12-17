import { _decorator, Button, Color, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import { CardPopupEvent } from './CardPopupEvents';
import type { CardSkillListPresentation, ICardSkillCost } from './CardPresentations';
import { skillLevelRow } from './CardSkillList';
import { CardSkillTierView } from './CardSkillTierView';

export type { ICardSkillOpenData } from './CardPresentations';
const { ccclass, property } = _decorator;

/** 单技能弹窗；输入与渲染，升级规则和请求由会话控制器处理。 */
@ccclass('CardSkillPage')
export class CardSkillPage extends PopupBase {
    static prefabPath = 'ui/card/CardSkill';
    @property(Label) nameLabel: Label = null!;
    @property(Label) kindLabel: Label = null!;
    @property(Label) cooldownLabel: Label = null!;
    @property(Label) cooldownValue: Label = null!;
    @property(Node) skillSkin: Node = null!;
    @property(VirtualScrollView) tierScroll: VirtualScrollView = null!;
    @property(Button) upgradeButton: Button = null!;
    @property(Label) upgradeLabel: Label = null!;
    @property(Sprite) coinIcon: Sprite = null!;
    @property(Label) coinLabel: Label = null!;
    @property(Sprite) materialIcon: Sprite = null!;
    @property(Label) materialLabel: Label = null!;
    @property(Color) enoughColor = new Color(255, 255, 255, 255);
    @property(Color) insufficientColor = new Color(255, 119, 93, 255);
    @property({ group: '升级按钮', type: Color, tooltip: '升级按钮可升级时文案常态色' })
    upgradeLabelColor = new Color(255, 255, 255, 255);
    @property({ group: '升级按钮', type: Color, tooltip: '升级按钮不可升级（含英雄等级不足）时整组文字颜色' })
    disabledLabelColor = new Color(150, 150, 150, 255);
    private state: CardSkillListPresentation | null = null;
    /** 升级按钮子树里的全部 Sprite（含按钮底图、消耗底托与图标）：不可升级时整棵置灰。 */
    private upgradeSprites: Sprite[] = [];

    protected onInit(): void {
        this.upgradeSprites = this.collectSprites(this.upgradeButton.node);
        this.tierScroll.getItemTypeIndexFn = () => 0;
        this.tierScroll.renderItemFn = (node, index) => {
            const row = this.state?.rows[0];
            node.getComponent(CardSkillTierView).render(row?.skill.levels[index] ?? null, row?.level ?? 0, this.state?.heroLevel ?? 0);
        };
        this.upgradeButton.node.on(Button.EventType.CLICK, this.onUpgradeClick, this);
    }
    protected onOpen(): void {
        this.render(null);
    }

    protected onClose(): void {
        this.render(null);
    }

    render(state: CardSkillListPresentation | null): void {
        this.state = state;
        const row = state?.rows[0];
        const texts = CARD_LINEUP_TEXTS;
        this.skillSkin.active = !!row;
        this.nameLabel.string = row ? row.skill.name || `${texts.skillNameFallback}${row.skill.skillId}` : '';
        this.kindLabel.node.parent.active = !!state?.skillKind;
        this.kindLabel.string = state?.skillKind === 'active' ? texts.skillActive : state?.skillKind ? texts.skillPassive : '';
        const hasCooldown = !!state && state.cooldown > 0;
        this.cooldownLabel.node.active = hasCooldown;
        this.cooldownValue.node.active = hasCooldown;
        this.cooldownLabel.string = texts.skillCooldown;
        this.cooldownValue.string = hasCooldown ? `${state.cooldown}${texts.skillSeconds}` : '';
        this.tierScroll.refreshList(row?.skill.levels.length ?? 0);
        const next = row ? skillLevelRow(row.skill, row.level + 1) : undefined;
        this.upgradeLabel.string = this.resolveUpgradeButtonText(state, row, next);
        const costs = state?.costs ?? [];
        this.renderCost(this.coinIcon, this.coinLabel, costs[0]);
        this.renderCost(this.materialIcon, this.materialLabel, costs[1]);
        this.renderUpgradeEnabled(!!state?.canUpgrade);
    }

    /**
     * 升级按钮可用态的唯一写入口：英雄等级不足 / 消耗不足 / 请求中 / 满级（`canUpgrade = false`）
     * 时整棵按钮子树置灰 —— 底图、消耗底托与图标走 `Sprite.grayscale`，文字统一压暗，
     * 避免「按钮灰了文字还亮着」。
     */
    private renderUpgradeEnabled(enabled: boolean): void {
        this.upgradeButton.interactable = enabled;
        for (let index = 0; index < this.upgradeSprites.length; index += 1) {
            this.upgradeSprites[index].grayscale = !enabled;
        }
        this.upgradeLabel.color = enabled ? this.upgradeLabelColor : this.disabledLabelColor;
        if (enabled) return;
        //  消耗数量在 `renderCost` 里刚写过语义色（够 / 不足红），不可升级时随按钮一起压成灰色。
        this.coinLabel.color = this.disabledLabelColor;
        this.materialLabel.color = this.disabledLabelColor;
    }

    /** 收录整棵按钮子树的 Sprite（根节点自身也算）。 */
    private collectSprites(root: Node): Sprite[] {
        const sprites: Sprite[] = [];
        const visit = (node: Node): void => {
            const sprite = node.getComponent(Sprite);
            if (sprite) sprites.push(sprite);
            const children = node.children;
            for (let index = 0; index < children.length; index += 1) visit(children[index]);
        };
        visit(root);
        return sprites;
    }

    private resolveUpgradeButtonText(state: CardSkillListPresentation | null, row: unknown, next: unknown): string {
        const texts = CARD_LINEUP_TEXTS;
        if (state?.busy) {
            return texts.skillUpgradeSending;
        }
        if (row && !next) {
            return texts.upgradeMaxed;
        }
        return texts.skillUpgradeSingle;
    }

    /**
     * 一项升级消耗：图标 + 数量各是一组（prefab 里 `CoinCost` / `MaterialCost` 两个节点）。
     *
     * `cost` 缺省 = 这一档没有这项消耗（满级 / 表里没配）：整组收起，文案与颜色一并复位，
     * 同一个弹窗换技能复用时不会留下上一档的数字。`frame` 为 null 是合法的「图还没到」，
     * 这时不空着数量，退化成「名字 + 数量」。
     */
    private renderCost(icon: Sprite, label: Label, cost: ICardSkillCost | undefined): void {
        icon.spriteFrame = cost?.frame ?? null;
        icon.node.parent.active = !!cost;
        label.string = cost ? (cost.frame ? String(cost.need) : `${cost.name} ${cost.need}`) : '';
        label.color = cost && cost.owned < cost.need ? this.insufficientColor : this.enoughColor;
    }

    private readonly onUpgradeClick = (): void => {
        EventMgr.instance.emit(CardPopupEvent.SkillIntent);
    };
}
