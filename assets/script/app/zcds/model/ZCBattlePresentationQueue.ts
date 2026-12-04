import {
    HEX_PULSE_WAVE_SECONDS
} from '../../../core/hex/HexFlipPresentation';
import type { ZCAttackTrait } from './ZCCombatCatalog';
import { type ZCArtifactCast, type ZCBuildingDestruction, type ZCBuildingShake, type ZCBuildingType, type ZCCardReveal, type ZCCombatAudioCueEvent, type ZCFloatText, type ZCFloatTextKind, type ZCHexActivation, type ZCHitFx, type ZCHitFxSurface, type ZCMonsterDeath, type ZCNeutralReward, type ZCSkillAnnounce, ZCCombatTargetKind, ZCExtraFloatTextKind } from './ZCGameTypes';
import type { ZCFaction, ZCOwner } from './ZCMapConfig';

const FLOAT_TEXT_CAP = 96;
export const ZC_PORTAL_FLIGHT_SECONDS = 0.6;
const CARD_REVEAL_CAP = 24;
const HEX_ACTIVATION_CAP = 24;
/**
 * 受击特效队列上限。
 * 受击特效附着在受击目标上播放，过量堆叠会遮挡战场视野；超出上限时丢弃最早事件，不阻塞新受击反馈，同时为塔防高频齐射场景保留充足容量。
 */
const HIT_FX_CAP = 64;
/**
 * 建筑抖动通知上限。
 * 建筑抖动属于取走即清空的一次性通知队列，常态仅产生个位数记录；设置上限用于防止渲染暂停时无限累积。
 */
const BUILDING_SHAKE_CAP = 32;
/** 空抖动队列共享实例，常态直接返回以避免渲染层判空和额外分配。 */
const EMPTY_BUILDING_SHAKES: readonly Readonly<ZCBuildingShake>[] = [];
/**
 * 建筑摧毁通知上限。
 * 建筑摧毁属于一次性通知队列，超出上限时丢弃最早记录以防内存无限增长。
 */
const BUILDING_DESTRUCTION_CAP = 16;
/** 空摧毁队列的共享实例（同上）。*/
const EMPTY_BUILDING_DESTRUCTIONS: readonly Readonly<ZCBuildingDestruction>[] = [];
/** 野怪陨落通知上限（一局里同时段最多几只野怪被打下，取 8 足够，超出丢最旧）。*/
const MONSTER_DEATH_CAP = 8;
/** 空野怪陨落队列的共享实例（同上）。*/
const EMPTY_MONSTER_DEATHS: readonly Readonly<ZCMonsterDeath>[] = [];
/** 一次性战斗音效提示上限，取走即空，避免未渲染时无限增长。 */
const AUDIO_CUE_CAP = 64;
/** 空音效队列共享实例，避免无提示时额外分配。 */
const EMPTY_AUDIO_CUES: readonly Readonly<ZCCombatAudioCueEvent>[] = [];
/**
 * 中立资源领取通知队列的上限。一局里同时段被领的中立资源撑死个位数，
 * 上限只兜「渲染层没在跑还持续领」的极端情况 —— 丢最旧。
*/
const NEUTRAL_REWARD_CAP = 16;
/**
 * 大招通报同时存活数量上限。
 * 最多在玩家列表下方依次展示 3 条通报，超出后忽略后续新增条目；与样式层的 ZC_SKILL_ANNOUNCE_STACK_MAX 保持同值以避免循环依赖。
 */
const SKILL_ANNOUNCE_LIVE_CAP = 3;
/**
 * 大招通报默认展示时长（秒），作为队列生命周期与视图动画的共用基准。
 * 前段保持完全显示卡面与技能名，尾段淡出收尾，留出足够阅读时间。
 */
export const ZC_SKILL_ANNOUNCE_HOLD_SECONDS = 1.66;
export const ZC_SKILL_ANNOUNCE_SECONDS = 2.3;
/**
 * 神器发动横栏的展示时长（秒）。
 * 比全屏水浪（`ZC_ARTIFACT_WATER_IMPACT_SECONDS` ≈ 1.46s）略长：敌方释放时**没有**水浪，
 * 这条横栏就是唯一的可视化提示，得留够读完「谁 + 用了什么」的时间。
 */
