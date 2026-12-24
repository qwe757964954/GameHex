import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { GameNet } from '../net/GameNet';
import {
    applyGMQuickId,
    filterGMCommands,
    GM_CATEGORY_TABS,
    GM_QUICK_IDS,
    GMCategory,
    GMCommandDef,
    GMCommandIcon,
    GMCommandTable,
    inferGMCommandIcon,
} from './GMCommandTable';
import { GM_ROW_ICON_TINTS, GM_THEME_COLORS } from './GMTheme';

const { ccclass, property } = _decorator;

const ROW_NODES = Object.freeze({
    iconBg: 'IconBg',
    icon: 'Icon',
    desc: 'Desc',
    cmd: 'Cmd',
    btnFill: 'BtnFill',
    btnRun: 'BtnRun',
});

const DEFAULT_FOOTER_TEXT = 'GM v1.0 · F1 开关面板';
const HISTORY_LABEL_DEFAULT = '历史记录';
const HISTORY_LABEL_ACTIVE = '返回列表';

interface IGMRowRefs {
    index: number;
    iconBg: Sprite | null;
    icon: Sprite | null;
    desc: Label | null;
    cmd: Label | null;
}

@ccclass('GMPanel')
export class GMPanel extends PopupBase {
    public static __cname: string = 'GMPanel';

    static prefabPath = 'ui/gm/GMPanel';

    @property({ type: Node, tooltip: 'Panel：面板主体（604×964），同时充当「点击空白关闭」的内容区' })
    panel: Node = null!;

