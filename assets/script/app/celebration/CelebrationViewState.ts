import { ECelebrationTargetRewardType } from './CelebrationTable';

export interface IOsTabVisual {
    readonly plateUp: boolean;
    readonly plateDown: boolean;
    readonly iconOff: boolean;
    readonly iconOn: boolean;
}

export function osTabVisual(selected: boolean): IOsTabVisual {
    return {
        plateUp: !selected,
        plateDown: selected,
        iconOff: !selected,
        iconOn: selected,
    };
}

export interface IOsShopVisibility {
    readonly priceVisible: boolean;
    readonly rmbSignVisible: boolean;
    readonly costIconVisible: boolean;
    readonly soldOutVisible: boolean;
    readonly buyGrayed: boolean;
}

export function osShopVisibility(branch: 'rmb' | 'cost', purchaseState: number): IOsShopVisibility {
    const buyable = purchaseState === 0;
    return {
        priceVisible: buyable,
        rmbSignVisible: branch === 'rmb' && buyable,
        costIconVisible: branch === 'cost' && buyable,
        soldOutVisible: !buyable,
        buyGrayed: !buyable,
    };
}

export interface IOsTargetNodeState {
    readonly claimVisible: boolean;
    readonly goVisible: boolean;
    readonly claimedVisible: boolean;
}

export function osTargetNodeState(state: ECelebrationTargetRewardType): IOsTargetNodeState {
    return {
        claimVisible: state === ECelebrationTargetRewardType.Reward,
        goVisible: state === ECelebrationTargetRewardType.Unfinished,
        claimedVisible: state === ECelebrationTargetRewardType.Received,
    };
}