export const ZC_ARTIFACT_CAST_SECONDS = 2.2;
/** 同时存活的神器通报条数上限；同一时刻视图只画最新一条，留几条只为「连点两次不丢」。*/
const ARTIFACT_CAST_CAP = 3;
/** 空神器通报队列的共享实例（同上）。*/
const EMPTY_ARTIFACT_CASTS: readonly Readonly<ZCArtifactCast>[] = [];

/**
 * 中立资源获取表现总时长（秒），按神器飞行落地或金币逐颗喷发及上升收尾中的较长流程计算，保证飞行与落盘动画完整播完。
 */
export const ZC_NEUTRAL_REWARD_FLY_SECONDS = 0.6;
/** 「+N」读数上飘段（等最后一颗金币落地后开始）。*/
export const ZC_NEUTRAL_REWARD_RISE_SECONDS = 0.6;
/** 金币逐枚出发的错峰（秒）。*/
export const ZC_NEUTRAL_REWARD_COIN_STAGGER = 0.04;
/** 金币堆 / 宝箱共用的一把飞行金币数。*/
export const ZC_NEUTRAL_REWARD_COIN_COUNT = 6;
/** 金币通道总时长：最后一颗落地 + 「+N」读完。*/
const ZC_NEUTRAL_REWARD_COIN_TOTAL_SECONDS =
    ZC_NEUTRAL_REWARD_FLY_SECONDS
    + ZC_NEUTRAL_REWARD_COIN_STAGGER * (ZC_NEUTRAL_REWARD_COIN_COUNT - 1)
    + ZC_NEUTRAL_REWARD_RISE_SECONDS;
/** 神器通道总时长（飞行 + 落地淡出 0.2s，见 `ZCNeutralRewardFx`）。*/
const ZC_NEUTRAL_REWARD_ARTIFACT_TOTAL_SECONDS = ZC_NEUTRAL_REWARD_FLY_SECONDS + 0.2;
export const ZC_NEUTRAL_REWARD_TOTAL_SECONDS = Math.max(
    ZC_NEUTRAL_REWARD_COIN_TOTAL_SECONDS,
    ZC_NEUTRAL_REWARD_ARTIFACT_TOTAL_SECONDS,
);

/**
 * 地块脉冲段时长（秒），点击动画第 1 段。它是整条时间轴的锚（卡牌弹出、首批兵、邻格生成都按它推），
 * 不随美术波长短变化。波本身 0.5s，段内剩下 0.2s 留给缩没收尾。
*/
export const ZC_HEX_PULSE_SECONDS = 0.7;
/**
 * 缩没段时长（秒）：与脉冲段同起同收，整格原地等比缩到 `HEX_SHRINK_MIN_SCALE`。
 * 长度取脉冲段，避免「格子没了、波还在扩」的空窗；两段都不抬升。
*/
export const ZC_HEX_SHRINK_SECONDS = ZC_HEX_PULSE_SECONDS;
/**
 * 建筑生成动画时长（秒），从卡牌淡出阶段起播并与淡出重叠，防止界面中间出现空地块。
 */
export const ZC_HEX_BUILDING_SECONDS = 0.36;
/**
 * 卡牌弹出时刻（自点击起算秒数），对应点击脉冲与地块缩放阶段结束时刻，同时作为兵营首批单位延迟出兵的计时基准。
 */
export const ZC_CARD_START_SECONDS = ZC_HEX_PULSE_SECONDS;
/**
 * 抽卡小卡牌的生命周期（秒），卡牌段固定 1.156s；总长由它加点击动画推出。
 * 卡牌的弹入/淡出节奏都按它算，不要为凑总长改这个值。
*/
export const ZC_CARD_REVEAL_SECONDS = 1.156;
/** 地块激活表现总时长（秒），等于点击阶段与卡牌展示阶段之和。 */
export const ZC_HEX_ACTIVATION_SECONDS = ZC_CARD_START_SECONDS + ZC_CARD_REVEAL_SECONDS;
/** 卡牌弹出段在整段激活表现中的起始比例，用于将激活进度换算为卡牌展示进度。 */
export const ZC_CARD_START_RATIO = ZC_CARD_START_SECONDS / ZC_HEX_ACTIVATION_SECONDS;
/** 卡牌表现段在激活总时长中所占比例。 */
export const ZC_CARD_AXIS_RATIO = ZC_CARD_REVEAL_SECONDS / ZC_HEX_ACTIVATION_SECONDS;
/**
 * 卡牌开始淡出的归一化进度，需与预制体中 fadeStartProgress 保持同值。
 * 地块在该时刻恢复显隐切换，防止提前露出空白或透出棋盘底色。
 */
