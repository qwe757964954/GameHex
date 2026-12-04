import { sys } from 'cc';
import { GameNet } from '../../net/GameNet';
import { RequestCityChapterInfo } from './RequestTerritoryChapterInfoMsg';
import {
    normalizeChapterInfo,
    resolveSelectedChapter,
    type ITerritoryChapterInfo,
} from '../model/TerritoryChapterInfo';

import { READ_TIMEOUT_MS_LONG as READ_TIMEOUT_MS } from '../../net/Timeouts';
import { NetRequestStatus } from '../../../core/types/NetResult';
/**
 * 占城（领地）账号级章节汇总 Repository（进程级单例）。
 *
 * 与单章格子的 TerritoryCellRepository 分工：本类只存跨章汇总（上次挂机时间、已开放章节
 * 与服务端选择章节），登录后拉一次并持久化到本地，冒险页打开时直接读取。
 * 服务端 Bro 是整包覆盖而非增量，收到后直接替换，不做集合并集，避免回档时本地不收敛。
 */

/** 读超时：与单章格子 Req 同一档（5s）；登录后并行发，不阻塞主流程。 */

/** localStorage key 前缀（与 `TerritorySaveStore` 同 namespace 口径）。 */
const STORAGE_KEY = 'territory.chapterInfo.v1';

/** 兜底章节：服务端一条都没给时，冒险页至少能开第 1 章。 */
const FALLBACK_CHAPTERS: readonly number[] = [1];

export class TerritoryChapterInfoRepository {
    private static _instance: TerritoryChapterInfoRepository | null = null;
    static get instance(): TerritoryChapterInfoRepository {
        if (!this._instance) this._instance = new TerritoryChapterInfoRepository();
        return this._instance;
    }

    private namespace = 'preview:';
    private snapshot: ITerritoryChapterInfo | null = null;
    private broListener: object | null = null;
    /** refresh 在途标记：避免登录后并行触发两次 Req。 */
    private refreshing: Promise<void> | null = null;
    /** 账号代际：bindOwner / clear 时自增，用于丢弃上一账号的在途回包。 */
    private ownerGeneration = 0;

    private constructor() {}

    /** 当前快照；从未拉过 / 未绑定时为 `null`。界面应回落 {@link availableChapters}。 */
    get current(): ITerritoryChapterInfo | null {
        return this.snapshot;
    }

    /** 服务端当前选择的章节；没快照 / 非法 / 不可切时返回 0。 */
    get selectedChapter(): number {
        return resolveSelectedChapter(this.snapshot?.selectChapter ?? 0, this.availableChapters);
    }

    /**
     * 冒险页可切的章节列表：
     * - 有服务器快照 ⇒ 用 `chapters`（至少补一个 1，兜底服务端漏发）；
     * - 没快照 ⇒ 返回 `[1]`，不让首屏空白。
     */
    get availableChapters(): readonly number[] {
        const chapters = this.snapshot?.chapters;
        if (!chapters || chapters.length === 0) return FALLBACK_CHAPTERS;
        return chapters.includes(1) ? chapters : [1].concat(chapters);
    }

    /**
     * 登录成功后绑定账号身份。
     *
     * 会立刻从 localStorage 把该账号上次存的快照读进内存 —— 冒险页在 `refresh()` 回包到之前
     * 就能用这份旧快照先渲染（生产口径：本地兜底、后台刷新）。
     *
     * @param roleId 角色 id（字符串，uint64 安全口径）
     * @param serverId 区服 id
     */
    bindOwner(roleId: string, serverId: string): void {
        // 换账号：旧账号在途回包按代际丢弃，同时允许新账号立刻重拉。
        this.ownerGeneration += 1;
        this.refreshing = null;
        if (!roleId.trim() || !serverId.trim()) {
            // 无主预览态：不清盘，但也不写持久存储（与 TerritorySaveStore 同口径）。
            this.namespace = 'preview:';
            this.snapshot = null;
            return;
        }
        this.namespace = `server:${encodeURIComponent(serverId)}:role:${encodeURIComponent(roleId)}:`;
        this.snapshot = this.readPersisted();
        this.ensureBroListener();
    }

    /**
     * 拉一次最新章节汇总。并发调用共享同一次在途 Req；离线 / 失败静默回落本地快照。
     *
     * 不抛错：登录后并行触发，失败不能影响进入主界面。
     */
    refresh(): Promise<void> {
        if (this.refreshing) return this.refreshing;
        const generation = this.ownerGeneration;
        const task = this.doRefresh(generation);
        this.refreshing = task;
        task.then(() => this.clearRefreshing(task), () => this.clearRefreshing(task));
        return task;
    }

    /** 只清自己那一单：bindOwner 可能已把在途标记换给新账号。 */
    private clearRefreshing(task: Promise<void>): void {
        if (this.refreshing === task) this.refreshing = null;
    }

