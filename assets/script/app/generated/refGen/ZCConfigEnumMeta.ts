/**
 * 由 tools/config/gen_config_enum_meta.mjs 从卡牌美术配置表生成，禁止手改。
 * 展示名与资源键来自 cardUiArtType / cardUiArtClass / cardUiArtCamp / cardUiArtRarity；
 * 枚举取值仍由 ZCConfigEnums.ts 管。改表后跑 npm run config:enum-meta。
 */

import { ZCAttackTrait, ZCCampTrait, ZCCardRarity, ZCCardType } from './ZCConfigEnums';

/** 卡牌类型展示名：cardUiArtType.name。 */
export const ZC_CARD_TYPE_NAMES: Readonly<Partial<Record<ZCCardType, string>>> = {
    1: "金矿",
    2: "兵营",
    3: "防御塔",
    4: "城墙",
    5: "主城",
};

/** 职业展示名：cardUiArtClass.name。 */
export const ZC_ATTACK_TRAIT_NAMES: Readonly<Record<ZCAttackTrait, string>> = {
    1: "射手",
    2: "战士",
    3: "法师",
    4: "坦克",
};

/** 职业资源键：cardUiArtClass.class。 */
export const ZC_ATTACK_TRAIT_ART_KEYS: Readonly<Record<ZCAttackTrait, string>> = {
    1: "archer",
    2: "warrior",
    3: "mage",
    4: "tank",
};

/** 阵营展示名：cardUiArtCamp.name。 */
export const ZC_CAMP_TRAIT_NAMES: Readonly<Record<ZCCampTrait, string>> = {
    1: "花果",
    2: "蘑菇",
    3: "盆栽",
    4: "僵尸",
};

/** 阵营资源键：cardUiArtCamp.camp。 */
export const ZC_CAMP_TRAIT_ART_KEYS: Readonly<Record<ZCCampTrait, string>> = {
    1: "huaguo",
    2: "mogu",
    3: "penzai",
    4: "jiangshi",
};

/** 品级资源键：cardUiArtRarity.rarity。 */
export const ZC_CARD_RARITY_ART_KEYS: Readonly<Record<ZCCardRarity, string>> = {
    4: "gold",
    3: "purple",
    2: "blue",
    1: "green",
};

export const ZC_CARD_RARITY_META: readonly { readonly id: ZCCardRarity; readonly name: string; readonly sort: number }[] = [
    { id: 4, name: "传说", sort: 0 },
    { id: 3, name: "史诗", sort: 1 },
    { id: 2, name: "稀有", sort: 2 },
    { id: 1, name: "普通", sort: 3 },
];
