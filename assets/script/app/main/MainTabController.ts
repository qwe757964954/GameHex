import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { ResourceScope } from '../../core/asset/ResourceScope';
import type { AssetType } from '../../core/asset/AssetService';
import type { FeatureLockState } from './FeatureUnlock';
import { MainTab, MainTabModel, mainTabTarget, MainTabTarget } from './MainTabModel';
import { MainTabEvent, type IMainTabSelectEvent, type MainTabOutputEvent, MainTabOutput } from './MainTabEvents';

export interface IMainTabControllerOptions<T> {
    readonly assetType: AssetType<T>;
    readonly world: {
        readonly openWorld: () => Promise<void>;
        readonly closeWorld: () => void;
        readonly isWorldOpen: () => boolean;
    };
    readonly warmup: {
        readonly beforeSwitch: () => void;
        readonly settled: () => void;
    };
    readonly hero: {
        readonly prefetchHero: () => void;
    };
    readonly telemetry: {
        readonly reportClick: (tab: number) => void;
    };
}

export class MainTabController<T> extends ControllerBase {
    private readonly model = new MainTabModel();
    private pageScope: ResourceScope | null = null;
    private territoryScope: ResourceScope | null = null;
    private pendingScope: ResourceScope | null = null;
    private loading: Promise<void> | null = null;

    constructor(context: IControllerContext | (() => IControllerContext), private readonly options: IMainTabControllerOptions<T>) {
        super(context, 'main-tab-controller');
    }
    get snapshot() { return this.model.snapshot; }

    get unlockedTabs(): ReadonlySet<number> { return this.model.unlockedTabs; }

    start(): void {
        this.listen(MainTabEvent.Select, this.onSelect);
    }

    suspendForBattle(discardPages: boolean): void {
        EventMgr.instance.offTarget(this);
        if (!discardPages) return;
        this.pageScope?.dispose();
        this.territoryScope?.dispose();
        this.pageScope = null;
        this.territoryScope = null;
        this.model.commit(-1);
    }

    resumeAfterBattle(): void {
        this.start();
    }

    applyFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        if (this.isDisposed) return;
        this.model.setFeatureLocks(locks);
        this.emitOutput({ kind: MainTabOutput.FeatureLocks, locks: this.model.featureLockMap });
    }

    private onSelect(event: IMainTabSelectEvent): void {
        if (this.model.isTabLocked(event.tab)) return;
        const target = mainTabTarget(event.tab, this.model.unlockedTabs);
        if (!target || target.kind === MainTabTarget.Locked) return;
        if (target.kind === MainTabTarget.Overlay && this.options.world.isWorldOpen()) return;
        if (event.tab === this.snapshot.loadingTab) return;
        if (target.kind === MainTabTarget.Page && !this.snapshot.worldVisible && event.tab === this.snapshot.currentTab) {
            if (this.loading) void this.switchTab(event.tab);
            return;
        }
        if (event.source !== 'route') this.options.telemetry.reportClick(event.tab);
        void this.switchTab(event.tab);
    }

    switchTab(tab: number): Promise<void> {
        if (this.isDisposed) return Promise.resolve();
        if (this.model.isTabLocked(tab)) return Promise.resolve();
        const target = mainTabTarget(tab, this.model.unlockedTabs);
        if (!target || target.kind === MainTabTarget.Locked) return Promise.resolve();
        if (tab === this.snapshot.loadingTab && this.loading) return this.loading;
        if (target.kind === MainTabTarget.Overlay && this.options.world.isWorldOpen()) return Promise.resolve();

        this.options.warmup.beforeSwitch();
        this.pendingScope?.dispose();
        this.pendingScope = null;
        const revision = this.model.begin(tab);
        this.loading = null;
        if (target.kind === MainTabTarget.Page) {
            const wasWorldVisible = this.snapshot.worldVisible;
            this.model.showWorld(false);
            this.options.world.closeWorld();
            if (wasWorldVisible) this.emitOutput({ kind: MainTabOutput.RenderNav, tab });
            if (tab === this.snapshot.currentTab) {
                this.model.settle();
                this.emitOutput({ kind: MainTabOutput.RenderNav, tab });
                this.options.warmup.settled();
                return Promise.resolve();
            }
            if (tab === MainTab.Territory && this.territoryScope && !this.territoryScope.disposed) {
                this.emitOutput({ kind: MainTabOutput.ResumePage, tab });
                const previous = this.pageScope;
                this.pageScope = null;
                previous?.dispose();
                this.model.commit(tab);
                this.emitOutput({ kind: MainTabOutput.RenderNav, tab });
                this.finish(revision);
                return Promise.resolve();
            }
            if (tab === MainTab.Hero) this.options.hero.prefetchHero();
            const scope = new ResourceScope(`main-tab:${tab}`);
            this.pendingScope = scope;
            this.loading = this.loadPage(tab, target.path, target.bundle, scope, revision);
        } else {
            this.model.showWorld(true);
            this.emitOutput({ kind: MainTabOutput.RenderNav, tab: MainTab.World });
            this.loading = this.openWorld(revision);
        }
        return this.loading;
    }

    private current(revision: number): boolean { return !this.isDisposed && revision === this.snapshot.revision; }

    private async loadPage(tab: number, path: string, bundle: string | undefined, scope: ResourceScope, revision: number): Promise<void> {
        let adopted = false;
        try {
            const page = await this.resources.assets.load(path, this.options.assetType, { scope, bundle });
            if (!this.current(revision) || scope.disposed) return;
            this.emitOutput({ kind: MainTabOutput.ShowPage, tab, page });
            const previous = this.pageScope;
            if (tab === MainTab.Territory) {
                const previousTerritory = this.territoryScope;
                this.territoryScope = scope;
                this.pageScope = null;
                adopted = true;
                previous?.dispose();
                previousTerritory?.dispose();
            } else {
                this.pageScope = scope;
                adopted = true;
                previous?.dispose();
            }
            this.model.commit(tab);
            this.emitOutput({ kind: MainTabOutput.RenderNav, tab });
        } catch (error) {
            if (this.current(revision)) {
                this.emitOutput({ kind: MainTabOutput.RenderNav, tab: this.snapshot.currentTab });
                this.emitOutput({ kind: MainTabOutput.Failed, tab, error });
            }
        } finally {
            if (!adopted) scope.dispose();
            if (this.pendingScope === scope) this.pendingScope = null;
            this.finish(revision);
        }
    }

    private async openWorld(revision: number): Promise<void> {
        try { await this.options.world.openWorld(); }
        catch (error) {
            if (this.current(revision)) {
                this.model.showWorld(false);
                this.emitOutput({ kind: MainTabOutput.RenderNav, tab: this.snapshot.currentTab });
                this.emitOutput({ kind: MainTabOutput.Failed, tab: MainTab.World, error });
            }
        } finally { this.finish(revision); }
    }
    worldClosed(): void {
        if (this.isDisposed || !this.snapshot.worldVisible) return;
        this.model.showWorld(false);
        if (this.snapshot.currentTab === -1) {
            void this.switchTab(MainTab.Territory);
            return;
        }
        this.emitOutput({ kind: MainTabOutput.RenderNav, tab: this.snapshot.currentTab });
        if (this.snapshot.loadingTab === -1) this.options.warmup.settled();
    }
    private emitOutput(output: MainTabOutputEvent<T>): void {
        EventMgr.instance.emit(MainTabEvent.Output, output);
    }
    private finish(revision: number): void {
        if (!this.current(revision)) return;
        this.loading = null;
        this.model.settle();
        this.options.warmup.settled();
    }
    dispose(): void {
        if (this.isDisposed) return;
        super.dispose();
        this.pendingScope?.dispose();
        this.pageScope?.dispose();
        this.territoryScope?.dispose();
        this.pendingScope = null;
        this.pageScope = null;
        this.territoryScope = null;
        this.loading = null;
        this.options.world.closeWorld();
    }
}