export const ZC_CARD_FADE_START_PROGRESS = 0.62;
/**
 * 新点亮邻格的生成动画时长（秒），与地块脉冲同起同收。
 * 取波本身的 0.5s 而不是脉冲段 0.7s：最后 0.2s 只剩缩没收尾，再长会拖住点击动画。
*/
export const ZC_HEX_NEIGHBOR_SPAWN_SECONDS = HEX_PULSE_WAVE_SECONDS;



/** 飘字入参（世界坐标像素 + 存活时长）。*/
export interface IZCFloatTextOptions {
    readonly now: number;
    readonly kind: ZCFloatTextKind;
    readonly owner: ZCOwner;
    /** 本机玩家席位承受伤害时固定显示负号红字。 */
    readonly takenFromPlayer?: true;
    /** 仅本机玩家席位打出的伤害显示暴击、克制、抵抗与秒杀前缀。 */
    readonly dealtByPlayer?: true;
    readonly value: number;
    readonly appliedDamage?: number;
    readonly x: number;
    readonly y: number;
    readonly durationSeconds: number;
}

/** 受击特效入参（世界坐标像素 + 存活时长 + 攻击方职业）。*/
export interface IZCHitFxOptions {
    readonly now: number;
    readonly trait: ZCAttackTrait;
    readonly owner: ZCFaction;
    /**
     * 打在什么上；缺省 `'unit'`（老调用点不用改）。
     * 结构物用 `'building'` / `'wall'`，视图据此把锚点从格心抬到建筑图中心。
    */
    readonly surface?: ZCHitFxSurface;
    /** 被打那一方的模型等比缩放（`pvpCard.prefabSize`）；缺省 1 = 保持 prefab 烘焙尺寸。*/
    readonly targetScale?: number;
    readonly x: number;
    readonly y: number;
    readonly durationSeconds: number;
}

/** 卡牌弹出入参（位置由视图以 hexId 对齐，这里同时给出世界坐标）。*/
export interface IZCCardRevealOptions {
    readonly monsterClaim?: boolean;
    readonly randomTile?: boolean;
    readonly now: number;
    readonly owner: ZCOwner;
    readonly hexId: number;
    readonly cardId: string;
    readonly building: ZCBuildingType;
    readonly tier: number;
    readonly cardName: string;
    readonly unitId: string | null;
    readonly luckText: string;
    readonly x: number;
    readonly y: number;
}

/** 大招通报入参（卡面形象 + 技能名，坐标是棋盘逻辑坐标）。*/
export interface IZCSkillAnnounceOptions {
    readonly now: number;
    readonly cardId: string;
    readonly skillId: number;
    readonly skillName: string;
    readonly x: number;
    readonly y: number;
}

/** 中立资源领取通知入参（金额/充能由模型按奖励表现取，不在视图猜）。*/
export interface IZCNeutralRewardOptions {
    readonly now: number;
    readonly hexId: number;
    /** 领取的资源项 id（`neutralResourceGroup.id`）。*/
    readonly itemId: number;
    readonly owner: ZCOwner;
    readonly gold: number;
    readonly artifactCharge: number;
}

/** 每局的可视化表现事件；这些队列刻意不进对局快照。*/
export class ZCBattlePresentationQueue {
    private readonly floatingTexts: ZCFloatText[] = [];
    private readonly hitFxQueue: ZCHitFx[] = [];
    private readonly cardRevealQueue: ZCCardReveal[] = [];
    private readonly hexActivationQueue: ZCHexActivation[] = [];
    /**
     * 抖动通知队列。 不能标 `readonly`：`drainBuildingShakes` 要把它整条换掉
     * （交出去的必须是原来那条、调用方才能安全遍历，见那里的说明）。
    */
    private buildingShakeQueue: ZCBuildingShake[] = [];
    /** 建筑摧毁通知队列（同抖动：取走即空，不能标 `readonly`）。*/
    private buildingDestructionQueue: ZCBuildingDestruction[] = [];
    /** 中立资源野怪陨落通知队列（同上：取走即空）。*/
    private monsterDeathQueue: ZCMonsterDeath[] = [];
    /** 一次性战斗音效提示队列（取走即空）。 */
    private audioCueQueue: ZCCombatAudioCueEvent[] = [];
    private neutralRewardQueue: ZCNeutralReward[] = [];
    /** 通报队列 = 当前还在屏幕上的那几条（并列展示，过期即摘，见 `pushSkillAnnounce`）。*/
    private readonly skillAnnounceQueue: ZCSkillAnnounce[] = [];
    /** 神器发动横栏（同通报：过期即摘，视图只画 id 最大的一条）。*/
    private readonly artifactCastQueue: ZCArtifactCast[] = [];
    private nextFloatTextId = 1;
    private nextHitFxId = 1;
    private nextCardRevealId = 1;
    private nextHexActivationId = 1;
    private nextBuildingShakeId = 1;
    private nextBuildingDestructionId = 1;
    private nextMonsterDeathId = 1;
    private nextAudioCueId = 1;
    private nextNeutralRewardId = 1;
    private nextSkillAnnounceId = 1;
    private nextArtifactCastId = 1;

