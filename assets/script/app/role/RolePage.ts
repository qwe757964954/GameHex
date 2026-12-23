import { _decorator, Button, Component, Label, Node, sp, UITransform } from 'cc';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { EventMgr } from '../../framework/event/EventMgr';
import type { IRoleDecomposeResult, IRoleSnapshot, RoleBagTabId } from './RoleTypes';
import { RedDot } from '../common/RedDot';
import { CmdRedDotType } from '../generated/netProto/CmdInterface';
import { readServerRedDot } from '../rd/RdServerVar';
import { RoleBagPanel } from './RoleBagPanel';
import { EquipDecomposePopup } from './EquipDecomposePopup';
import { RoleBagTabGroup } from './RoleBagTabGroup';
import { RoleEquipSlot } from './RoleEquipSlot';
import { RoleNavItem } from './RoleNavItem';
import { loadRoleBagIcon, loadRoleQualityFrame } from './RoleArtLoader';
import { ROLE_TEXTS } from './RoleTexts';
import type { IRoleUiPort } from './RoleUiPort';
import { formatPowerText } from '../card/CardLineupPower';
import type { FeatureLockState } from '../main/FeatureUnlock';

const { ccclass, property } = _decorator;

const ROLE_HERO_IDLE = 'idle';

const QIPAO_MAX_LEVEL = 5;
const QIPAO_INTERVAL_SECONDS = 5;

@ccclass('RolePage')
export class RolePage extends Component {
    static prefabPath = 'ui/Role/Role';

    @property({ type: RoleBagPanel, tooltip: 'BagPanel：背包列表面板（RoleBagPanel）' })
    bagPanelComp: RoleBagPanel = null!;

    @property({ type: Label, tooltip: 'PowerValue：战斗力数值（Label）' })
    powerLabel: Label = null!;

    @property({ type: Node, tooltip: 'PowerTip：战力说明按钮（其上挂 cc.Button）' })
    powerTipBtn: Node = null!;

    @property({ type: sp.Skeleton, tooltip: 'HeroIcon/主角铁拳/spine：主角待机骨架' })
    heroSkeleton: sp.Skeleton = null!;

    @property({ type: Node, tooltip: 'Qipao：低等级攻击力气泡（定时显隐）' })
    qipao: Node = null!;

    @property({ type: Node, tooltip: 'BagBtnGem：宝石背包 / 装备分解入口（其上挂 cc.Button）' })
    gemEntry: Node = null!;

    @property({ type: Label, tooltip: 'BagBtnGem/title：入口文案' })
    gemEntryTitle: Label = null!;

    @property({ type: Node, tooltip: 'BagBtnCompose：一键合成 / 品质筛选（其上挂 cc.Button）' })
    composeBtn: Node = null!;

    @property({ type: Label, tooltip: 'BagBtnCompose/title：按钮文案' })
    composeTitle: Label = null!;

    @property({ type: Node, tooltip: 'BagBtnAll：部位筛选 / 全选（其上挂 cc.Button）' })
    filterBtn: Node = null!;

    @property({ type: Label, tooltip: 'BagBtnAll/title：按钮文案' })
    filterTitle: Label = null!;

    @property({ type: RedDot, tooltip: 'BagBtnCompose/com_rd：一键合成角标（分解模式里必须归零）' })
    composeBtnRedDot: RedDot = null!;

    private activeTab: RoleBagTabId | null = null;

    @property({ type: RoleBagTabGroup, tooltip: 'TabGroup：背包页签组（三个 RoleBagTabItem 挂在它下面）' })
    tabGroup: RoleBagTabGroup = null!;

    @property({ type: [RoleNavItem], tooltip: '左侧导航：NavHero … NavLeaderSkill' })
    navItems: RoleNavItem[] = [];

    @property({ type: [RoleEquipSlot], tooltip: '装备栏 6 格：Equip1 … Equip6（顺序即部位号）' })
    equipSlots: RoleEquipSlot[] = [];

    @property({ type: Node, tooltip: 'ForgeBtn：锻造入口（其上挂 cc.Button）' })
    forgeBtn: Node = null!;

    @property({ type: RedDot, tooltip: 'ForgeBtn/com_rd：锻造入口红点（口径同装备页签）' })
    forgeBtnRedDot: RedDot = null!;

    private revision = 0;
    private defaultHeroSkin: sp.SkeletonData | null = null;
    private port: IRoleUiPort | null = null;

    private gemHeaderHeight = 0;

    protected onLoad(): void {
        this.defaultHeroSkin = this.heroSkeleton.skeletonData;
        this.powerTipBtn.on(Button.EventType.CLICK, this.onPowerTip);
        this.gemEntry.on(Button.EventType.CLICK, this.onGemEntry);
        this.composeBtn.on(Button.EventType.CLICK, this.onCompose);
        this.filterBtn.on(Button.EventType.CLICK, this.onFilter);
        this.forgeBtn.on(Button.EventType.CLICK, this.onForge);
        this.gemHeaderHeight = this.gemEntry.getComponent(UITransform).height;
    }

