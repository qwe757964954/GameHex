import type { ZCUnitDefinition } from './ZCCombatCatalog';
import type {
    DeepReadonly,
    ZCArtifactCast,
    ZCBuildingCooldownState,
    ZCBuildingDestruction,
    ZCBuildingShake,
    ZCCardReveal,
    ZCCombatAudioCueEvent,
    ZCFloatText,
    ZCHexActivation,
    ZCHexState,
    ZCHitFx,
    ZCMonsterDeath,
    ZCNeutralReward,
    ZCSkillAnnounce,
    ZCSnapshot,
} from './ZCGameTypes';
import type { ZCOwner } from './ZCMapConfig';
import type { ZCMatchMap } from './ZCMatchConfig';

/** 某格本帧的派生表现数据；视图不用再逐格向模型问规则。*/
export interface ZCGameRenderHex {
    readonly state: DeepReadonly<ZCHexState>;
    readonly canDevelop: boolean;
    readonly canBuildTower: boolean;
    /**
     * 防御塔点位「已经被哪一方点亮」（时间闸过了 + 那一方的领地铺到了格边）；其余格恒 `null`。
     * 视图按它给中立塔位取阵营底色 —— 见 `territoryTintOwner` 的第三个参数。
     */
    readonly towerUnlockOwner: ZCOwner | null;
    readonly cooldown: DeepReadonly<ZCBuildingCooldownState> | null;
    readonly activation: DeepReadonly<ZCHexActivation> | null;
    readonly connectedDevelopedHexIds: readonly number[];
}

/**
 * 基地重新生产主角时的复活进度。真源是 spawnClocks['captain:<hqId>']：
 * 主角在场时它恒等于间隔（不显示），阵亡时清零后逐帧累加 ⇒ progress = 时钟 / 间隔。
 * 键不存在代表这块基地从没产出过主角，也不显示。
 */
export interface ZCCaptainRespawn {
    readonly owner: ZCOwner;
    /** 产主角的那座主城格 id（视图按它找到对应地块）。*/
    readonly hexId: number;
    /** 0..1，0 = 刚阵亡、1 = 下拍出兵。*/
    readonly progress: number;
    /** 剩余秒数（HUD/飘字将来要用，先随进度一起给）。*/
    readonly secondsLeft: number;
}

/** 一次逻辑更新对应的只读投影，引用当前快照，不复制整盘可变状态。*/
export interface ZCGameRenderFrame {
    readonly snapshot: DeepReadonly<ZCSnapshot>;
    readonly mapConfig: ZCMatchMap;
    readonly terrainRevision: number;
    readonly simulationStepSeconds: number;
    readonly interpolationAlpha: number;
    readonly owners: readonly ZCOwner[];
    /**
     * 本局胜方；未定或平局为 null。胜利扫场按它的本色铺地 —— status 只有 victory / defeat，
     * 4 人局里我方出局可能是任意对手赢，拿 status 反推会一律铺成 2 号色。
    */
    readonly winner: ZCOwner | null;
    readonly hexesById: ReadonlyMap<number, ZCGameRenderHex>;
    readonly unitDefinitionsById: ReadonlyMap<string, ZCUnitDefinition>;
    readonly floatTexts: readonly DeepReadonly<ZCFloatText>[];
    readonly hitFxs: readonly DeepReadonly<ZCHitFx>[];
    readonly cardReveals: readonly DeepReadonly<ZCCardReveal>[];
    readonly hexActivations: readonly DeepReadonly<ZCHexActivation>[];
    readonly neutralRewards: readonly DeepReadonly<ZCNeutralReward>[];
    /** 传说卡首次放大招的通报（卡面形象 + 技能名）；走动态层，不进一次性通知。*/
    readonly skillAnnounces: readonly DeepReadonly<ZCSkillAnnounce>[];
    /**
     * 神器发动通报（谁 使用了神器 【什么】）。全屏序列帧只有本地玩家播，
     * 其余席位靠这条横栏提示；同样走动态层，不进一次性通知。
     */
    readonly artifactCasts?: readonly DeepReadonly<ZCArtifactCast>[];
    /**
     * 本帧正在「复活中」的主城：hexId → 进度。可选，缺省 = 没有基地在产主角；
     * 只放真的在倒计时的格，视图按 hexId 直接命中。
     */
    readonly captainRespawns?: ReadonlyMap<number, ZCCaptainRespawn>;
    /**
     * 本帧处于减速状态的单位实例 id（移速修正净值为负，见 `ZCStatusSystem.isMoveSlowed`）。
     * 视图据此在脚底铺蓝色脚印粒子。可选，缺省 = 没有减速单位；空集也是新建的 Set，视图只读。
     */
    readonly slowedUnitIds?: ReadonlySet<number>;
}

/** 一次性通知，对局编排层取走后交给动态渲染，不留在帧投影里。*/
export interface ZCBattlePresentationEvents {
    readonly buildingShakes: readonly DeepReadonly<ZCBuildingShake>[];
    /** 建筑刚被打掉：地块已变废墟，快照里看不出“刚拆”，渲染层靠这条播白烟。*/
    readonly buildingDestructions: readonly DeepReadonly<ZCBuildingDestruction>[];
    /** 中立资源野怪刚被打下：野怪骨骼当场消失，渲染层靠这条在原地补一团死亡特效。*/
    readonly monsterDeaths: readonly DeepReadonly<ZCMonsterDeath>[];
    /** 逻辑层施法/开火当拍产生的独立战斗音效提示；取走即空，避免污染持久事件。 */
    readonly audioCues?: readonly DeepReadonly<ZCCombatAudioCueEvent>[];
}
