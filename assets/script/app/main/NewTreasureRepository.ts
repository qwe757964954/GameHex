import { RequestMsg } from '../../framework/net/RequestMsg';
import { RefUtil } from '../../framework/ref/RefUtil';
import { ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import {
    resBarCellOfRefId,
    resBarIconSpritePath,
    type IItemRefRow,
    type IResPropertyRow,
} from '../common/ResTypes';
import { GameNet } from '../net/GameNet';
import type { IChestDetailData, IChestDetailRewardData, IChestSlotData } from './ChestTypes';
import {
    CHEST_DETAIL_REWARD_SLOTS,
    CHEST_EMPTY_SLOT_STAMINA_COST,
    CHEST_SLOT_COUNT,
    ChestSlotAction,
    ChestSlotState,
    withChestActivationAvailability,
} from './ChestTypes';

import { READ_TIMEOUT_MS_SLOW as READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';
import { NetRequestStatus } from '../net/RequestGuard';
export enum NewTreasureExtraResult {
    ProtocolMissing = 'protocol-missing',
    Busy = 'busy',
    ActivationBlocked = 'activation-blocked',
}
type Result = NetRequestStatus | NewTreasureExtraResult;
type TreasureInfo = CmdNewTreasureInfo;
type ChestChangeListener = (slots: readonly IChestSlotData[]) => void;

const BOX_NAME_PREFIX = '宝箱';
const TREASURE_BROADCAST = 'CmdNewTreasureInfoBroMsg';

class RequestNewTreasureInfoList extends RequestMsg<CmdNewTreasureInfoListReqMsg, CmdNewTreasureInfoListRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdNewTreasureInfoListReqMsg'; }
}

class RequestNewTreasureActivate extends RequestMsg<CmdNewTreasureActivateReqMsg, CmdNewTreasureActivateRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdNewTreasureActivateReqMsg'; }
}

class RequestNewTreasureFastOpen extends RequestMsg<CmdNewTreasureFastOpenReqMsg, CmdNewTreasureFastOpenRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdNewTreasureFastOpenReqMsg'; }
}

class RequestNewTreasureOpen extends RequestMsg<CmdNewTreasureOpenReqMsg, CmdNewTreasureOpenRspMsg> {
    getReqMsgProtoName(): ReqMsgProtoName { return 'CmdNewTreasureOpenReqMsg'; }
}

interface IBoxConfig {
    readonly cardBoxID: number;
    /** 激活后的等待时长，单位为秒。 */
    readonly cardBoxOpenTime: number;
    /** 「立即打开」的消耗，形如 `10_10`（第一段 = 货币数量）。 */
    readonly cardBoxOpenNow?: unknown;
    /** 抽卡池权重：`[{ poolId, pro }]`，`pro` 是**百分比**。 */
    readonly cardDropRate?: unknown;
    /** 宝箱显示名（`X-新宝箱配置` 的「宝箱名称」列）。详情弹窗与宝箱栏都用它。 */
    readonly cardBoxName?: unknown;
}

/** `itemBoxPro` 的一行：`boxResId` 池里出 `resId` 道具。 */
interface IBoxProRow {
    readonly boxResId?: unknown;
    readonly resId?: unknown;
    readonly pro?: unknown;
    readonly minNumber?: unknown;
    readonly maxNumber?: unknown;
}

/** 新宝箱服务端状态和旧版 ChestBar 之间的适配层。 */
export class NewTreasureRepository {
    constructor(private readonly presentRewards: (goods: readonly unknown[]) => void) {}

    private readonly infos = new Map<number, TreasureInfo>();
    private readonly configs = new Map<number, IBoxConfig>();
    private readonly names = new Map<number, string>();
    /** 读表缓存：详情弹窗要按 `resId` 查图标 / 品质（`roleProperty` 优先、`item` 兜底）。 */
    private propRows: readonly IResPropertyRow[] = [];
    private itemRows: readonly IItemRefRow[] = [];
    private boxProRows: readonly IBoxProRow[] = [];
    private readonly eventCaller = {};
    private readonly pendingActions = new Set<string>();
    private changeListener: ChestChangeListener | null = null;
    private isListening = false;
    private isLoading = false;
    /** 本次登录会话内已成功拉取过列表（后续变化由广播与写回包维护）。 */
    private hasLoaded = false;
    /** 断线重连或外部标脏后需要重新向服务端对齐一次。 */
    private stale = false;

