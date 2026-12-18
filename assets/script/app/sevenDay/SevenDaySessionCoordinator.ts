import type { SpriteFrame } from 'cc';
import type { IItemIconRef } from '../common/RewardIcon';
import { NetRequestStatus } from '../../core/types/NetResult';
import type {
    ISevenDayRepository,
    ISevenDaySnapshot,
    ISevenDayWriteResult,
} from './SevenDayRepository';
import {
    boxStateOf,
    isDayUnlocked,
    listDayTabs,
    SevenDayBoxState,
    SevenDayListRow,
    SevenDayShopState,
    SevenDayTaskState,
    shopStateOf,
    taskStateOf,
    type ISevenDayTabGroup,
    type SevenDayListRowEvent,
} from './SevenDayTable';
import { SEVEN_DAY_TEXTS } from './SevenDayTexts';
import {
    buildSevenDayBoxView,
    buildSevenDayDayTabView,
    buildSevenDayPageTabViews,
    buildSevenDayRowView,
    collectSevenDayIconRefs,
    deriveSevenDayCurDay,
    formatSevenDayTime,
    hiddenSevenDayBoxView,
    listSevenDayRows,
    resolveSelectedDay,
    resolveSelectedTab,
    SEVEN_DAY_BOX_SLOT_COUNT,
    SEVEN_DAY_DAY_COUNT,
    type ISevenDayBoxView,
    type ISevenDayDayTabView,
    type ISevenDayPageTabView,
    type ISevenDayRewardRowView,
} from './SevenDayViewState';

export interface ISevenDayViewState {
    readonly mode: 'empty' | 'content';
    readonly dataRevision: number;
    readonly timeText: string;
    readonly pointText: string;
    readonly hintText: string;
    readonly hintError: boolean;
    readonly showTabBar: boolean;
    readonly dayTabs: readonly ISevenDayDayTabView[];
    readonly pageTabs: readonly ISevenDayPageTabView[];
    readonly boxes: readonly ISevenDayBoxView[];
    readonly rowCount: number;
}

export interface ISevenDayCoordinatorPorts {
    repo: ISevenDayRepository;
    caller: object;
    isAlive: () => boolean;
    frameTimeMs: () => number;
    loadQualityFrames: () => Promise<Map<string, SpriteFrame>>;
    loadIconFrame: (ref: IItemIconRef) => Promise<SpriteFrame | null>;
    showReward: (goods: CmdGoods[]) => void;
    requestJump: (goto: number) => void;
    showPageTabBar?: boolean;
}

interface ISevenDayRowContext {
    readonly snapshot: ISevenDaySnapshot;
    readonly qualityFrames: ReadonlyMap<string, SpriteFrame>;
    readonly iconFrames: ReadonlyMap<number, SpriteFrame>;
}

const HIDDEN_DAY_TAB: ISevenDayDayTabView = Object.freeze({
    hidden: true,
    label: '',
    unlocked: false,
    selected: false,
    hasRedDot: false,
});

export class SevenDaySessionCoordinator {
    private readonly ports: ISevenDayCoordinatorPorts;
    private readonly showPageTabBar: boolean;
    private listener: ((view: ISevenDayViewState) => void) | null = null;
    private disposed = false;
    private snapshot: ISevenDaySnapshot | null = null;
    private snapshotFrameTimeMs = 0;
    private lastTickFrameTimeMs: number | null = null;
    private selectedDay = 0;
    private selectedTab = '';
    private busy = false;
    private mode: 'empty' | 'content' = 'empty';
    private tabs: ISevenDayTabGroup[] = [];
    private rows: SevenDayListRowEvent[] = [];
    private rowContext: ISevenDayRowContext | null = null;
    private qualityFrames: Map<string, SpriteFrame> | null = null;
    private readonly iconFrames = new Map<number, SpriteFrame>();
    private presentRevision = 0;
    private loadRevision = 0;
    private dataRevision = 0;
    private timeText = '';
    private hintText = '';
    private hintError = false;

    constructor(ports: ISevenDayCoordinatorPorts) {
        this.ports = ports;
        this.showPageTabBar = ports.showPageTabBar === true;
    }

    get viewState(): ISevenDayViewState {
        return this.buildViewState();
    }

    setViewListener(listener: ((view: ISevenDayViewState) => void) | null): void {
        this.listener = listener;
    }

    setRepository(repository: ISevenDayRepository): void {
        this.ports.repo = repository;
    }

    async open(): Promise<void> {
        this.busy = false;
        this.selectedTab = '';
        this.hintText = '';
        this.hintError = false;
        const refreshed = await this.ports.repo.refreshFromServer(this.ports.caller);
        if (!this.alive()) return;
        await this.reload();
        if (!this.alive()) return;
        if (!refreshed) this.setHint(SEVEN_DAY_TEXTS.offline, true);
    }