    get floatTexts(): readonly Readonly<ZCFloatText>[] { return this.floatingTexts; }
    get hitFxs(): readonly Readonly<ZCHitFx>[] { return this.hitFxQueue; }
    get cardReveals(): readonly Readonly<ZCCardReveal>[] { return this.cardRevealQueue; }
    get hexActivations(): readonly Readonly<ZCHexActivation>[] { return this.hexActivationQueue; }
    get neutralRewards(): readonly Readonly<ZCNeutralReward>[] { return this.neutralRewardQueue; }
    get skillAnnounces(): readonly Readonly<ZCSkillAnnounce>[] { return this.skillAnnounceQueue; }
    get artifactCasts(): readonly Readonly<ZCArtifactCast>[] { return this.artifactCastQueue.length ? this.artifactCastQueue : EMPTY_ARTIFACT_CASTS; }

    pushFloatText(input: Readonly<IZCFloatTextOptions>): ZCFloatText | null {
        if (!Number.isFinite(input.value) || (input.value <= 0 && input.kind !== ZCExtraFloatTextKind.Miss)) return null;
        const text: ZCFloatText = {
            id: this.nextFloatTextId++,
            kind: input.kind,
            owner: input.owner,
            ...(input.takenFromPlayer ? { takenFromPlayer: true as const } : {}),
            ...(input.dealtByPlayer ? { dealtByPlayer: true as const } : {}),
            value: Math.max(0, Math.round(input.value)),
            ...(input.appliedDamage === undefined ? {} : { appliedDamage: input.appliedDamage }),
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: input.durationSeconds,
        };
        this.floatingTexts.push(text);
        while (this.floatingTexts.length > FLOAT_TEXT_CAP) this.floatingTexts.shift();
        return text;
    }

    /**
     * 推一条受击特效。坐标 / 时长非有限值一律拒收：渲染层逐帧用它们算节点位置，
     * 混进 NaN 会让节点永远算不出过期，变成不报错、不回收、跨局累积的幽灵节点。
    */
    pushHitFx(input: Readonly<IZCHitFxOptions>): ZCHitFx | null {
        if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
        if (!Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0) return null;
        const fx: ZCHitFx = {
            id: this.nextHitFxId++,
            trait: input.trait,
            owner: input.owner,
            //  缺省 = 打在单位身上（老调用点行为逐字不变）。
            surface: input.surface ?? ZCCombatTargetKind.Unit,
            // 非有限值 / 非正数一律归 1：尺寸系数是渲染层直接乘进 `setScale` 的，
            // 混进 NaN 会让节点缩放变成 NaN（整只特效消失，且不报错）。
            targetScale: Number.isFinite(input.targetScale) && (input.targetScale as number) > 0
                ? (input.targetScale as number) : 1,
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: input.durationSeconds,
        };
        this.hitFxQueue.push(fx);
        while (this.hitFxQueue.length > HIT_FX_CAP) this.hitFxQueue.shift();
        return fx;
    }

