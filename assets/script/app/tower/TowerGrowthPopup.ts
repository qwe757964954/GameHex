import { _decorator, Button, Component, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import { TowerGrowthTab, towerQualityFrameIndex, type TowerGrowthAttribute, type TowerGrowthView } from './TowerModel';
import { TOWER_GROWTH_COLORS, towerGrowthQualityColor } from './TowerTheme';

const { ccclass, property } = _decorator;
/** 未激活/满品时升品页只展示当前塔卡，整体右移半个卡位与单卡页对齐。 */
const GRADE_SINGLE_SHIFT = 137.5;

interface IGrowthBonusRefs {
    readonly nowLabel: Label;
    readonly nowValue: Label;
    readonly arrow: Node;
    readonly nextLabel: Label;
    readonly nextValue: Label;
}

interface IGrowthCountRefs {
    readonly row: Layout;
    readonly owned: Label;
    readonly target: Label;
}

@ccclass('TowerGrowthPopup')
export class TowerGrowthPopup extends Component {
    @property(Button) shade: Button = null!;
    @property(Node) panel: Node = null!;
    @property(Button) tabGrade: Button = null!;
    @property(Button) tabLevel: Button = null!;
    @property(Sprite) tabGradeSprite: Sprite = null!;
    @property(Sprite) tabLevelSprite: Sprite = null!;
    @property(Label) tabGradeLabel: Label = null!;
    @property(Label) tabLevelLabel: Label = null!;
    @property([SpriteFrame]) tabFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) qualityFrames: SpriteFrame[] = [];
    @property(SpriteFrame) skillOnFrame: SpriteFrame = null!;
    @property(SpriteFrame) skillOffFrame: SpriteFrame = null!;

    @property(Node) gradePage: Node = null!;
    @property(Node) levelPage: Node = null!;
    @property(Node) gradeCards: Node = null!;
    @property(Node) nextCard: Node = null!;
    @property(Node) gradeArrow: Node = null!;
    @property(Sprite) gradeFrame: Sprite = null!;
    @property(Sprite) gradeIcon: Sprite = null!;
    @property(Sprite) gradeLevelBg: Sprite = null!;
    @property(Label) gradeLevelLabel: Label = null!;
    @property(Label) gradeName: Label = null!;
    @property(Sprite) nextFrame: Sprite = null!;
    @property(Sprite) nextIcon: Sprite = null!;
    @property(Sprite) nextLevelBg: Sprite = null!;
    @property(Label) nextLevelLabel: Label = null!;
    @property(Label) nextName: Label = null!;
    @property(Label) gradeInheritValue: Label = null!;
    @property(Node) gradeInheritArrow: Node = null!;
    @property(Label) gradeInheritNextLabel: Label = null!;
    @property(Label) gradeInheritNextValue: Label = null!;
    @property(Label) gradeBonusNowLabel: Label = null!;
    @property(Label) gradeBonusNowValue: Label = null!;
    @property(Node) gradeBonusArrow: Node = null!;
    @property(Label) gradeBonusNextLabel: Label = null!;
    @property(Label) gradeBonusNextValue: Label = null!;
    @property([Sprite]) skillIcons: Sprite[] = [];
    @property(Sprite) gradeCostIcon: Sprite = null!;
    @property(Layout) gradeCostRow: Layout = null!;
    @property(Label) gradeCostOwned: Label = null!;
    @property(Label) gradeCostTarget: Label = null!;

    @property(Sprite) levelFrame: Sprite = null!;
    @property(Sprite) levelIcon: Sprite = null!;
    @property(Label) levelLevelLabel: Label = null!;
    @property(Label) levelName: Label = null!;
    @property(Label) levelInheritValue: Label = null!;
    @property(Label) levelBonusNowLabel: Label = null!;
    @property(Label) levelBonusNowValue: Label = null!;
    @property(Node) levelBonusArrow: Node = null!;
    @property(Label) levelBonusNextLabel: Label = null!;
    @property(Label) levelBonusNextValue: Label = null!;
    @property(Sprite) levelCostIcon1: Sprite = null!;
    @property(Layout) levelCostRow1: Layout = null!;
    @property(Label) levelCostOwned1: Label = null!;
    @property(Label) levelCostTarget1: Label = null!;
    @property(Sprite) levelCostIcon2: Sprite = null!;
    @property(Layout) levelCostRow2: Layout = null!;
    @property(Label) levelCostOwned2: Label = null!;
    @property(Label) levelCostTarget2: Label = null!;

    @property(Button) actionButton: Button = null!;
    @property(Label) actionLabel: Label = null!;

    protected onLoad(): void {
        this.shade.node.on(Button.EventType.CLICK, this.onClose, this);
        this.tabGrade.node.on(Button.EventType.CLICK, this.onTabGrade, this);
        this.tabLevel.node.on(Button.EventType.CLICK, this.onTabLevel, this);
        this.actionButton.node.on(Button.EventType.CLICK, this.onAction, this);
    }

    render(view: TowerGrowthView | null, pending: boolean, towerFrame: SpriteFrame | null, pieceFrame: SpriteFrame | null): void {
        this.node.active = !!view;
        if (!view) return;
        const grade = view.tab === TowerGrowthTab.Grade;
        this.gradePage.active = grade;
        this.levelPage.active = !grade;
        this.tabGradeSprite.spriteFrame = this.tabFrames[grade ? 1 : 0] ?? null;
        this.tabLevelSprite.spriteFrame = this.tabFrames[grade ? 0 : 1] ?? null;
        this.tabGradeLabel.color = grade ? TOWER_GROWTH_COLORS.tabSelected : TOWER_GROWTH_COLORS.tabUnselected;
        this.tabLevelLabel.color = grade ? TOWER_GROWTH_COLORS.tabUnselected : TOWER_GROWTH_COLORS.tabSelected;
        this.tabGrade.interactable = !pending;
        this.tabLevel.interactable = view.owned && !pending;
        this.actionLabel.string = view.actionLabel;
        this.actionButton.interactable = view.canAction && !pending;
        if (grade) this.renderGrade(view, towerFrame, pieceFrame);
        else this.renderLevel(view, towerFrame);
    }

    private renderGrade(view: TowerGrowthView, towerFrame: SpriteFrame | null, pieceFrame: SpriteFrame | null): void {
        const compare = view.hasNextGrade;
        this.gradeCards.setPosition(compare ? 0 : GRADE_SINGLE_SHIFT, 0, 0);
        this.nextCard.active = compare;
        this.gradeArrow.active = compare;
        const levelText = view.owned ? `${view.level}级` : '';
        this.gradeFrame.spriteFrame = this.qualityFrame(view.quality);
        this.gradeIcon.spriteFrame = towerFrame;
        this.gradeLevelBg.node.active = view.owned;
        this.gradeLevelLabel.string = levelText;
        this.gradeName.string = view.name;
        this.gradeName.color = towerGrowthQualityColor(view.quality);
        this.nextFrame.spriteFrame = this.qualityFrame(view.nextQuality);
        this.nextIcon.spriteFrame = towerFrame;
        this.nextLevelBg.node.active = view.owned;
        this.nextLevelLabel.string = levelText;
        this.nextName.string = view.name;
        this.nextName.color = towerGrowthQualityColor(view.nextQuality);
        this.gradeInheritValue.string = `+${view.inherit}%`;
        this.gradeInheritNextValue.string = `+${view.nextInherit}%`;
        this.gradeInheritArrow.active = view.inheritCompare;
        this.gradeInheritNextLabel.node.active = view.inheritCompare;
        this.gradeInheritNextValue.node.active = view.inheritCompare;
        this.renderBonus({
            nowLabel: this.gradeBonusNowLabel, nowValue: this.gradeBonusNowValue, arrow: this.gradeBonusArrow,
            nextLabel: this.gradeBonusNextLabel, nextValue: this.gradeBonusNextValue,
        }, view.bonus);
        for (let i = 0; i < this.skillIcons.length; i += 1) {
            const icon = this.skillIcons[i];
            const unlocked = view.skills[i];
            icon.node.active = i < view.skills.length;
            icon.spriteFrame = unlocked ? this.skillOnFrame : this.skillOffFrame;
        }
        const material = view.materials[0];
        this.gradeCostIcon.node.active = !!material;
        if (material) this.gradeCostIcon.spriteFrame = pieceFrame;
        this.renderCount({ row: this.gradeCostRow, owned: this.gradeCostOwned, target: this.gradeCostTarget }, material);
    }

    private renderLevel(view: TowerGrowthView, towerFrame: SpriteFrame | null): void {
        this.levelFrame.spriteFrame = this.qualityFrame(view.quality);
        this.levelIcon.spriteFrame = towerFrame;
        this.levelLevelLabel.string = `${view.level}级`;
        this.levelName.string = view.name;
        this.levelName.color = towerGrowthQualityColor(view.quality);
        this.levelInheritValue.string = `+${view.inherit}%`;
        this.renderBonus({
            nowLabel: this.levelBonusNowLabel, nowValue: this.levelBonusNowValue, arrow: this.levelBonusArrow,
            nextLabel: this.levelBonusNextLabel, nextValue: this.levelBonusNextValue,
        }, view.bonus);
        this.renderLevelCost(this.levelCostIcon1,
            { row: this.levelCostRow1, owned: this.levelCostOwned1, target: this.levelCostTarget1 }, view.materials[0]);
        this.renderLevelCost(this.levelCostIcon2,
            { row: this.levelCostRow2, owned: this.levelCostOwned2, target: this.levelCostTarget2 }, view.materials[1]);
    }

    private renderLevelCost(icon: Sprite, count: IGrowthCountRefs,
        material: TowerGrowthView['materials'][number] | undefined): void {
        icon.node.active = !!material;
        this.renderCount(count, material);
    }

    /** 持有数按不足红/充足绿着色，`/需要` 保持白色；两段文本量宽后由水平 Layout 居中，同编队卡 PieceRow。 */
    private renderCount(count: IGrowthCountRefs, material: TowerGrowthView['materials'][number] | undefined): void {
        count.row.node.active = !!material;
        if (!material) return;
        count.owned.string = String(material.owned);
        count.owned.color = material.enough ? TOWER_GROWTH_COLORS.countEnough : TOWER_GROWTH_COLORS.countShort;
        count.target.string = `/${material.cost}`;
        count.owned.updateRenderData(true);
        count.target.updateRenderData(true);
        count.row.updateLayout(true);
    }

    private renderBonus(target: IGrowthBonusRefs, bonus: TowerGrowthAttribute | null): void {
        target.nowLabel.node.active = !!bonus;
        target.nowValue.node.active = !!bonus;
        target.nextLabel.node.active = !!bonus && bonus.compare;
        target.nextValue.node.active = !!bonus && bonus.compare;
        target.arrow.active = !!bonus && bonus.compare;
        if (!bonus) return;
        target.nowLabel.string = bonus.name;
        target.nowValue.string = `+${bonus.now}`;
        target.nextLabel.string = bonus.name;
        target.nextValue.string = `+${bonus.next}`;
    }

    private qualityFrame(quality: number): SpriteFrame | null {
        return this.qualityFrames[towerQualityFrameIndex(quality)] ?? this.qualityFrames[0] ?? null;
    }

    private onClose(): void {
        this.emit({ kind: TowerIntent.CloseGrowth });
    }

    private onTabGrade(): void {
        this.emit({ kind: TowerIntent.GrowthTab, tab: TowerGrowthTab.Grade });
    }

    private onTabLevel(): void {
        this.emit({ kind: TowerIntent.GrowthTab, tab: TowerGrowthTab.Level });
    }

    private onAction(): void {
        this.emit({ kind: TowerIntent.ConfirmGrowth });
    }

    private emit(intent: TowerIntentEvent): void {
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}