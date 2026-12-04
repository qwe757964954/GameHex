import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { GAME_AUDIO } from '../ResConst';
import { CommonTips } from '../common/CommonTips';
import { roleRepository } from './RoleRepository';
import { RoleEvent } from './RoleEvents';
import { getGemChange } from './RoleTable';
import { ROLE_TEXTS } from './RoleTexts';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame, loadGemDetailHeader, hasGemDetailHeader } from './RoleArtLoader';
import { type IRoleGemEntry, type IRoleGemGrowth, type IRoleGemSocket, type RoleGemChangeEvent, RoleGemChange } from './RoleTypes';
import { RoleGemSocketTile } from './RoleGemSocketTile';
import { RoleGemReplacePanel } from './RoleGemReplacePanel';
import { ROLE_THEME_COLORS } from './RoleTheme';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

export interface IRoleGemInfoPopupOpenParams {
    gemId: string;
    onlyShow?: boolean;
}

/** 宝石配置的 `equipId` 指向基础装备 resId；优先按部位名定位，避免高阶装备 resId 不同时找不到槽位。 */
const PART_ID_BY_NAME: Readonly<Record<string, number>> = {
    头盔: 1,
    胸甲: 2,
    武器: 3,
    护腿: 4,
    护腕: 5,
    靴子: 6,
};

const LOCKED_TINT = ROLE_THEME_COLORS.gemLockedTint;
const UNLOCKED_TINT = ROLE_THEME_COLORS.white;

