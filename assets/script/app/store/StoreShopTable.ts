export enum StoreChestQuality {
    Low = 'low',
    High = 'high',
}

export interface IStoreChestRow {
    readonly quality: StoreChestQuality;
    readonly art: string;
    readonly buttonArt: string;
    readonly buttonColor: readonly [number, number, number];
    readonly title: string;
    readonly own: string;
    readonly cost1: string;
    readonly cost10: string;
    readonly keyResId: number;
    readonly keyIcon: string;
    readonly keyName: string;
}

export const STORE_CHEST_PITY_REST = 9;

export function storeChestPityTitle(rest: number, gemName: string): string {
    const count = Math.max(0, Math.floor(Number(rest) || 0));
    return `剩余${count}次必得 ${gemName}`;
}

export const STORE_CHEST_ROWS: readonly IStoreChestRow[] = Object.freeze([
    {
        quality: StoreChestQuality.Low, art: 'store_botanical_chest_low', buttonArt: 'store_botanical_btn_gold', buttonColor: [0x3a, 0x1e, 0x0a],
        title: storeChestPityTitle(STORE_CHEST_PITY_REST, '蓝色宝石'), own: '0', cost1: '1', cost10: '10',
        keyResId: 10991, keyIcon: 'icons/item/图标_银钥匙', keyName: '银钥匙',
    },
    {
        quality: StoreChestQuality.High, art: 'store_botanical_chest_high', buttonArt: 'store_botanical_btn_gold', buttonColor: [0x3a, 0x1e, 0x0a],
        title: storeChestPityTitle(STORE_CHEST_PITY_REST, '紫色宝石'), own: '0', cost1: '1', cost10: '10',
        keyResId: 10992, keyIcon: 'icons/item/图标_金钥匙', keyName: '金钥匙',
    },
]);

export interface IStoreGiftReward {
    readonly iconPath: string;
    readonly quality: number;
    readonly count: number;
}

export interface IStoreGiftRow {
    readonly id: number;
    readonly level: number;
    readonly title: string;
    readonly rebate: string;
    readonly buyCount: string;
    readonly price: string;
    readonly priceIcon: string;
    readonly pages: number;
    readonly page: number;
    readonly rewards: readonly IStoreGiftReward[];
}

export const STORE_GIFT_ROW: IStoreGiftRow = Object.freeze({
    id: 18, level: 50, title: '50关卡礼包', rebate: '550%', buyCount: '限购 1/1', price: '1280',
    priceIcon: 'icons/resource/图标_钻石',
    pages: 5, page: 0,
    rewards: [
        { iconPath: 'icons/item/图标_金钥匙', quality: 5, count: 10 },
        { iconPath: 'icons/item/图标_图纸_问号', quality: 3, count: 200 },
        { iconPath: 'icons/resource/图标_铜币', quality: 4, count: 25000 },
    ],
});

export interface IStoreGoldRow {
    readonly id: number;
    readonly name: string;
    readonly coin: number;
    readonly rmb: number;
    readonly iconPath: string;
    readonly extraIcon: string;
}

export const STORE_COIN_ICON = 'icons/resource/图标_钻石';

const STORE_GOLD_BONUS_ICON = 'image/store/store_gold_coin';

export const STORE_GOLD_ROWS: readonly IStoreGoldRow[] = Object.freeze([
    { id: 1, name: '少量钻石', coin: 60, rmb: 6, iconPath: 'image/store/store_gold_pile_01', extraIcon: STORE_GOLD_BONUS_ICON },
    { id: 2, name: '一堆钻石', coin: 300, rmb: 30, iconPath: 'image/store/store_gold_pile_02', extraIcon: STORE_GOLD_BONUS_ICON },
    { id: 3, name: '很多钻石', coin: 680, rmb: 68, iconPath: 'image/store/store_gold_pile_03', extraIcon: STORE_GOLD_BONUS_ICON },
    { id: 4, name: '一袋钻石', coin: 1280, rmb: 128, iconPath: 'image/store/store_gold_pile_04', extraIcon: STORE_GOLD_BONUS_ICON },
    { id: 5, name: '一箱钻石', coin: 3280, rmb: 328, iconPath: 'image/store/store_gold_pile_05', extraIcon: STORE_GOLD_BONUS_ICON },
    { id: 6, name: '海量钻石', coin: 6480, rmb: 648, iconPath: 'image/store/store_gold_pile_06', extraIcon: STORE_GOLD_BONUS_ICON },
]);