    get slots(): readonly IChestSlotData[] {
        const nowSeconds = Math.floor(Date.now() / 1000);
        const slots = Array.from({ length: CHEST_SLOT_COUNT }, (_, slot): Omit<IChestSlotData, 'canActivate'> => {
            // 界面数组为 0～3，协议槽位固定为 1～4；出站请求始终保留服务端下标。
            const index = slot + 1;
            const info = this.infos.get(index);
            if (!info || info.cardBoxID <= 0) {
                return {
                    index,
                    state: ChestSlotState.Empty,
                    name: '',
                    remainSeconds: 0,
                    totalSeconds: 0,
                    action: ChestSlotAction.Battle,
                    cost: CHEST_EMPTY_SLOT_STAMINA_COST,
                };
            }

            const config = this.configs.get(info.cardBoxID);
            const durationSeconds = Math.max(0, config?.cardBoxOpenTime ?? 0);
            const name = this.names.get(info.cardBoxID) ?? `${BOX_NAME_PREFIX}${info.cardBoxID}`;
            if (info.openTime <= 0) {
                return {
                    index: info.index,
                    state: ChestSlotState.Ready,
                    name,
                    remainSeconds: durationSeconds,
                    totalSeconds: durationSeconds,
                    action: ChestSlotAction.Activate,
                    cost: 0,
                };
            }

            const remainSeconds = Math.max(0, info.openTime + durationSeconds - nowSeconds);
            return {
                index: info.index,
                state: remainSeconds > 0 ? ChestSlotState.Counting : ChestSlotState.Ready,
                name,
                remainSeconds,
                totalSeconds: durationSeconds,
                action: remainSeconds > 0 ? ChestSlotAction.SpeedUp : ChestSlotAction.Open,
                cost: 0,
            };
        });
        return withChestActivationAvailability(slots);
    }

    /**
     * 道具品质（1..8，查不到给 1）。两张表都有 quality 列，但 IItemRefRow 只声明了用到的字段，
     * 这里按结构读取并把值归一夹到 >=1。
     */
    private qualityOf(resId: number): number {
        const prop = this.propRows.find((row) => Number(row.resId) === resId);
        const item = this.itemRows.find((row) => Number(row.resId) === resId) as { quality?: unknown } | undefined;
        const quality = Number(prop?.quality ?? item?.quality);
        return Number.isFinite(quality) && quality >= 1 ? Math.floor(quality) : 1;
    }

    /**
     * 详情弹窗数据（纯数据，帧由页面加载）：比 slots 多带品质 / 图标 / 奖励说明 / 立即打开价格。
     * 空槽位返回 null。
     */
    detailOf(index: number): IChestDetailData | null {
        const info = this.infos.get(index);
        if (!info || info.cardBoxID <= 0) return null;
        const config = this.configs.get(info.cardBoxID);
        const slot = this.slots[index - 1];
        const cell = resBarCellOfRefId(info.cardBoxID, this.propRows, this.itemRows);
        return {
            index: info.index,
            cardBoxId: info.cardBoxID,
            name: slot.name,
            quality: this.qualityOf(info.cardBoxID),
            icon: resBarIconSpritePath(cell),
            rewards: this.detailRewards(info.cardBoxID),
            fastOpenCost: parseFastOpenCost(config?.cardBoxOpenNow),
            remainSeconds: slot.remainSeconds,
            state: slot.state,
            action: slot.action,
            canActivate: slot.canActivate,
        };
    }

    /**
     * 奖励说明：把 cardDropRate 的每个池按 itemBoxPro 摊平成道具行，取满 CHEST_DETAIL_REWARD_SLOTS 格。
     * 概率是池的概率（池内 pro 全是 100），玩家关心的是「这个池 70% 会中」。
     */
    private detailRewards(cardBoxId: number): readonly IChestDetailRewardData[] {
        const rates = Array.isArray(this.configs.get(cardBoxId)?.cardDropRate)
            ? this.configs.get(cardBoxId).cardDropRate as { poolId?: unknown; pro?: unknown }[]
            : [];
        const out: IChestDetailRewardData[] = [];
        for (const rate of rates) {
            const poolId = Number(rate.poolId);
            const ratePercent = Number(rate.pro);
            if (!Number.isSafeInteger(poolId) || poolId <= 0) continue;
            for (const row of this.boxProRows) {
                if (Number(row.boxResId) !== poolId) continue;
                const resId = Number(row.resId);
                if (!Number.isSafeInteger(resId) || resId <= 0) continue;
                out.push({
                    resId,
                    amount: Math.max(1, Math.floor(Number(row.maxNumber) || Number(row.minNumber) || 1)),
                    ratePercent: Number.isFinite(ratePercent) ? ratePercent : 0,
                    icon: resBarIconSpritePath(resBarCellOfRefId(resId, this.propRows, this.itemRows)),
                    quality: this.qualityOf(resId),
                });
                if (out.length >= CHEST_DETAIL_REWARD_SLOTS) return out;
            }
        }
        return out;
    }

