import { MAIN_PAGES_BUNDLE } from '../../core/asset/BundleCatalog';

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
 * 未开放的页签：底栏照常显示但压暗挂锁、点击不切页，锁态与点击拦截都以这一份为准。
 * 开放某格时须同时补 `mainTabTarget` 的页面路径，只删名单会落到 `default: null`，点了毫无反应。
 */
const LOCKED_TABS: ReadonlySet<number> = new Set<number>([MainTab.Alliance, MainTab.Challenge]);

/** 该页签是否处于「未开放」状态（底栏锁与点击拦截同源）。 */
export function isMainTabLocked(tab: number): boolean {
    return LOCKED_TABS.has(tab);
}

export function mainTabTarget(tab: number): MainTabTargetEvent | null {
    if (isMainTabLocked(tab)) return { kind: MainTabTarget.Locked };
    switch (tab) {
        case MainTab.Shop: return { kind: MainTabTarget.Page, path: 'ui/Store/Store', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Hero: return { kind: MainTabTarget.Page, path: 'ui/card/CardLineup', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Role: return { kind: MainTabTarget.Page, path: 'ui/Role/Role', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Territory: return { kind: MainTabTarget.Page, path: 'ui/main/ArenaRoot' };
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
    get snapshot(): IMainTabState { return this.state; }
    begin(tab: number): number {
        this.state = { ...this.state, revision: this.state.revision + 1, loadingTab: tab };
        return this.state.revision;
    }
    commit(tab: number): void { this.state = { ...this.state, currentTab: tab }; }
    showWorld(visible: boolean): void { this.state = { ...this.state, worldVisible: visible }; }
    settle(): void { this.state = { ...this.state, loadingTab: -1 }; }
}
