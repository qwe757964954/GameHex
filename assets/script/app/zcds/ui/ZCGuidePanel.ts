import {
    _decorator,
    Button,
    Label,
    Node,
    Sprite,
    SpriteFrame,
} from 'cc';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import {
    ZC_GUIDE_DEFAULT_PARAMS,
    type IZCGuidePreparedContent,
    type ZCGuideEntry,
    type ZCGuideIconKey,
    type ZCGuideParams,
} from '../model/ZCGuideConfig';
import { ZCGuideItem } from './ZCGuideItem';

const { ccclass, property } = _decorator;

export interface ZCGuidePanelOptions {

    readonly content: IZCGuidePreparedContent;
}

@ccclass('ZCGuidePanel')
export class ZCGuidePanel extends PopupBase {

    static prefabPath = 'ui/ZCGuidePanel';

    motionEnabled = false;

    @property({ type: Sprite, group: '面板', tooltip: 'Panel：木框羊皮纸底板（九宫格）' })
    panelBg: Sprite = null!;

    @property({ type: Label, group: '面板', tooltip: 'TitleBar/TitleLab：面板标题' })
    titleLabel: Label = null!;

    @property({ type: Button, group: '面板', tooltip: 'CloseBtn：右上角关闭按钮' })
    closeButton: Button = null!;

    @property({ type: Label, group: '面板', tooltip: 'FooterLab：底部说明文案' })
    footerLabel: Label = null!;

    @property({ type: VirtualScrollView, group: '列表', tooltip: 'Panel/ListView：虚拟滚动列表（条目预制体等配置在它自己身上绑）' })
    listView: VirtualScrollView = null!;

    private entries: ZCGuideEntry[] = [];
    private iconFrames: ReadonlyMap<ZCGuideIconKey, SpriteFrame> = new Map();
    private rewardColumns: ZCGuideParams['rewardColumns'] = ZC_GUIDE_DEFAULT_PARAMS.rewardColumns;

    get entryCount(): number {
        return this.entries.length;
    }

    protected onOpen(userData?: ZCGuidePanelOptions): void {
        const content = userData?.content;
        if (content) {
            this.entries = [...content.entries];
            this.iconFrames = content.iconFrames as ReadonlyMap<ZCGuideIconKey, SpriteFrame>;
            this.applyParams(content.params);
        } else {
            this.entries = [];
            this.iconFrames = new Map();
            this.applyParams(ZC_GUIDE_DEFAULT_PARAMS);
        }
        this.refreshList();
    }

    protected onClose(_reason: PopupCloseReason): void {

        this.entries = [];
        this.iconFrames = new Map();
        this.listView.refreshList(0);
    }

    protected onInit(): void {
        this.bindEvents();

        this.listView.renderItemFn = this.renderItem.bind(this);
    }

    private renderItem(itemNode: Node, index: number): void {
        const entry = this.entries[index];
        const item = itemNode.getComponent(ZCGuideItem);
        const iconFrame = entry.icon === null ? null : this.iconFrames.get(entry.icon) ?? null;
        item.render(entry, iconFrame, this.rewardColumns);
    }

    private applyParams(params: ZCGuideParams): void {
        this.titleLabel.string = params.panelTitle;
        this.footerLabel.string = this.entries.length ? params.footerText : params.emptyText;
        this.rewardColumns = params.rewardColumns;
    }

    private refreshList(): void {

        this.listView.refreshList(this.entries);
    }

    private bindEvents(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
    }
}
