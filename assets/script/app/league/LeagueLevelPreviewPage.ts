import { _decorator, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RefUtil } from '../../framework/ref/RefUtil';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { LeagueLevelRow } from './LeagueLevelRow';
import {
    buildLeagueLevelViews,
    parseUnionLevelRows,
    LEAGUE_UNION_LEVEL_TABLE,
    type ILeagueLevelView,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

@ccclass('LeagueLevelPreviewPage')
export class LeagueLevelPreviewPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueLevelPreview';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'RowView：等级列表（虚拟列表 + Mask）' })
    levelList: VirtualScrollView = null;

    private rows: ILeagueLevelView[] = [];

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        this.levelList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
        await this.reload();
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.levelPreview.title;
    }

    private async reload(): Promise<void> {
        const context = this.popupOpenContext;
        const raw = await this.readTable();
        if (!this.alive || context?.cancelled) return;

        const rows = buildLeagueLevelViews(parseUnionLevelRows(raw));

        this.rows = rows;
        this.present();
    }

    protected async readTable(): Promise<unknown> {
        try {
            return (await RefUtil.instance.getRefAllAsync(LEAGUE_UNION_LEVEL_TABLE)) ?? [];
        } catch (error) {
            console.warn('[League] 等级表读取失败', error);
            return [];
        }
    }

    private present(): void {
        this.levelList.refreshList(this.rows);
        this.levelList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueLevelRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
