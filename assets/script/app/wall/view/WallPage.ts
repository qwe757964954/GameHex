import { _decorator, Button, Label, Node, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { ResBar } from '../../common/ResBar';
import { ResBarEvent, type IResBarSlotClickEvent } from '../../common/ResTypes';
import { WallEvent, type WallIntentEvent, WallIntent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import {
    formatWallCost,
    formatWallDurability,
    formatWallNameplate,
    formatWallSkillBadge,
    formatWallSkillDesc,
    formatWallSubStats,
} from './WallPresentation';
import { WallPrimaryAction } from './WallPrimaryAction';
import { WallSkillRow } from './WallSkillRow';
import { WallSkinCard } from './WallSkinCard';
import { WALL_THEME } from './WallTheme';

const { ccclass, property } = _decorator;

const MATERIAL_IDS = [10060, 10061, 10062, 10601, 10602] as const;
const UPGRADE_DUAL_X = -128;
const UPGRADE_DUAL_WIDTH = 236;
const UPGRADE_SOLO_WIDTH = 308;
const SKILL_TRACK_MAX_WIDTH = 486;
const SKILL_DESC_FULL_WIDTH = 602;
const SKILL_DESC_COMPACT_WIDTH = 446;
const DIORAMA_POP_DURATION_SEC = 0.16;
const DIORAMA_POP_START_SCALE = 0.94;

@ccclass('WallPage')
export class WallPage extends PopupBase {
    static prefabPath = 'ui/Wall/WallPage';

    @property(Node) detail: Node = null!;
    @property(Label) loading: Label = null!;
    @property(Button) retry: Button = null!;
    @property(Button) back: Button = null!;
    @property(Node) topResBarNode: Node = null!;
    private topResBar: ResBar = null!;

    @property(Sprite) stageBg: Sprite = null!;
    @property(Label) nameplateTitle: Label = null!;
    @property(Sprite) wallImage: Sprite = null!;
    @property(Node) starBar: Node = null!;
    @property([Sprite]) starSprites: Sprite[] = [];
    @property([WallSkinCard]) skinCards: WallSkinCard[] = [];

    @property(RichText) durability: RichText = null!;
    @property(Label) subStats: Label = null!;
    @property(Button) useButton: Button = null!;
    @property(Node) equippedTag: Node = null!;
    @property(Node) lockedTag: Node = null!;

    @property(UITransform) skillConnectorFill: UITransform = null!;
    @property([WallSkillRow]) skillNodes: WallSkillRow[] = [];
    @property(Label) skillDescTitle: Label = null!;
    @property(Sprite) skillDescBadgeBg: Sprite = null!;
    @property(Label) skillDescBadgeLabel: Label = null!;
    @property(Label) skillDescBody: Label = null!;
    @property(UITransform) skillDescBodyTransform: UITransform = null!;
    @property(Button) skillUpgradeButton: Button = null!;
    @property(Sprite) skillUpgradeBg: Sprite = null!;
    @property(Label) skillUpgradeLabel: Label = null!;
    @property(Node) skillUpgradeCostRow: Node = null!;
    @property(Sprite) skillUpgradeCostIcon: Sprite = null!;
    @property(Label) skillUpgradeCostLabel: Label = null!;

    @property(WallPrimaryAction) upgradeAction: WallPrimaryAction = null!;
    @property(UITransform) upgradeActionTransform: UITransform = null!;
    @property(WallPrimaryAction) starUpAction: WallPrimaryAction = null!;
    @property(WallPrimaryAction) activateAction: WallPrimaryAction = null!;

    @property([SpriteFrame]) wallStageFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) wallThumbFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) materialFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) upgradeButtonFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) starButtonFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) activateButtonFrames: SpriteFrame[] = [];

    private lastPreviewType = -1;
    private selectedSkillId = 1;
    private dioramaPopElapsed = DIORAMA_POP_DURATION_SEC;

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.useButton.node.on(Button.EventType.CLICK, this.onEquip, this);
        this.skillUpgradeButton.node.on(Button.EventType.CLICK, this.onUpgradeSelectedSkill, this);
        this.topResBar = this.topResBarNode.getComponent(ResBar);
        EventMgr.instance.on(ResBarEvent.SlotClick, this.onTopResBarSlotClick, this);
    }

    onDestroy(): void {
        EventMgr.instance.off(ResBarEvent.SlotClick, this.onTopResBarSlotClick, this);
        super.onDestroy();
    }

    update(dt: number): void {
        if (this.dioramaPopElapsed >= DIORAMA_POP_DURATION_SEC) return;
        this.dioramaPopElapsed = Math.min(DIORAMA_POP_DURATION_SEC, this.dioramaPopElapsed + dt);
        const progress = this.dioramaPopElapsed / DIORAMA_POP_DURATION_SEC;
        const eased = 1 - (1 - progress) * (1 - progress);
        const scale = DIORAMA_POP_START_SCALE + (1 - DIORAMA_POP_START_SCALE) * eased;
        this.wallImage.node.setScale(scale, scale, 1);
    }

    render(state: WallViewState | null, pending: boolean): void {
        this.detail.active = state !== null;
        this.topResBarNode.active = state !== null;
        this.loading.node.active = state === null && pending;
        this.retry.node.active = !state && !pending;
        if (!state) return;

        this.topResBar.renderEntries(
            state.materials.map((material) => ({
                key: String(material.id),
                amount: material.count,
                iconFrame: this.materialFrame(material.id),
                showPlus: false,
            })),
        );

        this.renderStage(state, pending);
        this.renderHeaderStats(state, pending);
        this.renderSkills(state, pending);
        this.renderBottomActions(state, pending);
    }

    private renderStage(state: WallViewState, pending: boolean): void {
        const previewType = state.preview.type;
        this.stageBg.color = previewType === 1
            ? WALL_THEME.stageLava
            : previewType === 2 ? WALL_THEME.stageIce : WALL_THEME.stageDefault;

        this.nameplateTitle.string = formatWallNameplate(state);
        this.nameplateTitle.color = state.preview.owned ? WALL_THEME.nameplateOwned : WALL_THEME.nameplateLocked;
        this.wallImage.spriteFrame = this.wallStageFrames[previewType] ?? this.wallStageFrames[0];

        if (this.lastPreviewType !== -1 && this.lastPreviewType !== previewType) {
            this.dioramaPopElapsed = 0;
            this.wallImage.node.setScale(DIORAMA_POP_START_SCALE, DIORAMA_POP_START_SCALE, 1);
        }
        this.lastPreviewType = previewType;

        this.starBar.active = previewType !== 0;
        for (let i = 0; i < this.starSprites.length; i += 1) {
            this.starSprites[i].spriteFrame = this.starFrames[i < state.preview.star ? 0 : 1] ?? null;
        }

        for (let i = 0; i < this.skinCards.length; i += 1) {
            const card = state.cards[i];
            const view = this.skinCards[i];
            view.node.active = !!card;
            if (!card) continue;
            view.render(
                card,
                card.type === previewType,
                pending,
                this.wallThumbFrames[card.type] ?? this.wallThumbFrames[0],
            );
        }
    }

    private renderHeaderStats(state: WallViewState, pending: boolean): void {
        this.durability.string = formatWallDurability(state);
        this.subStats.string = formatWallSubStats(state);

        const isOwned = state.preview.owned;
        const isEquipped = state.preview.equipped;
        this.equippedTag.active = isEquipped;
        this.useButton.node.active = isOwned && !isEquipped;
        this.useButton.interactable = state.equip.enabled && !pending;
        this.lockedTag.active = !isOwned;
    }

    private renderSkills(state: WallViewState, pending: boolean): void {
        const progressRatio = state.unlockedSkillCount <= 1
            ? 0
            : Math.min(1, (state.unlockedSkillCount - 1) / Math.max(1, this.skillNodes.length - 1));
        this.skillConnectorFill.width = SKILL_TRACK_MAX_WIDTH * progressRatio;

        for (let i = 0; i < this.skillNodes.length; i += 1) {
            const skill = state.skillRows[i];
            const nodeView = this.skillNodes[i];
            nodeView.node.active = !!skill;
            if (!skill) continue;
            nodeView.render(skill, pending);
        }

        const selected = state.selectedSkill;
        if (!selected) return;
        this.selectedSkillId = selected.id;
        this.skillDescTitle.string = selected.name;
        this.skillDescBadgeBg.color = selected.unlocked ? WALL_THEME.skillBadgeUnlocked : WALL_THEME.skillBadgeLocked;
        this.skillDescBadgeLabel.string = formatWallSkillBadge(selected);
        this.skillDescBody.string = formatWallSkillDesc(selected);

        const showSkillUpgrade = selected.unlocked;
        this.skillUpgradeButton.node.active = showSkillUpgrade;
        this.skillDescBodyTransform.width = showSkillUpgrade ? SKILL_DESC_COMPACT_WIDTH : SKILL_DESC_FULL_WIDTH;
        if (!showSkillUpgrade) return;

        const skillAction = selected.action;
        this.skillUpgradeButton.interactable = skillAction.enabled && !pending;
        this.skillUpgradeBg.spriteFrame = this.activateButtonFrames[skillAction.enabled && !pending ? 0 : 1];
        this.skillUpgradeLabel.string = skillAction.text;

        const hasCost = skillAction.costs.length > 0;
        this.skillUpgradeCostRow.active = hasCost;
        if (hasCost) {
            this.skillUpgradeCostIcon.spriteFrame = this.materialFrame(skillAction.costs[0].id);
            this.skillUpgradeCostLabel.string = formatWallCost(skillAction, true);
            this.skillUpgradeCostLabel.color = skillAction.affordable ? WALL_THEME.costOk : WALL_THEME.costShort;
        }
    }

    private renderBottomActions(state: WallViewState, pending: boolean): void {
        const isOwned = state.preview.owned;
        const hasStarUp = isOwned && state.preview.type !== 0;

        this.upgradeActionTransform.width = hasStarUp ? UPGRADE_DUAL_WIDTH : UPGRADE_SOLO_WIDTH;
        const upgradePos = this.upgradeAction.node.position;
        this.upgradeAction.node.setPosition(hasStarUp ? UPGRADE_DUAL_X : 0, upgradePos.y, 0);

        const upgradeCostId = state.upgrade.costs[0]?.id ?? 0;
        this.upgradeAction.render(
            state.upgrade,
            pending,
            WallIntent.Upgrade,
            isOwned,
            false,
            this.upgradeButtonFrames[state.upgrade.enabled && !pending ? 0 : 1],
            upgradeCostId ? this.materialFrame(upgradeCostId) : null,
        );

        const skinCostId = state.upgradeSkin.costs[0]?.id ?? 0;
        this.starUpAction.render(
            state.upgradeSkin,
            pending,
            WallIntent.UpgradeSkin,
            hasStarUp,
            true,
            this.starButtonFrames[state.upgradeSkin.enabled && !pending ? 0 : 1],
            skinCostId ? this.materialFrame(skinCostId) : null,
        );

        this.activateAction.render(
            state.upgradeSkin,
            pending,
            WallIntent.UpgradeSkin,
            !isOwned,
            true,
            this.activateButtonFrames[state.upgradeSkin.enabled && !pending ? 0 : 1],
            skinCostId ? this.materialFrame(skinCostId) : null,
        );
    }

    private materialFrame(id: number): SpriteFrame | null {
        const index = MATERIAL_IDS.indexOf(id as (typeof MATERIAL_IDS)[number]);
        return this.materialFrames[index] ?? null;
    }

    private onTopResBarSlotClick(event: IResBarSlotClickEvent, source: unknown): void {
        if (source !== this.topResBarNode) return;
        const id = Number(event.key);
        if (id > 0) this.intent({ kind: WallIntent.Item, id });
    }

    private onRetry(): void {
        this.intent({ kind: WallIntent.Retry });
    }

    private onEquip(): void {
        this.intent({ kind: WallIntent.Equip });
    }

    private onUpgradeSelectedSkill(): void {
        this.intent({ kind: WallIntent.Skill, id: this.selectedSkillId });
    }

    private intent(intent: WallIntentEvent): void {
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
