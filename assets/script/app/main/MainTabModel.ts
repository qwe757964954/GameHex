import { MAIN_PAGES_BUNDLE } from '../../core/asset/BundleCatalog';
import { FEATURE_URL } from './MainFeatureKeys';
import type { FeatureLockState } from './FeatureUnlock';

export enum MainTab {
    Shop = 0, Hero = 1, Role = 2, Territory = 3, Challenge = 4, Alliance = 5, World = 6,
}
export enum MainTabTarget {
    Page = 'page',
    Overlay = 'overlay',
    Locked = 'locked',
}

export type MainTabTargetEvent =
    | { readonly kind: MainTabTarget.Page; readonly path: string; readonly bundle?: string }
    | { readonly kind: MainTabTarget.Overlay }
    | { readonly kind: MainTabTarget.Locked };

const LOCKED_TABS: ReadonlySet<number> = new Set<number>([MainTab.Alliance]);

const TAB_FEATURE_URL: Readonly<Partial<Record<number, string>>> = Object.freeze({
    [MainTab.Shop]: FEATURE_URL.Shop,
    [MainTab.Role]: FEATURE_URL.RoleMain,
    [MainTab.Challenge]: FEATURE_URL.Challenge,
    [MainTab.Alliance]: FEATURE_URL.League,
    [MainTab.World]: FEATURE_URL.World,
});

export function isMainTabLocked(tab: number): boolean {
    return LOCKED_TABS.has(tab);
}

export function mainTabFeatureUrl(tab: number): string | null {
    return TAB_FEATURE_URL[tab] ?? null;
}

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

    private featureLocks: ReadonlyMap<number, FeatureLockState> = new Map();

    get snapshot(): IMainTabState { return this.state; }

    setFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        this.featureLocks = new Map(locks);
    }

    get featureLockMap(): ReadonlyMap<number, FeatureLockState> { return this.featureLocks; }

    isTabLocked(tab: number): boolean {
        const lock = this.featureLocks.get(tab);
        return lock ? lock.locked : isMainTabLocked(tab);
    }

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
