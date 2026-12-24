import { _decorator, Button, Label, Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { UiUpgradeFx } from '../common/UiUpgradeFx';
import { UI_UPGRADE_ANIMATION } from '../common/UiUpgradeFxTable';
import { GAME_AUDIO } from '../ResConst';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { RefUtil } from '../../framework/ref/RefUtil';
import { REWARD_ITEM_DETAIL_INTENT } from '../common/RewardItemEvents';
import { roleProperty } from '../generated/refGen/RefEnum';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { loadMilitiaTalentIcon } from './RoleArtLoader';
import { militiaRepository } from './MilitiaRepository';
import { MilitiaTalentOverviewPage } from './MilitiaTalentOverviewPage';
import { ROLE_TEXTS } from './RoleTexts';
import { MilitiaTalentItem } from './MilitiaTalentItem';
import { MilitiaTalentCostItem } from './MilitiaTalentCostItem';
import type { IMilitiaTalentCell, IMilitiaTalentDetail, IMilitiaTalentSnapshot } from './MilitiaTypes';
import { RoleSkinEvent } from './RoleSkinEvents';
import { RoleEvent } from './RoleEvents';

import { ITEM_TABLE } from '../../core/config/TableNames';
import { NetRequestStatus } from '../net/RequestGuard';
const { ccclass, property } = _decorator;

const GOLD_ICON_PATH = 'icons/resource/图标_钻石';
const WATER = {
    duration: 450,
    initialDepth: 0.75,
    patternInset: 6,
    patternSpeedX: 16,
    patternSpeedY: 10,
} as const;

const DETAIL_CENTER_DROP = 12;

function iconFrameKeyOf(iconKey: string): string {
    return iconKey.endsWith('_0') ? `${iconKey.slice(0, -2)}_1` : iconKey;
}

@ccclass('MilitiaTalentPage')
export class MilitiaTalentPage extends PopupBase {
    static prefabPath = 'ui/Role/TabMilitiaTalent';

    @property({ type: VirtualScrollView, tooltip: '天赋列表' })
    private list: VirtualScrollView = null!;

    @property(Button)
    private levelButton: Button = null!;

    @property(Button)
    private attrButton: Button = null!;

    @property(UITransform)
    private water: UITransform = null!;

    @property(UITransform)
    private waterPatternClip: UITransform = null!;

    @property(Sprite)
    private waterPattern: Sprite = null!;

    @property(Node)
    private detailCard: Node = null!;

    @property(Node)
    private detailOverlay: Node = null!;

    @property(UITransform)
    private detailPlate: UITransform = null!;

    @property({ tooltip: '只读详情面板高度' })
    private detailReadOnlyHeight = 275;

    @property({ tooltip: '可激活详情面板高度' })
    private detailActionHeight = 402;

    @property({ type: Button, tooltip: '激活按钮' })
    private activateButton: Button = null!;

    @property({ type: Button, tooltip: '点击详情外的区域关闭' })
    private detailDismissButton: Button = null!;

    @property({ type: Label, tooltip: '天赋详情名称' })
    private skillName: Label = null!;

    @property({ type: Label, tooltip: '天赋详情描述' })
    private skillDesc: Label = null!;

    @property({ type: Sprite, tooltip: '天赋详情图标' })
    private skillIcon: Sprite = null!;

    @property({ type: MilitiaTalentCostItem, tooltip: '金币消耗行' })
    private goldCost: MilitiaTalentCostItem = null!;

    @property({ type: MilitiaTalentCostItem, tooltip: '道具消耗行' })
    private itemCost: MilitiaTalentCostItem = null!;

    @property({ type: Button, tooltip: 'MenuBar/BtnBack：返回' })
    private backButton: Button = null!;

    private cells: readonly IMilitiaTalentCell[] = [];

    private readonly iconFrames = new Map<string, SpriteFrame | null>();

    private goldFrame: SpriteFrame | null = null;

    private detail: IMilitiaTalentDetail | null = null;

    private redDot = 0;

    private revision = 0;
    private isActivating = false;
    private selectedIndex = -1;
    private currentIndex = -1;
    private waterFromIndex = -1;
    private waterStartedAt = 0;
    private waterPatternStartedAt = 0;
    private needsInitialFocus = false;
    private hasRenderedRows = false;
    private pendingSnapshot: IMilitiaTalentSnapshot | null = null;
    private viewport: UITransform = null!;
    private waterArtAspect = 0;
    private patternTransform: UITransform = null!;
    private patternTileWidth = 0;
    private patternTileHeight = 0;
    private upgradeFx: UiUpgradeFx | null = null;

    protected onInit(): void {
        this.upgradeFx = new UiUpgradeFx(this.node);
        this.viewport = this.list.node.getComponent(UITransform);
        this.waterArtAspect = this.water.height / this.water.width;
        this.patternTransform = this.waterPattern.node.getComponent(UITransform);
        const patternTile = this.waterPattern.spriteFrame.rect;
        this.patternTileWidth = patternTile.width;
        this.patternTileHeight = patternTile.height;
        this.list.renderItemFn = (node, index) => this.renderItem(node, index);
        this.list.onItemClickFn = (_node, index) => this.onItemClick(index);
        this.list.node.on(Node.EventType.SIZE_CHANGED, this.onListResize, this);
        this.levelButton.node.on(Button.EventType.CLICK, this.onAttrClick, this);
        this.attrButton.node.on(Button.EventType.CLICK, this.onAttrClick, this);
        this.activateButton.node.on(Button.EventType.CLICK, this.onActivateClick, this);
        this.goldCost.node.on(Button.EventType.CLICK, this.onGoldCostClick, this);
        this.itemCost.node.on(Button.EventType.CLICK, this.onItemCostClick, this);
        this.backButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.detailDismissButton.node.on(Button.EventType.CLICK, this.hideInfo, this);
        this.hideInfo();
    }

    protected onOpen(): void {
        this.isActivating = false;
        this.activateButton.interactable = true;
        this.currentIndex = -1;
        this.waterFromIndex = -1;
        this.needsInitialFocus = true;
        this.hasRenderedRows = false;
        this.water.node.active = false;
        this.waterPatternClip.node.active = false;
        this.waterPatternStartedAt = performance.now();
        this.upgradeFx?.reset();
        this.upgradeFx?.load(this.assets);
    }

    protected onViewReady(): Promise<void> {
        return this.refresh();
    }

    protected update(): void {
        this.upgradeFx?.step();
        if (this.isPopupOpen && (!this.isCovered || this.pendingSnapshot)) this.renderWaterAndDetail();
    }

    protected onClose(): void {
        this.unschedule(this.refreshListViewport);
        this.pendingSnapshot = null;
        this.hideInfo();
    }

    public onDestroy(): void {
        this.upgradeFx?.reset();
        this.upgradeFx = null;
        super.onDestroy();
    }

    public _internalReleaseResources(): void {
        this.upgradeFx?.reset();
        super._internalReleaseResources();
    }

    private onListResize(): void {
        this.unschedule(this.refreshListViewport);
        this.scheduleOnce(this.refreshListViewport);
    }

    private refreshListViewport(): void {
        this.list.refreshViewportSize();
    }

    private async refresh(): Promise<void> {
        const context = this.popupOpenContext;
        if (!context) return;
        const rev = ++this.revision;
        this.hideInfo();
        await militiaRepository.loadTables();
        if (!this.isValid || context.cancelled || rev !== this.revision) return;

        const snapshot: IMilitiaTalentSnapshot = militiaRepository.snapshot();

        await this.preloadArt(snapshot.cells);
        if (!this.isValid || context.cancelled || rev !== this.revision) return;
        const previousIndex = this.currentIndex;
        this.currentIndex = snapshot.cells.findIndex(cell => cell.level <= snapshot.level);
        if (this.currentIndex < 0) {
            this.water.node.active = false;
            this.waterPatternClip.node.active = false;
        }
        this.waterFromIndex = previousIndex < 0 ? this.currentIndex : previousIndex;
        this.waterStartedAt = performance.now();
        if (previousIndex >= 0 && this.currentIndex >= 0 && previousIndex !== this.currentIndex) {
            this.pendingSnapshot = snapshot;
        } else {
            this.renderSnapshot(snapshot);
        }
    }

    private renderSnapshot(snapshot: IMilitiaTalentSnapshot): void {
        this.pendingSnapshot = null;
        this.cells = snapshot.cells;
        this.redDot = snapshot.redDot;
        this.list.refreshList(this.cells.length);
    }

    private rowDepth(index: number): number {
        return this.list.headerSpacing + index * (this.list.itemHeight + this.list.spacing) + this.list.itemHeight / 2;
    }

    private renderWaterAndDetail(): void {
        if (this.currentIndex < 0) return;
        const height = this.viewport.height;
        if (this.needsInitialFocus && this.hasRenderedRows) {
            this.needsInitialFocus = false;
            this.list.scrollToPosition(this.rowDepth(this.currentIndex) - height * WATER.initialDepth);
        }
        const width = this.viewport.width;
        const scroll = this.list.content.position.y;
        const now = performance.now();
        const elapsed = now - this.waterStartedAt;
        const progress = Math.min(elapsed / WATER.duration, 1);
        if (progress === 1 && this.pendingSnapshot) this.renderSnapshot(this.pendingSnapshot);
        const from = this.rowDepth(this.waterFromIndex);
        const to = this.rowDepth(this.currentIndex);
        const surface = Math.max(-height, Math.min(0, scroll - (from + (to - from) * (1 - (1 - progress) ** 3))));
        this.renderWaterPattern(width, height, surface, (now - this.waterPatternStartedAt) / 1000);

        const water = this.water;
        const depth = height + surface;
        water.node.active = depth > 0;
        if (depth > 0) {
            const artHeight = Math.max(width * this.waterArtAspect, depth);
            water.setContentSize(width, artHeight);
            if (water.node.position.y !== surface) water.node.setPosition(0, surface);
        }
        if (this.detail && this.selectedIndex >= 0) {
            const top = scroll - this.rowDepth(this.selectedIndex) + this.detailPlate.height / 2 - DETAIL_CENTER_DROP;
            const minTop = -height + this.detailPlate.height;
            const position = this.detailCard.position;
            const y = Math.min(0, Math.max(minTop, top));
            if (position.y !== y) this.detailCard.setPosition(position.x, y);
        }
    }

    private renderWaterPattern(width: number, height: number, surface: number, seconds: number): void {
        const clip = this.waterPatternClip;
        const top = surface - WATER.patternInset;
        const depth = height + top;
        clip.node.active = depth > 0;
        if (depth <= 0) return;

        clip.setContentSize(width, depth);
        if (clip.node.position.y !== top) clip.node.setPosition(0, top);
        const tileWidth = this.patternTileWidth;
        const tileHeight = this.patternTileHeight;
        const pattern = this.patternTransform;
        pattern.setContentSize(width + tileWidth, height + tileHeight);
        pattern.node.setPosition(
            -width / 2 - tileWidth + (seconds * WATER.patternSpeedX) % tileWidth,
            -top + (seconds * WATER.patternSpeedY) % tileHeight,
        );
    }

    private async preloadArt(cells: readonly IMilitiaTalentCell[]): Promise<void> {
        const keys = Array.from(new Set(cells.map((c) => c.iconKey).filter((k) => k !== '')));
        await Promise.all(keys.map(async (key) => {
            this.iconFrames.set(key, await loadMilitiaTalentIcon(iconFrameKeyOf(key)));
        }));
        this.goldFrame = await loadItemIconArt(GOLD_ICON_PATH);
    }

    private renderItem(node: Node, index: number): void {
        this.hasRenderedRows = true;
        const item = node.getComponent(MilitiaTalentItem);
        const cell = this.cells[index];
        item.render(
            cell,
            cell.iconKey ? (this.iconFrames.get(cell.iconKey) ?? null) : null,
            cell.isNext ? this.redDot : 0,
            index === this.selectedIndex,
        );
    }

    private onItemClick(index: number): void {
        if (this.pendingSnapshot) return;
        if (index === this.selectedIndex) {
            this.hideInfo();
            return;
        }
        const cell = this.cells[index];
        if (!cell) return;
        const detail = militiaRepository.detailOf(cell.level);
        if (!detail) return;
        const previous = this.selectedIndex;
        this.selectedIndex = index;
        this.refreshHighlight(previous);
        this.refreshHighlight(index);
        void this.showInfo(detail);
    }

    private refreshHighlight(index: number): void {
        if (index < 0) return;
        const node = this.list.getItemByIndex(index);
        if (node) this.renderItem(node, index);
    }

    private onAttrClick(): void {
        void MilitiaTalentOverviewPage.open();
    }

    private onSkinClick(): void {
        EventMgr.instance.emit(RoleSkinEvent.OpenFromTalent, this);
    }

    private onGoldCostClick(): void {
        if (!this.detail?.activatable) return;
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: roleProperty.gold });
    }

    private onItemCostClick(): void {
        if (!this.detail?.activatable) return;
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: this.detail.itemId });
    }

    private async onActivateClick(): Promise<void> {
        const detail = this.detail;
        const context = this.popupOpenContext;
        if (!detail || !context || this.isActivating) return;
        if (!detail.activatable) {
            FW.showTip(ROLE_TEXTS.talentNotNext);
            return;
        }
        if (!detail.canAfford) {
            FW.showTip(ROLE_TEXTS.talentLack);
            return;
        }
        const button = this.activateButton;
        this.isActivating = true;
        button.interactable = false;
        try {
            const result = await militiaRepository.requestLevelUp(this);
            if (!this.isValid || context.cancelled) return;
            if (result !== NetRequestStatus.Ok) {
                FW.showTip(result === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed);
                return;
            }
            if (!this.playUpgradeSuccess()) FW.showTip(ROLE_TEXTS.talentUpOk);
            EventMgr.instance.emit(RoleEvent.TalentChanged);
            await this.refresh();
        } finally {
            if (this.isValid && !context.cancelled) {
                this.isActivating = false;
                button.interactable = true;
            }
        }
    }

    /** 天赋激活成功：通用「升级成功」音 + 屏正中字特效；字特效能播就不再叠 toast。 */
    private playUpgradeSuccess(): boolean {
        void AudioMgr.instance.playSound(GAME_AUDIO.upgradeSuccess, this.resourceScope);
        return this.upgradeFx?.play(UI_UPGRADE_ANIMATION.LevelUp) === true;
    }

    private async showInfo(detail: IMilitiaTalentDetail): Promise<void> {
        const context = this.popupOpenContext;
        if (!context) return;
        this.detail = detail;

        this.skillName.string = detail.effectName || `${detail.level}级`;
        this.skillDesc.string = detail.effectDesc;
        const cachedIcon = this.iconFrames.get(detail.iconKey) ?? null;
        this.skillIcon.spriteFrame = cachedIcon;
        this.goldCost.render(this.goldFrame, detail.goldOwned, detail.goldNeed, detail.goldEnough);
        this.itemCost.render(null, detail.itemOwned, detail.itemNeed, detail.itemEnough);
        this.renderInfoVisibility();

        const [icon, itemFrame] = await Promise.all([
            cachedIcon ?? loadMilitiaTalentIcon(iconFrameKeyOf(detail.iconKey)),
            this.loadCostItemIcon(detail.itemId),
        ]);
        if (!this.isValid || context.cancelled || this.detail !== detail) return;
        this.skillIcon.spriteFrame = icon;
        this.itemCost.render(itemFrame, detail.itemOwned, detail.itemNeed, detail.itemEnough);
    }

    private hideInfo(): void {
        const previous = this.selectedIndex;
        this.selectedIndex = -1;
        this.detail = null;
        this.renderInfoVisibility();
        this.refreshHighlight(previous);
    }

    private renderInfoVisibility(): void {
        const visible = this.detail !== null;
        const canActivate = this.detail?.activatable === true;
        this.detailOverlay.active = visible;
        this.detailPlate.height = canActivate ? this.detailActionHeight : this.detailReadOnlyHeight;
        this.goldCost.node.active = canActivate;
        this.itemCost.node.active = canActivate;
        this.activateButton.node.active = canActivate;
        if (visible) this.renderWaterAndDetail();
    }

    private async loadCostItemIcon(itemId: number): Promise<SpriteFrame | null> {
        const row = await RefUtil.instance.getRefAsync(ITEM_TABLE, 'resId', itemId) as { icon?: string } | null;
        return row ? loadItemIconArt(String(row.icon ?? '')) : null;
    }
}
