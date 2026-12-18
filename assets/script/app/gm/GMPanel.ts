import { _decorator, Button, EditBox, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { GameNet } from '../net/GameNet';
import { GMCommandDef, GMCommandTable } from './GMCommandTable';

const { ccclass, property } = _decorator;

const ROW_CMD = 'Cmd';
const ROW_DESC = 'Desc';

@ccclass('GMPanel')
export class GMPanel extends PopupBase {
    public static __cname: string = 'GMPanel';

    static prefabPath = 'ui/gm/GMPanel';

    @property({ type: Node, tooltip: 'Panel：面板主体（620×860），同时充当「点击空白关闭」的内容区' })
    panel: Node = null!;

    @property({ type: PanelHeader, tooltip: 'Panel/TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: EditBox, tooltip: 'Panel/Input：GM 指令输入框' })
    cmdInput: EditBox = null!;

    @property({ type: Node, tooltip: 'Panel/BtnExecute：执行按钮（挂 cc.Button）' })
    executeButton: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'Panel/ListView：指令列表虚拟视窗（挂 VirtualScrollView + Mask）' })
    listView: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'Panel/StatusLabel：底部状态栏（提示语 / 服务器连接状态）' })
    statusLabel: Label = null!;

    private _defs: GMCommandDef[] = [];

    private readonly _rowLabels = new WeakMap<Node, { cmd: Label | null; desc: Label | null }>();

    private readonly _onTip = (message: string): void => this._setStatus(message);

    protected onInit(): void {
        this.contentNodes = [this.panel];

        this.header.bindClose(() => this.onCloseClick());

        const execute = this.executeButton.getComponent(Button);
        if (execute) {
            execute.node.on(Button.EventType.CLICK, this.onExecuteClick, this);
        } else {
            console.error('[GMPanel] BtnExecute 缺少 cc.Button 组件');
        }

        this.cmdInput.node.on('editing-return', this.onInputReturn, this);

        this.listView.renderItemFn = this._renderRow;
        this.listView.onItemClickFn = this._onRowClick;
    }

    protected async onOpen(): Promise<void> {
        this.cmdInput.string = GMCommandTable.lastInput;
        GMCommandTable.onTip = this._onTip;

        this._defs = GMCommandTable.getCommandList();
        this._pushList();

        this._setStatus(
            `GM v1.0 · 服务器:${GameNet.instance.isConnected ? '已连接' : '未连接'} · F1 开关面板`,
        );

        GMCommandTable.requestServerList((list) => {
            if (!this.isPopupOpen) return;
            this._defs = list;
            this._pushList();
        });
    }

    protected onClose(_reason: PopupCloseReason): void {
        if (GMCommandTable.onTip === this._onTip) {
            GMCommandTable.onTip = null;
        }
        this._defs = [];
    }

    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    private onExecuteClick(): void {
        void this._execute();
    }

    private onInputReturn(): void {
        void this._execute();
    }

    private _pushList(): void {
        const list = this.listView;
        if (!list.node.isValid) return;

        list.setTotalCount(this._defs.length);
        list.scrollToTop(false);
    }

    private readonly _renderRow = (node: Node, index: number): void => {
        const def = this._defs[index];
        let labels = this._rowLabels.get(node);
        if (!labels) {
            labels = {
                cmd: node.getChildByName(ROW_CMD)?.getComponent(Label) ?? null,
                desc: node.getChildByName(ROW_DESC)?.getComponent(Label) ?? null,
            };
            this._rowLabels.set(node, labels);
        }
        if (labels.cmd) labels.cmd.string = def ? def.gm : '';
        if (labels.desc) labels.desc.string = def ? def.desc : '';
    };

    private readonly _onRowClick = (_node: Node, index: number): void => {
        const def = this._defs[index];
        if (!def) return;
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
    }
}