/**
 * 宝石详情弹窗（蓝湖「宝石镶嵌」版）。
 *
 * 左侧 316×475 道具信息卡：品质色头部（白品质不铺色板）放品质底 + 宝石图标 + 名称 / 数量，
 * 正文「宝石效果」，底部单颗金色「镶嵌」；右上角锁形按钮。
 * 右侧 322×460 孔位列表：有宝石显示图标 + 效果 + 行内「镶嵌」，空槽显示加号 + 「点击镶嵌宝石」。
 *
 * 行点击：非当前宝石 → 切换查看；当前宝石 → 卸下确认；空槽 → 把当前宝石镶入。
 * 行内「镶嵌」：把当前宝石镶进该孔，已有宝石时二次确认替换。
 */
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
    private refreshRevision = 0;

    protected onInit(): void {
        this.bindEvents();
    }

    protected async onOpen(
        params?: IPopupOpenParams<IRoleGemInfoPopupOpenParams> | IRoleGemInfoPopupOpenParams,
    ): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as
            IRoleGemInfoPopupOpenParams | undefined;
        if (!data?.gemId) {
            this.close();
            return;
        }
        this.currentGemId = data.gemId;
        this.downBusy = false;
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
        const context = this.popupOpenContext;
        if (!context) return;
        const revision = ++this.refreshRevision;
        let gem = roleRepository.findGem(this.currentGemId);
        if (!gem) {
            // 奖励格 / 邮件等入口可能早于角色页首屏：`describeGem` 要等一次快照加载才就绪，
            // 直接渲染会停在空白。补一次快照（幂等）后再解析；仍失败就关窗，不留白板。
            try {
                await roleRepository.load();
            } catch (error) {
                console.warn('[RoleGemInfoPopup] 宝石数据加载失败', error);
            }
            if (context.cancelled || revision !== this.refreshRevision) return;
            gem = roleRepository.findGem(this.currentGemId);
        }
        this.currentGem = gem;
        if (!gem) {
            FW.showTip(ROLE_TEXTS.gemDataLoading);
            this.close();
            return;
        }

        const skillId = gem.skillId ?? 0;
        const [growth, filters, skillName] = await Promise.all([
            roleRepository.gemGrowth(this.currentGemId),
            roleRepository.gemFilters(),
            skillId > 0
                ? roleRepository.gemSkillName(skillId).catch(() => '')
                : Promise.resolve(''),
        ]);
        if (context.cancelled || revision !== this.refreshRevision) return;

        this.currentGrowth = growth;
        this.currentSkillName = skillName;
        this.currentPartName = filters.find(filter => filter.id === gem.equipId)?.name || '通用';
        const parts = roleRepository.equipParts();
        const partId = PART_ID_BY_NAME[this.currentPartName] ?? 0;
        const part = (partId > 0 ? parts.find(item => item.partId === partId) : undefined)
            ?? parts.find(item => item.sockets.some(socket => socket.equipId === gem.equipId));
        this.currentSockets = part?.sockets ?? [];
        this.renderView();
    }

    private renderView(): void {
        const gem = this.currentGem;
        if (!gem) return;

        this.nameLabel.string = gem.name;
        // 半角冒号：系统字体（宋体一类）的全角「：」字身靠左、右侧空半格，和数字之间会拉开一大截；
        // 半角「:」左右留白均匀，视觉上才居中。
        this.subLabel.string = `数量:${gem.count}`;
        this.effectTitleLabel.string = '宝石效果';

        const lines = [gem.desc || '暂无效果说明'];
        if (this.currentSkillName) lines.push(ROLE_TEXTS.gemSkill(this.currentSkillName));
        const pending = this.currentGrowth?.pendingAttribute;
        if (pending) lines.push(`待保存属性：${pending}`);
        this.effectLabel.string = lines.join('\n');

        for (let i = 0; i < this.socketTiles.length; i++) {
            this.socketTiles[i].setData(
                this.currentSockets[i] ?? null,
                socket => this.onSocketClick(socket),
                gem.gemId,
                socket => this.onSocketInlayClick(socket),
            );
        }

        this.iconFrame.node.active = true;
        this.iconSprite.node.active = true;
        this.iconSprite.spriteFrame = null;
        void loadRoleQualityFrame(gem.quality || 1).then(frame => {
            if (this.isValid && frame) this.iconFrame.spriteFrame = frame;
        });
        if (gem.iconKey) {
            void loadRoleBagIconSprite(RoleBagArtKind.Gem, gem.iconKey).then(frame => {
                if (this.isValid && frame) this.iconSprite.spriteFrame = frame;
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

        const isLocked = this.currentGrowth?.lock === 1;
        if (this.lockIconSprite) this.lockIconSprite.color = isLocked ? LOCKED_TINT : UNLOCKED_TINT;
        if (this.btnOnLabel) this.btnOnLabel.string = gem.equipped ? '已镶嵌' : '镶嵌';
        if (this.btnOn) this.btnOn.interactable = !gem.equipped;

        this.hideReplacePanel();
    }

    /** 成功镶嵌和替换共用升级成功音效。 */
    private playInlaidSound(): void {
        FW.playSound(GAME_AUDIO.upgradeSuccess);
    }

    private async onLockClick(): Promise<void> {
        if (!this.currentGem) return;
        const isLocked = this.currentGrowth?.lock === 1;
        const targetLock = isLocked ? 0 : 1;

        if (isLocked && this.currentGem.equipped) {
            FW.showTip(ROLE_TEXTS.gemUnlockWorn);
        }

        const status = await roleRepository.requestGrowth('CmdGemLockReqMsg', {
            id: this.currentGem.gemId,
            lock: targetLock,
        }, this);

        if (status === NetRequestStatus.Ok) {
            FW.showTip(targetLock === 1 ? '宝石已锁定' : '宝石已解锁');
            EventMgr.instance.emit(RoleEvent.GemChanged);
            await this.refresh();
        }
    }

    private async onInlayClick(): Promise<void> {
        const gem = this.currentGem;
        if (!gem || gem.equipped || this.downBusy) return;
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

    /** 空槽点击 / 行内镶嵌共用：把当前查看的宝石镶进指定孔位（空槽由服务端落到第一个空位）。 */
    private async inlayInto(socket: IRoleGemSocket): Promise<void> {
        const gem = this.currentGem;
        if (!gem || this.downBusy) return;
        if (gem.equipped) {
            FW.showTip('该宝石已镶嵌');
            return;
        }
        const change = getGemChange(this.currentSockets, socket, gem);
        if (!change) {
            FW.showTip(ROLE_TEXTS.gemInvalid);
            return;
        }
        this.downBusy = true;
        try {
            const status = await roleRepository.changeGem(change, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) FW.showTip(status === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed);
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

    /** 行内「镶嵌」：这一孔已有别的宝石时先确认替换。 */
    private onSocketInlayClick(socket: IRoleGemSocket): void {
        const gem = this.currentGem;
        if (!gem || this.downBusy) return;
        if (socket.gemId === gem.gemId) {
            FW.showTip('该宝石已镶嵌');
            return;
        }
        if (!socket.gemId) {
            void this.inlayInto(socket);
            return;
        }
        const old = roleRepository.findGem(socket.gemId);
        void CommonTips.open({
            userData: {
                title: '替换宝石',
                content: `第 ${socket.order} 孔已有「${old?.name ?? '宝石'}」，确定用「${gem.name}」替换？`,
                sureText: '替换',
                onSure: () => { void this.replaceSocket(socket); },
            },
        });
    }

    private async replaceSocket(socket: IRoleGemSocket): Promise<void> {
        const gem = this.currentGem;
        if (!gem || this.downBusy) return;
        this.downBusy = true;
        try {
            const status = await roleRepository.changeGem({
                kind: RoleGemChange.Replace,
                payload: {
                    equipId: socket.equipId,
                    page: socket.page,
                    order: socket.order,
                    id: gem.gemId,
                },
            }, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) FW.showTip(status === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed);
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
                gem: socket.gemId ? roleRepository.findGem(socket.gemId) : null,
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
        const context = this.popupOpenContext;
        const gem = this.currentGem;
        if (!context || context.cancelled || !gem || this.downBusy) return;
        this.downBusy = true;
        this.replacePanel.setSubmitting(true);
        try {
            const status = await roleRepository.changeGem({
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
            }
        } finally {
            if (!context.cancelled) {
                this.downBusy = false;
                this.replacePanel.setSubmitting(false);
            }
        }
    }

    /**
     * 点击孔位行：
     * - 空槽 → 把当前查看的宝石镶进该部位；
     * - 非当前查看的宝石 → 切成查看对象（左栏详情跟随，右栏该行暖金高亮）；
     * - 当前查看的宝石 → 二次确认后按 `CmdGemDownReqMsg` 卸下。
     *
     * 镶嵌 / 卸下请求进行中不接切换，避免请求回来时详情已被换掉。
     */
    private onSocketClick(socket: IRoleGemSocket): void {
        if (this.downBusy) return;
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
        // 用统一入口生成卸下参数：槽位若已被刷新掉（换页/换装），这里直接判无效，不发请求。
        const change = getGemChange(this.currentSockets, socket, null);
        if (!change) {
            FW.showTip(ROLE_TEXTS.gemInvalid);
            return;
        }
        const gem = roleRepository.findGem(socket.gemId);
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
        this.downBusy = true;
        try {
            const status = await roleRepository.changeGem(change, this);
            if (status !== NetRequestStatus.Ok) {
                if (this.isValid) {
                    FW.showTip(status === NetRequestStatus.Offline ? ROLE_TEXTS.offline : ROLE_TEXTS.failed);
                }
                return;
            }
            // 与「装备详情·清空方案」同一口径：先重新解析孔位，再让角色页跟着刷新。
            await roleRepository.load();
            EventMgr.instance.emit(RoleEvent.GemChanged);
            if (!this.isValid || !this.isPopupOpen) return;
            FW.showTip(ROLE_TEXTS.gemChanged);
            await this.refresh();
        } finally {
            this.downBusy = false;
        }
    }
}