export interface IStoreSilverRow {
    readonly id: number;
    readonly name: string;
    readonly price: string;
    readonly sale: string | null;
    readonly video: boolean;
    readonly iconPath: string;
}

export const STORE_SILVER_ROWS: readonly IStoreSilverRow[] = Object.freeze([
    { id: 1, name: '银币x520', price: '免费', sale: null, video: true, iconPath: 'icons/resource/图标_货币_几个铜钱' },
    { id: 2, name: '银币x300', price: '0', sale: null, video: false, iconPath: 'icons/resource/图标_货币_几个铜钱' },
    { id: 3, name: '银币x1000', price: '90', sale: '9折', video: false, iconPath: 'icons/resource/图标_货币_少量铜钱' },
    { id: 4, name: '银币x5000', price: '400', sale: '8折', video: false, iconPath: 'icons/resource/图标_货币_大量铜钱' },
]);

export interface IStoreGoodsRow {
    readonly id: number;
    readonly name: string;
    readonly price: string;
    readonly limit: number;
    readonly bought: number;
    readonly iconPath: string;
    readonly quality: number;
    readonly number: number;
    readonly sale?: string | null;
}

const STORE_GOODS_CARD_ART_ROOT = 'image/store';

const STORE_GOODS_CARD_ARTS: Readonly<Record<number, string>> = Object.freeze({
    1: `${STORE_GOODS_CARD_ART_ROOT}/store_card_green`,
    2: `${STORE_GOODS_CARD_ART_ROOT}/store_card_blue`,
    3: `${STORE_GOODS_CARD_ART_ROOT}/store_card_blue`,
    4: `${STORE_GOODS_CARD_ART_ROOT}/store_card_purple`,
});

export function storeGoodsCardArt(quality: number): string {
    const q = Math.min(Math.max(Math.round(quality) || 1, 1), 4);
    return STORE_GOODS_CARD_ARTS[q] ?? STORE_GOODS_CARD_ARTS[1];
}

export const STORE_GOODS_ROWS: readonly IStoreGoodsRow[] = Object.freeze([
    { id: 1, name: '随机装备图纸', price: '100', limit: 10, bought: 0, iconPath: 'icons/item/图标_图纸_问号', quality: 3, number: 10 },
    { id: 2, name: '随机卡牌碎片', price: '100', limit: 10, bought: 0, iconPath: 'image/main/chest/chest_box', quality: 3, number: 100 },
    { id: 3, name: '天赋石', price: '10', limit: 2, bought: 0, iconPath: 'icons/common/图标_突破丹', quality: 1, number: 10 },
    { id: 4, name: '城墙升级石', price: '100', limit: 10, bought: 0, iconPath: 'icons/item/图标_城池升级材料', quality: 3, number: 10 },
    { id: 5, name: '城墙突破石', price: '30', limit: 10, bought: 0, iconPath: 'icons/item/图标_城池突破材料', quality: 4, number: 1 },
    { id: 6, name: '守卫塔芯片', price: '30', limit: 10, bought: 0, iconPath: 'icons/common/图标_守卫塔招募券', quality: 4, number: 1 },
    { id: 7, name: '守卫塔升级图纸', price: '10', limit: 10, bought: 0, iconPath: 'icons/item/图标_守卫塔升级设计图', quality: 3, number: 1 },
]);

/** 品质 1..7 → 蓝湖颜色编号切图（1 灰白 / 2 绿 / 3 蓝 / 4 紫 / 5 金 / 6 红 / 7 彩）。 */
export const STORE_QUALITY_FRAMES: Readonly<Record<number, string>> = Object.freeze({
    1: 'image/frame/common_img_pzk_05',
    2: 'image/frame/common_img_pzk_03',
    3: 'image/frame/common_img_pzk_04',
    4: 'image/frame/common_img_pzk_02',
    5: 'image/frame/common_img_pzk_01',
    6: 'image/frame/common_img_pzk_06',
    7: 'image/frame/common_img_pzk_07',
});

export function storeQualityFrame(quality: number): string {
    const q = Math.min(Math.max(Math.round(quality) || 1, 1), 7);
    return STORE_QUALITY_FRAMES[q] ?? STORE_QUALITY_FRAMES[1];
}

export function storeCardCount(key: string): number {
    if (key === 'gem') return STORE_CHEST_ROWS.length;
    if (key === 'gift') return 1;
    if (key === 'gold') return STORE_GOLD_ROWS.length;
    if (key === 'silver') return STORE_SILVER_ROWS.length;
    if (key === 'goods') return STORE_GOODS_ROWS.length;
    return 0;
}
