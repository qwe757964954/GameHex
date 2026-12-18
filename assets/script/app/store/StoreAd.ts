export const STORE_AD_TYPE_COMMON_BOX = 1;
export const STORE_AD_TYPE_SUPER_BOX = 2;
export const STORE_AD_TYPE_GOLD_SHOP = 3;

const MOCK_AD_PLAY_MS = 800;

export async function playStoreAd(): Promise<boolean> {
    await new Promise<void>((resolve) => {
        setTimeout(resolve, MOCK_AD_PLAY_MS);
    });
    return true;
}

export function storeAdTypeOfBox(boxId: unknown): number {
    return Number(boxId) === 2 ? STORE_AD_TYPE_SUPER_BOX : STORE_AD_TYPE_COMMON_BOX;
}

export function storeAdLimit(adRows: readonly unknown[], type: number): number {
    for (const raw of adRows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        if (Number(row.type) !== type) continue;
        const limit = Number(row.limit);
        return Number.isFinite(limit) && limit > 0 ? limit : 1;
    }
    return 1;
}
