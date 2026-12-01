import { _decorator, Button, Label, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import type { ServerInfoData } from './LoginProtocol';
import { EventMgr } from '../../framework/event/EventMgr';
import { LoginUiEvent, type IServerSelectContent } from './LoginEvents';
import { ServerSelectItem } from './ServerSelectItem';

const { ccclass, property } = _decorator;

/** 与登录卡同宽的弹窗底板。 */
const PANEL_WIDTH = 618;
/** 单服时的最矮高度；多服按行高递增，超过上限交给列表滚动。 */
const PANEL_MIN_HEIGHT = 360;
const PANEL_MAX_HEIGHT = 720;
/** 内容区宽度：面板 618 左右各留 39。 */
const CONTENT_WIDTH = PANEL_WIDTH - 78;
const ROW_HEIGHT = 92;
const ROW_GAP = 12;
/** 标题条上下各露出面板一半，总高 116。 */
const TITLE_HALF_HEIGHT = 58;
/** 底部留白（提示文字之下）。 */
const CONTENT_BOTTOM_PADDING = 22;
const HEADER_HEIGHT = 34;
const HEADER_GAP = 14;
const HINT_HEIGHT = 24;
const HINT_GAP = 18;
/** 表头 + 间距 + 提示 + 间距，合计 90；列表可用高度要扣掉这一块。 */
const LIST_CHROME_HEIGHT = HEADER_HEIGHT + HEADER_GAP + HINT_HEIGHT + HINT_GAP;
/** 关闭按钮贴右上角：右缘超出底板 6px，中心比面板上沿低 17px。 */
const CLOSE_OFFSET_X = PANEL_WIDTH / 2 - 30;
const CLOSE_OFFSET_Y = 17;

/**
 * 选服弹窗（`ui/login/ServerSelectPanel`）。
 *
 * 走工程的统一弹窗框架 `PopupBase` / `PopupManager`，与 MailDetail / ItemDetail 同一套：
 * 黑遮罩、点击空白关闭、栈式深度、层自动纠正都由基类负责，本类只管业务。
 *
 * 布局与 `ItemDetail.prefab` 同一套皮，只不过图片都收在 `image/common`
 * 通用套件里（`id_panel_bg` 底板 + `id_title_gray` 标题条 + `cu_btn_close_01` 关闭），
 * 列表是 `VirtualScrollView`（layout item + 对象池）：
 * 格子数跟服务器条数走，不再预摆固定数量的槽位。
 *
 * 高度不再写死：单服 360，每多一组 +104，上限 720 后靠列表滚动；
 * 表头 / 列表 / 底部提示整体在标题条与底边之间垂直居中。
 */
@ccclass('ServerSelectPanel')
export class ServerSelectPanel extends PopupBase {
    static prefabPath = 'ui/login/ServerSelectPanel';

    @property({ type: Node, tooltip: '关闭按钮 CloseBtn' })
    closeButton: Node = null!;

    @property({ type: VirtualScrollView, tooltip: '服务器列表（Layout item + 对象池）' })
    serverList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: '弹窗底板 PanelBg（运行时按服数改高）' })
    panelBg: Node = null!;

    @property({ type: Node, tooltip: '骑在面板上沿的标题条 TitleBg' })
    titleBg: Node = null!;

    @property({ type: Node, tooltip: '表头容器 ListHeader' })
    listHeader: Node = null!;

    @property({ type: Node, tooltip: '底部提示 Hint' })
    hint: Node = null!;

    @property({ type: Label, tooltip: '表头右侧的服务器组数 ListCount' })
    countLabel: Label = null!;

    private owner: object | null = null;
    private selectedServerId: number | null = null;
    private recentServerId: number | null = null;
    /** 本趟要铺的服务器（新服优先）。renderItemFn 按 index 现取，禁闭包捕获。 */
    private servers: ServerInfoData[] = [];

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.closeByButton, this);
        // ⚠️ renderItemFn 只在这里绑一次；回调里禁止捕获"本趟"的数据快照
        //    （否则第二次打开还停在上一次那份服务器列表上）。
        this.serverList.renderItemFn = (node, index) => this.renderItem(node, index);
    }

    protected async onOpen(userData?: IServerSelectContent): Promise<void> {
        if (!userData) throw new Error('选服弹窗缺少展示数据');
        this.owner = userData.owner;
        this.selectedServerId = userData.selectedServerId;
        this.recentServerId = userData.recentServerId ?? null;
        // 新服优先；**不按宿主槽位数截断** —— 虚拟列表按真实条数铺，多出来的靠滚动。
        this.servers = userData.servers.slice().sort((a, b) => b.serverOpenTime - a.serverOpenTime);
        this.applyLayout(this.servers.length);
        this.countLabel.string = `共 ${this.servers.length} 组`;
    }

    protected onViewReady(): void {
        // 视口高度在 onOpen 里按组数改过；VScrollView 只在 start 量一次，这里补一次实测，
        // 否则多服时可见行数/滚动边界仍按单服 92 高算。
        this.serverList.refreshViewportSize();
        this.serverList.refreshList(this.servers.length);
    }

    protected onClose(): void {
        const owner = this.owner;
        this.owner = null;
        this.selectedServerId = null;
        this.recentServerId = null;
        this.servers = [];
        if (owner) EventMgr.instance.emit(LoginUiEvent.ServerClosed, { panel: this }, owner);
    }

    /**
     * 按服务器组数算弹窗高度，并把标题条、关闭按钮、表头、列表、提示摆到对应位置。
     * 面板高度在 onOpen 就改好，onViewReady 再刷列表，避免先按旧视口铺一遍。
     */
    private applyLayout(count: number): void {
        const height = Math.min(
            PANEL_MAX_HEIGHT,
            PANEL_MIN_HEIGHT + Math.max(0, count - 1) * (ROW_HEIGHT + ROW_GAP),
        );
        this.panelBg.getComponent(UITransform).setContentSize(PANEL_WIDTH, height);
        // 标题条骑在上沿：中心正好落在面板顶边，上下各露 58。
        this.titleBg.setPosition(0, height / 2, 0);
        this.closeButton.setPosition(CLOSE_OFFSET_X, height / 2 - CLOSE_OFFSET_Y, 0);

        const available = height - TITLE_HALF_HEIGHT - CONTENT_BOTTOM_PADDING;
        const rowsHeight = count > 0 ? count * ROW_HEIGHT + (count - 1) * ROW_GAP : 0;
        const listHeight = Math.min(rowsHeight, available - LIST_CHROME_HEIGHT);
        const offset = (available - (LIST_CHROME_HEIGHT + listHeight)) / 2;
        const listTop = height / 2 - TITLE_HALF_HEIGHT - offset - HEADER_HEIGHT - HEADER_GAP;
        const headerY = listTop + HEADER_GAP + HEADER_HEIGHT / 2;
        const hintY = listTop - listHeight - HINT_GAP - HINT_HEIGHT / 2;

        this.listHeader.setPosition(0, headerY, 0);
        this.serverList.node.setPosition(0, listTop, 0);
        this.serverList.node.getComponent(UITransform).setContentSize(CONTENT_WIDTH, listHeight);
        const content = this.serverList.content;
        if (content) content.getComponent(UITransform).setContentSize(CONTENT_WIDTH, listHeight);
        this.hint.setPosition(0, hintY, 0);
    }

    private renderItem(node: Node, index: number): void {
        const server = this.servers[index];
        const owner = this.owner;
        if (!server || !owner) return;
        node.getComponent(ServerSelectItem).initialize(
            server,
            Number(server.serverId) === this.selectedServerId,
            this.recentServerId,
            owner,
        );
    }
}