    private onPowerTip = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.PowerTip });
    };

    private onGemEntry = (): void => {
        if (this.activeTab === 2) {
            if (this.port) void EquipDecomposePopup.open({ userData: { port: this.port } });
            return;
        }
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Bag, tab: 1 });
    };

    private onCompose = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Compose });
    };

    private onFilter = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.GemFilter });
    };

    private onForge = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Forge });
    };

    protected onEnable(): void {
        EventMgr.instance.emit(RoleEvent.PageActiveChanged, true);
    }

    selectBag(tab: RoleBagTabId): void {
        this.activeTab = tab;
        this.tabGroup.select(tab);
        this.applyBagChrome();
    }

    showBag(tab: RoleBagTabId, gemEquipId = 0, gemFilterName = '全部'): Promise<void> {
        this.filterTitle.string = gemFilterName;
        return this.bagPanelComp.show(tab, gemEquipId);
    }

    private applyBagChrome(): void {
        const tab = this.activeTab;
        const isGem = tab === 1;
        const isEquip = tab === 2;
        this.gemEntry.active = isEquip;
        this.composeBtn.active = isGem;
        this.filterBtn.active = isGem;
        if (isGem) {
            this.gemEntryTitle.string = ROLE_TEXTS.gemBagEntry;
            this.composeTitle.string = ROLE_TEXTS.gemCompose;
            this.filterTitle.string = ROLE_TEXTS.gemFilterAll;
        } else if (isEquip) {
            this.gemEntryTitle.string = ROLE_TEXTS.decomposeEntry;
        }
        this.bagPanelComp.setTopExtra(tab === 3 ? this.gemHeaderHeight : 0);
        this.updateComposeRedDot();
    }

    private updateComposeRedDot(value = readServerRedDot(CmdRedDotType.GEM_COMPOSE)): void {
        const visible = this.activeTab === 1;
        this.composeBtnRedDot.setRedDot(visible ? value : 0);
    }

    finishDecompose(result: IRoleDecomposeResult): Promise<void> {
        if (!this.isValid) return Promise.resolve();
        return this.bagPanelComp.finishDecompose(result);
    }

    private get alive(): boolean {
        return this.isValid && this.node.activeInHierarchy;
    }

    applyNavLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        for (const item of this.navItems) item.setFeatureLock(locks.get(item.navId)?.locked === true);
    }

    bindPort(port: IRoleUiPort): void {
        this.port = port;
        this.bagPanelComp.bindPort(port);
    }

    async renderSnapshot(snapshot: IRoleSnapshot): Promise<void> {        const port = this.port;
        if (!port) return;
        const rev = ++this.revision;

        this.powerLabel.string = formatPowerText(snapshot.power);

        this.playHeroIdle();

        await this.presentEquips(rev, port);
        if (!this.alive || rev !== this.revision) return;

        const gemComposeRedDot = readServerRedDot(CmdRedDotType.GEM_COMPOSE);
        this.tabGroup.item(1).setRedDot(gemComposeRedDot);
        this.updateComposeRedDot(gemComposeRedDot);
        this.refreshEquipRedDots(rev, port).catch(error => console.warn('[RolePage] 装备红点刷新失败', error));

        this.showQipao();
    }

    setHeroSkin(skin: sp.SkeletonData | null): void {
        const art = skin ?? this.defaultHeroSkin;
        if (this.heroSkeleton.skeletonData === art) return;
        this.heroSkeleton.skeletonData = art;
        this.playHeroIdle();
    }

    private playHeroIdle(retry = 1): void {
        if (this.heroSkeleton.setAnimation(0, ROLE_HERO_IDLE, true)) return;
        if (retry <= 0) return;
        this.scheduleOnce(() => this.playHeroIdle(retry - 1), 0);
    }

    protected onDisable(): void {
        this.revision += 1;
        EventMgr.instance.emit(RoleEvent.PageActiveChanged, false);
        this.bagPanelComp.hide();
        this.activeTab = null;
        this.composeBtnRedDot.setRedDot(0);
        this.forgeBtnRedDot.setRedDot(0);
        this.tabGroup.clearRedDots();
        for (const slot of this.equipSlots) slot.setRedDot(0);
        this.stopQipao();
    }

    private async refreshEquipRedDots(revision: number, port: IRoleUiPort): Promise<void> {
        const dots = await port.equipRedDots();
        if (!this.alive || revision !== this.revision) return;
        this.tabGroup.item(2).setRedDot(dots.any);
        this.forgeBtnRedDot.setRedDot(dots.any);
        for (let index = 0; index < this.equipSlots.length; index += 1) {
            this.equipSlots[index].setRedDot(dots.parts[index].any);
        }
    }

    private async presentEquips(revision: number, port: IRoleUiPort): Promise<void> {
        const slots = await Promise.all(port.equipParts().map(async data => {
            const entry = data.entry;
            if (!entry) return { data, icon: null, frame: null, gems: [], iconKey: '' };
            const [icon, frame, gems] = await Promise.all([
                loadRoleBagIcon(entry),
                loadRoleQualityFrame(entry.quality),
                Promise.all(data.sockets.map(socket => {
                    const gem = port.findGem(socket.gemId);
                    return gem ? loadRoleBagIcon(gem) : null;
                })),
            ]);
            return { data, icon, frame, gems, iconKey: entry.iconKey };
        }));
        if (!this.alive || revision !== this.revision) return;
        slots.forEach(({ data, icon, frame, gems, iconKey }, index) => {
            this.equipSlots[index].render(frame, icon, data.level, data.entry !== null, iconKey, data.entry?.rank ?? 0);
            this.equipSlots[index].renderGems(gems);
        });
    }

    private showQipao(): void {
        this.stopQipao();
        const port = this.port;
        if (!port || port.roleLevel() >= QIPAO_MAX_LEVEL) return;
        this.qipao.active = true;
        this.schedule(this.toggleQipao, QIPAO_INTERVAL_SECONDS);
    }

    private toggleQipao(): void {
        if (this.qipao.active) {
            this.qipao.active = false;
            return;
        }
        this.showQipao();
    }

    private stopQipao(): void {
        this.unschedule(this.toggleQipao);
        if (this.qipao?.isValid) this.qipao.active = false;
    }
}
