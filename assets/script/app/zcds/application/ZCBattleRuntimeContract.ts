import type { Prefab, sp, SpriteFrame } from 'cc';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import type { IZCBarracksInfoPresentation } from '../model/ZCBarracksInfo';
import type { ZCGameModel } from '../model/ZCGameModel';
import type { ZCBattlePresentationEvents, ZCGameRenderFrame } from '../model/ZCGameRenderFrame';
import type { ZCFactionSkeletons } from './ZCGamePreparedResources';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';
import type { ZCSpawnSelection } from '../model/ZCSpawnSelection';
import type { IZCGameEntry } from './ZCGameEntry';

export type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';

export interface IZCBattleConfirmOptions {
    readonly content: string;
    readonly title?: string;
    readonly sureText?: string;
    readonly cancelText?: string;
}

export interface IZCBattleDialogPort {
    confirm(options: IZCBattleConfirmOptions): Promise<boolean>;
    cancel(): void;
}

export interface IZCBattlePresentationArt {
    readonly factionSkeletons?: ReadonlyMap<string, ZCFactionSkeletons>;
    readonly unitVisualPrefabs: ReadonlyMap<string, Prefab>;

    readonly captainSkinSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    readonly cardArtFrames: ReadonlyMap<string, SpriteFrame>;
    readonly legendRoleArtFrames: ReadonlyMap<string, SpriteFrame>;
    readonly buildingFramesByCardId: ReadonlyMap<string, SpriteFrame>;
    readonly buildingFrames: ReadonlyMap<string, SpriteFrame>;

    readonly hqFrame?: SpriteFrame | null;
    readonly legendPortraitFrames: ReadonlyMap<string, SpriteFrame>;

    readonly skillAnnouncePrefab?: () => Prefab | null;
}

export type IZCBattleRenderModel = Pick<ZCGameModel, 'snapshot' | 'mapConfig' | 'owners' | 'defenceWaveProgress' | 'remainingSeconds' | 'territoryCountOf' | 'artifactChargeFull' | 'artifactCooldownDuration' | 'artifactMaxStored' | 'unitCap'>;
export interface IZCBattleView {
    readonly dragMoved: boolean;
    applyUnitPrefab(unitId: string, prefab: Prefab): void;

    applyEffectPrefab(path: string, prefab: Prefab): void;
    initialize(entry: IZCGameEntry, resources: IControllerResources, model: IZCBattleRenderModel | null, selection: ZCSpawnSelection | null): void;
    startPlaying(model: IZCBattleRenderModel, config: ZCMatchConfig, selection: ZCSpawnSelection, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents): void;
    renderBattle(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents, mode: 'all' | 'dynamic' | 'static'): void;
    renderSpawnSelection(selection: ZCSpawnSelection): void;

    advanceSettlementPresentation(model: IZCBattleRenderModel, frame: ZCGameRenderFrame, dt: number): boolean;
    flashSpawn(message: string): void;
    flashInsufficientGold(): void;

    playArtifactWater?(): void;
    resetCamera(): void;

    setTutorialCamera?(mode: 'overview' | 'release'): void;

    setClaimableTileHighlight?(on: boolean): void;

    showBarracksInfo(info: IZCBarracksInfoPresentation): void;

    hideBarracksInfo(): void;
}

export interface IZCBattleRuntimeServices {
    readonly audio?: {
        readonly playSound: (key: string) => void;
    };
    readonly art: {
        loadUnitPrefab(path: string): Promise<Prefab | null>;

        loadEffectPrefab(path: string): Promise<Prefab | null>;
    };
    readonly dialogs: IZCBattleDialogPort;
    readonly clock: {
        schedule(callback: () => void, seconds: number): () => void;
    };

    readonly feedback?: {
        toast(message: string): void;
    };
    failed(error: unknown): void;
}
