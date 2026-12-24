import {
    _decorator, Button, Label, Node, Sprite,
} from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason, type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { RoleBagKind } from './RoleTypes';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { ROLE_TEXTS, rolePartName, roleQualityName } from './RoleTexts';
import type { IRoleUiPort } from './RoleUiPort';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame } from './RoleArtLoader';
import { type IRoleEquipGrowth, type IRoleGemSocket, RoleGemChange } from './RoleTypes';
import { RoleEquipGemItem } from './RoleEquipGemItem';
import { RoleStatRow, splitStatLine, RoleStatTone } from './RoleStatRow';
import { ROLE_EQUIP_QUALITY_COLORS, ROLE_THEME_COLORS } from './RoleTheme';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

export interface IRoleEquipInfoPopupOpenParams {
    partId: number;
    bagUniqueId?: string;
    port: IRoleUiPort;
}

const CREAM = ROLE_THEME_COLORS.equipCream;
const INK = ROLE_THEME_COLORS.equipInk;
const CHIP_PART = ROLE_THEME_COLORS.equipChipPart;
const CHIP_GREEN = ROLE_THEME_COLORS.equipChipGreen;
const CHIP_GRAY = ROLE_THEME_COLORS.equipChipGray;
const QUALITY_CHIP_COLORS = ROLE_EQUIP_QUALITY_COLORS;

enum EquipDetailTab {
    Equip = 'equip',
    Gem = 'gem',
}

