import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame } from './RoleArtLoader';
import { ROLE_TEXTS } from './RoleTexts';
import type { IRoleGemEntry, IRoleGemSocket } from './RoleTypes';

const { ccclass, property } = _decorator;

@ccclass('RoleEquipGemItem')
export class RoleEquipGemItem extends Component {
    @property({ type: Button, tooltip: '整行点击触发镶嵌 / 替换' })
    rowButton: Button = null!;

    @property({ type: Sprite, tooltip: '品质底' })
    qualitySprite: Sprite = null!;

    @property({ type: Sprite, tooltip: '宝石图标' })
    gemSprite: Sprite = null!;

    @property({ type: Node, tooltip: '空槽虚线圆环' })
    emptyRing: Node = null!;

    @property({ type: Label, tooltip: '槽位序号角标文字（1~5）' })
    orderLabel: Label = null!;

    @property({ type: Label, tooltip: '插槽标题 / 宝石名称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '空槽提示 / 属性摘要' })
    attrLabel: Label = null!;

    @property({ type: Button, tooltip: '镶嵌 / 替换按钮' })
    actionButton: Button = null!;

    @property({ type: Label, tooltip: '镶嵌 / 替换按钮文字' })
    actionLabel: Label = null!;

    private currentSocket: IRoleGemSocket | null = null;
    private actionCallback: (socket: IRoleGemSocket) => void = null!;
    private findGem: ((id: string) => IRoleGemEntry | null) | null = null;
    private renderRevision = 0;

    protected onLoad(): void {
        this.actionButton.node.on(Button.EventType.CLICK, this.onActionClick, this);
        this.rowButton.node.on(Button.EventType.CLICK, this.onActionClick, this);
    }

    public setData(
        socket: IRoleGemSocket | null | undefined,
        onAction: (socket: IRoleGemSocket) => void,
        slotOrder = 1,
        findGem?: (id: string) => IRoleGemEntry | null,
    ): void {
        const revision = ++this.renderRevision;
        this.currentSocket = socket ?? null;
        this.actionCallback = onAction;
        this.findGem = findGem ?? null;
        this.node.active = true;

        const order = socket?.order || slotOrder;
        this.orderLabel.string = String(order);
        this.rowButton.interactable = !!socket;

        const gem = socket?.gemId ? this.findGem?.(socket.gemId) ?? null : null;
        if (!gem) {
            this.renderEmpty(order, !!socket);
            return;
        }

        this.renderGem(gem);
        void this.loadGemArt(gem, revision);
    }

    private renderEmpty(order: number, showAction: boolean): void {
        this.qualitySprite.node.active = false;
        this.qualitySprite.spriteFrame = null;
        this.gemSprite.node.active = false;
        this.gemSprite.spriteFrame = null;
        this.emptyRing.active = true;
        this.nameLabel.string = ROLE_TEXTS.gemSlotTitle(order);
        this.attrLabel.string = ROLE_TEXTS.gemSlotEmptyHint;
        this.actionButton.node.active = showAction;
        this.actionLabel.string = ROLE_TEXTS.gemOn;
    }

    private renderGem(gem: IRoleGemEntry): void {
        this.qualitySprite.node.active = true;
        this.qualitySprite.spriteFrame = null;
        this.gemSprite.node.active = true;
        this.gemSprite.spriteFrame = null;
        this.emptyRing.active = false;
        this.nameLabel.string = gem.name;
        this.attrLabel.string = gem.desc;
        this.actionButton.node.active = true;
        this.actionLabel.string = ROLE_TEXTS.gemReplace;
    }

    private async loadGemArt(gem: IRoleGemEntry, revision: number): Promise<void> {
        const [quality, icon] = await Promise.all([
            loadRoleQualityFrame(gem.quality),
            gem.iconKey ? loadRoleBagIconSprite(RoleBagArtKind.Gem, gem.iconKey) : Promise.resolve(null),
        ]);
        if (!this.isValid || revision !== this.renderRevision) return;
        if (quality) this.qualitySprite.spriteFrame = quality;
        if (icon) this.gemSprite.spriteFrame = icon;
    }

    private onActionClick(): void {
        if (this.currentSocket) {
            this.actionCallback(this.currentSocket);
        }
    }
}
