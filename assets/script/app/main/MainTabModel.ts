import { MAIN_PAGES_BUNDLE } from '../../core/asset/BundleCatalog';

export const enum MainTab {
    Shop = 0, Hero = 1, Role = 2, Territory = 3, Challenge = 4, Alliance = 5, World = 6,
}

export type IMainTabTarget =
    | { readonly kind: 'page'; readonly path: string; readonly bundle?: string }
    | { readonly kind: 'overlay' }
    | { readonly kind: 'locked' };

/**
 * 未开放的页签：底栏照常显示但压暗挂锁、点击不切页，锁态与点击拦截都以这一份为准。
 * 开放某格时须同时补 `mainTabTarget` 的页面路径，只删名单会落到 `default: null`，点了毫无反应。
 */
const LOCKED_TABS: ReadonlySet<number> = new Set<number>([MainTab.Alliance, MainTab.Challenge]);

/** 该页签是否处于「未开放」状态（底栏锁与点击拦截同源）。 */
export function isMainTabLocked(tab: number): boolean {
    return LOCKED_TABS.has(tab);
}

export function mainTabTarget(tab: number): IMainTabTarget | null {
    if (isMainTabLocked(tab)) return { kind: 'locked' };
    switch (tab) {
        case MainTab.Shop: return { kind: 'page', path: 'ui/Store/Store', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Hero: return { kind: 'page', path: 'ui/card/CardLineup', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Role: return { kind: 'page', path: 'ui/Role/Role', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.Territory: return { kind: 'page', path: 'ui/main/ArenaRoot' };
        case MainTab.Alliance: return { kind: 'page', path: 'ui/League/LeagueTab', bundle: MAIN_PAGES_BUNDLE };
        case MainTab.World: return { kind: 'overlay' };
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
