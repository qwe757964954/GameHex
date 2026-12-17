import type { ZCCardRarityMeta, ZCDeckCard } from './ZCCombatCatalog';
import type { IZCPvpCompiledConfig } from './ZCPvpConfigCompiler';

export interface IZCRuntimeCatalogs extends Partial<IZCPvpCompiledConfig> {
    readonly cardCatalog?: ReadonlyMap<string, ZCDeckCard>;
    readonly rarityMeta?: readonly ZCCardRarityMeta[];
}

export class ZCRuntimeConfigStore {
    private catalogs: Readonly<IZCRuntimeCatalogs> = Object.freeze({});
    private compiled = false;
    private revisionValue = 0;
    private pending: Promise<boolean> | null = null;

    get snapshot(): Readonly<IZCRuntimeCatalogs> { return this.catalogs; }
    get ready(): boolean { return this.compiled; }
    get revision(): number { return this.revisionValue; }

    install(compiled: IZCPvpCompiledConfig): void {
        this.revisionValue++;
        this.catalogs = Object.freeze({
            rarityMeta: this.catalogs.rarityMeta,
            ...compiled,

            cardCatalog: new Map([...compiled.cards, ...(compiled.monsterCards ?? [])]
                .map(card => [card.id, card])),
        });
        this.compiled = true;
    }

    updateCatalogs(catalogs: IZCRuntimeCatalogs): void {
        this.catalogs = Object.freeze({ ...this.catalogs, ...catalogs });
    }

    reset(): void {
        this.revisionValue++;
        this.catalogs = Object.freeze({});
        this.compiled = false;
        this.pending = null;
    }

    ensure(load: () => Promise<IZCPvpCompiledConfig>): Promise<boolean> {
        if (this.compiled) return Promise.resolve(true);
        if (this.pending) return this.pending;
        const revision = this.revisionValue;
        const task = (async () => {
            try {
                const compiled = await load();
                if (revision !== this.revisionValue) return false;
                this.install(compiled);
                return true;
            } catch (error) {
                if (revision !== this.revisionValue) return false;
                throw error;
            }
        })().finally(() => {
            if (this.pending === task) this.pending = null;
        });
        this.pending = task;
        return task;
    }
}

export const ZC_RUNTIME_CONFIG = new ZCRuntimeConfigStore();