    tick(): void {
        const snapshot = this.snapshot;
        if (!snapshot || !this.alive()) return;
        const frameTimeMs = this.ports.frameTimeMs();
        if (this.lastTickFrameTimeMs !== null && frameTimeMs - this.lastTickFrameTimeMs < 1000) return;
        this.lastTickFrameTimeMs = frameTimeMs;
        const nowMs = this.frameNowMs();
        const nextTimeText = formatSevenDayTime(snapshot, nowMs);
        if (nextTimeText !== this.timeText) {
            this.timeText = nextTimeText;
            this.emit();
        }
        if (deriveSevenDayCurDay(snapshot, nowMs) !== snapshot.curDay && !this.busy) {
            void this.reload();
        }
    }

    selectDay(day: number): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        if (!isDayUnlocked(day, snapshot.curDay)) {
            this.setHint(SEVEN_DAY_TEXTS.dayLocked, false);
            return;
        }
        if (day === this.selectedDay) return;
        this.selectedDay = day;
        this.selectedTab = '';
        this.setHint('', false);
        void this.safePresent();
    }

    selectPageTab(typeName: string): void {
        if (!this.snapshot || typeName.length === 0 || typeName === this.selectedTab) return;
        this.selectedTab = typeName;
        void this.safePresent();
    }

    activateRow(index: number): void {
        const snapshot = this.snapshot;
        const row = this.rows[index];
        if (!snapshot || !row || this.busy || !this.alive()) return;
        if (row.kind === SevenDayListRow.Task) {
            const state = taskStateOf(row.task, snapshot.state);
            if (state === SevenDayTaskState.Claimable) {
                void this.runWrite(() => this.ports.repo.claimTaskReward(row.task.days, this.ports.caller));
                return;
            }
            if (state === SevenDayTaskState.Goto) {
                this.ports.requestJump(row.task.goto);
            }
            return;
        }
        const state = shopStateOf(row.shop, snapshot.state);
        if (state === SevenDayShopState.SoldOut) return;
        void this.runWrite(() => this.ports.repo.buyShop(row.shop.id, this.ports.caller));
    }

    activateBox(slot: number): void {
        const snapshot = this.snapshot;
        if (!snapshot || this.busy || !this.alive()) return;
        const row = snapshot.boxes[slot];
        if (!row) return;
        if (boxStateOf(row, snapshot.state) !== SevenDayBoxState.Claimable) return;
        void this.runWrite(() => this.ports.repo.claimBox(row.resId, this.ports.caller));
    }

    rowViewAt(index: number): ISevenDayRewardRowView | null {
        if (this.mode !== 'content' || !this.rowContext) return null;
        const row = this.rows[index];
        if (!row) return null;
        return buildSevenDayRowView(
            this.rowContext.snapshot,
            row,
            this.rowContext.qualityFrames,
            this.rowContext.iconFrames,
        );
    }

    dispose(): void {
        this.disposed = true;
        this.loadRevision++;
        this.presentRevision++;
        this.listener = null;
    }

    private alive(): boolean {
        return !this.disposed && this.ports.isAlive();
    }

    private frameNowMs(): number {
        const snapshot = this.snapshot;
        if (!snapshot) return 0;
        const elapsed = Math.max(0, this.ports.frameTimeMs() - this.snapshotFrameTimeMs);
        return snapshot.now + elapsed;
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        try {
            const snapshot = await this.ports.repo.load();
            if (!this.alive() || revision !== this.loadRevision) return;
            this.snapshot = snapshot;
            this.snapshotFrameTimeMs = this.ports.frameTimeMs();
            this.lastTickFrameTimeMs = this.snapshotFrameTimeMs;
            if (snapshot.tasks.length === 0 && snapshot.shops.length === 0) {
                this.presentEmpty();
                return;
            }
            this.selectedDay = resolveSelectedDay(snapshot, this.selectedDay);
            await this.present();
        } catch (error) {
            if (this.alive() && revision === this.loadRevision) {
                console.error('[SevenDay] 加载活动数据失败', error);
                this.setHint(SEVEN_DAY_TEXTS.failed, true);
            }
        }
    }

    private async safePresent(): Promise<void> {
        try {
            await this.present();
        } catch (error) {
            if (this.alive()) {
                console.error('[SevenDay] 刷新展示数据失败', error);
                this.setHint(SEVEN_DAY_TEXTS.failed, true);
            }
        }
    }

    private async present(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const revision = ++this.presentRevision;
        const tabs = this.showPageTabBar
            ? listDayTabs(snapshot.tasks, snapshot.shops, this.selectedDay)
            : [];
        this.selectedTab = resolveSelectedTab(tabs, this.selectedTab);
        const rows = listSevenDayRows(snapshot, this.selectedDay, this.selectedTab, this.showPageTabBar);
        const [qualityFrames, iconFrames] = await Promise.all([
            this.ensureQualityFrames(),
            this.ensureIconFrames(snapshot, rows),
        ]);
        if (!this.alive() || revision !== this.presentRevision) return;
        this.tabs = tabs;
        this.rows = rows;
        this.rowContext = { snapshot, qualityFrames, iconFrames };
        this.mode = 'content';
        this.timeText = formatSevenDayTime(snapshot, this.frameNowMs());
        this.dataRevision++;
        this.emit();
    }

    private presentEmpty(): void {
        this.tabs = [];
        this.rows = [];
        this.rowContext = null;
        this.selectedTab = '';
        this.mode = 'empty';
        this.timeText = '';
        this.hintText = SEVEN_DAY_TEXTS.empty;
        this.hintError = false;
        this.dataRevision++;
        this.emit();
    }

    private async ensureQualityFrames(): Promise<Map<string, SpriteFrame>> {
        if (this.qualityFrames) return this.qualityFrames;
        const frames = await this.ports.loadQualityFrames();
        this.qualityFrames = frames;
        return frames;
    }

    private async ensureIconFrames(
        snapshot: ISevenDaySnapshot,
        rows: readonly SevenDayListRowEvent[],
    ): Promise<ReadonlyMap<number, SpriteFrame>> {
        const wanted = collectSevenDayIconRefs(snapshot, rows);
        const missing: Array<[number, IItemIconRef]> = [];
        for (const [resId, ref] of wanted) {
            if (!this.iconFrames.has(resId)) missing.push([resId, ref]);
        }
        await Promise.all(missing.map(async ([resId, ref]) => {
            const frame = await this.ports.loadIconFrame(ref);
            if (frame) this.iconFrames.set(resId, frame);
        }));
        return this.iconFrames;
    }

    private async runWrite(write: () => Promise<ISevenDayWriteResult>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            const result = await write();
            if (!this.alive()) return;
            if (result.status === NetRequestStatus.Ok) {
                this.ports.showReward(result.goods);
                this.setHint('', false);
                await this.reload();
                return;
            }
            const text = result.status === NetRequestStatus.Offline
                ? SEVEN_DAY_TEXTS.offline
                : SEVEN_DAY_TEXTS.failed;
            if (result.aligned) {
                await this.reload();
                if (!this.alive()) return;
            }
            this.setHint(text, true);
        } catch (error) {
            if (this.alive()) {
                console.error('[SevenDay] 写请求失败', error);
                this.setHint(SEVEN_DAY_TEXTS.failed, true);
            }
        } finally {
            this.busy = false;
        }
    }

    private setHint(text: string, error: boolean): void {
        this.hintText = text;
        this.hintError = error;
        this.emit();
    }

    private buildViewState(): ISevenDayViewState {
        const snapshot = this.snapshot;
        const content = this.mode === 'content' && snapshot !== null && this.rowContext !== null;
        const dayTabs: ISevenDayDayTabView[] = [];
        for (let day = 1; day <= SEVEN_DAY_DAY_COUNT; day++) {
            dayTabs.push(content && snapshot ? buildSevenDayDayTabView(snapshot, day, this.selectedDay) : HIDDEN_DAY_TAB);
        }
        const pageTabs = content && snapshot && this.showPageTabBar
            ? buildSevenDayPageTabViews(snapshot, this.selectedDay, this.selectedTab, this.tabs)
            : [];
        const boxes: ISevenDayBoxView[] = [];
        for (let slot = 0; slot < SEVEN_DAY_BOX_SLOT_COUNT; slot++) {
            boxes.push(content && snapshot && this.rowContext
                ? buildSevenDayBoxView(snapshot, slot, this.rowContext.qualityFrames, this.rowContext.iconFrames)
                : hiddenSevenDayBoxView());
        }
        return {
            mode: content ? 'content' : 'empty',
            dataRevision: this.dataRevision,
            timeText: this.timeText,
            pointText: content && snapshot ? String(snapshot.state.point) : '0',
            hintText: this.hintText,
            hintError: this.hintError,
            showTabBar: content && this.showPageTabBar,
            dayTabs,
            pageTabs,
            boxes,
            rowCount: content ? this.rows.length : 0,
        };
    }

    private emit(): void {
        this.listener?.(this.buildViewState());
    }
}