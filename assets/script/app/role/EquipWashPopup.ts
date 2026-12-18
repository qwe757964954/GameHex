import { _decorator, Button, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { roleRequestTip } from './RoleActions';
import type { IRoleUiPort } from './RoleUiPort';
import { RoleEvent } from './RoleEvents';
import { ROLE_TEXTS } from './RoleTexts';
import { EquipWashAttrItem } from './EquipWashAttrItem';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

export interface IEquipWashPopupOpenParams {
    port: IRoleUiPort;
    equipId: number;
    name: string;
    rank: number;
    level: number;
    oldEffects: readonly string[];
    washValues: readonly number[];
    newEffectIds: readonly number[];
}

@ccclass('EquipWashPopup')
export class EquipWashPopup extends PopupBase {
    static prefabPath = 'ui/Role/EquipWash';

    @property({ type: Node, tooltip: '弹窗主背景板（点击外部空白关闭）' })
    popBg: Node = null!;

    @property({ type: Button, tooltip: '关闭弹窗按钮' })
    closeBtn: Button = null!;

    @property({ type: Label, tooltip: '装备名称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '品质文字' })
    qualityLabel: Label = null!;

    @property({ type: Label, tooltip: '等级文字' })
    lvLabel: Label = null!;

    @property({ type: Node, tooltip: '原属性面板' })
    nowPanel: Node = null!;

    @property({ type: [EquipWashAttrItem], tooltip: '洗练前词条行（4 行，按顺序填）' })
    nowAttrItems: EquipWashAttrItem[] = [];

    @property({ type: Node, tooltip: '新属性面板' })
    nextPanel: Node = null!;

    @property({ type: [EquipWashAttrItem], tooltip: '洗练后词条行（4 行，按顺序填）' })
    nextAttrItems: EquipWashAttrItem[] = [];

    @property({ type: Button, tooltip: '确认替换按钮' })
    washBtn: Button = null!;

    @property({ type: Button, tooltip: '放弃保留按钮' })
    cancelBtn: Button = null!;

    private equipId = 0;
    private oldEffects: readonly string[] = [];
    private newEffects: readonly string[] = [];
    private port: IRoleUiPort | null = null;
    private pending = false;

    protected onInit(): void {
        this.bindEvents();
    }

    protected async onOpen(params?: IPopupOpenParams<IEquipWashPopupOpenParams> | IEquipWashPopupOpenParams): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as IEquipWashPopupOpenParams | undefined;
        if (!data?.port) return;
        this.port = data.port;
        this.pending = false;
        this.equipId = data.equipId;
        this.oldEffects = data.oldEffects;

        this.contentNodes = [this.popBg];

        this.nameLabel.string = data.name;
        this.qualityLabel.string = `${data.rank}阶`;
        this.lvLabel.string = data.level > 0 ? `Lv.${data.level}` : '';

        const context = this.popupOpenContext;
        const effects = await data.port.equipmentWashAttributes(data.newEffectIds, data.washValues);
        if (!context || context.cancelled) return;
        this.newEffects = effects;
        this.renderAttributeLists();
    }

    private bindEvents(): void {
        this.closeBtn.node.on(Button.EventType.CLICK, this.onCancelClick, this);
        this.washBtn.node.on(Button.EventType.CLICK, this.onConfirmClick, this);
        this.cancelBtn.node.on(Button.EventType.CLICK, this.onCancelClick, this);
    }

    private renderAttributeLists(): void {
        this.renderRows(this.nowAttrItems, this.oldEffects);
        this.renderRows(this.nextAttrItems, this.newEffects);
    }

    private renderRows(items: readonly EquipWashAttrItem[], effects: readonly string[]): void {
        for (let i = 0; i < items.length; i++) {
            items[i].setEffect(effects[i] ?? '');
        }
    }

    private onConfirmClick(): void {
        void this.submitWashConfirm(true);
    }

    private onCancelClick(): void {
        void this.submitWashConfirm(false);
    }

    protected canCloseOnBlank(): boolean {
        if (!this.pending) void this.submitWashConfirm(false);
        return false;
    }

    private setPending(pending: boolean): void {
        this.pending = pending;
        this.closeBtn.interactable = !pending;
        this.washBtn.interactable = !pending;
        this.cancelBtn.interactable = !pending;
    }

    private async submitWashConfirm(change: boolean): Promise<void> {
        const port = this.port;
        if (!port || this.pending) return;
        this.setPending(true);
        try {
            const status = await port.confirmEquipWash(this.equipId, change, this);
            if (!this.isValid || !this.isPopupOpen) return;
            if (status !== NetRequestStatus.Ok) {
                FW.showTip(roleRequestTip(status));
                return;
            }
            FW.showTip(change ? ROLE_TEXTS.equipApplyWash : ROLE_TEXTS.equipKeepWash);
            if (change) EventMgr.instance.emit(RoleEvent.WashConfirmed, this.equipId);
            this.close();
        } finally {
            if (this.isValid) this.setPending(false);
        }
    }
}
