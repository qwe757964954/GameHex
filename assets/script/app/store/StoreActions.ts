import { devLog } from '../../framework/log/DevLog';
import { CommonTips } from '../common/CommonTips';
import { Toast } from '../common/Toast';
import { STORE_CHEST_PITY_REST, STORE_GIFT_ROW, STORE_GOLD_ROWS } from './StoreShopTable';
import { STORE_SHOP_TYPE, storeRepository, type StoreRequestResult } from './StoreRepository';
import {
    canBuyWithLimit,
    isCooldownOver,
    resolveCoinBranch,
    resolveDrawCost, StoreCoinBranch,
} from './StoreCostTable';
import { buildStoreProbabilityView, type IStoreProbabilityItemMeta } from './StoreProbability';
import { StoreProbabilityPage } from './StoreProbabilityPage';
import { playStoreAd, storeAdTypeOfBox, STORE_AD_TYPE_GOLD_SHOP } from './StoreAd';
import {
    STORE_GIFT_FREE_UNAVAILABLE,
    STORE_GIFT_PAGING_UNAVAILABLE,
    STORE_TEXTS,
} from './StoreTexts';
import { NetRequestStatus } from '../net/RequestGuard';

export enum StoreActionKind {
    Draw = 'draw',
    Ad = 'ad',
    Help = 'help',
    Pay = 'pay',
    BuyCoin = 'buyCoin',
    BuyGoods = 'buyGoods',
    BuyGift = 'buyGift',
    ClaimGift = 'claimGift',
    Page = 'page',
}

export interface IStoreActionContext {
    readonly section: string;
    readonly index?: number;
    readonly rowId?: number;
    readonly amount?: number;
    readonly label?: string;
}

export interface IStoreRequestScope {
    readonly caller: object;
    readonly canSend: () => boolean;
}

export enum StoreActionExtra {
    Blocked = 'blocked',
    Unavailable = 'unavailable',
}

export type StoreActionOutcome = NetRequestStatus | StoreActionExtra;

const COIN_RES_ID = 10;

function tip(message: string): void {
    Toast.show(message);
}

function toOutcome(result: StoreRequestResult): StoreActionOutcome {
    if (result !== NetRequestStatus.Ok) {
        tip(result === NetRequestStatus.Offline ? STORE_TEXTS.offline : STORE_TEXTS.requestFailed);
    }
    return result;
}

async function notEnoughTip(resId: number): Promise<string> {
    const text = await storeRepository.unenoughTip(resId);
    return text.length > 0 ? text : STORE_TEXTS.costNotEnough;
}

export async function storeAction(
    kind: StoreActionKind,
    ctx: IStoreActionContext,
    request?: IStoreRequestScope,
): Promise<StoreActionOutcome> {
    devLog(`[Store] action=${kind}`, JSON.stringify(ctx));
    if (request && !request.canSend()) return StoreActionExtra.Blocked;

    let outcome: StoreActionOutcome;
    try {
        switch (kind) {
            case StoreActionKind.Draw: outcome = await handleDraw(ctx, request); break;
            case StoreActionKind.Ad: outcome = await handleAd(ctx, request); break;
            case StoreActionKind.Help: outcome = await handleHelp(ctx); break;
            case StoreActionKind.Pay: outcome = handlePay(ctx); break;
            case StoreActionKind.BuyCoin: outcome = await handleBuyCoin(ctx, request); break;
            case StoreActionKind.BuyGoods: outcome = await handleBuyGoods(ctx, request); break;
            case StoreActionKind.BuyGift: outcome = await handleBuyGift(ctx, request); break;
            case StoreActionKind.ClaimGift: outcome = handleClaimGift(); break;
            case StoreActionKind.Page: outcome = handlePage(); break;
        }
    } catch (error) {
        console.warn('[Store] 动作执行异常', kind, error);
        tip(STORE_TEXTS.requestFailed);
        outcome = NetRequestStatus.Failed;
    }

    devLog(`[Store] outcome=${outcome} kind=${kind} section=${ctx.section}`);
    return outcome;
}

