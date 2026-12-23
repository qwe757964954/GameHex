import {
    _decorator, Button, Label, Node, Sprite, UITransform,
} from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import type { IRoleEquipActionView } from './RoleTypes';
import { ROLE_TEXTS, rolePartCategoryName } from './RoleTexts';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame } from './RoleArtLoader';
import { RoleStatRow, RoleStatTone } from './RoleStatRow';

const { ccclass, property } = _decorator;

const PANEL_WIDTH = 640;
const PANEL_BASE_HEIGHT = 520;
const EXTRA_ROW_STEP = 52;

export interface IRoleEquipWearPopupParams {
    readonly view: IRoleEquipActionView;
    readonly title?: string;
    readonly sureText?: string;
    readonly cancelText?: string;
    readonly onConfirm?: () => void;
    readonly onCancel?: () => void;
}

@ccclass('RoleEquipWearPopup')
export class RoleEquipWearPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleEquipWearPopup';

    @property({ type: Node, tooltip: '弹窗内容面板（点击外部空白关闭）' })
    panel: Node = null!;

    @property({ type: UITransform, tooltip: '面板底板尺寸' })
    panelBgTransform: UITransform = null!;

    @property({ type: UITransform, tooltip: '面板阴影尺寸' })
    panelShadowTransform: UITransform = null!;

    @property({ type: Node, tooltip: '上半区容器' })
    topRoot: Node = null!;

    @property({ type: Node, tooltip: '下半区容器（按钮与关闭）' })
    bottomRoot: Node = null!;

    @property({ type: Label, tooltip: '木牌标题（装备名）' })
    titleLabel: Label = null!;

    @property({ type: Sprite, tooltip: '装备图标品质框' })
    iconFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: '装备图标' })
    iconSprite: Sprite = null!;

    @property({ type: Label, tooltip: '阶数胶囊文字' })
    rankLabel: Label = null!;

    @property({ type: Label, tooltip: '装备名称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '部位类别' })
    partLabel: Label = null!;

    @property({ type: [RoleStatRow], tooltip: '基础属性行（攻击力 / 生命）' })
    baseRows: RoleStatRow[] = [];

    @property({ type: [RoleStatRow], tooltip: '附加属性行' })
    extraRows: RoleStatRow[] = [];

    @property({ type: Node, tooltip: '附加属性行容器（无附加属性时隐藏）' })
    extraRowsRoot: Node = null!;

    @property({ type: Button, tooltip: '分解按钮' })
    decomposeBtn: Button = null!;

    @property({ type: Label, tooltip: '分解按钮文字' })
    decomposeLabel: Label = null!;

    @property({ type: Button, tooltip: '穿戴按钮' })
    wearBtn: Button = null!;

    @property({ type: Label, tooltip: '穿戴按钮文字' })
    wearLabel: Label = null!;

    @property({ type: Button, tooltip: '关闭按钮' })
    btnClose: Button = null!;

    private params: IRoleEquipWearPopupParams | null = null;
    private renderRevision = 0;

    protected onInit(): void {
        this.btnClose.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.decomposeBtn.node.on(Button.EventType.CLICK, this.onDecomposeClick, this);
        this.wearBtn.node.on(Button.EventType.CLICK, this.onWearClick, this);
    }

    protected onOpen(userData?: IRoleEquipWearPopupParams): void {
        if (!userData || !userData.view) {
            this.close();
            return;
        }
        this.params = userData;
        this.contentNodes = [this.panel];
        this.renderView(userData.view, userData);
    }

    protected onClose(): void {
        this.params = null;
        this.renderRevision++;
    }

    private renderView(view: IRoleEquipActionView, params: IRoleEquipWearPopupParams): void {
        const revision = ++this.renderRevision;
        const rank = Math.floor(view.rank) || 1;
        this.titleLabel.string = params.title ?? view.name;
        this.rankLabel.string = ROLE_TEXTS.equipRank(rank);
        this.nameLabel.string = view.name;
        this.partLabel.string = rolePartCategoryName(view.partId);
        this.decomposeLabel.string = params.cancelText ?? ROLE_TEXTS.equipDecompose;
        this.wearLabel.string = params.sureText ?? ROLE_TEXTS.equipWear;

        const quality = Math.floor(view.quality) || 1;
        this.iconFrame.spriteFrame = null;
        this.iconSprite.spriteFrame = null;
        this.iconSprite.node.active = !!view.iconKey;
        void loadRoleQualityFrame(quality).then(frame => {
            if (!this.isValid || revision !== this.renderRevision || !frame) return;
            this.iconFrame.spriteFrame = frame;
        });
        if (view.iconKey) {
            void loadRoleBagIconSprite(RoleBagArtKind.Equip, view.iconKey).then(frame => {
                if (!this.isValid || revision !== this.renderRevision || !frame) return;
                this.iconSprite.spriteFrame = frame;
            });
        }

        const attack = view.attack > 0 ? `+${view.attack}` : '—';
        const life = view.hpPercent > 0 ? `+${view.hpPercent}%` : '—';
        this.baseRows[0].setData(ROLE_TEXTS.equipAttrAttack, attack, RoleStatTone.Attack);
        this.baseRows[1].setData(ROLE_TEXTS.equipAttrLife, life, RoleStatTone.Attack);

        const effects = view.effects.slice(0, this.extraRows.length);
        const extraCount = effects.length;
        let index = 0;
        for (; index < extraCount; index++) {
            this.extraRows[index].setLine(effects[index], RoleStatTone.Attack);
        }
        for (; index < this.extraRows.length; index++) {
            this.extraRows[index].clear();
        }
        this.applyExtraLayout(extraCount);
    }

    private applyExtraLayout(extraCount: number): void {
        const grow = extraCount * EXTRA_ROW_STEP;
        const half = grow / 2;
        this.panelBgTransform.setContentSize(PANEL_WIDTH, PANEL_BASE_HEIGHT + grow);
        this.panelShadowTransform.setContentSize(PANEL_WIDTH, PANEL_BASE_HEIGHT + grow);
        this.topRoot.setPosition(0, half, 0);
        this.bottomRoot.setPosition(0, -half, 0);
        this.extraRowsRoot.active = extraCount > 0;
    }

    private onWearClick(): void {
        const params = this.params;
        if (!params) return;
        if (params.onConfirm) params.onConfirm();
        this.close();
    }

    private onDecomposeClick(): void {
        const params = this.params;
        if (!params) return;
        if (params.onCancel) params.onCancel();
        this.close();
    }

    private onCloseClick(): void {
        this.closeByButton();
    }
}