@ccclass('RoleEquipInfoPopup')
export class RoleEquipInfoPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleEquipInfoPopup';

    @property({ type: Node, tooltip: '弹窗内容面板（点击外部空白关闭）' })
    popBg: Node = null!;

    @property({ type: Label, tooltip: '木牌标题（部位名）' })
    titleLabel: Label = null!;

    @property({ type: Sprite, tooltip: '头部品质底' })
    iconFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: '装备图标' })
    iconSprite: Sprite = null!;

    @property({ type: Label, tooltip: '装备名称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '品质 Chip' })
    qualityChipLabel: Label = null!;

    @property({ type: Sprite, tooltip: '品质 Chip 底' })
    qualityChipBg: Sprite = null!;

    @property({ type: Label, tooltip: '部位 Chip' })
    partChipLabel: Label = null!;

    @property({ type: Label, tooltip: '装备状态 Chip' })
    statusChipLabel: Label = null!;

    @property({ type: Sprite, tooltip: '装备状态 Chip 底' })
    statusChipBg: Sprite = null!;

    @property({ type: Node, tooltip: '蓝色等级盾牌' })
    levelBadge: Node = null!;

    @property({ type: Label, tooltip: '等级数值' })
    levelValueLabel: Label = null!;

    @property({ type: Button, tooltip: '装备属性页签' })
    tabEquipBtn: Button = null!;

    @property({ type: Button, tooltip: '宝石镶嵌页签' })
    tabGemBtn: Button = null!;

    @property({ type: Node, tooltip: '装备页签橙色选中底' })
    tabEquipActive: Node = null!;

    @property({ type: Node, tooltip: '宝石页签橙色选中底' })
    tabGemActive: Node = null!;

    @property({ type: Label, tooltip: '装备页签文字' })
    tabEquipLabel: Label = null!;

    @property({ type: Label, tooltip: '宝石页签文字' })
    tabGemLabel: Label = null!;

    @property({ type: Label, tooltip: '装备页签描边' })
    tabEquipOutline: Label = null!;

    @property({ type: Label, tooltip: '宝石页签描边' })
    tabGemOutline: Label = null!;

    @property({ type: Node, tooltip: '装备属性面板容器' })
    equipViewRoot: Node = null!;

    @property({ type: Node, tooltip: '属性行容器（无装备时隐藏）' })
    attrContentRoot: Node = null!;

    @property({ type: Node, tooltip: '无装备提示' })
    emptyTip: Node = null!;

    @property({ type: [RoleStatRow], tooltip: '基础属性行（3 行）' })
    baseRows: RoleStatRow[] = [];

    @property({ type: [RoleStatRow], tooltip: '附加属性行（4 行）' })
    extraRows: RoleStatRow[] = [];

    @property({ type: Node, tooltip: '附加属性列表容器（有附加属性时显示）' })
    extraRowsRoot: Node = null!;

    @property({ type: Node, tooltip: '无附加属性空态卡片' })
    extraEmptyCard: Node = null!;

    @property({ type: Node, tooltip: '宝石镶嵌面板容器' })
    gemViewRoot: Node = null!;

    @property({ type: [RoleEquipGemItem], tooltip: '宝石槽位行（5 行）' })
    gemItems: RoleEquipGemItem[] = [];

    @property({ type: Button, tooltip: '装备锻造 / 前往锻造按钮' })
    btnForge: Button = null!;

    @property({ type: Label, tooltip: '装备锻造按钮文字' })
    btnForgeTitle: Label = null!;

    @property({ type: Button, tooltip: '背包装备分解按钮（有 bagUniqueId 时替代锻造按钮）' })
    btnDecompose: Button = null!;

    @property({ type: Label, tooltip: '背包装备分解按钮文字' })
    btnDecomposeTitle: Label = null!;

    @property({ type: Button, tooltip: '背包装备穿戴按钮（有 bagUniqueId 时替代锻造按钮）' })
    btnWear: Button = null!;

    @property({ type: Label, tooltip: '背包装备穿戴按钮文字' })
    btnWearTitle: Label = null!;

    @property({ type: Button, tooltip: '宝石方案清空按钮' })
    btnDestroyGems: Button = null!;

    @property({ type: Label, tooltip: '宝石方案清空按钮文字' })
    btnDestroyGemsTitle: Label = null!;

    @property({ type: Button, tooltip: '关闭弹窗按钮' })
    btnClose: Button = null!;

    private currentPartId = 1;
    private currentBagId: string | null = null;
    private currentGrowth: IRoleEquipGrowth | null = null;
    private currentTab: EquipDetailTab = EquipDetailTab.Equip;
    private sessionRevision = 0;
    private viewRevision = 0;
    private isClearingGems = false;
    private port: IRoleUiPort | null = null;

    protected onInit(): void {
        this.bindEvents();
    }

    protected async onOpen(
        params?: IPopupOpenParams<IRoleEquipInfoPopupOpenParams> | IRoleEquipInfoPopupOpenParams,
    ): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as
            IRoleEquipInfoPopupOpenParams | undefined;
        if (!data?.port) {
            this.close();
            return;
        }
        this.port = data.port;
        this.currentPartId = data.partId && data.partId >= 1 && data.partId <= 6 ? data.partId : 1;
        this.currentBagId = data.bagUniqueId ?? null;
        this.currentTab = EquipDetailTab.Equip;
        this.isClearingGems = false;
        this.btnDestroyGems.interactable = true;

        this.contentNodes = [this.popBg];
        await this.refresh();
    }

    private bindEvents(): void {
        this.btnClose.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.btnForge.node.on(Button.EventType.CLICK, this.onForgeClick, this);
        this.btnDecompose.node.on(Button.EventType.CLICK, this.onDecomposeClick, this);
        this.btnWear.node.on(Button.EventType.CLICK, this.onWearClick, this);
        this.btnDestroyGems.node.on(Button.EventType.CLICK, this.onDestroyOrDownClick, this);
        this.tabEquipBtn.node.on(Button.EventType.CLICK, this.onTabEquipClick, this);
        this.tabGemBtn.node.on(Button.EventType.CLICK, this.onTabGemClick, this);
    }

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    private onTabEquipClick(): void {
        this.switchTab(EquipDetailTab.Equip);
    }

    private onTabGemClick(): void {
        this.switchTab(EquipDetailTab.Gem);
    }

    private switchTab(tab: EquipDetailTab): void {
        if (this.currentTab === tab) return;
        this.currentTab = tab;
        this.updateTabDisplay();
    }

    private updateTabDisplay(): void {
        const isEquip = this.currentTab === EquipDetailTab.Equip;
        this.equipViewRoot.active = isEquip;
        this.gemViewRoot.active = !isEquip;

        this.tabEquipActive.active = isEquip;
        this.tabGemActive.active = !isEquip;
        this.tabEquipLabel.color = isEquip ? CREAM : INK;
        this.tabGemLabel.color = isEquip ? INK : CREAM;
        this.tabEquipOutline.enableOutline = isEquip;
        this.tabGemOutline.enableOutline = !isEquip;

        this.btnDestroyGems.node.active = !isEquip;
        this.btnDestroyGemsTitle.string = ROLE_TEXTS.gemClearPlan;

        const bagEquip = isEquip && !!this.currentBagId;
        this.btnDecompose.node.active = bagEquip;
        this.btnWear.node.active = bagEquip;
        this.btnForge.node.active = !bagEquip;
        if (isEquip) {
            if (bagEquip) {
                this.btnDecompose.node.setPosition(-310, -294, 0);
                this.btnWear.node.setPosition(10, -294, 0);
                this.btnDecomposeTitle.string = ROLE_TEXTS.equipDecompose;
                this.btnWearTitle.string = ROLE_TEXTS.equipWear;
            } else {
                this.btnForge.node.setPosition(-160, -294, 0);
                this.btnForgeTitle.string = ROLE_TEXTS.equipForge;
            }
        } else {
            this.btnDestroyGems.node.setPosition(-280, -294, 0);
            this.btnForge.node.setPosition(-40, -294, 0);
            this.btnForgeTitle.string = ROLE_TEXTS.equipGoForge;
        }
    }

    public async refresh(): Promise<void> {
        const port = this.port;
        if (!port) return;
        const revision = ++this.sessionRevision;
        const growth = await port.equipmentGrowth(
            this.currentBagId,
            this.currentBagId ? null : this.currentPartId,
        );
        if (!this.isValid || revision !== this.sessionRevision) return;
        this.currentGrowth = growth;
        if (growth?.baseId && growth.baseId >= 1 && growth.baseId <= 6) {
            this.currentPartId = growth.baseId;
        }
        this.renderView();
    }

    private renderView(): void {
        const port = this.port;
        if (!port) return;
        const growth = this.currentGrowth;
        const partName = rolePartName(this.currentPartId);
        const renderRevision = ++this.viewRevision;

        this.titleLabel.string = partName;

        if (!growth) {
            this.nameLabel.string = ROLE_TEXTS.equipEmpty;
            this.qualityChipLabel.string = '—';
            this.qualityChipBg.color = CHIP_GRAY;
            this.partChipLabel.string = partName;
            this.statusChipLabel.string = '';
            this.statusChipBg.color = CHIP_PART;
            this.levelBadge.active = false;
            this.attrContentRoot.active = false;
            this.emptyTip.active = true;
            this.iconFrame.node.active = false;
            this.iconSprite.node.active = false;
            this.iconSprite.spriteFrame = null;
            this.clearRows();
            this.renderGems();
            this.updateTabDisplay();
            return;
        }

        let iconKey: string | null = null;
        let quality = growth.rank || 1;
        if (this.currentBagId) {
            const bagEntry = port.findBagEntry(RoleBagKind.Equip, this.currentBagId);
            iconKey = bagEntry?.iconKey ?? null;
            if (bagEntry?.quality) quality = bagEntry.quality;
        }
        if (!iconKey) {
            const part = port.equipParts().find(item => item.partId === this.currentPartId);
            iconKey = part?.entry?.iconKey ?? null;
            if (part?.entry?.quality) quality = part.entry.quality;
        }

        const qualityName = roleQualityName(quality);
        const equipName = growth.name || partName;
        this.nameLabel.string = equipName;
        this.qualityChipLabel.string = qualityName;
        this.qualityChipBg.color = QUALITY_CHIP_COLORS[quality] ?? CHIP_GRAY;
        this.partChipLabel.string = partName;
        this.statusChipLabel.string = growth.worn ? ROLE_TEXTS.equipStatusEquipped : ROLE_TEXTS.equipStatusBag;
        this.statusChipBg.color = growth.worn ? CHIP_GREEN : CHIP_PART;

        this.levelBadge.active = growth.level > 0;
        this.levelValueLabel.string = `${growth.level || 0}`;

        this.iconFrame.node.active = true;
        this.iconSprite.node.active = !!iconKey;
        this.iconSprite.spriteFrame = null;
        void loadRoleQualityFrame(quality).then(frame => {
            if (this.isValid && frame && renderRevision === this.viewRevision) this.iconFrame.spriteFrame = frame;
        });
        if (iconKey) {
            void loadRoleBagIconSprite(RoleBagArtKind.Equip, iconKey).then(frame => {
                if (this.isValid && frame && renderRevision === this.viewRevision
                    && this.iconSprite.node.active) {
                    this.iconSprite.spriteFrame = frame;
                }
            });
        }

        this.attrContentRoot.active = true;
        this.emptyTip.active = false;
        this.renderBaseRows(growth);
        this.renderExtraRows(growth);
        this.renderGems();
        this.updateTabDisplay();
    }

    private renderBaseRows(growth: IRoleEquipGrowth): void {
        const attack = growth.attack > 0 ? `+${growth.attack}` : '—';
        const life = growth.hpPercent > 0 ? `+${growth.hpPercent}%` : '—';
        const upgrade = growth.level > 0 ? `+${growth.level * 10}` : '—';
        this.baseRows[0].setData('全队攻击', attack, RoleStatTone.Attack);
        this.baseRows[1].setData('全队生命', life, RoleStatTone.Life);
        this.baseRows[2].setData('强化', upgrade, RoleStatTone.Defense);
    }

    private renderExtraRows(growth: IRoleEquipGrowth): void {
        const lines = [...growth.effects, ...growth.gemEffects];
        const hasExtra = lines.length > 0;
        this.extraEmptyCard.active = !hasExtra;
        this.extraRowsRoot.active = hasExtra;

        const effectCount = growth.effects.length;
        let index = 0;
        for (; index < this.extraRows.length && index < lines.length; index++) {
            const isGem = index >= effectCount && growth.gemEffects.length > 0;
            const parsed = splitStatLine(lines[index]);
            const tone: RoleStatTone = isGem ? RoleStatTone.Gem : this.toneOf(parsed.key);
            const tag = isGem ? '宝石' : undefined;
            this.extraRows[index].setLine(lines[index], tone, tag);
        }
        for (; index < this.extraRows.length; index++) {
            this.extraRows[index].clear();
        }
    }

    private toneOf(key: string): RoleStatTone {
        if (/攻击/.test(key)) return RoleStatTone.Attack;
        if (/生命|血量/.test(key)) return RoleStatTone.Life;
        if (/防御|减伤|护甲/.test(key)) return RoleStatTone.Defense;
        return RoleStatTone.Normal;
    }

    private clearRows(): void {
        this.extraEmptyCard.active = false;
        this.extraRowsRoot.active = false;
        for (const row of this.baseRows) row.clear();
        for (const row of this.extraRows) row.clear();
    }

    private renderGems(): void {
        const port = this.port;
        const part = port?.equipParts().find(item => item.partId === this.currentPartId);
        const sockets = part?.sockets ?? [];
        for (let i = 0; i < this.gemItems.length; i++) {
            this.gemItems[i].setData(sockets[i], this.handleGemActionBound, i + 1, port?.findGem ?? undefined);
        }
    }

    private readonly handleGemActionBound = (socket: IRoleGemSocket): void => {
        this.handleGemAction(socket);
    };

    private handleGemAction(socket: IRoleGemSocket): void {
        this.close(PopupCloseReason.Manual);
        EventMgr.instance.emit(RoleEvent.Intent, {
            kind: RoleIntent.Socket,
            partId: this.currentPartId,
            order: socket.order,
        });
    }

    private onForgeClick(): void {
        const targetPart = this.currentPartId;
        this.close(PopupCloseReason.Manual);
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Forge, partId: targetPart });
    }

    private onDecomposeClick(): void {
        this.emitBagAction('decompose');
    }

    private onWearClick(): void {
        this.emitBagAction('wear');
    }

    private emitBagAction(action: 'decompose' | 'wear'): void {
        const bagId = this.currentBagId;
        if (!bagId) return;
        this.close(PopupCloseReason.Manual);
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Equip, id: bagId, action });
    }

    private async onDestroyOrDownClick(): Promise<void> {
        const port = this.port;
        const context = this.popupOpenContext;
        if (!port || !context || this.currentTab !== 'gem' || this.isClearingGems) return;
        const part = port.equipParts().find(item => item.partId === this.currentPartId);
        this.isClearingGems = true;
        this.btnDestroyGems.interactable = false;
        let removed = 0;
        let failure: 'offline' | 'failed' | null = null;
        try {
            for (const socket of part?.sockets ?? []) {
                if (!socket.gemId) continue;
                const status = await port.changeGem({
                    kind: RoleGemChange.Down,
                    payload: { equipId: socket.equipId, page: socket.page, order: socket.order },
                }, this);
                if (status === NetRequestStatus.Ok) removed++;
                else failure = status;
                if (context.cancelled || failure) break;
            }
            if (removed > 0) {
                await port.load(this);
                EventMgr.instance.emit(RoleEvent.GemChanged);
                if (context.cancelled) return;
                await this.refresh();
            }
            if (context.cancelled) return;
            if (!failure) FW.showTip(ROLE_TEXTS.gemPlanCleared);
            else if (removed > 0) FW.showTip(ROLE_TEXTS.gemPlanPartiallyCleared);
            else FW.showTip(failure === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed);
        } finally {
            if (!context.cancelled) {
                this.isClearingGems = false;
                this.btnDestroyGems.interactable = true;
            }
        }
    }
}
