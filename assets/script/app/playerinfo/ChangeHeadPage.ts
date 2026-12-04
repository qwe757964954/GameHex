import { _decorator, Button, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { Toast } from '../common/Toast';
import { HeadArt } from '../HeadArt';
import { ChangeHeadItem } from './ChangeHeadItem';
import { HeadGridList } from './HeadGridList';
import { PLATFORM_HEAD_ID, writeFailText } from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { playerInfoRepository } from './PlayerInfoRepository';
import type { IHeadEntry, IPlayerInfoRepository } from './PlayerInfoRepository';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/** `ChangeHeadPage.open()` 的 `userData`。 */
export interface IChangeHeadParams {
    /**
     * 已拥有的头像 `resId` 集合，用来判「解锁 / 未解锁」。
     *
     * 不传 = 全部解锁：工程里没有背包 getter，`loadHeads()` 拿不到 `touxiang` 类道具。
     * 这个入口留给单测 / 探针喂假集合，验证灰化分支。
     */
    ownedResIds?: ReadonlySet<number> | readonly number[] | null;
}

/**
 * 「更换头像」弹窗：头像大预览 + 描述 + 4 列 × 2 行头像网格 + 确认。
 *
 * 版面：弹窗底 + 标题 + 关闭 → 头像预览 + 描述 → 头像网格 → 确认。
 *
 * 判定：
 * ① 选中：`entry.id === selectId` → `setSelected`
 * ② 解锁：`entry.unlocked`（`loadHeads()` 按已拥有集合算）→ `setLocked`
 * ③ 确认：未解锁 → 提示；与当前头像相同 → 直接关；否则发请求，成功再关。
 *
 * 未接入：
 * ① 平台头像（id 0）需要远端贴图加载器，当前拿不到图 ⇒ 恒 `null`。
 * ② 头像红点没有对应的红点变量类 ⇒ 恒隐藏。
 * ③ 不拉平台用户信息（没有平台 SDK 出口）。
 */
@ccclass('ChangeHeadPage')
export class ChangeHeadPage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/ChangeHead';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮' })
    closeButton: Node = null;

    // ---------- 预览区 ----------
    @property({ type: Sprite, tooltip: 'HeadBox/HeadIcon：当前选中头像的大预览' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'DescLabel：头像名 / 「自定义头像」' })
    descLabel: Label = null!;

    // ---------- 列表 ----------
    @property({ type: HeadGridList, tooltip: 'List：4 列 × 2 行头像网格' })
    grid: HeadGridList = null!;

    // ---------- 底部 ----------
    @property({ type: Node, tooltip: 'ConfirmBtn：确认' })
    confirmButton: Node = null;

    /** 数据端口；测试 / 探针可替换。 */
    private repo: IPlayerInfoRepository = playerInfoRepository;
    /** 列表数据（顺序与 `HeadGridList` 的下标一致）。 */
    private entries: readonly IHeadEntry[] = [];
    /** `resId` → 图（铺界面之前全部 await 完）。 */
    private frames = new Map<number, SpriteFrame | null>();
    /** 当前选中（还没提交）。 */
    private selectId = PLATFORM_HEAD_ID;
    /** 服务端当前头像（判「有没有变」）。 */
    private currentId = PLATFORM_HEAD_ID;
    /** 解锁判定用的「已拥有」集合。 */
    private owned: ReadonlySet<number> | readonly number[] | null = null;
    /** 每次取数递增，丢弃过期结果。 */
    private loadRevision = 0;
    /** 确认请求进行中（防连点）。 */
    private confirming = false;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.confirmButton.on(Button.EventType.CLICK, this.onConfirm, this);

        // Grid 的两个回调只在这里绑一次；回调体按 `dataIndex` 现取 `this.entries`
        // （在 onInit 里捕获入参会永远显示第一屏）。
        if (this.grid) {
            this.grid.renderItem = (node: Node, dataIndex: number) => this.renderItem(node, dataIndex);
            this.grid.onItemClick = (dataIndex: number) => this.onItemClick(dataIndex);
        }
    }

    protected async onOpen(userData?: IChangeHeadParams): Promise<void> {
        this.owned = userData?.ownedResIds ?? null;
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.entries = [];
        this.frames.clear();
        this.owned = null;
        this.confirming = false;
    }

    /** 供测试 / 探针注入替身 Repository。 */
    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    /** 弹窗还活着吗（异步回来时页面可能已被关掉）。 */
    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    // ============================================================
    // 取数与渲染
    // ============================================================

    private async reload(): Promise<void> {
        const revision = ++this.loadRevision;

        const snapshot = await this.repo.loadSelf();
        if (!this.alive || revision !== this.loadRevision) return;

        const entries = await this.repo.loadHeads(this.owned);
        if (!this.alive || revision !== this.loadRevision) return;

        // 图先全部 await 完再铺界面：`renderItem` 是同步回调，里面 await 只会漏出一帧空白格。
        const frames = await this.loadAllFrames(entries);
        if (!this.alive || revision !== this.loadRevision) return;

        this.frames = frames;
        this.entries = entries;
        this.currentId = snapshot.img;
        this.selectId = snapshot.img;

        this.grid.refreshList(this.entries.length);
        this.presentDesc();
        this.presentPreview();
    }

    /** 把列表里每一张头像的图都取回来（失败的记 `null`，格子留底框）。 */
    private async loadAllFrames(entries: readonly IHeadEntry[]): Promise<Map<number, SpriteFrame | null>> {
        const out = new Map<number, SpriteFrame | null>();
        await Promise.all(entries.map(async (entry) => {
            out.set(entry.id, await this.loadFrameOf(entry));
        }));
        return out;
    }

    /**
     * 一格的头像图。
     *
     * 平台头像（id 0）要走远端 url，当前没有远端贴图加载器 ⇒ 恒 `null`。
     * 不用别的头像顶替，避免把「平台头像」显示成「表里头像」。
     */
    private async loadFrameOf(entry: IHeadEntry): Promise<SpriteFrame | null> {
        if (entry.id === PLATFORM_HEAD_ID) return null;
        const id = String(entry.id);
        return id ? HeadArt.loadHeadFrame(id) : null;
    }

    // ---------- 铺界面 ----------

    /**
     * 铺一格。
     *
     * 每一项都无条件写：槽位会被不同头像复用，「没数据就不动」会把上一屏的图 / 选中框留在屏幕上。
     */
    private renderItem(node: Node, dataIndex: number): void {
        const item = node.getComponent(ChangeHeadItem);
        const entry = this.entries[dataIndex];
        if (!entry) return;

        item.dataIndex = dataIndex;
        item.setHead(this.frames.get(entry.id) ?? null);
        item.setSelected(entry.id === this.selectId);
        item.setLocked(!entry.unlocked);
        // 头像红点没有变量类，恒灭。
        item.setNew(false);
    }

    /** 点一格：只改选中，不提交（提交在确认按钮）。 */
    private onItemClick(dataIndex: number): void {
        const entry = this.entries[dataIndex];
        if (!entry) return;
        this.selectId = entry.id;
        this.presentDesc();
        this.presentPreview();
        // 重铺槽位让选中框跟上。用同一个 `total` 调 `refreshList`：它只把越界的
        // `_topRow` 收敛回上界，不会把滚动位置重置回顶部。
        this.grid.refreshList(this.entries.length);
    }

    /** 顶部大预览 = 当前选中的头像。 */
    private presentPreview(): void {
        this.headIcon.spriteFrame = this.frames.get(this.selectId) ?? null;
    }

    /** 描述文案：平台头像显示「自定义头像」，其余取表里该头像的 `name`。 */
    private presentDesc(): void {
        if (this.selectId === PLATFORM_HEAD_ID) {
            this.descLabel.string = PLAYER_INFO_TEXTS.changeHeadPlatformDesc;
            return;
        }
        const entry = this.entries.find((e) => e.id === this.selectId);
        this.descLabel.string = entry ? entry.name : PLAYER_INFO_TEXTS.changeHeadNoName;
    }

    // ============================================================
    // 交互
    // ============================================================

    /** 关闭按钮。 */
    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /**
     * 确认。
     *
     * 未解锁 → 提示；与当前头像相同 → 直接关；否则发请求，成功才关。
     * `offline`（包没发出去）与 `failed`（发出去了没成）分开提示，见 `writeFailText`。
     */
    private async onConfirm(): Promise<void> {
        if (this.confirming) return;

        const entry = this.entries.find((e) => e.id === this.selectId);
        if (!entry || !entry.unlocked) {
            Toast.show(PLAYER_INFO_TEXTS.changeHeadLocked);
            return;
        }
        if (this.selectId === this.currentId) {
            this.close(PopupCloseReason.Manual);
            return;
        }

        this.confirming = true;
        try {
            const result = await this.repo.changeHead(this.selectId);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) this.close(PopupCloseReason.Manual);
            else Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.changeHeadFailed));
        } finally {
            this.confirming = false;
        }
    }

    /** 探针用：当前选中的头像 `resId`。 */
    get selectedId(): number {
        return this.selectId;
    }

    /** 探针用：列表条数。 */
    get headCount(): number {
        return this.entries.length;
    }
}
