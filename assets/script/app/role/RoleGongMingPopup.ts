import { _decorator, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason, type IPopupOpenParams } from '../../framework/ui/PopupDef';
import { roleQualityName } from './RoleTexts';
import type { IRoleUiPort } from './RoleUiPort';

const { ccclass, property } = _decorator;

interface IGongMingTier {
    quality: number;
    addDamagePer: number;
}

export interface IRoleGongMingOpenParams {
    port: IRoleUiPort;
}

const GONG_MING_DAMAGE_PER: readonly number[] = [3, 6, 9, 12, 15, 18, 21];

@ccclass('RoleGongMingPopup')
export class RoleGongMingPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleGongMing';

    @property({ type: Node, tooltip: '弹窗主面板' })
    popupPanel: Node = null!;

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Label, tooltip: '当前共鸣标题' })
    nowTitle: Label = null!;

    @property({ type: Label, tooltip: '当前共鸣属性' })
    nowAttr: Label = null!;

    @property({ type: Node, tooltip: '当前共鸣角标' })
    nowMarker: Node = null!;

    @property({ type: Label, tooltip: '下一阶共鸣标题' })
    nextTitle: Label = null!;

    @property({ type: Label, tooltip: '下一阶共鸣属性' })
    nextAttr: Label = null!;

    @property({ type: Node, tooltip: '下一阶共鸣角标' })
    nextMarker: Node = null!;

    private port: IRoleUiPort | null = null;

    protected onInit(): void {
        this.bindEvents();
    }

    protected async onOpen(params?: IPopupOpenParams<IRoleGongMingOpenParams> | IRoleGongMingOpenParams): Promise<void> {
        const data = (params && 'userData' in params ? params.userData : params) as IRoleGongMingOpenParams | undefined;
        this.port = data?.port ?? null;
        this.contentNodes = [this.popupPanel];
        this.renderView();
    }

    private bindEvents(): void {
        this.header.bindClose(() => this.onCloseClick());
    }

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    private tier(quality: number): IGongMingTier {
        const index = Math.min(Math.max(Math.floor(quality) || 1, 1), GONG_MING_DAMAGE_PER.length) - 1;
        return { quality: index + 1, addDamagePer: GONG_MING_DAMAGE_PER[index] };
    }

    private renderView(): void {
        const parts = this.port?.equipParts() ?? [];
        let minQuality = 7;
        for (const part of parts) {
            const quality = part.entry?.rank ?? 0;
            if (quality < minQuality) minQuality = quality;
        }
        if (minQuality < 1 || minQuality > 7) minQuality = 1;

        const currentTier = this.tier(minQuality);
        const nextTier = this.tier(Math.min(7, minQuality + 1));
        this.nowTitle.string = `穿戴6件${roleQualityName(currentTier.quality)}品质装备`;
        this.nowAttr.string = `伤害加成 +${currentTier.addDamagePer}%`;
        this.nowMarker.active = true;

        this.nextTitle.string = `穿戴6件${roleQualityName(nextTier.quality)}品质装备`;
        this.nextAttr.string = `伤害加成 +${nextTier.addDamagePer}%`;
        this.nextMarker.active = false;
    }
}