async function handleDraw(ctx: IStoreActionContext, request?: IStoreRequestScope): Promise<StoreActionOutcome> {
    const cardId = Number(ctx.rowId) || 0;
    const ten = Number(ctx.amount) === 10;
    const row = await storeRepository.readGemBox(cardId);
    if (!row) {
        console.warn(`[Store] gemBox 表里找不到 id=${cardId}`);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }

    const held = new Map<number, number>();
    for (const resId of [row.priceType, row.priceType3]) {
        if (resId > 0 && !held.has(resId)) held.set(resId, await storeRepository.held(resId));
    }

    const cost = resolveDrawCost(row, (resId) => held.get(resId) ?? 0, ten);
    if (cost.resId <= 0 || cost.number <= 0) {
        console.warn(`[Store] gemBox id=${cardId} 未配置价格`, row);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }
    if ((held.get(cost.resId) ?? 0) < cost.number) {
        tip(cost.fallback ? await notEnoughTip(cost.resId) : STORE_TEXTS.keyNotEnough);
        return StoreActionExtra.Blocked;
    }

    if (cost.resId === COIN_RES_ID) {
        void CommonTips.open({
            userData: {
                content: STORE_TEXTS.gachaTip.replace('{0}', String(cost.number)),
                showCancel: true,
                onSure: () => {
                    if (request && !request.canSend()) return;
                    void storeRepository.draw(cardId, ten, request?.caller);
                },
            },
        });
        return NetRequestStatus.Ok;
    }
    if (request && !request.canSend()) return StoreActionExtra.Blocked;
    return toOutcome(await storeRepository.draw(cardId, ten, request?.caller));
}

async function handleAd(ctx: IStoreActionContext, request?: IStoreRequestScope): Promise<StoreActionOutcome> {
    const type = storeAdTypeOfBox(ctx.rowId);
    if ((await storeRepository.adRemaining(type)) <= 0) {
        tip(STORE_TEXTS.adUsedUp);
        return StoreActionExtra.Blocked;
    }
    if (!(await playStoreAd())) {
        tip(STORE_TEXTS.adNotReady);
        return StoreActionExtra.Blocked;
    }
    if (request && !request.canSend()) return StoreActionExtra.Blocked;
    return toOutcome(await storeRepository.watchAd(type, request?.caller));
}

async function handleHelp(ctx: IStoreActionContext): Promise<StoreActionOutcome> {
    const cardId = Number(ctx.rowId) || 0;
    const row = await storeRepository.readGemBox(cardId);
    if (!row) {
        console.warn(`[Store] gemBox 表里找不到 id=${cardId}`);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }

    const items = new Map<number, IStoreProbabilityItemMeta>();
    for (const reward of [...row.rewards, ...row.rareRewards]) {
        if (items.has(reward.resId)) continue;
        items.set(reward.resId, await storeRepository.itemMeta(reward.resId));
    }
    const gemMeta = await storeRepository.gemQualityMeta(row.quality);
    const view = buildStoreProbabilityView(
        row,
        (resId) => items.get(resId) ?? null,
        () => gemMeta,
        STORE_CHEST_PITY_REST,
    );
    await StoreProbabilityPage.open({ userData: view });
    return NetRequestStatus.Ok;
}

function handlePay(ctx: IStoreActionContext): StoreActionOutcome {
    const index = Number(ctx.index) || 0;
    const row = STORE_GOLD_ROWS[index];
    if (!row) {
        console.warn(`[Store] 钻石铺第 ${index} 档不存在`);
        return NetRequestStatus.Failed;
    }
    storeRepository.pay(row.id);
    return NetRequestStatus.Ok;
}