    /**
     * 入队一条大招通报。非有限值坐标 / 时长与空技能名直接拒收，防止视图出现无法过期或空内容的节点。
     * 入队前清理过期项；队列满时丢弃新条目，保护正在播放的通报。
     */
    pushSkillAnnounce(input: Readonly<IZCSkillAnnounceOptions>): ZCSkillAnnounce | null {
        if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return null;
        if (!input.cardId || !input.skillName) return null;
        this.pruneSkillAnnounces(input.now);
        if (this.skillAnnounceQueue.length >= SKILL_ANNOUNCE_LIVE_CAP) return null;
        const announce: ZCSkillAnnounce = {
            id: this.nextSkillAnnounceId++,
            cardId: input.cardId,
            skillId: input.skillId,
            skillName: input.skillName,
            x: input.x,
            y: input.y,
            startedAt: input.now,
            durationSeconds: ZC_SKILL_ANNOUNCE_SECONDS,
        };
        this.skillAnnounceQueue.push(announce);
        return announce;
    }

    /**
     * 摘掉已过期的通报（保序，就地压缩）。只保证队列长度等于「当前还在屏幕上的条数」，
     * 视图看同一份队列，跳过过期即可。
     */
    private pruneSkillAnnounces(now: number): void {
        const queue = this.skillAnnounceQueue;
        let write = 0;
        for (const item of queue) {
            if (now >= item.startedAt + item.durationSeconds) continue;
            queue[write] = item;
            write += 1;
        }
        queue.length = write;
    }

    /**
     * 入队一条神器发动通报（**只给非本地玩家**：自己释放有全屏水浪，不需要横栏）。
     * 名字为空直接拒收 —— 横栏文案只有「谁 + 用了什么」，拼不出神器名就是一条没有信息量的空条。
     * 过期项先摘，队列满时丢最旧的。
     */
    pushArtifactCast(input: {
        readonly now: number;
        readonly owner: ZCOwner;
        readonly artifactName: string;
    }): ZCArtifactCast | null {
        const name = input.artifactName.trim();
        if (!name || !Number.isFinite(input.now)) return null;
        const queue = this.artifactCastQueue;
        let write = 0;
        for (const item of queue) {
            if (input.now >= item.startedAt + item.durationSeconds) continue;
            queue[write] = item;
            write += 1;
        }
        queue.length = write;
        const cast: ZCArtifactCast = {
            id: this.nextArtifactCastId++,
            owner: input.owner,
            artifactName: name,
            startedAt: input.now,
            durationSeconds: ZC_ARTIFACT_CAST_SECONDS,
        };
        queue.push(cast);
        while (queue.length > ARTIFACT_CAST_CAP) queue.shift();
        return cast;
    }

    removeFloatText(id: number): number {
        const index = this.floatingTexts.findIndex((text) => text.id === id);
        if (index < 0) return 0;
        const text = this.floatingTexts[index];
        this.floatingTexts.splice(index, 1);
        return text.appliedDamage ?? text.value;
    }

    pushCardReveal(input: Readonly<IZCCardRevealOptions>): void {
        this.cardRevealQueue.push({
            id: this.nextCardRevealId++,
            cardId: input.cardId,
            ...(input.monsterClaim ? { monsterClaim: true } : {}),
            ...(input.randomTile ? { randomTile: true } : {}),
            owner: input.owner,
            building: input.building,
            tier: input.tier,
            cardName: input.cardName,
            unitId: input.unitId,
            luckText: input.luckText,
            hexId: input.hexId,
            x: input.x,
            y: input.y,
            // 卡牌在点击阶段结束后起播，视图侧对未到起播时刻的条目保持隐藏状态，避免在原点停帧。
            startedAt: input.now + ZC_CARD_START_SECONDS,
            durationSeconds: ZC_CARD_REVEAL_SECONDS,
        });
        while (this.cardRevealQueue.length > CARD_REVEAL_CAP) this.cardRevealQueue.shift();
    }

    pushHexActivation(now: number, hexId: number, hasCardReveal: boolean, cardRarity = 0): void {
        this.hexActivationQueue.push({
            id: this.nextHexActivationId++,
            hexId,
            hasCardReveal,
            // 0 = 没抽到卡（脉冲按绿走，见 `ZCHexView.pulseTintForRarity`）
            cardRarity: Number.isFinite(cardRarity) ? cardRarity : 0,
            startedAt: now,
            // 含并发的脉冲段 + 缩没段、随后的卡牌段、末尾的建筑生成段（见 `ZC_HEX_ACTIVATION_SECONDS`）。
            durationSeconds: ZC_HEX_ACTIVATION_SECONDS,
        });
        while (this.hexActivationQueue.length > HEX_ACTIVATION_CAP) this.hexActivationQueue.shift();
    }

