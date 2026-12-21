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
type TreasureRequest = Promise<NetRequestStatus> & { cancel?: () => void };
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
    readonly cardBoxOpenTime: number;
    readonly cardBoxOpenNow?: unknown;
    readonly cardDropRate?: unknown;
    readonly cardBoxName?: unknown;
}

interface IBoxProRow {
    readonly boxResId?: unknown;
    readonly resId?: unknown;
    readonly pro?: unknown;
    readonly minNumber?: unknown;
    readonly maxNumber?: unknown;
}

export class NewTreasureRepository {
    constructor(private readonly presentRewards: (goods: readonly unknown[]) => void) {}

    private readonly infos = new Map<number, TreasureInfo>();
    private readonly configs = new Map<number, IBoxConfig>();
    private readonly names = new Map<number, string>();
    private propRows: readonly IResPropertyRow[] = [];
    private itemRows: readonly IItemRefRow[] = [];
    private boxProRows: readonly IBoxProRow[] = [];
    private requests = new Set<TreasureRequest>();
    private pendingActions = new Set<string>();
    private changeListener: ChestChangeListener | null = null;
    private isListening = false;
    private isLoading = false;
    private hasLoaded = false;
    private stale = false;

    get slots(): readonly IChestSlotData[] {
        const nowSeconds = Math.floor(Date.now() / 1000);
        const slots = Array.from({ length: CHEST_SLOT_COUNT }, (_, slot): Omit<IChestSlotData, 'canActivate'> => {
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

    private qualityOf(resId: number): number {
        const prop = this.propRows.find((row) => Number(row.resId) === resId);
        const item = this.itemRows.find((row) => Number(row.resId) === resId) as { quality?: unknown } | undefined;
        const quality = Number(prop?.quality ?? item?.quality);
        return Number.isFinite(quality) && quality >= 1 ? Math.floor(quality) : 1;
    }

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

    loadCached(caller: object, onChange: ChestChangeListener, force = false): Promise<NetRequestStatus> {
        if (!this.hasLoaded || this.stale || force) return this.load(caller, onChange);
        this.attach(onChange);
        this.render();
        return Promise.resolve(NetRequestStatus.Ok);
    }

    private attach(onChange: ChestChangeListener): void {
        this.changeListener = onChange;
        if (this.isListening) return;
        const session = this.requests;
        GameNet.instance.addEvent(TREASURE_BROADCAST, this, (message: unknown) => {
            if (this.requests === session) this.onBroadcast(message);
        });
        this.isListening = true;
    }

    async load(caller: object, onChange: ChestChangeListener): Promise<NetRequestStatus> {
        this.attach(onChange);
        if (this.isLoading) return NetRequestStatus.Ok;
        const session = this.requests;
        this.isLoading = true;
        try {
            await this.loadConfig();
            if (session !== this.requests) return NetRequestStatus.Failed;
            let received = false;
            const request = new RequestNewTreasureInfoList({}, caller, (rsp) => {
                if (session !== this.requests) return;
                this.replaceInfos(rsp?.infos ?? []);
                received = true;
            });
            const status = await this.send(() => request, READ_TIMEOUT_MS);
            if (session !== this.requests) return NetRequestStatus.Failed;
            if (status !== NetRequestStatus.Ok) return status;
            if (!received) return NetRequestStatus.Failed;
            this.hasLoaded = true;
            this.stale = false;
            return NetRequestStatus.Ok;
        } catch (error) {
            console.warn('[NewTreasure] 加载宝箱队列失败', error);
            return NetRequestStatus.Failed;
        } finally {
            if (session === this.requests) this.isLoading = false;
        }
    }

    detach(listener?: ChestChangeListener): void {
        if (!listener || this.changeListener === listener) this.changeListener = null;
    }

    markStale(): void {
        this.stale = true;
    }

    resetSession(): void {
        this.dispose();
        this.infos.clear();
        this.hasLoaded = false;
        this.stale = false;
    }

    async activate(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        if (!this.slots[index - 1].canActivate) return NewTreasureExtraResult.ActivationBlocked;
        return this.withPendingAction('activate', async (session) => {
            let updated = false;
            const request = new RequestNewTreasureActivate({ index }, this, (rsp) => {
                if (session !== this.requests) return;
                if (rsp?.info) {
                    this.upsertInfo(rsp.info);
                    updated = true;
                }
            });
            request.allowRetry = false;
            const result = await this.send(() => request, WRITE_TIMEOUT_MS);
            return this.settledResult(result, updated);
        });
    }

    async fastOpen(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        return this.withPendingAction(`${index}:fastOpen`, async (session) => {
            let succeeded = false;
            const request = new RequestNewTreasureFastOpen({ index }, this, (rsp) => {
                if (session !== this.requests) return;
                if (rsp?.succ !== 1) return;
                this.removeInfo(rsp.index);
                succeeded = true;
                if (session === this.requests && rsp.tlCmdGoods?.length) this.presentRewards(rsp.tlCmdGoods);
            });
            request.allowRetry = false;
            const result = await this.send(() => request, WRITE_TIMEOUT_MS);
            return this.settledResult(result, succeeded);
        });
    }

    async open(index: number): Promise<Result> {
        if (!this.isValidIndex(index)) return NetRequestStatus.Failed;
        return this.withPendingAction(`${index}:open`, async (session) => {
            let succeeded = false;
            let hasProtocol = true;
            const result = await this.send(() => {
                hasProtocol = GameNet.instance.protoMgr?.getMessageId('CmdNewTreasureOpenReqMsg') != null;
                if (!hasProtocol) throw new Error('未提供开箱响应消息号');
                const request = new RequestNewTreasureOpen({ index }, this, (rsp) => {
                    if (session !== this.requests) return;
                    if (rsp?.succ !== 1) return;
                    this.removeInfo(rsp.index);
                    succeeded = true;
                    if (session === this.requests && rsp.tlCmdGoods?.length) this.presentRewards(rsp.tlCmdGoods);
                });
                request.allowRetry = false;
                return request;
            }, WRITE_TIMEOUT_MS);
            return hasProtocol ? this.settledResult(result, succeeded) : NewTreasureExtraResult.ProtocolMissing;
        });
    }

    dispose(): void {
        const pending = this.requests;
        this.requests = new Set();
        this.pendingActions = new Set();
        this.isLoading = false;
        this.changeListener = null;
        if (this.isListening) {
            GameNet.instance.removeCallerEvent(this);
            this.isListening = false;
        }
        for (const request of pending) request.cancel?.();
        pending.clear();
    }

    private settledResult(result: Result, applied: boolean): Result {
        if (result !== NetRequestStatus.Ok) return result;
        return applied ? NetRequestStatus.Ok : NetRequestStatus.Failed;
    }

    private async send(make: () => unknown, timeoutMs: number): Promise<NetRequestStatus> {
        const session = this.requests;
        const request: TreasureRequest = GameNet.sendRequest(make, { timeoutMs, tag: 'NewTreasure' });
        if (session !== this.requests) {
            request.cancel?.();
            return NetRequestStatus.Failed;
        }
        session.add(request);
        try {
            const result = await request;
            return session === this.requests ? result : NetRequestStatus.Failed;
        } finally {
            session.delete(request);
        }
    }

    private async withPendingAction(key: string, perform: (session: Set<TreasureRequest>) => Promise<Result>): Promise<Result> {
        const pending = this.pendingActions;
        if (pending.has(key)) return NewTreasureExtraResult.Busy;
        pending.add(key);
        try {
            const result = await perform(this.requests);
            return pending === this.pendingActions ? result : NetRequestStatus.Failed;
        } finally {
            pending.delete(key);
        }
    }

    private async loadConfig(): Promise<void> {
        if (this.configs.size > 0) return;
        const [rows, items, props, boxPro] = await Promise.all([
            RefUtil.instance.getRefAllAsync('newTreasureBoxConfig').catch(() => null) as Promise<IBoxConfig[] | null>,
            RefUtil.instance.getRefAllAsync(ITEM_TABLE).catch(() => null) as Promise<IItemRefRow[] | null>,
            RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE).catch(() => null) as Promise<IResPropertyRow[] | null>,
            RefUtil.instance.getRefAllAsync('itemBoxPro').catch(() => null) as Promise<IBoxProRow[] | null>,
        ]);
        for (const row of rows ?? []) {
            if (!Number.isSafeInteger(row.cardBoxID) || row.cardBoxID <= 0) continue;
            this.configs.set(row.cardBoxID, row);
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

function parseFastOpenCost(raw: unknown): number {
    const text = typeof raw === 'string' ? raw : '';
    const head = Number(text.split('_')[0]);
    return Number.isFinite(head) && head > 0 ? Math.floor(head) : 0;
}