async function handleBuyCoin(ctx: IStoreActionContext, request?: IStoreRequestScope): Promise<StoreActionOutcome> {
    const id = Number(ctx.rowId) || 0;
    const row = await storeRepository.readGoldShop(id);
    if (!row) {
        console.warn(`[Store] goldShop 表里找不到 id=${id}`);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }

    const state = storeRepository.shopGoods(STORE_SHOP_TYPE.gold, id);
    const branch = resolveCoinBranch(row.freeTimes, row.adTimes, state.buyTimes);

    if (branch === StoreCoinBranch.Ad) {
        if (!(await playStoreAd())) {
            tip(STORE_TEXTS.adNotReady);
            return StoreActionExtra.Blocked;
        }
        if (request && !request.canSend()) return StoreActionExtra.Blocked;
        return toOutcome(await storeRepository.watchAd(STORE_AD_TYPE_GOLD_SHOP, request?.caller));
    }

    if (branch === StoreCoinBranch.Paid) {
        if (!canBuyWithLimit(row.limit, state.buyTimes)) {
            tip(STORE_TEXTS.soldOut);
            return StoreActionExtra.Blocked;
        }
        if (!isCooldownOver(state.nextBuyTime, Math.floor(Date.now() / 1000))) {
            tip(STORE_TEXTS.coolingDown);
            return StoreActionExtra.Blocked;
        }
        if ((await storeRepository.held(row.priceType)) < row.cost) {
            tip(await notEnoughTip(row.priceType));
            return StoreActionExtra.Blocked;
        }
    }
    if (request && !request.canSend()) return StoreActionExtra.Blocked;
    return toOutcome(await storeRepository.buyShopGoods(id, STORE_SHOP_TYPE.gold, request?.caller));
}

async function handleBuyGoods(ctx: IStoreActionContext, request?: IStoreRequestScope): Promise<StoreActionOutcome> {
    const id = Number(ctx.rowId) || 0;
    const row = await storeRepository.readResourceShop(id);
    if (!row) {
        console.warn(`[Store] resourceShop 表里找不到 id=${id}`);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }

    const state = storeRepository.shopGoods(STORE_SHOP_TYPE.resource, id);
    if (!canBuyWithLimit(row.limit, state.buyTimes)) {
        tip(STORE_TEXTS.soldOut);
        return StoreActionExtra.Blocked;
    }
    if ((await storeRepository.held(row.priceType)) < row.cost) {
        tip(await notEnoughTip(row.priceType));
        return StoreActionExtra.Blocked;
    }
    if (request && !request.canSend()) return StoreActionExtra.Blocked;
    return toOutcome(await storeRepository.buyShopGoods(id, STORE_SHOP_TYPE.resource, request?.caller));
}

async function handleBuyGift(ctx: IStoreActionContext, request?: IStoreRequestScope): Promise<StoreActionOutcome> {
    const id = Number(ctx.rowId) || STORE_GIFT_ROW.id;
    const row = await storeRepository.readGuanKaGift(id);
    if (!row) {
        console.warn(`[Store] guankaGift 表里找不到 id=${id}`);
        tip(STORE_TEXTS.requestFailed);
        return NetRequestStatus.Failed;
    }

    if (!canBuyWithLimit(row.limit, storeRepository.guanKaGiftBuyTimes(id))) {
        tip(STORE_TEXTS.soldOut);
        return StoreActionExtra.Blocked;
    }
    if (request && !request.canSend()) return StoreActionExtra.Blocked;
    return toOutcome(await storeRepository.buyGuanKaGift(row.id, request?.caller));
}

function handleClaimGift(): StoreActionOutcome {
    tip(STORE_GIFT_FREE_UNAVAILABLE);
    return StoreActionExtra.Unavailable;
}

function handlePage(): StoreActionOutcome {
    tip(STORE_GIFT_PAGING_UNAVAILABLE);
    return StoreActionExtra.Unavailable;
}