    /**
     * 推一条「中立资源被领取」的通知，发奖当拍调用；带起点、时长，参与 prune。
     * 非玩家领取同样入队，视图自行决定是否只给玩家播飞行动画。金额 / 充能非有限或为负拒收。
    */
    pushNeutralReward(input: Readonly<IZCNeutralRewardOptions>): ZCNeutralReward | null {
        if (!Number.isFinite(input.gold) || input.gold < 0) return null;
        if (!Number.isFinite(input.artifactCharge) || input.artifactCharge < 0) return null;
        const reward: ZCNeutralReward = {
            id: this.nextNeutralRewardId++,
            hexId: input.hexId,
            itemId: input.itemId,
            owner: input.owner,
            gold: Math.round(input.gold),
            artifactCharge: Math.round(input.artifactCharge),
            startedAt: input.now,
            durationSeconds: ZC_NEUTRAL_REWARD_TOTAL_SECONDS,
        };
        this.neutralRewardQueue.push(reward);
        while (this.neutralRewardQueue.length > NEUTRAL_REWARD_CAP) this.neutralRewardQueue.shift();
        return reward;
    }

    /**
     * 推送建筑抖动通知（主城 / 金矿产金完成、守卫塔开火）。不依赖生命周期计时，
     * 渲染层取走当帧确定播放起点。stretch 为拉伸峰值，留空走产金档 120%；
     * 守卫塔传 110%（ZC_TOWER_FIRE_PULSE_STRETCH），否则四座塔每 1.8 秒一起抖会很吵。
     */
    pushBuildingShake(hexId: number, stretch?: number): void {
        if (!Number.isFinite(hexId)) return;
        this.buildingShakeQueue.push(stretch === undefined
            ? { id: this.nextBuildingShakeId++, hexId }
            : { id: this.nextBuildingShakeId++, hexId, stretch });
        while (this.buildingShakeQueue.length > BUILDING_SHAKE_CAP) this.buildingShakeQueue.shift();
    }

    /**
     * 取走全部待播的建筑抖动，返回后队列即空。抖动只有 0.24s，读-清必须原子：
     * 交出原数组、内部换新数组。空队列返回共享空数组，常态零分配。
    */
    drainBuildingShakes(): readonly Readonly<ZCBuildingShake>[] {
        if (!this.buildingShakeQueue.length) return EMPTY_BUILDING_SHAKES;
        const drained = this.buildingShakeQueue;
        this.buildingShakeQueue = [];
        return drained;
    }

    /**
     * 推送一条建筑摧毁通知，在建筑生命值归零并转为废墟时触发。
     * 通知不参与时长裁剪，由渲染层取走当帧触发爆炸烟雾表现。
     */
    pushBuildingDestruction(hexId: number): void {
        if (!Number.isFinite(hexId)) return;
        this.buildingDestructionQueue.push({ id: this.nextBuildingDestructionId++, hexId });
        while (this.buildingDestructionQueue.length > BUILDING_DESTRUCTION_CAP) this.buildingDestructionQueue.shift();
    }

    /**
     * 取走全部待播的建筑摧毁通知（返回后队列即空）。理由同 `drainBuildingShakes`：
     * 摧毁特效不幂等（同一条通知读两次 = 同一格播两团烟雾），读-清必须原子。
    */
    drainBuildingDestructions(): readonly Readonly<ZCBuildingDestruction>[] {
        if (!this.buildingDestructionQueue.length) return EMPTY_BUILDING_DESTRUCTIONS;
        const drained = this.buildingDestructionQueue;
        this.buildingDestructionQueue = [];
        return drained;
    }

    /**
     * 推送一条「中立资源野怪被打下」的通知（damageBuilding 把野怪血量打到 0 那一拍）。
     * 与 pushBuildingDestruction 一样不参与时长裁剪，渲染层取走当帧播一次死亡特效。
     */
    pushMonsterDeath(hexId: number): void {
        if (!Number.isFinite(hexId)) return;
        this.monsterDeathQueue.push({ id: this.nextMonsterDeathId++, hexId });
        while (this.monsterDeathQueue.length > MONSTER_DEATH_CAP) this.monsterDeathQueue.shift();
    }

