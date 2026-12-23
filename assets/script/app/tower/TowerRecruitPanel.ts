import { _decorator, Button, Component, game, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import {
    TowerRecruitEvent, TowerRecruitIntent, type RecruitArt, type TowerRecruitIntentEvent,
} from './TowerRecruitEvents';
import type { TowerViewState } from './TowerModel';
import {
    RecruitAction, recruitCardView, recruitDetailView, type RecruitViewState,
} from './TowerRecruitModel';
import { TOWER_RECRUIT_COLORS, towerQualityColor } from './TowerTheme';

const { ccclass, property } = _decorator;

@ccclass('TowerRecruitPanel')
export class TowerRecruitPanel extends Component {
    @property(Sprite) forge: Sprite = null!;
    @property(Sprite) hero: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) subtitle: Label = null!;
    @property(Label) skill: Label = null!;
    @property(Label) banner: Label = null!;
    @property(Label) progress: Label = null!;
    @property(Label) ribbon: Label = null!;
    @property(Label) singleCost: Label = null!;
    @property(Label) tenCost: Label = null!;
    @property([Button]) cards: Button[] = [];
    @property([Sprite]) portraits: Sprite[] = [];
    @property([Node]) highlights: Node[] = [];
    @property([Label]) names: Label[] = [];
    @property([Label]) fragments: Label[] = [];
    @property([Sprite]) cardFrames: Sprite[] = [];
    @property([Label]) cardLevels: Label[] = [];
    @property([Sprite]) cardProgFills: Sprite[] = [];
    @property([Node]) cardLocks: Node[] = [];
    @property([Node]) cardDims: Node[] = [];
    @property([Node]) cardStatusTags: Node[] = [];
    @property([Sprite]) cardStatusTagBgs: Sprite[] = [];
    @property([Label]) cardStatusTagLabels: Label[] = [];
    @property([Node]) cardCanUpgradeTags: Node[] = [];
    @property(Sprite) qualityBadgeBg: Sprite = null!;
    @property(Label) qualityBadgeLabel: Label = null!;
    @property(Node) statusBadge: Node = null!;
    @property(Label) statusBadgeLabel: Label = null!;
    @property(Node) starIconsRow: Node = null!;
    @property([Node]) curStarNodes: Node[] = [];
    @property(Label) unactivatedStarLabel: Label = null!;
    @property([Node]) nextStarNodes: Node[] = [];
    @property(Label) starSummaryLabel: Label = null!;
    @property(Label) skillEffect: Label = null!;
    @property(Node) skillLockIcon: Node = null!;
    @property(Sprite) detailProgFill: Sprite = null!;
    @property(Label) detailProgLabel: Label = null!;
    @property(Node) detailProgUpArrow: Node = null!;
    @property(Sprite) detailHintBg: Sprite = null!;
    @property(Label) detailHintLabel: Label = null!;
    @property(SpriteFrame) pillReadyFrame: SpriteFrame = null!;
    @property(SpriteFrame) pillDefaultFrame: SpriteFrame = null!;
    @property(Label) attrLabel: Label = null!;
    @property(Node) attrUpArrow: Node = null!;
    @property(Button) single: Button = null!;
    @property(Button) ten: Button = null!;
    @property(Button) help: Button = null!;
    @property(Button) rates: Button = null!;
    @property(Button) detail: Button = null!;
    @property(Button) prev: Button = null!;
    @property(Button) next: Button = null!;
    @property(Node) rays: Node = null!;

    private selected = 0;
    private dialogOpen = false;
    private startedAt = 0;

    protected onEnable(): void {
        this.startedAt = game.totalTime;
    }

    protected update(): void {
        if (!this.dialogOpen) {
            this.rays.angle = ((game.totalTime - this.startedAt) * 0.009) % 360;
        }
    }

    protected onLoad(): void {
        for (const card of this.cards) {
            card.node.on(Button.EventType.CLICK, this.onCard, this);
        }
        this.single.node.on(Button.EventType.CLICK, this.onSingle, this);
        this.ten.node.on(Button.EventType.CLICK, this.onTen, this);
        this.help.node.on(Button.EventType.CLICK, this.onHelp, this);
        this.rates.node.on(Button.EventType.CLICK, this.onRates, this);
        this.detail.node.on(Button.EventType.CLICK, this.onDetail, this);
        this.prev.node.on(Button.EventType.CLICK, this.onPrev, this);
        this.next.node.on(Button.EventType.CLICK, this.onNext, this);
    }

    render(
        state: TowerViewState, view: RecruitViewState, pending: boolean, art: RecruitArt,
        frames: readonly SpriteFrame[], qualityFrames: readonly SpriteFrame[],
    ): void {
        const tower = state.selected;
        this.selected = state.cards.indexOf(tower);
        this.dialogOpen = !!view.dialog;
        this.forge.spriteFrame = art.forge;
        this.hero.spriteFrame = frames.find(frame => frame.name === tower.frame) ?? null;
        this.title.string = '防御塔招募';

        const detail = recruitDetailView(tower);
        this.subtitle.string = tower.name;
        this.qualityBadgeLabel.string = detail.qualityName;
        this.qualityBadgeBg.color = towerQualityColor(detail.quality);
        this.statusBadge.active = detail.statusBadge.length > 0;
        this.statusBadgeLabel.string = detail.statusBadge;

        this.starIconsRow.active = detail.showStarIcons;
        this.starSummaryLabel.node.active = !detail.showStarIcons;
        this.starSummaryLabel.string = detail.starSummary;
        this.unactivatedStarLabel.node.active = detail.showStarIcons && detail.currentStars === 0;
        for (let i = 0; i < this.curStarNodes.length; i++) {
            this.curStarNodes[i].active = detail.showStarIcons && i < detail.currentStars;
        }
        for (let i = 0; i < this.nextStarNodes.length; i++) {
            this.nextStarNodes[i].active = detail.showStarIcons && i < detail.nextStars;
        }

        this.skill.string = detail.skillText;
        this.skillLockIcon.active = detail.isSkillLocked;
        this.skillEffect.string = detail.effectText;
        this.skillEffect.color = detail.isSkillLocked
            ? TOWER_RECRUIT_COLORS.skillLocked
            : TOWER_RECRUIT_COLORS.skillActive;

        if (this.detailProgFill.fillRange !== detail.progressRatio) {
            this.detailProgFill.fillRange = detail.progressRatio;
        }
        this.detailProgFill.color = detail.isReady || detail.isMaxStar
            ? TOWER_RECRUIT_COLORS.progressReady
            : TOWER_RECRUIT_COLORS.progressDefault;
        this.detailProgLabel.string = detail.progressText;
        this.detailProgUpArrow.active = detail.isReady;
        this.detailHintBg.spriteFrame = detail.isReady ? this.pillReadyFrame : this.pillDefaultFrame;
        this.detailHintLabel.string = detail.hintText;
        this.detailHintLabel.color = detail.isReady
            ? TOWER_RECRUIT_COLORS.hintReady
            : TOWER_RECRUIT_COLORS.hintDefault;

        this.attrLabel.string = detail.attrText;
        this.attrUpArrow.active = detail.hasAttrUp;

        this.ribbon.string = '防御塔碎片预览';
        this.singleCost.string = '× ' + view.config.cost;
        this.tenCost.string = '× ' + view.config.cost2;
        this.banner.string = pending ? '正在招募…' : view.banner;
        this.progress.node.active = false;

        const enabled = !pending && !view.dialog;
        this.single.interactable = enabled && view.canDraw;
        this.ten.interactable = enabled && view.canDraw;
        for (const button of [this.help, this.rates, this.detail, this.prev, this.next]) {
            button.interactable = enabled;
        }

        for (let i = 0; i < this.cards.length; i++) {
            const card = state.cards[i];
            const cardView = recruitCardView(card);
            this.cards[i].interactable = enabled;
            this.cardFrames[i].spriteFrame = qualityFrames[i] ?? null;
            this.portraits[i].spriteFrame = frames.find(frame => frame.name === card.frame) ?? null;
            this.highlights[i].active = i === this.selected;
            this.names[i].string = card.name;
            this.cardLevels[i].string = cardView.levelText;
            if (this.cardProgFills[i].fillRange !== cardView.progressRatio) {
                this.cardProgFills[i].fillRange = cardView.progressRatio;
            }
            this.cardProgFills[i].color = cardView.isEnough
                ? TOWER_RECRUIT_COLORS.progressReady
                : TOWER_RECRUIT_COLORS.progressDefault;
            this.fragments[i].string = cardView.progressText;
            this.cardLocks[i].active = cardView.isLocked;
            this.cardDims[i].active = cardView.isDimmed;
            this.cardStatusTags[i].active = cardView.statusTag.length > 0;
            this.cardStatusTagLabels[i].string = cardView.statusTag;
            this.cardStatusTagBgs[i].color = card.slot > 0
                ? TOWER_RECRUIT_COLORS.tagOnField
                : TOWER_RECRUIT_COLORS.tagActivate;
            this.cardCanUpgradeTags[i].active = cardView.canUpgrade;
        }
    }

    private select(index: number): void {
        const event: TowerRecruitIntentEvent = { kind: TowerRecruitIntent.Select, index };
        EventMgr.instance.emit(TowerRecruitEvent.Intent, event);
    }

    private emit(action: RecruitAction): void {
        const event: TowerRecruitIntentEvent = { kind: TowerRecruitIntent.Action, action };
        EventMgr.instance.emit(TowerRecruitEvent.Intent, event);
    }

    private onCard(button: Button): void {
        this.select(this.cards.indexOf(button));
    }

    private onPrev(): void {
        this.select((this.selected + this.cards.length - 1) % this.cards.length);
    }

    private onNext(): void {
        this.select((this.selected + 1) % this.cards.length);
    }

    private onSingle(): void {
        this.emit(RecruitAction.Once);
    }

    private onTen(): void {
        this.emit(RecruitAction.Ten);
    }

    private onHelp(): void {
        this.emit(RecruitAction.Help);
    }

    private onRates(): void {
        this.emit(RecruitAction.Rates);
    }

    private onDetail(): void {
        this.emit(RecruitAction.Detail);
    }
}
