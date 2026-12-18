import { EventMgr } from '../../framework/event/EventMgr';

import { _decorator, Button, Component, EditBox, Label, Node } from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { leagueBannerArt } from './LeagueArt';
import { LeagueJoinEvent, type LeagueJoinIntentEvent, LeagueJoinIntent } from './LeagueJoinEvents';
import { LeagueUnionRow } from './LeagueUnionRow';
import {
    isLeagueSearchId,
    sanitizeLeagueSearchInput,
    type ILeagueUnionView,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

@ccclass('LeagueJoinPage')
export class LeagueJoinPage extends Component {
    static prefabPath = 'ui/League/LeagueJoin';

    @property({ type: Node, tooltip: 'Search/BtnSearch：按联盟 ID 查询' })
    searchButton: Node = null;

    @property({ type: EditBox, tooltip: 'Search/Input：联盟 ID 查询框（数字键盘）' })
    searchInput: EditBox = null!;

    @property({ type: VirtualScrollView, tooltip: 'LeagueListView：可加入的联盟列表（虚拟列表 + Mask）' })
    unionList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'BtnCreate：创建联盟（开 LeagueCreate 弹窗）' })
    createButton: Node = null;

    @property({ type: Node, tooltip: 'BtnQuickJoin：快速加入（最多 5 条）' })
    quickJoinButton: Node = null;

    private rows: readonly ILeagueUnionView[] = [];

    protected onLoad(): void {
        this.bindButtons();
        this.bindList();
    }

    protected start(): void {
        this.applyStaticTexts();
    }

    protected onDestroy(): void {
        this.rows = [];
    }

    render(rows: readonly ILeagueUnionView[]): void {
        this.rows = rows.slice();
        this.unschedule(this.deferredRefresh);
        this.scheduleOnce(this.deferredRefresh, 0);
    }

    private readonly deferredRefresh = (): void => {
        this.unionList.refreshList(this.rows.length);
        this.unionList.scrollToTop(false);
    };

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueUnionRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        row.render(view);
        void this.loadBanner(row, view);
    }

    private async loadBanner(row: LeagueUnionRow, view: ILeagueUnionView): Promise<void> {
        const token = row.bannerToken;
        const frame = await loadArt(leagueBannerArt(view.icon), LEAGUE_ART_ROOT);
        if (!row.isValid) return;
        row.applyBanner(frame, token);
    }

    private bindButtons(): void {
        this.bindClick(this.searchButton, this.emitSearch);
        this.bindClick(this.createButton, this.emitCreate);
        this.bindClick(this.quickJoinButton, this.emitQuickJoin);

        const input = this.searchInput;
        if (input) input.node.on('text-changed', this.onSearchTextChanged, this);
        else console.warn('[LeagueJoin] Search/Input 没绑上，输入框不会过滤非数字');
    }

    private bindList(): void {
        this.unionList.renderItemFn = (node, index) => this.renderRow(node, index);
        this.unionList.onItemClickFn = (node, index) => this.onRowClick(node, index);
    }

    private applyStaticTexts(): void {
        setLabelIfEmpty(this.createButton, LEAGUE_TEXTS.join.btnCreate);
        setLabelIfEmpty(this.quickJoinButton, LEAGUE_TEXTS.join.btnQuick);
        const placeholder = this.searchInput.placeholderLabel;
        if (placeholder && !placeholder.string) placeholder.string = LEAGUE_TEXTS.hall.searchPrompt;
    }

    private onSearchTextChanged(): void {
        const input = this.searchInput;
        input.string = sanitizeLeagueSearchInput(input.string);
        this.emit({ kind: LeagueJoinIntent.Input, text: input.string ?? '' });
    }

    private readonly emitSearch = (): void => {
        this.emit({ kind: LeagueJoinIntent.Search });
    };

    private readonly emitCreate = (): void => {
        this.emit({ kind: LeagueJoinIntent.Create });
    };

    private readonly emitQuickJoin = (): void => {
        this.emit({ kind: LeagueJoinIntent.QuickJoin });
    };

    private onRowClick(_node: Node, index: number): void {
        const view = this.rows[index];
        if (!view) return;
        this.emit({ kind: LeagueJoinIntent.OpenUnion, union: view });
    }

    private emit(intent: LeagueJoinIntentEvent): void {
        EventMgr.instance.emit(LeagueJoinEvent.Intent, intent);
    }

    private bindClick(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueJoin] 按钮节点缺失，点击不会生效');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueJoin] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    static get searchPrompt(): string {
        return LEAGUE_TEXTS.hall.searchPrompt;
    }

    static sanitize(text: string): string {
        return sanitizeLeagueSearchInput(text);
    }

    static isValidSearchId(text: string): boolean {
        return isLeagueSearchId(text);
    }
}

function setLabelIfEmpty(node: Node | null, text: string): void {
    const label = node ? node.getComponentInChildren(Label) : null;
    if (label && !label.string) label.string = text;
}
