import { _decorator, Label, Node, Sprite, SpriteFrame } from 'cc';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { loadArt } from '../card/CardLineupIcons';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RefUtil } from '../../framework/ref/RefUtil';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { LEAGUE_LEVEL_PREVIEW_ART, leagueLevelShieldArt } from './LeagueArt';
import { LeagueLevelRow } from './LeagueLevelRow';
import { leagueRepository, type ILeagueRepository } from './LeagueRepository';
import {
    buildLeagueLevelSummary,
    buildLeagueLevelViews,
    parseUnionLevelRows,
    LEAGUE_UNION_LEVEL_TABLE,
    type ILeagueLevelSummaryView,
    type ILeagueLevelView,
    type ILeagueUnionRow,
} from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

/**
 * 联盟等级预览弹窗（2026-12-23 效果图改版）：
 * 顶部汇总当前联盟等级 / 成员上限；下方虚拟列表按分级盾徽展示各等级「最大可加入人数 +Δ」，
 * 当前等级一行用金边卡 +「当前」飘带高亮。
 */
@ccclass('LeagueLevelPreviewPage')
export class LeagueLevelPreviewPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueLevelPreview';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: Sprite, tooltip: 'SummaryBg/Shield：顶部汇总当前等级盾徽' })
    summaryShield: Sprite = null!;

    @property({ type: Label, tooltip: 'SummaryBg/Shield/Lv：顶部盾徽内 `Lv.N`' })
    summaryLvLabel: Label = null!;

    @property({ type: Label, tooltip: 'SummaryBg/LevelText：`当前联盟等级：N级`' })
    summaryLevelLabel: Label = null!;

    @property({ type: Label, tooltip: 'SummaryBg/CapText：`当前成员上限：N人`' })
    summaryCapLabel: Label = null!;

    @property({ type: VirtualScrollView, tooltip: 'LevelListView：等级列表（虚拟列表 + Mask）' })
    levelList: VirtualScrollView = null!;

    private rows: ILeagueLevelView[] = [];
    private summary: ILeagueLevelSummaryView | null = null;
    private shieldFrames: ReadonlyMap<string, SpriteFrame | null> = new Map();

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

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private async reload(): Promise<void> {
        const context = this.popupOpenContext;
        const [raw, myUnion, shieldFrames] = await Promise.all([
            this.readTable(),
            this.readMyUnion(),
            this.loadShieldFrames(),
        ]);
        if (!this.alive || context?.cancelled) return;

        const tableRows = parseUnionLevelRows(raw);
        const currentLevel = myUnion ? myUnion.level : 0;
        this.rows = buildLeagueLevelViews(tableRows, currentLevel);
        this.summary = buildLeagueLevelSummary(tableRows, currentLevel || 1, myUnion ? myUnion.maxCount : 0);
        this.shieldFrames = shieldFrames;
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

    protected async readMyUnion(): Promise<ILeagueUnionRow | null> {
        try {
            const snapshot = await this.repository.load();
            return snapshot.myUnion;
        } catch (error) {
            console.warn('[League] 当前联盟读取失败', error);
            return null;
        }
    }

    private async loadShieldFrames(): Promise<ReadonlyMap<string, SpriteFrame | null>> {
        const entries = await Promise.all(LEAGUE_LEVEL_PREVIEW_ART.shields.map(async (art) => {
            const frame = await loadArt(art, LEAGUE_ART_ROOT);
            return [art, frame] as const;
        }));
        return new Map(entries);
    }

    private present(): void {
        const summary = this.summary;
        if (!summary) return;

        this.summaryLvLabel.string = summary.lvText;
        this.summaryLevelLabel.string = summary.levelText;
        this.summaryCapLabel.string = summary.capText;
        const shieldFrame = this.shieldFrames.get(leagueLevelShieldArt(summary.level)) ?? null;
        if (shieldFrame) this.summaryShield.spriteFrame = shieldFrame;

        this.levelList.refreshList(this.rows);
        this.levelList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueLevelRow);
        const view = this.rows[index];
        if (!row) return;
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        const shieldFrame = this.shieldFrames.get(leagueLevelShieldArt(view.level)) ?? null;
        row.render(view, shieldFrame);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}