    /**
     * 会话级复用加载：已拉取过且未标脏时直接用内存快照通知视图，避免重复请求列表与读表；
     * 断线重连后经 `markStale()` 或 `force = true` 重新向服务端对齐。
     */
    loadCached(caller: object, onChange: ChestChangeListener, force = false): Promise<NetRequestStatus> {
        this.changeListener = onChange;
        if (!this.isListening) {
            GameNet.instance.addEvent(TREASURE_BROADCAST, this.eventCaller, this.onBroadcast);
            this.isListening = true;
        }
        if (this.hasLoaded && !this.stale && !force) {
            this.render();
            return Promise.resolve(NetRequestStatus.Ok);
        }
        return this.load(caller, onChange);
    }

    async load(caller: object, onChange: ChestChangeListener): Promise<NetRequestStatus> {
        this.changeListener = onChange;
        if (!this.isListening) {
            GameNet.instance.addEvent(TREASURE_BROADCAST, this.eventCaller, this.onBroadcast);
            this.isListening = true;
        }
        if (this.isLoading) return NetRequestStatus.Ok;
        this.isLoading = true;
        try {
            await this.loadConfig();
            const received: { value: boolean } = { value: false };
            const status = await GameNet.sendRequest(() => new RequestNewTreasureInfoList({}, caller, (rsp) => {
                    this.replaceInfos(rsp?.infos ?? []);
                    received.value = true;
                }), { timeoutMs: READ_TIMEOUT_MS, tag: 'NewTreasure' });
            if (status !== NetRequestStatus.Ok) return status;
            if (!received.value) return NetRequestStatus.Failed;
            this.hasLoaded = true;
            this.stale = false;
            return NetRequestStatus.Ok;
        } catch (error) {
            console.warn('[NewTreasure] 加载宝箱队列失败', error);
            return NetRequestStatus.Failed;
        } finally {
            this.isLoading = false;
        }
    }

    /** 仅解绑当前页面的变化回调，保留会话内缓存与服务端推送监听。 */
    detach(listener?: ChestChangeListener): void {
        if (!listener || this.changeListener === listener) this.changeListener = null;
    }

    /** 断线重连后标脏：下次进入主城或当前页刷新时再对齐服务端列表。 */
    markStale(): void {
        this.stale = true;
    }

    /** 登出 / 切号复位账号级缓存与广播监听；不可变配置表映射保留复用。 */
    resetSession(): void {
        this.dispose();
        this.infos.clear();
        this.pendingActions.clear();
        this.isLoading = false;
        this.hasLoaded = false;
        this.stale = false;
    }

    async activate(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        if (!this.slots[index - 1].canActivate) return NewTreasureExtraResult.ActivationBlocked;
        return this.withPendingAction('activate', async () => {
            let updated = false;
            const request = new RequestNewTreasureActivate({ index }, undefined, (rsp) => {
                if (rsp?.info) {
                    this.upsertInfo(rsp.info);
                    updated = true;
                }
            });
            request.allowRetry = false;
            const result = await this.send(request, WRITE_TIMEOUT_MS);
            return this.settledResult(result, updated);
        });
    }

    async fastOpen(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        return this.withPendingAction(`${index}:fastOpen`, async () => {
            let succeeded = false;
            const request = new RequestNewTreasureFastOpen({ index }, undefined, (rsp) => {
                if (rsp?.succ !== 1) return;
                this.removeInfo(rsp.index);
                succeeded = true;
                if (rsp.tlCmdGoods?.length) this.presentRewards(rsp.tlCmdGoods);
            });
            request.allowRetry = false;
            const result = await this.send(request, WRITE_TIMEOUT_MS);
            return this.settledResult(result, succeeded);
        });
    }

    async open(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        return this.withPendingAction(`${index}:open`, async () => {
            let succeeded = false;
            let hasProtocol = true;
            const result = await GameNet.sendRequest(() => {
                hasProtocol = GameNet.instance.protoMgr?.getMessageId('CmdNewTreasureOpenReqMsg') != null;
                if (!hasProtocol) throw new Error('未提供开箱响应消息号');
                const request = new RequestNewTreasureOpen({ index }, undefined, (rsp) => {
                    if (rsp?.succ !== 1) return;
                    this.removeInfo(rsp.index);
                    succeeded = true;
                    if (rsp.tlCmdGoods?.length) this.presentRewards(rsp.tlCmdGoods);
                });
                request.allowRetry = false;
                return request;
            }, { timeoutMs: WRITE_TIMEOUT_MS, tag: 'NewTreasure' });
            return hasProtocol ? this.settledResult(result, succeeded) : NewTreasureExtraResult.ProtocolMissing;
        });
    }