    @property({ type: PanelHeader, tooltip: 'Panel/TitleBg：标题栏（GM 橙标 + 调试台标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Sprite, tooltip: 'Panel/ConnLed：顶部连接状态指示灯' })
    connLedSprite: Sprite = null!;

    @property({ type: Label, tooltip: 'Panel/ConnLabel：顶部连接状态文案' })
    connStatusLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '在线绿色指示灯 SpriteFrame' })
    ledOnlineFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '离线灰色指示灯 SpriteFrame' })
    ledOfflineFrame: SpriteFrame = null!;

    @property({ type: EditBox, tooltip: 'Panel/Input：LCD 指令输入框' })
    cmdInput: EditBox = null!;

    @property({ type: Node, tooltip: 'Panel/BtnExecute：执行按钮（挂 cc.Button）' })
    executeButton: Node = null!;

    @property({ type: [Button], tooltip: 'Panel/TabTrack 下的 5 个分类页签按钮（常用/资源/战斗/道具/英雄）' })
    tabButtons: Button[] = [];

    @property({ type: SpriteFrame, tooltip: '分类页签选中态 SpriteFrame' })
    tabActiveFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '分类页签常态 SpriteFrame' })
    tabNormalFrame: SpriteFrame = null!;

    @property({ type: [Button], tooltip: 'Panel/QuickIdTray 下的 6 个快捷资源 ID 按钮' })
    quickIdButtons: Button[] = [];

    @property({ type: VirtualScrollView, tooltip: 'Panel/ListView：指令列表虚拟视窗（挂 VirtualScrollView + Mask）' })
    listView: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'Panel/StatusLabel：底部状态栏（版本号 / 操作提示）' })
    statusLabel: Label = null!;

    @property({ type: Button, tooltip: 'Panel/BtnHistory：底部历史记录切换按钮' })
    historyButton: Button = null!;

    @property({ type: Label, tooltip: 'Panel/BtnHistory/Label：底部历史记录按钮文案' })
    historyLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：金币袋' })
    iconGoldBag: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：翻格卡' })
    iconFlipCard: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：英雄皇冠' })
    iconHeroCrown: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：道具袋' })
    iconItemPouch: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：宝石' })
    iconRubyGem: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '指令图标：钻石' })
    iconDiamond: SpriteFrame = null!;

    private _allDefs: GMCommandDef[] = [];
    private _visibleDefs: GMCommandDef[] = [];
    private _activeCategory: GMCategory = GMCategory.Common;
    private _isShowingHistory = false;

    private readonly _rowRefs = new WeakMap<Node, IGMRowRefs>();

    private readonly _onTip = (message: string): void => {
        this._setStatus(message);
    };

    protected onInit(): void {
        this.contentNodes = [this.panel];

        this.header.bindClose(this.onCloseClickBound);

        this.executeButton.on(Button.EventType.CLICK, this.onExecuteClick, this);
        this.cmdInput.node.on('editing-return', this.onInputReturn, this);
        this.historyButton.node.on(Button.EventType.CLICK, this.onHistoryClick, this);

        for (let i = 0; i < this.tabButtons.length; i += 1) {
            this.tabButtons[i].node.on(Button.EventType.CLICK, this.onTabClick, this);
        }
        for (let i = 0; i < this.quickIdButtons.length; i += 1) {
            this.quickIdButtons[i].node.on(Button.EventType.CLICK, this.onQuickIdClick, this);
        }

        this.listView.renderItemFn = this._renderRow;
        this.listView.onItemClickFn = this._onRowClick;
    }

    protected async onOpen(): Promise<void> {
        this.cmdInput.string = GMCommandTable.lastInput;
        GMCommandTable.onTip = this._onTip;

        this._activeCategory = GMCategory.Common;
        this._isShowingHistory = false;
        this._allDefs = GMCommandTable.getCommandList();

        this._renderConnectionStatus();
        this._renderTabs();
        this._renderHistoryButton();
        this._refreshVisibleList();
        this._setStatus(DEFAULT_FOOTER_TEXT);

        GMCommandTable.requestServerList((list) => {
            if (!this.isPopupOpen) {
                return;
            }
            this._allDefs = list;
            this._renderConnectionStatus();
            if (!this._isShowingHistory) {
                this._refreshVisibleList();
            }
        });
    }

    protected onClose(_reason: PopupCloseReason): void {
        if (GMCommandTable.onTip === this._onTip) {
            GMCommandTable.onTip = null;
        }
        this._allDefs = [];
        this._visibleDefs = [];
    }

    private readonly onCloseClickBound = (): void => {
        this.close(PopupCloseReason.CloseButton);
    };

    private onExecuteClick(): void {
        void this._execute();
    }

    private onInputReturn(): void {
        void this._execute();
    }

    private onTabClick(button: Button): void {
        const index = this.tabButtons.indexOf(button);
        const tab = GM_CATEGORY_TABS[index];
        if (!tab) {
            return;
        }
        const wasHistory = this._isShowingHistory;
        this._activeCategory = tab.category;
        this._isShowingHistory = false;
        this._renderTabs();
        this._renderHistoryButton();
        this._refreshVisibleList();
        if (wasHistory) {
            this._setStatus(DEFAULT_FOOTER_TEXT);
        }
    }

    private onQuickIdClick(button: Button): void {
        const index = this.quickIdButtons.indexOf(button);
        const quick = GM_QUICK_IDS[index];
        if (!quick) {
            return;
        }
        const nextCmd = applyGMQuickId(this.cmdInput.string, quick.id);
        this.cmdInput.string = nextCmd;
        this._setStatus(`已选快捷ID ${quick.label} -> ${nextCmd}`);
    }

    private onHistoryClick(): void {
        if (!this._isShowingHistory) {
            const history = GMCommandTable.getHistory();
            if (history.length === 0) {
                this._setStatus('暂无执行历史记录');
                return;
            }
            this._isShowingHistory = true;
            this._visibleDefs = history;
            this._renderTabs();
            this._renderHistoryButton();
            this._pushList();
            this._setStatus(`共 ${history.length} 条历史记录`);
            return;
        }
        this._isShowingHistory = false;
        this._renderTabs();
        this._renderHistoryButton();
        this._refreshVisibleList();
        this._setStatus(DEFAULT_FOOTER_TEXT);
    }

    private onRowFillClick(button: Button): void {
        const rowNode = button.node.parent;
        const refs = rowNode ? this._rowRefs.get(rowNode) : undefined;
        const def = refs ? this._visibleDefs[refs.index] : undefined;
        if (!def) {
            return;
        }
        this.cmdInput.string = def.gm;
        this._setStatus(`已填入: ${def.gm}`);
    }

    private onRowRunClick(button: Button): void {
        const rowNode = button.node.parent;
        const refs = rowNode ? this._rowRefs.get(rowNode) : undefined;
        const def = refs ? this._visibleDefs[refs.index] : undefined;
        if (!def) {
            return;
        }
        this.cmdInput.string = def.gm;
        void this._execute();
    }

    private _renderConnectionStatus(): void {
        const connected = GameNet.instance.isConnected;
        this.connLedSprite.spriteFrame = connected ? this.ledOnlineFrame : this.ledOfflineFrame;
        this.connStatusLabel.string = connected ? '已连接' : '未连接';
        this.connStatusLabel.color = connected ? GM_THEME_COLORS.statusOnline : GM_THEME_COLORS.statusOffline;
    }

    private _renderTabs(): void {
        for (let i = 0; i < this.tabButtons.length; i += 1) {
            const button = this.tabButtons[i];
            const tab = GM_CATEGORY_TABS[i];
            const active = !this._isShowingHistory && Boolean(tab) && tab.category === this._activeCategory;
            const sprite = button.node.getComponent(Sprite);
            if (sprite) {
                sprite.spriteFrame = active ? this.tabActiveFrame : this.tabNormalFrame;
            }
            const label = button.node.getComponentInChildren(Label);
            if (label) {
                label.color = active ? GM_THEME_COLORS.tabActiveText : GM_THEME_COLORS.tabNormalText;
            }
        }
    }

    private _renderHistoryButton(): void {
        this.historyLabel.string = this._isShowingHistory ? HISTORY_LABEL_ACTIVE : HISTORY_LABEL_DEFAULT;
        this.historyLabel.color = this._isShowingHistory
            ? GM_THEME_COLORS.historyActiveText
            : GM_THEME_COLORS.historyNormalText;
    }

    private _refreshVisibleList(): void {
        this._visibleDefs = filterGMCommands(this._allDefs, this._activeCategory);
        this._pushList();
    }

    private _pushList(): void {
        const list = this.listView;
        if (!list.node.isValid) {
            return;
        }
        list.setTotalCount(this._visibleDefs.length);
        list.scrollToTop(false);
    }

    private _resolveIconFrame(icon: GMCommandIcon): SpriteFrame {
        switch (icon) {
            case GMCommandIcon.GoldBag:
                return this.iconGoldBag;
            case GMCommandIcon.FlipCard:
                return this.iconFlipCard;
            case GMCommandIcon.HeroCrown:
                return this.iconHeroCrown;
            case GMCommandIcon.ItemPouch:
                return this.iconItemPouch;
            case GMCommandIcon.RubyGem:
                return this.iconRubyGem;
            case GMCommandIcon.Diamond:
                return this.iconDiamond;
        }
    }

    private readonly _renderRow = (node: Node, index: number): void => {
        const def = this._visibleDefs[index];
        let refs = this._rowRefs.get(node);
        if (!refs) {
            const iconBgNode = node.getChildByName(ROW_NODES.iconBg);
            const btnFillNode = node.getChildByName(ROW_NODES.btnFill);
            const btnRunNode = node.getChildByName(ROW_NODES.btnRun);
            if (btnFillNode) {
                btnFillNode.on(Button.EventType.CLICK, this.onRowFillClick, this);
            }
            if (btnRunNode) {
                btnRunNode.on(Button.EventType.CLICK, this.onRowRunClick, this);
            }
            refs = {
                index,
                iconBg: iconBgNode ? iconBgNode.getComponent(Sprite) : null,
                icon: iconBgNode ? iconBgNode.getChildByName(ROW_NODES.icon)?.getComponent(Sprite) ?? null : null,
                desc: node.getChildByName(ROW_NODES.desc)?.getComponent(Label) ?? null,
                cmd: node.getChildByName(ROW_NODES.cmd)?.getComponent(Label) ?? null,
            };
            this._rowRefs.set(node, refs);
        }
        refs.index = index;
        if (refs.desc) {
            refs.desc.string = def ? (def.desc || def.gm) : '';
        }
        if (refs.cmd) {
            refs.cmd.string = def ? def.gm : '';
        }
        const iconKind = def ? (def.icon ?? inferGMCommandIcon(def.gm)) : GMCommandIcon.ItemPouch;
        if (refs.iconBg) {
            refs.iconBg.color = GM_ROW_ICON_TINTS[iconKind];
        }
        if (refs.icon) {
            refs.icon.spriteFrame = this._resolveIconFrame(iconKind);
        }
    };

    private readonly _onRowClick = (_node: Node, index: number): void => {
        const def = this._visibleDefs[index];
        if (!def) {
            return;
        }
        this.cmdInput.string = def.gm;
    };

    private _setStatus(message: string): void {
        this.statusLabel.string = message;
    }

    private async _execute(): Promise<void> {
        const trimmed = this.cmdInput.string.trim();
        if (!trimmed) {
            this._setStatus('请输入要执行的 GM 指令');
            return;
        }
        this._setStatus(`执行:${trimmed}`);
        await GMCommandTable.execute(trimmed);
        if (!this.isValid || !this.isPopupOpen) {
            return;
        }
        this._renderConnectionStatus();
        if (this._isShowingHistory) {
            this._visibleDefs = GMCommandTable.getHistory();
            this._pushList();
        }
    }
}
