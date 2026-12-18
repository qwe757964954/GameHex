import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { GAME_AUDIO } from '../ResConst';
import { CommonTips } from '../common/CommonTips';
import { gemLockTransition, roleRequestTip } from './RoleActions';
import { RoleEvent } from './RoleEvents';
import { getGemChange } from './RoleTable';
import { ROLE_TEXTS, rolePartIdByName } from './RoleTexts';
import type { IRoleUiPort } from './RoleUiPort';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame, loadGemDetailHeader, hasGemDetailHeader } from './RoleArtLoader';
import { type IRoleGemEntry, type IRoleGemGrowth, type IRoleGemSocket, type RoleGemChangeEvent, RoleGemChange } from './RoleTypes';
import { RoleGemSocketTile } from './RoleGemSocketTile';
import { RoleGemReplacePanel } from './RoleGemReplacePanel';
import { ROLE_THEME_COLORS } from './RoleTheme';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

export interface IRoleGemInfoPopupOpenParams {
    gemId: string;
    onlyShow?: boolean;
    port: IRoleUiPort;
}

const LOCKED_TINT = ROLE_THEME_COLORS.gemLockedTint;
const UNLOCKED_TINT = ROLE_THEME_COLORS.white;

@ccclass('RoleGemInfoPopup')
export class RoleGemInfoPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleGemInfoPopup';

    @property({ type: Node, tooltip: '弹窗内容面板（点击外部空白关闭）' })
    popBg: Node = null!;

    @property({ type: Label, tooltip: '宝石名称' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: '头部品质底板（按宝石品质换色）' })
    qualityHeaderSprite: Sprite = null!;

    @property({ type: Sprite, tooltip: '头部品质底' })
    iconFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: '宝石图标' })
    iconSprite: Sprite = null!;

    @property({ type: Label, tooltip: '「宝石效果」标题' })
    effectTitleLabel: Label = null!;

    @property({ type: Label, tooltip: '数量' })
    subLabel: Label = null!;

    @property({ type: Label, tooltip: '宝石效果主文案' })
    effectLabel: Label = null!;

    @property({ type: [RoleGemSocketTile], tooltip: '5 个孔位行' })
    socketTiles: RoleGemSocketTile[] = [];

    @property({ type: Button, tooltip: '锁定按钮（右上角锁形图标）' })
    btnLock: Button = null!;

    @property({ type: Sprite, tooltip: '锁定图标' })
    lockIconSprite: Sprite = null!;

    @property({ type: Button, tooltip: '镶嵌按钮' })
    btnOn: Button = null!;

    @property({ type: Label, tooltip: '镶嵌按钮文字' })
    btnOnLabel: Label = null!;

    @property({ type: RoleGemReplacePanel, tooltip: '替换孔位选择面板' })
    replacePanel: RoleGemReplacePanel = null!;

    @property({ type: Node, tooltip: '替换面板和遮罩的根节点' })
    replaceRoot: Node = null!;

    @property({ type: Button, tooltip: '点击空白关闭替换面板' })
    replaceMask: Button = null!;

    private currentGemId = '';
    private currentGem: IRoleGemEntry | null = null;
    private currentGrowth: IRoleGemGrowth | null = null;
    private currentPartName = '通用';
    private currentSkillName = '';
    private currentSockets: readonly IRoleGemSocket[] = [];
    private downBusy = false;
    private lockBusy = false;
    private readOnly = false;
    private port: IRoleUiPort | null = null;
    private refreshRevision = 0;

    protected onInit(): void {
        this.bindEvents();
    }

    protected async onOpen(
        params?: IPopupOpenParams<IRoleGemInfoPopupOpenParams> | IRoleGemInfoPopupOpenParams,
    ): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as
            IRoleGemInfoPopupOpenParams | undefined;
        if (!data?.gemId || !data.port) {
            this.close();
            return;
        }
        this.port = data.port;
        this.readOnly = data.onlyShow === true;
        this.currentGemId = data.gemId;
        this.downBusy = false;
        this.lockBusy = false;
        this.contentNodes = [this.popBg];
        await this.refresh();
    }

    protected onClose(): void {
        this.hideReplacePanel();
    }

    private bindEvents(): void {
        this.btnLock.node.on(Button.EventType.CLICK, this.onLockClick, this);
        this.btnOn.node.on(Button.EventType.CLICK, this.onInlayClick, this);

        this.replaceMask.node.on(Button.EventType.CLICK, this.hideReplacePanel, this);
        this.replacePanel.closeButton.node.on(Button.EventType.CLICK, this.hideReplacePanel, this);
        this.replacePanel.confirmButton.node.on(Button.EventType.CLICK, this.onReplaceConfirmClick, this);
    }

    public async refresh(): Promise<void> {
        const port = this.port;
        const context = this.popupOpenContext;
        if (!port || !context) return;
        const revision = ++this.refreshRevision;
        let gem = port.findGem(this.currentGemId);
        if (!gem) {
            try {
                await port.load(this);
            } catch (error) {
                console.warn('[RoleGemInfoPopup] 宝石数据加载失败', error);
            }
            if (context.cancelled || revision !== this.refreshRevision) return;
            gem = port.findGem(this.currentGemId);
        }
        this.currentGem = gem;
        if (!gem) {
            FW.showTip(ROLE_TEXTS.gemDataLoading);
            this.close();
            return;
        }

        const skillId = gem.skillId ?? 0;
        const [growth, filters, skillName] = await Promise.all([
            port.gemGrowth(this.currentGemId),
            port.gemFilters(),
            skillId > 0
                ? port.gemSkillName(skillId).catch(() => '')
                : Promise.resolve(''),
        ]);
        if (context.cancelled || revision !== this.refreshRevision) return;

        this.currentGrowth = growth;
        this.currentSkillName = skillName;
        this.currentPartName = filters.find(filter => filter.id === gem.equipId)?.name || ROLE_TEXTS.gemGenericPart;
        const parts = port.equipParts();
        const partId = rolePartIdByName(this.currentPartName);
        const part = (partId > 0 ? parts.find(item => item.partId === partId) : undefined)
            ?? parts.find(item => item.sockets.some(socket => socket.equipId === gem.equipId));
        this.currentSockets = part?.sockets ?? [];
        this.renderView();
    }

    private renderView(): void {
        const gem = this.currentGem;
        const port = this.port;
        if (!gem || !port) return;

        this.nameLabel.string = gem.name;
        this.subLabel.string = ROLE_TEXTS.gemCountLine(gem.count);
        this.effectTitleLabel.string = ROLE_TEXTS.gemDescTitle;

        const lines = [gem.desc || ROLE_TEXTS.gemNoEffect];
        if (this.currentSkillName) lines.push(ROLE_TEXTS.gemSkill(this.currentSkillName));
        const pending = this.currentGrowth?.pendingAttribute;
        if (pending) lines.push(ROLE_TEXTS.gemPendingAttribute(pending));
        this.effectLabel.string = lines.join('\n');

        for (let i = 0; i < this.socketTiles.length; i++) {
            this.socketTiles[i].setData(
                this.currentSockets[i] ?? null,
                this.readOnly ? undefined : socket => this.onSocketClick(socket),
                gem.gemId,
                this.readOnly ? undefined : socket => this.onSocketInlayClick(socket),
                port.findGem,
            );
        }

        const gemId = gem.gemId;
        this.iconFrame.node.active = true;
        this.iconSprite.node.active = true;
        this.iconSprite.spriteFrame = null;
        void loadRoleQualityFrame(gem.quality || 1).then(frame => {
            if (this.isValid && frame && this.currentGem?.gemId === gemId) this.iconFrame.spriteFrame = frame;
        });
        if (gem.iconKey) {
            void loadRoleBagIconSprite(RoleBagArtKind.Gem, gem.iconKey).then(frame => {
                if (this.isValid && frame && this.currentGem?.gemId === gemId) this.iconSprite.spriteFrame = frame;
            });
        }

        const hasHeader = hasGemDetailHeader(gem.quality);
        if (this.qualityHeaderSprite) {
            this.qualityHeaderSprite.node.active = hasHeader;
            this.qualityHeaderSprite.spriteFrame = null;
            if (hasHeader) {
                const headerGemId = gem.gemId;
                void loadGemDetailHeader(gem.quality).then(frame => {
                    if (this.isValid && frame && this.currentGem?.gemId === headerGemId) {
                        this.qualityHeaderSprite.spriteFrame = frame;
                    }
                });
            }
        }

        const transition = gemLockTransition(this.currentGrowth?.lock ?? 0);
        if (this.lockIconSprite) this.lockIconSprite.color = transition.locked ? LOCKED_TINT : UNLOCKED_TINT;
        this.btnLock.node.active = !this.readOnly;
        this.btnLock.interactable = !this.readOnly && !this.lockBusy;
        this.btnOn.node.active = !this.readOnly;
        if (this.btnOnLabel) this.btnOnLabel.string = gem.equipped ? ROLE_TEXTS.gemEquippedLabel : ROLE_TEXTS.gemOn;
        if (this.btnOn) this.btnOn.interactable = !this.readOnly && !gem.equipped;

        this.hideReplacePanel();
    }

    private playInlaidSound(): void {
        FW.playSound(GAME_AUDIO.upgradeSuccess);
    }

    private async onLockClick(): Promise<void> {
        const port = this.port;
        const gem = this.currentGem;
        if (!port || !gem || this.readOnly || this.lockBusy) return;
        const transition = gemLockTransition(this.currentGrowth?.lock ?? 0);
        if (transition.confirmWorn) {
            void CommonTips.open({
                userData: {
                    title: ROLE_TEXTS.gemUnlock,
                    content: ROLE_TEXTS.gemUnlockWorn,
                    sureText: ROLE_TEXTS.gemUnlock,
                    onSure: () => { void this.applyGemLock(transition.targetLock); },
                },
            });
            return;
        }
        await this.applyGemLock(transition.targetLock);
    }

    private async applyGemLock(targetLock: number): Promise<void> {
        const port = this.port;
        const gem = this.currentGem;
        if (!port || !gem || this.lockBusy) return;
        this.lockBusy = true;
        this.btnLock.interactable = false;
        try {
            const status = await port.requestGemLock(gem.gemId, targetLock, this);
            if (!this.isValid || !this.isPopupOpen) return;
            if (status !== NetRequestStatus.Ok) {
                FW.showTip(roleRequestTip(status));
                return;
            }
            FW.showTip(targetLock === 1 ? '宝石已锁定' : '宝石已解锁');
            EventMgr.instance.emit(RoleEvent.GemChanged);
            await this.refresh();
        } finally {
            if (this.isValid) {
                this.lockBusy = false;
                this.btnLock.interactable = !this.readOnly;
            }
        }
    }

    private async onInlayClick(): Promise<void> {
        const gem = this.currentGem;
        if (!gem || gem.equipped || this.downBusy || this.readOnly) return;
        if (!this.currentSockets.length) {
            FW.showTip(ROLE_TEXTS.gemUnavailable);
            return;
        }

        const emptySocket = this.currentSockets.find(socket => !socket.gemId);
        if (emptySocket) {
            await this.inlayInto(emptySocket);
            return;
        }

        this.showReplacePanel(this.currentSockets);
    }

    private async inlayInto(socket: IRoleGemSocket): Promise<void> {
        const port = this.port;
        const gem = this.currentGem;
        if (!port || !gem || this.downBusy || this.readOnly) return;
        if (gem.equipped) {
            FW.showTip(ROLE_TEXTS.gemInlaid);
            return;
        }
        const change = getGemChange(this.currentSockets, socket, gem);
        if (!change) {
            FW.showTip(ROLE_TEXTS.gemInvalid);
            return;
        }
        this.downBusy = true;
        try {
            const status = await port.changeGem(change, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) FW.showTip(roleRequestTip(status));
                return;
            }
            FW.showTip(ROLE_TEXTS.gemChanged);
            this.playInlaidSound();
            EventMgr.instance.emit(RoleEvent.GemChanged);
            this.close();
        } finally {
            this.downBusy = false;
        }
    }

    private onSocketInlayClick(socket: IRoleGemSocket): void {
        const gem = this.currentGem;
        if (!gem || this.downBusy || this.readOnly) return;
        if (socket.gemId === gem.gemId) {
            FW.showTip(ROLE_TEXTS.gemInlaid);
            return;
        }
        if (!socket.gemId) {
            void this.inlayInto(socket);
            return;
        }
        const old = this.port?.findGem(socket.gemId);
        void CommonTips.open({
            userData: {
                title: ROLE_TEXTS.gemReplacePanelTitle,
                content: `第 ${socket.order} 孔已有「${old?.name ?? '宝石'}」，确定用「${gem.name}」替换？`,
                sureText: ROLE_TEXTS.gemReplaceConfirm,
                onSure: () => { void this.replaceSocket(socket); },
            },
        });
    }

    private async replaceSocket(socket: IRoleGemSocket): Promise<void> {
        const port = this.port;
        const gem = this.currentGem;
        if (!port || !gem || this.downBusy || this.readOnly) return;
        this.downBusy = true;
        try {
            const status = await port.changeGem({
                kind: RoleGemChange.Replace,
                payload: {
                    equipId: socket.equipId,
                    page: socket.page,
                    order: socket.order,
                    id: gem.gemId,
                },
            }, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) FW.showTip(roleRequestTip(status));
                return;
            }
            FW.showTip(ROLE_TEXTS.gemChanged);
            this.playInlaidSound();
            EventMgr.instance.emit(RoleEvent.GemChanged);
            this.close();
        } finally {
            this.downBusy = false;
        }
    }

    private showReplacePanel(sockets: readonly IRoleGemSocket[]): void {
        const gem = this.currentGem;
        if (!gem || !sockets.length) {
            FW.showTip(ROLE_TEXTS.gemInvalid);
            return;
        }
        this.replacePanel.render({
            options: sockets.map(socket => ({
                socket,
                gem: socket.gemId ? this.port?.findGem(socket.gemId) ?? null : null,
            })),
            incoming: gem,
            partName: this.currentPartName,
        });
        this.replaceRoot.active = true;
    }

    private hideReplacePanel(): void {
        this.replaceRoot.active = false;
        this.replacePanel.clear();
    }

    private onReplaceConfirmClick(): void {
        const socket = this.replacePanel.selectedSocket;
        if (socket) void this.executeReplace(socket);
    }

    private async executeReplace(socket: IRoleGemSocket): Promise<void> {
        const port = this.port;
        const context = this.popupOpenContext;
        const gem = this.currentGem;
        if (!port || !context || context.cancelled || !gem || this.downBusy || this.readOnly) return;
        this.downBusy = true;
        this.replacePanel.setSubmitting(true);
        try {
            const status = await port.changeGem({
                kind: RoleGemChange.Replace,
                payload: {
                    equipId: socket.equipId,
                    page: socket.page,
                    order: socket.order,
                    id: gem.gemId,
                },
            }, this);
            if (context.cancelled) return;

            if (status === NetRequestStatus.Ok) {
                FW.showTip(ROLE_TEXTS.gemChanged);
                this.playInlaidSound();
                EventMgr.instance.emit(RoleEvent.GemChanged);
                this.close();
            } else {
                FW.showTip(roleRequestTip(status));
            }
        } finally {
            if (!context.cancelled) {
                this.downBusy = false;
                this.replacePanel.setSubmitting(false);
            }
        }
    }

    private onSocketClick(socket: IRoleGemSocket): void {
        if (this.downBusy || this.readOnly) return;
        if (!socket.gemId) {
            void this.inlayInto(socket);
            return;
        }
        if (socket.gemId !== this.currentGemId) {
            this.currentGemId = socket.gemId;
            this.hideReplacePanel();
            void this.refresh();
            return;
        }
        const change = getGemChange(this.currentSockets, socket, null);
        if (!change) {
            FW.showTip(ROLE_TEXTS.gemInvalid);
            return;
        }
        const gem = this.port?.findGem(socket.gemId);
        const gemName = gem ? gem.name : ROLE_TEXTS.gemUnknown(socket.gemId);
        void CommonTips.open({
            userData: {
                title: gemName,
                content: [gem ? gem.desc : '', ROLE_TEXTS.gemDownPrompt].filter(Boolean).join('\n'),
                sureText: ROLE_TEXTS.gemDown,
                onSure: () => { void this.downSocketGem(change); },
            },
        });
    }

    private async downSocketGem(change: RoleGemChangeEvent): Promise<void> {
        const port = this.port;
        if (!port || this.downBusy || this.readOnly) return;
        this.downBusy = true;
        try {
            const status = await port.changeGem(change, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) FW.showTip(roleRequestTip(status));
                return;
            }
            await port.load(this);
            EventMgr.instance.emit(RoleEvent.GemChanged);
            if (!this.isValid || !this.isPopupOpen) return;
            FW.showTip(ROLE_TEXTS.gemChanged);
            await this.refresh();
        } finally {
            this.downBusy = false;
        }
    }
}
