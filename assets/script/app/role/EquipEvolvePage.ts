import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { RedDot } from '../common/RedDot';
import { type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { GAME_AUDIO } from '../ResConst';
import { UiUpgradeFx } from '../common/UiUpgradeFx';
import { UI_UPGRADE_ANIMATION, type UiUpgradeAnimation } from '../common/UiUpgradeFxTable';
import { roleRequestTip } from './RoleActions';
import { RoleEvent, RoleIntent } from './RoleEvents';
import type { IRoleUiPort } from './RoleUiPort';
import { ROLE_TEXTS } from './RoleTexts';
import { RoleBagArtKind, loadRoleBagIconSprite } from './RoleArtLoader';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { EquipEvolveTab, type IRoleEquipCostFact, type IRoleEquipGrowth } from './RoleTypes';
import { EquipWashPopup } from './EquipWashPopup';
import { EquipEvolveAttrItem } from './EquipEvolveAttrItem';
import { EquipEvolveCostItem } from './EquipEvolveCostItem';
import { EquipEvolveSlotItem } from './EquipEvolveSlotItem';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

function percentText(value: number): string {
    return String(Math.round(value * 100) / 100);
}

export interface IEquipEvolveOpenParams {
    partId?: number;
    tab?: EquipEvolveTab;
    port: IRoleUiPort;
}

@ccclass('EquipEvolvePage')
export class EquipEvolvePage extends PopupBase {
    static prefabPath = 'ui/Role/EquipEvolve';

    @property({ type: Sprite, tooltip: '全屏熔炉背景图' })
    bgSprite: Sprite = null!;

    @property({ type: Node, tooltip: '升级分页根节点（等级 +1）' })
    pageStrengthen: Node = null!;

    @property({ type: Node, tooltip: '强化分页根节点（品阶 +1，含洗炼）' })
    pageUpgrade: Node = null!;

    @property({ type: Label, tooltip: '当前装备名称' })
    equipName: Label = null!;

    @property({ type: Node, tooltip: '中间大图展示节点' })
    goodsBox: Node = null!;

    @property({ type: Sprite, tooltip: '中间大图装备图标' })
    goodsIcon: Sprite = null!;

    @property({ type: Label, tooltip: '中间大图左上等级徽章（「N级」）' })
    goodsLevelLabel: Label = null!;

    @property({ type: Label, tooltip: '中间大图右下品阶（「Lv.N」）' })
    goodsRankLabel: Label = null!;

    @property({ type: Button, tooltip: '返回按钮' })
    backBtn: Button = null!;

    @property({ type: Button, tooltip: '升级页签按钮（等级 +1）' })
    tabHero: Button = null!;

    @property({ type: Button, tooltip: '强化页签按钮（品阶 +1）' })
    tabForge: Button = null!;

    @property({ type: Node, tooltip: '升级页签选中态底图' })
    tabHeroOn: Node = null!;

    @property({ type: Node, tooltip: '升级页签未选中态底图' })
    tabHeroOff: Node = null!;

    @property({ type: Node, tooltip: '升级页签选中态文字图标' })
    tabHeroIconOn: Node = null!;

    @property({ type: Node, tooltip: '升级页签未选中态文字图标' })
    tabHeroIconOff: Node = null!;

    @property({ type: RedDot, tooltip: '升级页签红点' })
    tabHeroRedDot: RedDot = null!;

    @property({ type: Node, tooltip: '强化页签选中态底图' })
    tabForgeOn: Node = null!;

    @property({ type: Node, tooltip: '强化页签未选中态底图' })
    tabForgeOff: Node = null!;

    @property({ type: Node, tooltip: '强化页签选中态文字图标' })
    tabForgeIconOn: Node = null!;

    @property({ type: Node, tooltip: '强化页签未选中态文字图标' })
    tabForgeIconOff: Node = null!;

    @property({ type: RedDot, tooltip: '强化页签红点' })
    tabForgeRedDot: RedDot = null!;

    @property({ type: [EquipEvolveSlotItem], tooltip: '底部6个装备槽位组件' })
    slotItems: EquipEvolveSlotItem[] = [];

    @property({ type: Label, tooltip: '升级当前等级文字' })
    curLvLabel: Label = null!;

    @property({ type: Label, tooltip: '升级下一等级文字' })
    nextLvLabel: Label = null!;

    @property({ type: Label, tooltip: '升级满级文字（满级时显示，平时隐藏）' })
    maxLvLabel: Label = null!;

    @property({ type: [EquipEvolveAttrItem], tooltip: '升级属性项组件列表' })
    strengthenAttrItems: EquipEvolveAttrItem[] = [];

    @property({ type: [EquipEvolveCostItem], tooltip: '升级消耗项组件列表' })
    strengthenCostItems: EquipEvolveCostItem[] = [];

    @property({ type: Button, tooltip: '升级按钮（等级 +1）' })
    buildBtn: Button = null!;

    @property({ type: Button, tooltip: '一键升级按钮' })
    buildAllBtn: Button = null!;

    @property({ type: RedDot, tooltip: '升级按钮红点' })
    buildBtnRedDot: RedDot = null!;

    @property({ type: RedDot, tooltip: '一键升级按钮红点' })
    buildAllBtnRedDot: RedDot = null!;

    @property({ type: Label, tooltip: '当前品阶文字' })
    qualityNowLabel: Label = null!;

    @property({ type: Label, tooltip: '下一品阶文字' })
    qualityNextLabel: Label = null!;

    @property({ type: Label, tooltip: '满品阶文字' })
    qualityMaxLabel: Label = null!;

    @property({ type: Node, tooltip: '品阶提升箭头' })
    qualityArrowNode: Node = null!;

    @property({ type: [EquipEvolveAttrItem], tooltip: '强化属性项组件列表（基础属性在前，附加词条在后）' })
    upgradeAttrItems: EquipEvolveAttrItem[] = [];

    @property({ type: [EquipEvolveCostItem], tooltip: '强化消耗项组件列表' })
    upgradeCostItems: EquipEvolveCostItem[] = [];

    @property({ type: [EquipEvolveCostItem], tooltip: '洗练消耗项组件列表' })
    washCostItems: EquipEvolveCostItem[] = [];

    @property({ type: Button, tooltip: '强化按钮（品阶 +1）' })
    upBtn: Button = null!;

    @property({ type: Button, tooltip: '洗练按钮' })
    washBtn: Button = null!;

    @property({ type: RedDot, tooltip: '强化按钮红点' })
    upBtnRedDot: RedDot = null!;

    @property({ type: RedDot, tooltip: '洗炼按钮红点' })
    washBtnRedDot: RedDot = null!;

    @property({ type: Button, tooltip: '规则说明帮助按钮' })
    helpBtn: Button = null!;

    private currentPartId = 1;
    private currentTab: EquipEvolveTab = EquipEvolveTab.Strengthen;
    private currentGrowth: IRoleEquipGrowth | null = null;
    private sessionRevision = 0;
    private redDotRevision = 0;
    private listRevision = 0;
    private centerRevision = 0;
    private nextCostToken = 0;
    private readonly costTokens = new WeakMap<EquipEvolveCostItem, number>();
    private port: IRoleUiPort | null = null;
    private readonly equipIconCache = new Map<string, SpriteFrame>();
    private readonly costIconCache = new Map<string, SpriteFrame>();

    private upgradeFx: UiUpgradeFx | null = null;

    protected onInit(): void {
        this.upgradeFx = new UiUpgradeFx(this.node);
        this.bindEvents();
        EventMgr.instance.on(RoleEvent.WashConfirmed, this.onWashConfirmed, this);
    }

    public update(): void {
        this.upgradeFx?.step();
    }

    public onDestroy(): void {
        EventMgr.instance.off(RoleEvent.WashConfirmed, this.onWashConfirmed, this);
        this.upgradeFx?.reset();
        this.upgradeFx = null;
        super.onDestroy();
    }

    public _internalReleaseResources(): void {
        this.upgradeFx?.reset();
        super._internalReleaseResources();
    }

    private onWashConfirmed(): void {
        EventMgr.instance.emit(RoleEvent.EquipChanged);
        void this.refreshCurrentPart();
    }

    protected async onOpen(params?: IPopupOpenParams<IEquipEvolveOpenParams> | IEquipEvolveOpenParams): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as IEquipEvolveOpenParams | undefined;
        this.port = data?.port ?? null;
        this.currentPartId = data?.partId && data.partId >= 1 && data.partId <= 6 ? data.partId : 1;
        this.currentTab = data?.tab === EquipEvolveTab.Upgrade ? EquipEvolveTab.Upgrade : EquipEvolveTab.Strengthen;
        this.upgradeFx?.reset();
        this.upgradeFx?.load(this.assets);
        this.updateTabDisplay();
        await this.refreshCurrentPart();
    }

    private bindEvents(): void {
        this.backBtn.node.on(Button.EventType.CLICK, this.onBackClick, this);
        this.tabHero.node.on(Button.EventType.CLICK, this.onHeroTabClick, this);
        this.tabForge.node.on(Button.EventType.CLICK, this.onForgeTabClick, this);

        this.buildBtn.node.on(Button.EventType.CLICK, this.onBuildClick, this);
        this.buildAllBtn.node.on(Button.EventType.CLICK, this.onBuildAllClick, this);
        this.upBtn.node.on(Button.EventType.CLICK, this.onUpClick, this);
        this.washBtn.node.on(Button.EventType.CLICK, this.onWashClick, this);
        this.helpBtn.node.on(Button.EventType.CLICK, this.onHelpClick, this);

        for (const slot of this.slotItems) {
            const node = slot.button ? slot.button.node : slot.node;
            node.on(Button.EventType.CLICK, this.onSlotButtonClick, this);
        }
    }

    private onBackClick(): void {
        this.close();
    }

    private onHeroTabClick(): void {
        this.switchTab(EquipEvolveTab.Strengthen);
    }

    private onForgeTabClick(): void {
        this.switchTab(EquipEvolveTab.Upgrade);
    }

    private onSlotButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const index = this.slotItems.findIndex(item => (item.button ? item.button.node : item.node) === node);
        if (index >= 0) this.selectPart(index + 1);
    }

    private switchTab(tab: EquipEvolveTab): void {
        if (this.currentTab === tab) return;
        this.currentTab = tab;
        this.updateTabDisplay();
        this.renderGrowthData();
        void this.updateRedDots();
    }

    private updateTabDisplay(): void {
        const isStrengthen = this.currentTab === EquipEvolveTab.Strengthen;
        this.pageStrengthen.active = isStrengthen;
        this.pageUpgrade.active = !isStrengthen;

        this.tabHeroOn.active = isStrengthen;
        this.tabHeroOff.active = !isStrengthen;
        this.tabHeroIconOn.active = isStrengthen;
        this.tabHeroIconOff.active = !isStrengthen;

        this.tabForgeOn.active = !isStrengthen;
        this.tabForgeOff.active = isStrengthen;
        this.tabForgeIconOn.active = !isStrengthen;
        this.tabForgeIconOff.active = isStrengthen;
        this.helpBtn.node.active = !isStrengthen;
    }

    private async selectPart(partId: number): Promise<void> {
        if (this.currentPartId === partId) return;
        this.currentPartId = partId;
        await this.refreshCurrentPart();
    }

    private async refreshCurrentPart(): Promise<void> {
        const port = this.port;
        if (!port) return;
        const revision = ++this.sessionRevision;
        const growth = await port.equipmentGrowth(null, this.currentPartId);
        if (!this.isValid || revision !== this.sessionRevision) return;
        this.currentGrowth = growth;
        this.renderAll();
        void this.updateRedDots();
    }

    private renderAll(): void {
        this.renderEquipList();
        this.renderCenterIcon();
        this.renderGrowthData();
    }

    private renderEquipList(): void {
        const port = this.port;
        if (!port) return;
        const parts = port.equipParts();
        const listRevision = ++this.listRevision;
        for (let i = 0; i < this.slotItems.length && i < parts.length; i++) {
            const slotItem = this.slotItems[i];
            const partData = parts[i];
            const selected = (i + 1) === this.currentPartId;

            let iconSf: SpriteFrame | null = null;
            if (partData.entry?.iconKey) {
                iconSf = this.equipIconCache.get(partData.entry.iconKey) ?? null;
                if (!iconSf) {
                    const iconKey = partData.entry.iconKey;
                    void loadRoleBagIconSprite(RoleBagArtKind.Equip, iconKey).then(sf => {
                        if (this.isValid && listRevision === this.listRevision && sf) {
                            this.equipIconCache.set(iconKey, sf);
                            slotItem.setData(sf, (i + 1) === this.currentPartId,
                                slotItem.hasRedDot, partData.level, partData.entry?.rank ?? 0);
                        }
                    });
                }
            }
            slotItem.setData(iconSf, selected, slotItem.hasRedDot, partData.level, partData.entry?.rank ?? 0);
        }
    }

    private renderCenterIcon(): void {
        const port = this.port;
        const centerRevision = ++this.centerRevision;
        if (!this.currentGrowth || !port) {
            this.equipName.string = ROLE_TEXTS.equipEmpty;
            this.goodsIcon.spriteFrame = null;
            return;
        }
        this.equipName.string = this.currentGrowth.name || `部位 ${this.currentPartId}`;

        const parts = port.equipParts();
        const curPart = parts.find(p => p.partId === this.currentPartId);
        const iconKey = curPart?.entry?.iconKey ?? '';
        if (!iconKey) {
            this.goodsIcon.spriteFrame = null;
            return;
        }
        const cachedSf = this.equipIconCache.get(iconKey);
        if (cachedSf) {
            this.goodsIcon.spriteFrame = cachedSf;
            return;
        }
        void loadRoleBagIconSprite(RoleBagArtKind.Equip, iconKey).then(sf => {
            if (this.isValid && sf && centerRevision === this.centerRevision) {
                this.equipIconCache.set(iconKey, sf);
                this.goodsIcon.spriteFrame = sf;
            }
        });
    }

    private setGoodsLevel(level: number): void {
        const badge = this.goodsLevelLabel.node.parent;
        if (badge) badge.active = level > 0;
        else this.goodsLevelLabel.node.active = level > 0;
        this.goodsLevelLabel.string = `${level}级`;
    }

    private renderGrowthData(): void {
        const growth = this.currentGrowth;
        if (!growth) {
            this.setGoodsLevel(0);
            this.goodsRankLabel.node.active = false;
            this.goodsRankLabel.string = '';
            this.goodsIcon.spriteFrame = null;
            this.hideAttrItems(this.strengthenAttrItems);
            this.hideCostItems(this.strengthenCostItems);
            this.hideAttrItems(this.upgradeAttrItems);
            this.hideCostItems(this.upgradeCostItems);
            this.hideCostItems(this.washCostItems);
            this.maxLvLabel.node.active = false;
            this.curLvLabel.node.active = false;
            this.nextLvLabel.node.active = false;
            this.buildBtn.node.active = false;
            this.buildAllBtn.node.active = false;
            this.qualityNowLabel.node.active = false;
            this.qualityNextLabel.node.active = false;
            this.qualityArrowNode.active = false;
            this.qualityMaxLabel.node.active = false;
            this.upBtn.node.active = false;
            this.washBtn.node.active = false;
            return;
        }

        this.setGoodsLevel(growth.level);
        this.goodsRankLabel.node.active = growth.rank > 0;
        this.goodsRankLabel.string = `Lv.${growth.rank}`;

        if (this.currentTab === EquipEvolveTab.Strengthen) {
            const isMax = growth.level >= 100;
            this.maxLvLabel.node.active = isMax;
            this.curLvLabel.node.active = !isMax;
            this.nextLvLabel.node.active = !isMax;
            this.buildBtn.node.active = !isMax;
            this.buildAllBtn.node.active = !isMax;

            if (!isMax) {
                this.curLvLabel.string = `${growth.level}级`;
                this.nextLvLabel.string = `${growth.level + 1}级`;
            }

            const nextAtk = isMax ? undefined : growth.nextAttack;
            const nextHp = isMax ? undefined : growth.nextHpPercent;
            const rows = [
                { name: '全队攻击力：', cur: `+${growth.attack}`, next: nextAtk === undefined ? undefined : `+${nextAtk}` },
                { name: '生命百分比：', cur: `${percentText(growth.hpPercent)}`, next: nextHp === undefined ? undefined : `${percentText(nextHp)}%` },
            ];
            for (let i = 0; i < this.strengthenAttrItems.length; i++) {
                const item = this.strengthenAttrItems[i];
                const row = rows[i];
                if (!row) {
                    item.node.active = false;
                    continue;
                }
                item.setData(row.name, row.cur, row.next);
            }

            for (let i = 0; i < this.strengthenCostItems.length; i++) {
                this.renderCostItem(this.strengthenCostItems[i], isMax ? null : growth.levelCostFacts[i] ?? null);
            }
        } else {
            const isMaxQuality = !growth.qualityCostFact;
            this.qualityNowLabel.node.active = !isMaxQuality;
            this.qualityNowLabel.string = growth.rarityName;
            this.qualityNextLabel.node.active = !isMaxQuality;
            this.qualityNextLabel.string = growth.nextRarityName ?? growth.rarityName;
            this.qualityArrowNode.active = !isMaxQuality;
            this.qualityMaxLabel.node.active = isMaxQuality;
            this.qualityMaxLabel.string = growth.rarityName;

            const rows: Array<{ name: string; cur: string; next?: string }> = [
                {
                    name: '全队攻击力：',
                    cur: `+${growth.attack}`,
                    next: growth.nextRankAttack === undefined ? undefined : `+${growth.nextRankAttack}`,
                },
                {
                    name: '生命百分比：',
                    cur: percentText(growth.hpPercent),
                    next: growth.nextRankHpPercent === undefined ? undefined : `${percentText(growth.nextRankHpPercent)}%`,
                },
            ];
            rows.push(...growth.effectRows);
            for (let i = 0; i < this.upgradeAttrItems.length; i++) {
                const item = this.upgradeAttrItems[i];
                const row = rows[i];
                if (!row) {
                    item.node.active = false;
                    continue;
                }
                item.setData(row.name, row.cur, isMaxQuality ? undefined : row.next);
            }

            this.renderCostItem(this.upgradeCostItems[0], growth.qualityCostFact);
            this.renderCostItem(this.washCostItems[0], growth.washCostFact);

            const showWash = !!growth.washCostFact;
            this.upBtn.node.active = true;
            this.washBtn.node.active = showWash;
            this.upBtn.node.setPosition(showWash ? 102 : 251, -34, 0);
            const upCostItem = this.upgradeCostItems[0];
            if (upCostItem) upCostItem.node.setPosition(showWash ? 135 : 318, 0, 0);
            const washCostItem = this.washCostItems[0];
            if (washCostItem) washCostItem.node.setPosition(462, 0, 0);
        }
    }

    private hideAttrItems(items: readonly EquipEvolveAttrItem[]): void {
        for (const item of items) item.node.active = false;
    }

    private hideCostItems(items: readonly EquipEvolveCostItem[]): void {
        for (const item of items) {
            this.costTokens.set(item, ++this.nextCostToken);
            item.node.active = false;
        }
    }

    private renderCostItem(item: EquipEvolveCostItem | undefined, fact: IRoleEquipCostFact | null): void {
        if (!item) return;
        const token = ++this.nextCostToken;
        this.costTokens.set(item, token);
        if (!fact) {
            item.node.active = false;
            return;
        }
        const cached = this.costIconCache.get(fact.iconPath);
        item.setCost(fact, cached ?? null);
        if (cached || !fact.iconPath) return;
        void loadItemIconArt(fact.iconPath).then(sf => {
            if (!this.isValid || !sf || this.costTokens.get(item) !== token) return;
            this.costIconCache.set(fact.iconPath, sf);
            if (item.node.active) item.setCost(fact, sf);
        });
    }

    private async updateRedDots(): Promise<void> {
        const port = this.port;
        if (!port) return;
        const revision = ++this.redDotRevision;
        const dots = await port.equipRedDots();
        if (!this.isValid || revision !== this.redDotRevision) return;

        this.tabHeroRedDot.setRedDot(dots.strengthen);
        this.tabForgeRedDot.setRedDot(dots.upgrade || dots.wash);
        this.buildAllBtnRedDot.setRedDot(dots.strengthen);

        const current = dots.parts[this.currentPartId - 1];
        this.buildBtnRedDot.setRedDot(current.strengthen);
        this.upBtnRedDot.setRedDot(current.upgrade);
        this.washBtnRedDot.setRedDot(current.wash);

        for (let i = 0; i < this.slotItems.length && i < dots.parts.length; i += 1) {
            const slot = this.slotItems[i];
            const part = dots.parts[i];
            slot.setRedDot(this.currentTab === EquipEvolveTab.Strengthen
                ? part.strengthen
                : part.upgrade || part.wash);
        }
    }

    private async onBuildClick(): Promise<void> {
        const port = this.port;
        if (!port || !this.currentGrowth) return;
        const status = await port.requestEquipLevel(this.currentGrowth.baseId, this);
        if (status === NetRequestStatus.Ok) {
            this.playGrowthSuccess(UI_UPGRADE_ANIMATION.LevelUp);
            await this.refreshCurrentPart();
            EventMgr.instance.emit(RoleEvent.EquipChanged);
            EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Bag, tab: 2 });
        }
    }

    private async onBuildAllClick(): Promise<void> {
        const port = this.port;
        if (!port) return;
        const status = await port.requestEquipLevelAll(this);
        if (status === NetRequestStatus.Ok) {
            this.playGrowthSuccess(UI_UPGRADE_ANIMATION.LevelUp);
            await this.refreshCurrentPart();
            EventMgr.instance.emit(RoleEvent.EquipChanged);
            EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Bag, tab: 2 });
        }
    }

    private async onUpClick(): Promise<void> {
        const port = this.port;
        if (!port || !this.currentGrowth) return;
        const status = await port.requestEquipQuality(this.currentGrowth.baseId, this);
        if (status === NetRequestStatus.Ok) {
            this.playGrowthSuccess(UI_UPGRADE_ANIMATION.RankUp);
            await this.refreshCurrentPart();
            EventMgr.instance.emit(RoleEvent.EquipChanged);
        }
    }

    private playGrowthSuccess(animation: UiUpgradeAnimation): void {
        void AudioMgr.instance.playSound(GAME_AUDIO.upgradeSuccess, this.resourceScope);
        this.upgradeFx?.play(animation);
    }

    private async onWashClick(): Promise<void> {
        const port = this.port;
        const growth = this.currentGrowth;
        const context = this.popupOpenContext;
        if (!port || !growth || !context) return;
        const status = await port.requestEquipWashPreview(growth.baseId, this, response => {
            const newEffectIds = response.tlLibs ?? [];
            if (!newEffectIds.length || (response.equipId != null && response.equipId !== growth.baseId)) {
                FW.showTip(ROLE_TEXTS.failed);
                return;
            }
            void EquipWashPopup.open({
                userData: {
                    port,
                    equipId: growth.baseId,
                    name: growth.name,
                    rank: growth.rank,
                    level: growth.level,
                    oldEffects: growth.effects,
                    washValues: growth.washValues,
                    newEffectIds,
                },
            });
        });
        if (context.cancelled) return;
        if (status === NetRequestStatus.Ok) {
            EventMgr.instance.emit(RoleEvent.EquipChanged);
        } else {
            FW.showTip(roleRequestTip(status));
        }
    }

    private onHelpClick(): void {
        FW.showTip(ROLE_TEXTS.equipGrowthHelp);
    }
}
