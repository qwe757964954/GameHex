import { _decorator, Button, Color, instantiate, Label, Node, SpriteFrame, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { loadArt } from '../card/CardLineupIcons';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ACTIVITY_ART_ROOT } from '../ArtPaths';
import { qualityFrameName } from '../common/QualityFrameArt';
import {
    ACTIVITY_ART_NAMES,
    boxArtKey,
    buttonArtKey,
} from './LayerActivityArt';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { activityRepository, type ActivityRequestResult, type IActivityRepository, type IActivitySnapshot, ActivityRequestExtra } from './LayerActivityRepository';
import { loadQualityFrameMap } from '../common/QualityFrameLoader';
import { requestMainJump } from '../main/MainJump';
import { itemNumberTextOf } from '../itemdetail/ItemDetailTable';
import { ActivityProgressBox, type IActivityBoxArt } from './ActivityProgressBox';
import { ActivityTaskRow, type IActivityRewardSlotView, type IActivityTaskRowView } from './ActivityTaskRow';
import {
    ACTIVITY_BAR_LAYOUT,
    ACTIVITY_PREVIEW_LAYOUT,
    barFillWidth,
    chestOffsetX,
} from './LayerActivityLayout';
import { RewardPreviewPage, type IRewardPreviewCell } from './RewardPreviewPage';
import { barRatioOf, boxPhaseOf, chestRatioOf, EMPTY_ACTIVITY_STATE, lastBoxCost, rewardGoodsOf, stateSignatureOf, taskHasRedDot, taskPhaseOf, taskProgressText, type IActivityProgressRow, type IActivityReward, type IActivityServerState, type IActivityTaskRow, ActivityBoxPhase, ActivityTaskPhase } from './LayerActivityTable';
import { ACTIVITY_TEXTS } from './LayerActivityTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('LayerActivityPage')
export class LayerActivityPage extends PopupBase {
    static prefabPath = 'ui/Activity/Activity';

    @property({ type: Node, tooltip: 'CloseBtn：右上角关闭按钮（挂 cc.Button）' })
    closeButton: Node = null;

    @property({ type: Label, tooltip: 'TitleLabel：标题横幅上的字（`每日任务`）' })
    titleLabel: Label = null;

