import { _decorator, Button, CCInteger, Component, Label, Sprite } from 'cc';
import { RoleBagArtKind, loadRoleBagIconSprite, loadRoleQualityFrame } from './RoleArtLoader';
import { gemEffectBadge } from './RoleGemEffectText';
import { RoleGemReplaceRow } from './RoleGemReplaceRow';
import { ROLE_TEXTS } from './RoleTexts';
import type { IRoleGemEntry, IRoleGemSocket } from './RoleTypes';

const { ccclass, property } = _decorator;

interface IGemReplaceData {
    readonly options: readonly {
        readonly socket: IRoleGemSocket;
        readonly gem: IRoleGemEntry | null;
    }[];
    readonly incoming: IRoleGemEntry;
    readonly partName: string;
}

function primaryValue(value: string): string {
    return value.split(' · ')[0] || '—';
}

@ccclass('RoleGemReplacePanel')
export class RoleGemReplacePanel extends Component {
    @property({ type: [RoleGemReplaceRow], tooltip: '按孔位顺序排列的选项' })
    private rows: RoleGemReplaceRow[] = [];

    @property({ type: Label, tooltip: '面板标题' })
    private titleLabel: Label = null!;

    @property({ type: Sprite, tooltip: '当前宝石品质底' })
    private curFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: '当前宝石图标' })
    private curIcon: Sprite = null!;

    @property({ type: Label, tooltip: '当前宝石效果值' })
    private curValue: Label = null!;

    @property({ type: Label, tooltip: '替换宝石名称' })
    private cardTitle: Label = null!;

    @property({ type: Sprite, tooltip: '替换宝石品质底' })
    private cardFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: '替换宝石图标' })
    private cardIcon: Sprite = null!;

    @property({ type: Label, tooltip: '替换宝石效果关键词' })
    private cardKeyword: Label = null!;

    @property({ type: Label, tooltip: '替换宝石效果值' })
    private cardValue: Label = null!;

    @property({ type: Label, tooltip: '替换宝石的完整效果说明' })
    private cardDesc: Label = null!;

    @property({ type: CCInteger, tooltip: '说明字数超过此值时显示完整原文' })
    private descriptionMinLength = 14;

    @property({ type: Button, tooltip: '关闭替换面板' })
    closeButton: Button = null!;

    @property({ type: Button, tooltip: '确认替换选中孔位' })
    confirmButton: Button = null!;

    private data: IGemReplaceData | null = null;
    private selected = 0;
    private revision = 0;

    get selectedSocket(): IRoleGemSocket | null {
        return this.data?.options[this.selected]?.socket ?? null;
    }

    protected onLoad(): void {
        for (const row of this.rows) {
            row.button.node.on(Button.EventType.CLICK, this.onRowClick, this);
        }
    }

    render(data: IGemReplaceData): void {
        this.revision++;
        this.data = data;
        this.selected = Math.max(0, data.options.findIndex(option => option.gem));
        this.titleLabel.string = ROLE_TEXTS.gemReplaceTitle(data.partName);

        for (const [index, row] of this.rows.entries()) {
            const option = data.options[index];
            row.node.active = !!option;
            if (!option) continue;

            const badge = option.gem ? gemEffectBadge(option.gem.desc) : null;
            row.slotLabel.string = String(option.socket.order);
            row.keywordLabel.string = badge?.keyword ?? ROLE_TEXTS.gemEmptySocket;
            row.valueLabel.string = primaryValue(badge?.value ?? '');
            row.frame.node.active = !!option.gem;
            row.icon.node.active = !!option.gem;
            void this.paintIcon(row.frame, row.icon, option.gem);
        }

        const incoming = data.incoming;
        const badge = gemEffectBadge(incoming.desc);
        this.cardTitle.string = incoming.name;
        this.cardKeyword.string = badge.keyword;
        this.cardValue.string = badge.value;
        this.cardDesc.string = incoming.desc;
        this.cardDesc.node.active = incoming.desc.length > this.descriptionMinLength;
        void this.paintIcon(this.cardFrame, this.cardIcon, incoming);
        this.renderSelection(data);
        this.setSubmitting(false);
    }

    clear(): void {
        this.revision++;
        this.data = null;
        this.setSubmitting(false);
    }

    setSubmitting(submitting: boolean): void {
        this.confirmButton.interactable = !submitting && this.selectedSocket !== null;
    }

    private onRowClick(button: Button): void {
        const data = this.data;
        const index = this.rows.findIndex(row => row.button === button);
        if (!data?.options[index] || index === this.selected) return;
        this.selected = index;
        this.renderSelection(data);
    }

    private renderSelection(data: IGemReplaceData): void {
        for (const [index, row] of this.rows.entries()) {
            row.setSelected(index === this.selected);
        }
        const gem = data.options[this.selected]?.gem ?? null;
        this.curValue.string = gem ? primaryValue(gemEffectBadge(gem.desc).value) : '—';
        void this.paintIcon(this.curFrame, this.curIcon, gem, this.selected);
    }

    private async paintIcon(frameSprite: Sprite, iconSprite: Sprite, gem: IRoleGemEntry | null, selection?: number): Promise<void> {
        const revision = this.revision;
        frameSprite.spriteFrame = null;
        iconSprite.spriteFrame = null;
        if (!gem) return;
        const [frame, icon] = await Promise.all([
            loadRoleQualityFrame(gem.quality),
            gem.iconKey ? loadRoleBagIconSprite(RoleBagArtKind.Gem, gem.iconKey) : Promise.resolve(null),
        ]);
        if (!this.isValid || revision !== this.revision || (selection !== undefined && selection !== this.selected)) return;
        frameSprite.spriteFrame = frame;
        iconSprite.spriteFrame = icon;
    }
}
