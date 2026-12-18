export const TERRITORY_MONSTER_BOX_SPEC = {
    guardCount: 3,
    guardUnlockLvs: [1, 2, 4] as readonly number[],
    title: '巡逻宝箱',
    battleCaption: '开始挑战',
    upgradeCaption: '升级宝箱',
    footerText: '升级为主，打为次',
    footerTextAtMaxLv: '灰怪点亮，只可打开',
    footerTextNoLevel: '这一片还没有配巡逻关卡',
} as const;

export const TERRITORY_MONSTER_BOX_MIN_LV = 1;
export const TERRITORY_MONSTER_BOX_MAX_LV = 4;

export const TERRITORY_MONSTER_BOX_ART_SCALE = 0.82;

export const TERRITORY_MONSTER_BOX_HERO_FRAME_TOP = 66;

export function territoryMonsterBoxArtPath(lv: number, open = false): string {
    const raw = Math.round(lv);
    const level = Math.min(
        Math.max(Number.isFinite(raw) ? raw : TERRITORY_MONSTER_BOX_MIN_LV, TERRITORY_MONSTER_BOX_MIN_LV),
        TERRITORY_MONSTER_BOX_MAX_LV,
    );
    return `image/territory/buildings/territory_monsterBox${open ? 'Open' : ''}_L${level}/spriteFrame`;
}