    @property({ type: VirtualScrollView, tooltip: 'RowView：任务行列表（自带虚拟列表 + Mask）' })
    rowList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'ProgressStrip：周活跃整条（徽章 / 积分 / 条 / 宝箱都在它下面）' })
    progressStrip: Node = null;

    @property({ type: Node, tooltip: 'ProgressStrip/BarFill：进度条填充（锚点必须 (0,0.5)，靠改宽度走）' })
    barFill: Node = null!;

    @property({ type: Node, tooltip: 'ProgressStrip/BoxRow：宝箱容器（子节点在运行时从 BoxTemplate clone）' })
    boxRow: Node = null!;

    @property({ type: Node, tooltip: 'ProgressStrip/BoxRow/BoxTemplate：宝箱模板（默认隐藏，只用来 clone）' })
    boxTemplate: Node = null!;

    @property({ type: Label, tooltip: 'ProgressStrip/CoinLabel：当前周活跃积分' })
    coinLabel: Label = null;

    @property({ type: Label, tooltip: 'Hint：提示行（离线 / 空配置 / 操作失败时显示）' })
    hintLabel: Label = null;

    @property({ type: Color, tooltip: '提示文字异常态颜色；正常态取 prefab Label 颜色' })
    hintErrorColor: Color = new Color(226, 88, 74, 255);

    private repo: IActivityRepository = activityRepository;

    private readonly hintIdleColor = new Color();

    private closeAction: Button | null = null;
    private snapshot: IActivitySnapshot | null = null;
    private busy = false;

    private unsubscribe: (() => void) | null = null;

    private presentRevision = 0;
    private loadRevision = 0;

    private rows: IActivityTaskRow[] = [];

    private readonly rowActionHandlers = new WeakMap<ActivityTaskRow, { index: number; handler: () => void }>();

    private art: Map<string, SpriteFrame> | null = null;

    private qualityFrames: Map<string, SpriteFrame> | null = null;

    private iconFrames: Map<number, SpriteFrame> | null = null;

    private rowContext: {
        readonly snapshot: IActivitySnapshot;
        readonly qualityFrames: Map<string, SpriteFrame>;
        readonly iconFrames: Map<number, SpriteFrame>;
    } | null = null;

    protected onInit(): void {
        this.hintIdleColor.set(this.hintLabel.color);
        this.titleLabel.string = ACTIVITY_TEXTS.title;
        this.closeAction = this.closeButton.getComponent(Button);
        this.closeAction?.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.boxTemplate.active = false;
        this.bindBlankContent();
    }

    protected async onOpen(): Promise<void> {
        this.busy = false;
        this.setHint('');
        this.unsubscribe = this.repo.subscribe(this, this.onActivityCacheChanged);
        await this.reload();
    }

    protected onClose(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
    }

    setRepository(repository: IActivityRepository): void {
        this.repo = repository;
    }

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;
        const snapshot = await this.repo.load();
        if (!this.alive || revision !== this.loadRevision) return;
        this.snapshot = snapshot;
        await this.present();
    }

    private async present(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const revision = ++this.presentRevision;
        if (snapshot.tasks.length === 0 && snapshot.boxes.length === 0) {
            this.presentEmpty(snapshot);
            return;
        }
        const rows = snapshot.tasks.slice();
        const [, qualityFrames, iconFrames] = await Promise.all([
            this.loadArtFrames(),
            this.loadQualityFrames(),
            this.loadIconFrames(snapshot, rows),
        ]);
        if (!this.alive || revision !== this.presentRevision) return;
        this.presentRows(snapshot, rows, qualityFrames, iconFrames);
        this.presentStrip(snapshot);
        this.coinLabel.string = String(snapshot.state.coin);
        this.setHint('');
    }

    private presentRows(
        snapshot: IActivitySnapshot,
        rows: IActivityTaskRow[],
        qualityFrames: Map<string, SpriteFrame>,
        iconFrames: Map<number, SpriteFrame>,
    ): void {
        this.rows = rows;
        this.iconFrames = iconFrames;
        this.rowContext = { snapshot, qualityFrames, iconFrames };
        const list = this.rowList;
        list.renderItemFn = (node, index) => this.renderRow(node, index);
        list.refreshList(this.rows);
    }

    private bindRowAction(view: ActivityTaskRow, rowIndex: number): void {
        let binding = this.rowActionHandlers.get(view);
        if (!binding) {
            const entry: { index: number; handler: () => void } = {
                index: rowIndex,
                handler: () => {
                    const index = entry.index;
                    const current = this.rows[index];
                    if (current) void this.onRowAction(current);
                },
            };
            binding = entry;
            this.rowActionHandlers.set(view, entry);
        } else {
            binding.index = rowIndex;
        }
        view.onAction = binding.handler;
    }

    private renderRow(node: Node, index: number): void {
        const view = node.getComponent(ActivityTaskRow);
        this.bindRowAction(view, index);
        const context = this.rowContext;
        const row = this.rows[index];
        if (!context || !row) {
            view.hide();
            return;
        }
        node.active = true;
        view.render(this.buildRowView(context.snapshot, row, context.qualityFrames, context.iconFrames, view.slotCount));
    }

    private buildRowView(
        snapshot: IActivitySnapshot,
        row: IActivityTaskRow,
        qualityFrames: Map<string, SpriteFrame>,
        iconFrames: Map<number, SpriteFrame>,
        maxSlots: number,
    ): IActivityTaskRowView {
        const phase = taskPhaseOf(row, snapshot.state);
        const texts = ACTIVITY_TEXTS;
        if (row.rewards.length > maxSlots) {
            console.warn(
                `[Activity] 任务 ${row.resId} 有 ${row.rewards.length} 条奖励，`
                + `超过行模板的 ${maxSlots} 个槽位，多余的不会显示`,
            );
        }
        const slots: IActivityRewardSlotView[] = [];
        for (let index = 0; index < Math.min(row.rewards.length, maxSlots); index++) {
            const reward = row.rewards[index];
            slots.push({
                qualityFrame: this.qualityFrameOf(reward.resId, snapshot, qualityFrames),
                iconFrame: iconFrames.get(reward.resId) ?? null,
                numberText: itemNumberTextOf(reward.number),
            });
        }
        const tone = phase === ActivityTaskPhase.Claimable ? 'green' : phase === ActivityTaskPhase.Goto ? 'blue' : 'gray';
        return {
            title: taskProgressText(row, snapshot.state, texts.taskProgress),
            actionText: phase === ActivityTaskPhase.Claimable ? texts.taskClaim
                : phase === ActivityTaskPhase.Taken ? texts.taskTaken
                    : phase === ActivityTaskPhase.Goto ? texts.taskGoto
                        : texts.taskUndone,
            actionFrame: this.artFrameOf(buttonArtKey(tone)),
            actionEnabled: phase === ActivityTaskPhase.Claimable || phase === ActivityTaskPhase.Goto,
            actionVisible: phase !== ActivityTaskPhase.Taken,
            redDot: taskHasRedDot(row, snapshot.state),
            taken: phase === ActivityTaskPhase.Taken,
            slots,
        };
    }

    private presentStrip(snapshot: IActivitySnapshot): void {
        const boxes = snapshot.boxes;
        const costMax = lastBoxCost(boxes);
        this.barFill.setPosition(ACTIVITY_BAR_LAYOUT.barLeft, ACTIVITY_BAR_LAYOUT.barCenterY, 0);
        const fill = this.barFill.getComponent(UITransform);
        fill.setContentSize(barFillWidth(barRatioOf(snapshot.state, boxes)), ACTIVITY_BAR_LAYOUT.barHeight);
        this.rebuildBoxes(boxes, snapshot.state, costMax);
    }

    private rebuildBoxes(
        boxes: readonly IActivityProgressRow[],
        state: IActivityServerState,
        costMax: number,
    ): void {
        const row = this.boxRow;
        const template = this.boxTemplate;
        if (!row || !template) return;
        for (const child of row.children.slice()) {
            if (child === template) continue;
            child.destroy();
        }
        const boxArt: IActivityBoxArt = {
            taken: this.artFrameOf(boxArtKey(ActivityBoxPhase.Taken)),
            claimable: this.artFrameOf(boxArtKey(ActivityBoxPhase.Claimable)),
            locked: this.artFrameOf(boxArtKey(ActivityBoxPhase.Locked)),
        };
        for (let index = 0; index < boxes.length; index++) {
            const data = boxes[index];
            const node = instantiate(template);
            node.name = `Box${index + 1}`;
            node.parent = row;
            node.active = true;
            const transform = node.getComponent(UITransform);
            transform.setContentSize(ACTIVITY_BAR_LAYOUT.chestNodeWidth, ACTIVITY_BAR_LAYOUT.chestNodeHeight);
            node.setPosition(chestOffsetX(chestRatioOf(data, costMax)), ACTIVITY_BAR_LAYOUT.chestCenterY, 0);
            const view = node.getComponent(ActivityProgressBox);
            view.applyArtSize(ACTIVITY_BAR_LAYOUT.chestArtSize);
            view.onClick = () => void this.onBoxClick(index, data, view.chestButton ?? node);
            view.render(data.cost, boxPhaseOf(data, index, state), boxArt, ACTIVITY_TEXTS.taskClaim);
        }
    }

    private presentEmpty(snapshot: IActivitySnapshot): void {
        this.rows = [];
        this.rowContext = null;
        this.rowList.refreshList([]);
        this.clearBoxes();
        this.barFill.setPosition(ACTIVITY_BAR_LAYOUT.barLeft, ACTIVITY_BAR_LAYOUT.barCenterY, 0);
        const fill = this.barFill.getComponent(UITransform);
        fill.setContentSize(0, ACTIVITY_BAR_LAYOUT.barHeight);
        this.coinLabel.string = String(snapshot.state.coin);
        this.setHint(ACTIVITY_TEXTS.empty);
    }

    private clearBoxes(): void {
        const row = this.boxRow;
        if (!row) return;
        for (const child of row.children.slice()) {
            if (child === this.boxTemplate) continue;
            child.destroy();
        }
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private onActivityCacheChanged(): void {
        if (!this.isPopupOpen || this.busy) return;
        if (!this.hasPendingCacheChange()) return;
        void this.reload();
    }

    private hasPendingCacheChange(): boolean {
        const current = stateSignatureOf(this.snapshot?.state ?? EMPTY_ACTIVITY_STATE);
        return stateSignatureOf(this.repo.peekState()) !== current;
    }

    private async onRowAction(row: IActivityTaskRow): Promise<void> {
        const snapshot = this.snapshot;
        if (this.busy || !snapshot) return;
        if (snapshot.state.instanceId <= 0) {
            this.setHint(ACTIVITY_TEXTS.notOpen, true);
            return;
        }
        const phase = taskPhaseOf(row, snapshot.state);
        if (phase === ActivityTaskPhase.Claimable) {
            await this.runWrite(() => this.repo.claimTask(row.resId, this));
            return;
        }
        if (phase === ActivityTaskPhase.Goto) {
            requestMainJump(this, { goto: row.goto });
        }
    }

    private async onBoxClick(index: number, data: IActivityProgressRow, anchorNode: Node | null): Promise<void> {
        const snapshot = this.snapshot;
        if (this.busy || !snapshot) return;
        if (snapshot.state.instanceId <= 0) {
            this.setHint(ACTIVITY_TEXTS.notOpen, true);
            return;
        }
        if (boxPhaseOf(data, index, snapshot.state) !== ActivityBoxPhase.Claimable) {
            this.openBoxPreview(data, anchorNode);
            return;
        }
        await this.runWrite(() => this.repo.claimBox(data.id, this));
    }

    private openBoxPreview(data: IActivityProgressRow, anchorNode: Node | null): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;
        const rewards = data.rewards;
        if (rewards.length === 0) {
            this.setHint(ACTIVITY_TEXTS.boxRewardEmpty, true);
            return;
        }
        if (rewards.length > ACTIVITY_PREVIEW_LAYOUT.maxCells) {
            console.warn(
                `[Activity] 宝箱 ${data.id} 有 ${rewards.length} 条奖励，`
                + `超过预览气泡的 ${ACTIVITY_PREVIEW_LAYOUT.maxCells} 格，多余的不会显示`,
            );
        }
        const box = anchorNode?.getComponent(UITransform)?.getBoundingBoxToWorld();
        if (!box) {
            this.setHint(ACTIVITY_TEXTS.failed, true);
            return;
        }
        const qualityFrames = this.qualityFrames ?? new Map<string, SpriteFrame>();
        const cells: IRewardPreviewCell[] = [];
        for (let i = 0; i < Math.min(rewards.length, ACTIVITY_PREVIEW_LAYOUT.maxCells); i += 1) {
            const reward = rewards[i];
            cells.push({
                qualityFrame: this.qualityFrameOf(reward.resId, snapshot, qualityFrames),
                iconFrame: this.iconFrames?.get(reward.resId) ?? null,
                numberText: itemNumberTextOf(reward.number),
                resId: reward.resId,
                number: reward.number,
            });
        }
        RewardPreviewPage.showAt({
            cells,
            anchor: { left: box.x, bottom: box.y, width: box.width, height: box.height },
        });
    }

    private async runWrite(write: () => Promise<ActivityRequestResult>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        const result = await write();
        this.busy = false;
        if (!this.alive) return;
        if (result === NetRequestStatus.Offline) {
            this.setHint(ACTIVITY_TEXTS.offline, true);
            await this.reloadIfCacheChanged();
            return;
        }
        if (result === ActivityRequestExtra.NoInstance) {
            this.setHint(ACTIVITY_TEXTS.notOpen, true);
            await this.reloadIfCacheChanged();
            return;
        }
        if (result === NetRequestStatus.Failed) {
            this.setHint(ACTIVITY_TEXTS.failed, true);
            await this.reloadIfCacheChanged();
            return;
        }
        this.setHint('');
        await this.reload();
    }

    private async reloadIfCacheChanged(): Promise<void> {
        if (!this.hasPendingCacheChange()) return;
        await this.reload();
    }

    private async loadArtFrames(): Promise<Map<string, SpriteFrame>> {
        const cached = this.art;
        if (cached) return cached;
        const frames = new Map<string, SpriteFrame>();
        const entries = Object.entries(ACTIVITY_ART_NAMES);
        await Promise.all(entries.map(async ([key, name]) => {
            const frame = await loadArt(name, ACTIVITY_ART_ROOT);
            if (frame) frames.set(key, frame);
        }));
        this.art = frames;
        return frames;
    }

    private async loadQualityFrames(): Promise<Map<string, SpriteFrame>> {
        const cached = this.qualityFrames;
        if (cached) return cached;
        const frames = await loadQualityFrameMap();
        this.qualityFrames = frames;
        return frames;
    }

    private async loadIconFrames(
        snapshot: IActivitySnapshot,
        rows: readonly IActivityTaskRow[],
    ): Promise<Map<number, SpriteFrame>> {
        const frames = new Map<number, SpriteFrame>();
        const wanted = new Map<number, { root: string; name: string }>();
        const want = (rewards: readonly IActivityReward[]): void => {
            for (const reward of rewards) {
                if (wanted.has(reward.resId)) continue;
                const ref = resolveRewardIconRef(rewardGoodsOf(reward.resId, snapshot.items, snapshot.resources));
                if (ref) wanted.set(reward.resId, { root: ref.root, name: ref.name });
            }
        };
        for (const row of rows) want(row.rewards);
        for (const box of snapshot.boxes) want(box.rewards);
        if (wanted.size === 0) return frames;
        await Promise.all(Array.from(wanted.entries()).map(async ([resId, ref]) => {
            const frame = await loadArt(ref.name, ref.root);
            if (frame) frames.set(resId, frame);
        }));
        return frames;
    }

    private artFrameOf(key: string): SpriteFrame | null {
        return this.art?.get(key) ?? null;
    }

    private qualityFrameOf(
        resId: number,
        snapshot: IActivitySnapshot,
        qualityFrames: Map<string, SpriteFrame>,
    ): SpriteFrame | null {
        const info = rewardGoodsOf(resId, snapshot.items, snapshot.resources);
        const quality = info ? info.quality : 1;
        return qualityFrames.get(qualityFrameName(quality)) ?? null;
    }

    private setHint(text: string, error: boolean = false): void {
        this.hintLabel.string = text;
        this.hintLabel.color = error ? this.hintErrorColor : this.hintIdleColor;
    }

    private bindBlankContent(): void {
        const interactive: Node[] = [];
        for (const node of [this.closeButton, this.progressStrip, this.rowList.node]) {
            if (node && node.isValid) interactive.push(node);
        }
        this.contentNodes = interactive;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    onDestroy(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        super.onDestroy();
    }
}
