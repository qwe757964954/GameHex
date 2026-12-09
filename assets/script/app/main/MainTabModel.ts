import { MAIN_PAGES_BUNDLE } from '../../core/asset/BundleCatalog';
import { FEATURE_URL } from './MainFeatureKeys';
import type { FeatureLockState } from './FeatureUnlock';

export enum MainTab {
    Shop = 0, Hero = 1, Role = 2, Territory = 3, Challenge = 4, Alliance = 5, World = 6,
}
/** IMainTabTarget 的 kind 取值。 */
export enum MainTabTarget {
    Page = 'page',
    Overlay = 'overlay',
    Locked = 'locked',
}



export type MainTabTargetEvent =
    | { readonly kind: MainTabTarget.Page; readonly path: string; readonly bundle?: string }
    | { readonly kind: MainTabTarget.Overlay }
    | { readonly kind: MainTabTarget.Locked };

/**
 * 未开放页签的**兜底**名单：表还没读到时先按这份来（宁可不给点，也别让玩家点进半成品）。
 *
 * `open` 表读到之后，`MainTabModel.featureLocks` 逐格覆盖这里 —— 所以联盟（第 30 关解锁）
 * 留在这份名单里是安全的：它同时是「表挂掉时仍然锁住」的保护。
 *
 * 挑战不在这份名单里：它的门槛（激活第 1-7 关地块）配在表里，与商店 / 角色 / 大地图同一条通路。
 * 往静态名单里塞会让「表放开了但路由还判锁」（`mainTabTarget` 的单参用法）打架。
 */
const LOCKED_TABS: ReadonlySet<number> = new Set<number>([MainTab.Alliance]);

/** 页签 → 功能键（`open` 表 `url`）。没有键的格子不受表控制。 */
const TAB_FEATURE_URL: Readonly<Partial<Record<number, string>>> = Object.freeze({
    [MainTab.Shop]: FEATURE_URL.Shop,
    [MainTab.Role]: FEATURE_URL.RoleMain,
    [MainTab.Challenge]: FEATURE_URL.Challenge,
    [MainTab.Alliance]: FEATURE_URL.League,
    [MainTab.World]: FEATURE_URL.World,
});

/** 该页签是否处于「未开放」状态（静态兜底口径，表读到前生效）。 */
export function isMainTabLocked(tab: number): boolean {
    return LOCKED_TABS.has(tab);
}

/** 该页签对应 `open` 表哪一行（`url`）；`null` = 不受表控制。 */
export function mainTabFeatureUrl(tab: number): string | null {
    return TAB_FEATURE_URL[tab] ?? null;
}

/**
 * 页签落到哪个界面。
 * `unlockedTabs` = 被 `open` 表判为「已解锁」的格子：静态名单锁着但表放开的，靠它解除，
 * 否则改完表仍然点不进去（表与代码两套真源，症状是「配了没用」）。
 */
export function mainTabTarget(tab: number, unlockedTabs?: ReadonlySet<number>): MainTabTargetEvent | null {
    if (isMainTabLocked(tab) && !unlockedTabs?.has(tab)) return { kind: MainTabTarget.Locked };
    switch (tab) {
        case MainTab.Shop: return { kind: MainTabTarget.Page, path: 'ui/Store/Store', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Hero: return { kind: MainTabTarget.Page, path: 'ui/card/CardLineup', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Role: return { kind: MainTabTarget.Page, path: 'ui/Role/Role', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Territory: return { kind: MainTabTarget.Page, path: 'ui/main/ArenaRoot' };
        case MainTab.Challenge: return { kind: MainTabTarget.Page, path: 'ui/adventure/AdventurePage', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Alliance: return { kind: MainTabTarget.Page, path: 'ui/League/LeagueTab', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.World: return { kind: MainTabTarget.Overlay };
        default: return null;
    }
}

export interface IMainTabState {
    readonly currentTab: number;
    readonly loadingTab: number;
    readonly revision: number;
    readonly worldVisible: boolean;
}

export class MainTabModel {
    private state: IMainTabState = { currentTab: -1, loadingTab: -1, revision: 0, worldVisible: false };

    /** `open` 表判出来的锁态（页签 → 锁 / 提示）。空 = 表还没到，回落到静态名单。 */
    private featureLocks: ReadonlyMap<number, FeatureLockState> = new Map();

    get snapshot(): IMainTabState { return this.state; }

    /** 表到了就整套替换（不逐格 merge：删掉一行的功能必须自己解锁，不能留着上一份锁态）。 */
    setFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        this.featureLocks = new Map(locks);
    }

    get featureLockMap(): ReadonlyMap<number, FeatureLockState> { return this.featureLocks; }

    /** 表里有这一格 ⇒ 以表为准；没有 ⇒ 用静态兜底名单。 */
    isTabLocked(tab: number): boolean {
        const lock = this.featureLocks.get(tab);
        return lock ? lock.locked : isMainTabLocked(tab);
    }

    /** 被表判为已解锁的格子（给 `mainTabTarget` 解静态锁用）。 */
    get unlockedTabs(): ReadonlySet<number> {
        const out = new Set<number>();
        for (const [tab, lock] of this.featureLocks) if (!lock.locked) out.add(tab);
        return out;
    }

    begin(tab: number): number {
        this.state = { ...this.state, revision: this.state.revision + 1, loadingTab: tab };
        return this.state.revision;
    }
    commit(tab: number): void { this.state = { ...this.state, currentTab: tab }; }
    showWorld(visible: boolean): void { this.state = { ...this.state, worldVisible: visible }; }
    settle(): void { this.state = { ...this.state, loadingTab: -1 }; }
}