    dispose(): void {
        this.changeListener = null;
        if (this.isListening) {
            GameNet.instance.removeCallerEvent(this.eventCaller);
            this.isListening = false;
        }
    }

    /** `send` 的结论 + 响应是否真的改到数据 → 对外 `Result`；网络层失败原样透出。 */
    private settledResult(result: Result, applied: boolean): Result {
        if (result !== NetRequestStatus.Ok) return result;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    private async send<Req, Rsp>(request: RequestMsg<Req, Rsp>, timeoutMs: number): Promise<Result> {
        return GameNet.sendRequest(() => request, { timeoutMs, tag: 'NewTreasure' });
    }

    private async withPendingAction(key: string, perform: () => Promise<Result>): Promise<Result> {
        if (this.pendingActions.has(key)) return NewTreasureExtraResult.Busy;
        this.pendingActions.add(key);
        try {
            return await perform();
        } finally {
            this.pendingActions.delete(key);
        }
    }

    private async loadConfig(): Promise<void> {
        if (this.configs.size > 0) return;
        // 四张表一次并行：配置（名称/时长/价格/池权重）+ 图标/品质（两张表）+ 池内容。
        // 任何一张读不到都只是「详情里少一块」，不阻断宝箱栏本身。
        const [rows, items, props, boxPro] = await Promise.all([
            RefUtil.instance.getRefAllAsync('newTreasureBoxConfig').catch(() => null) as Promise<IBoxConfig[] | null>,
            RefUtil.instance.getRefAllAsync(ITEM_TABLE).catch(() => null) as Promise<IItemRefRow[] | null>,
            RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE).catch(() => null) as Promise<IResPropertyRow[] | null>,
            RefUtil.instance.getRefAllAsync('itemBoxPro').catch(() => null) as Promise<IBoxProRow[] | null>,
        ]);
        for (const row of rows ?? []) {
            if (!Number.isSafeInteger(row.cardBoxID) || row.cardBoxID <= 0) continue;
            this.configs.set(row.cardBoxID, row);
            // 宝箱名以配置表 `cardBoxName` 为唯一真源（`item` 表那套「青铜宝箱/白银宝箱」
            // 是道具名，不是这一版宝箱的显示名 —— 两份并存必然漂移）。
            const name = typeof row.cardBoxName === 'string' ? row.cardBoxName.trim() : '';
            if (name) this.names.set(row.cardBoxID, name);
        }
        this.itemRows = items ?? [];
        this.propRows = props ?? [];
        this.boxProRows = boxPro ?? [];
    }

    private readonly onBroadcast = (message: unknown): void => {
        const info = (message as { info?: TreasureInfo } | null)?.info;
        if (info) this.upsertInfo(info);
    };

    private replaceInfos(infos: readonly TreasureInfo[]): void {
        this.infos.clear();
        for (const info of infos) {
            if (this.isValidInfo(info)) this.infos.set(info.index, info);
        }
        this.render();
    }

    private upsertInfo(info: TreasureInfo): void {
        if (!this.isValidInfo(info)) return;
        this.infos.set(info.index, info);
        this.render();
    }

    private isValidIndex(index: number): boolean {
        return Number.isSafeInteger(index) && index >= 1 && index <= CHEST_SLOT_COUNT;
    }

    private isValidInfo(info: TreasureInfo): boolean {
        return this.isValidIndex(info.index)
            && Number.isSafeInteger(info.cardBoxID) && info.cardBoxID >= 0
            && Number.isSafeInteger(info.openTime) && info.openTime >= 0;
    }

    private removeInfo(index: number): void {
        this.infos.delete(index);
        this.render();
    }

    private render(): void {
        this.changeListener?.(this.slots);
    }
}

/**
 * cardBoxOpenNow 形如 `10_10` → 货币消耗（第一段）。
 * 第二段语义表里没写，详情弹窗只要一颗按钮上的价格，原样忽略。
 */
function parseFastOpenCost(raw: unknown): number {
    const text = typeof raw === 'string' ? raw : '';
    const head = Number(text.split('_')[0]);
    return Number.isFinite(head) && head > 0 ? Math.floor(head) : 0;
}