    /**
     * 取走全部待播的野怪陨落通知（返回后队列即空）。
     *
     * 必须读-清原子：同一条通知被读两次 = 同一格播两团死亡特效。
     */
    drainMonsterDeaths(): readonly Readonly<ZCMonsterDeath>[] {
        if (!this.monsterDeathQueue.length) return EMPTY_MONSTER_DEATHS;
        const drained = this.monsterDeathQueue;
        this.monsterDeathQueue = [];
        return drained;
    }

    /** 推送一条战斗音效提示；须仅在真实施法/开火当拍触发。 */
    pushAudioCue(input: Omit<ZCCombatAudioCueEvent, 'id'>): void {
        if (!Number.isFinite(input.startedAt)) return;
        this.audioCueQueue.push({ id: this.nextAudioCueId++, ...input });
        while (this.audioCueQueue.length > AUDIO_CUE_CAP) this.audioCueQueue.shift();
    }

    /** 取走全部待播战斗音效提示（返回后队列即空）。 */
    drainAudioCues(): readonly Readonly<ZCCombatAudioCueEvent>[] {
        if (!this.audioCueQueue.length) return EMPTY_AUDIO_CUES;
        const drained = this.audioCueQueue;
        this.audioCueQueue = [];
        return drained;
    }

    activationOf(hexId: number): Readonly<ZCHexActivation> | null {
        for (let index = this.hexActivationQueue.length - 1; index >= 0; index -= 1) {
            const activation = this.hexActivationQueue[index];
            if (activation.hexId === hexId) return activation;
        }
        return null;
    }

    prune(now: number): void {
        for (let index = this.floatingTexts.length - 1; index >= 0; index -= 1) {
            const text = this.floatingTexts[index];
            if (now >= text.startedAt + text.durationSeconds) this.floatingTexts.splice(index, 1);
        }
        for (let index = this.hitFxQueue.length - 1; index >= 0; index -= 1) {
            const fx = this.hitFxQueue[index];
            if (now >= fx.startedAt + fx.durationSeconds) this.hitFxQueue.splice(index, 1);
        }
        for (let index = this.cardRevealQueue.length - 1; index >= 0; index -= 1) {
            const reveal = this.cardRevealQueue[index];
            if (now >= reveal.startedAt + reveal.durationSeconds) this.cardRevealQueue.splice(index, 1);
        }
        for (let index = this.hexActivationQueue.length - 1; index >= 0; index -= 1) {
            const activation = this.hexActivationQueue[index];
            if (now >= activation.startedAt + activation.durationSeconds) this.hexActivationQueue.splice(index, 1);
        }
        for (let index = this.neutralRewardQueue.length - 1; index >= 0; index -= 1) {
            const reward = this.neutralRewardQueue[index];
            if (now >= reward.startedAt + reward.durationSeconds) this.neutralRewardQueue.splice(index, 1);
        }
        for (let index = this.skillAnnounceQueue.length - 1; index >= 0; index -= 1) {
            const announce = this.skillAnnounceQueue[index];
            if (now >= announce.startedAt + announce.durationSeconds) this.skillAnnounceQueue.splice(index, 1);
        }
        for (let index = this.artifactCastQueue.length - 1; index >= 0; index -= 1) {
            const cast = this.artifactCastQueue[index];
            if (now >= cast.startedAt + cast.durationSeconds) this.artifactCastQueue.splice(index, 1);
        }
    }

    reset(): void {
        this.floatingTexts.length = 0;
        this.hitFxQueue.length = 0;
        this.cardRevealQueue.length = 0;
        this.hexActivationQueue.length = 0;
        this.buildingShakeQueue.length = 0;
        // 同步清空建筑摧毁队列，避免跨局复用时延续上一局的序列编号。
        this.buildingDestructionQueue.length = 0;
        this.monsterDeathQueue.length = 0;
        this.audioCueQueue.length = 0;
        this.neutralRewardQueue.length = 0;
        this.skillAnnounceQueue.length = 0;
        this.artifactCastQueue.length = 0;
        //  串行游标也要归零：留着上一局的时间点会让新一局第一条通报永远排在未来。
        this.nextFloatTextId = 1;
        this.nextHitFxId = 1;
        this.nextCardRevealId = 1;
        this.nextHexActivationId = 1;
        this.nextBuildingShakeId = 1;
        this.nextBuildingDestructionId = 1;
        this.nextMonsterDeathId = 1;
        this.nextAudioCueId = 1;
        this.nextNeutralRewardId = 1;
        this.nextSkillAnnounceId = 1;
        this.nextArtifactCastId = 1;
    }
}
