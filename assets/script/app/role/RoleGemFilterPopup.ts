import { _decorator, instantiate, Node } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PanelHeader } from '../common/PanelHeader';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { RoleGemFilterOption, RoleGemFilterPickEvent } from './RoleGemFilterOption';
import { ROLE_TEXTS } from './RoleTexts';

const { ccclass, property } = _decorator;

export interface IRoleGemFilterItem {
    readonly id: number;
    readonly name: string;
}

export interface IRoleGemFilterPopupData {
    readonly filters: readonly IRoleGemFilterItem[];
    readonly selectedId?: number;
    readonly title?: string;
}

@ccclass('RoleGemFilterPopup')
export class RoleGemFilterPopup extends PopupBase {
    static prefabPath = 'ui/Role/RoleGemFilterPopup';

    private static readonly ColumnX = [-135, 135] as const;
    private static readonly RowTop = 140;
    private static readonly RowGap = 100;

    @property({ type: PanelHeader })
    header: PanelHeader = null!;

    @property({ type: Node })
    optionRoot: Node = null!;

    @property({ type: RoleGemFilterOption })
    optionTemplate: RoleGemFilterOption = null!;

    private readonly handleHeaderClose = (): void => {
        this.closeByButton();
    };

    protected onInit(): void {
        this.header.bindClose(this.handleHeaderClose);
        this.optionRoot.on(RoleGemFilterPickEvent.TYPE, this.onPick, this);
        this.optionTemplate.node.active = false;
    }

    protected onOpen(data?: IRoleGemFilterPopupData): void {
        const filters = data?.filters ?? [];
        if (filters.length === 0) {
            this.close();
            return;
        }
        this.header.setTitle(data?.title ?? ROLE_TEXTS.gemFilter);
        this.clearOptions();
        const selectedId = data?.selectedId ?? 0;
        for (let index = 0; index < filters.length; index++) {
            const filter = filters[index];
            const node = instantiate(this.optionTemplate.node);
            node.setParent(this.optionRoot);
            node.setPosition(
                RoleGemFilterPopup.ColumnX[index % 2],
                RoleGemFilterPopup.RowTop - Math.floor(index / 2) * RoleGemFilterPopup.RowGap,
                0,
            );
            node.active = true;
            const option = node.getComponent(RoleGemFilterOption);
            if (!option) throw new Error('OptionTemplate 缺少 RoleGemFilterOption 组件');
            option.render(filter.id, filter.name, filter.id === selectedId);
        }
    }

    protected onClose(): void {
        this.clearOptions();
    }

    private clearOptions(): void {
        for (const child of this.optionRoot.children.slice()) {
            if (child === this.optionTemplate.node) continue;
            child.removeFromParent();
            child.destroy();
        }
    }

    private onPick(event: RoleGemFilterPickEvent): void {
        EventMgr.instance.emit(RoleEvent.Intent, {
            kind: RoleIntent.GemFilterPick,
            id: event.id,
            name: event.name,
        });
        this.close();
    }
}