    /** 登出 / 切账号前清内存；不动 localStorage（新账号 bindOwner 会换 namespace）。 */
    clear(): void {
        this.ownerGeneration += 1;
        this.refreshing = null;
        this.namespace = 'preview:';
        this.snapshot = null;
    }

    /**
     * 领奖回包里的 `idleTime` 写回快照（新的挂机起点）。
     *
     * `CmdCityChapterIdleRewardRspMsg.idleTime` 只跟着领奖回包回来，
     * 服务端**不保证**再推一条 `CmdCityChapterInfoBroMsg`。不写回的话
     * 征收弹窗与主城金币车的计时会停在上一次 `ChapterInfo` 的值（领完还显示满格）。
     *
     * @param seconds 秒；非正数忽略（避免把 1970 年当起点）
     */
    applyIdleTime(seconds: number): void {
        const raw = Number(seconds);
        if (!Number.isFinite(raw) || raw <= 0) return;
        const current = this.snapshot;
        // 没有服务端快照时不能凭空补 `chapters: [1]`：那不是服务端事实，落盘后会被
        // 下次启动当成账号进度。本页的挂机起点已由 Model 的本地账本接管，等下一次
        // ChapterInfo 回包再同步账号级快照。
        if (!current) return;
        const idleTime = Math.floor(raw);
        // `selectChapter` 与挂机起点同属一份快照：写回 idleTime 时必须原样带上，
        // 否则登录首次进页的章节会在领过一次奖后丢成 0。
        this.applySnapshot({
            idleTime,
            chapters: current.chapters,
            selectChapter: current.selectChapter,
        }, true);
    }

    // ============================================================
    // 内部
    // ============================================================

    private async doRefresh(generation: number): Promise<void> {
        let resolved: ITerritoryChapterInfo | null = null;
        const status = await GameNet.sendRequest(() =>
                new RequestCityChapterInfo({}, undefined, (rsp) => {
                    // Rsp 外层是 `{ info: ChapterInfo }`，必须先剥壳，否则读到的永远是外层
                    // （外层没有 idleTime/chapters ⇒ 归一化成 idleTime=0, chapters=[] 的假空快照）。
                    const info = readInfoField(rsp);
                    resolved = normalizeChapterInfo(info);
                }),
            { timeoutMs: READ_TIMEOUT_MS, tag: 'TerritoryChapterInfo' },
        );
        if (status !== NetRequestStatus.Ok || !resolved) return;
        // 回包属于发起时的账号：bindOwner / clear 之后到达的旧账号数据不能覆盖新快照。
        if (generation !== this.ownerGeneration) return;
        this.applySnapshot(resolved, /*persist*/ true);
    }

    /** 幂等挂 Bro 监听。进程级单例，挂一次即可。 */
    private ensureBroListener(): void {
        if (this.broListener) return;
        this.broListener = {};
        GameNet.instance.addEvent(
            'CmdCityChapterInfoBroMsg',
            this.broListener,
            (msg: unknown) => {
                // 登出后（clear / 无主预览态）到达的旧 Bro 不能再造出账号快照。
                if (this.namespace === 'preview:') return;
                const info = readInfoField(msg);
                const normalized = normalizeChapterInfo(info);
                if (!normalized) return;
                this.applySnapshot(normalized, true);
            },
        );
    }

    private applySnapshot(info: ITerritoryChapterInfo, persist: boolean): void {
        this.snapshot = info;
        if (persist) this.writePersisted(info);
    }

    private storageKey(): string {
        return `${STORAGE_KEY}.${this.namespace}`;
    }

    private readPersisted(): ITerritoryChapterInfo | null {
        if (this.namespace === 'preview:') return null;
        let raw: string | null = null;
        try {
            raw = sys.localStorage.getItem(this.storageKey());
        } catch (error) {
            console.warn('[TerritoryChapterInfo] 读本地快照失败', error);
            return null;
        }
        if (!raw) return null;
        try {
            return normalizeChapterInfo(JSON.parse(raw));
        } catch {
            return null;
        }
    }

    private writePersisted(info: ITerritoryChapterInfo): void {
        if (this.namespace === 'preview:') return;
        try {
            sys.localStorage.setItem(this.storageKey(), JSON.stringify(info));
        } catch (error) {
            console.warn('[TerritoryChapterInfo] 写本地快照失败', error);
        }
    }
}

// ============================================================
// 内部纯函数
// ============================================================

/** Rsp / Bro 的外层包：`{ info: ChapterInfo }`。剥一层壳；缺字段返回 null，不回落到外层。 */
function readInfoField(msg: unknown): unknown {
    if (!msg || typeof msg !== 'object') return null;
    return (msg as { info?: unknown }).info ?? null;
}
