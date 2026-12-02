import { Animation, Graphics, instantiate, Node, Prefab, Sprite, SpriteFrame, UITransform } from 'cc';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { ZC_ATTACK_TRAIT_NAMES, type ZCAttackTrait } from '../model/ZCCombatCatalog';
import type { ZCHitFx } from '../model/ZCGameTypes';
import { zcHitFxNodeScale } from './ZCCombatEffectScale';
import { zcHitFxSurfaceLiftY } from './ZCCombatEffectPlacement';
import { ZCNodePool } from './ZCNodePool';
import { ZC_PORTAL_FLIGHT_SECONDS } from '../model/ZCBattlePresentationQueue';
import { HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT, HEX_GRID_CONTENT_LIFT } from '../../../core/hex/HexGridLayout';
import { ZC_EFFECT_COLORS } from './ZCTheme';

/** 资源在构造前准备好；对象池、挂载层和资源的所有权归调用方。*/
export interface IZCEffectPoolDeps {
    /** 对象池（复用 hitFx / deathFx / spawnFx 节点）。*/
    readonly pool: ZCNodePool<Node>;
    /** 特效挂载的父节点（mapLayer）。*/
    readonly mapLayer: Node;
    readonly spawnFxPrefab: Prefab | null;
    readonly deathFxPrefab: Prefab | null;
    /** 建筑被拆掉时那团白烟雾（`units/effects/建筑死亡特效`）。缺失则这层表现直接跳过。*/
    readonly buildingDestroyFxPrefab: Prefab | null;
    readonly allowGenericHitFx?: boolean;
    readonly hitFxPrefabs: ReadonlyMap<ZCAttackTrait, Prefab>;
    /** 棋盘坐标 → 视图坐标换算（命中特效用）。*/
    mapToViewX: (x: number) => number;
    mapToViewY: (y: number) => number;
}

interface SpawnFxEntry {
    node: Node;
    host: Node;
    startedAt: number;
    duration: number;
}

interface HitFxEntry {
    node: Node;
    prefabKey: string;
    startedAt: number;
    duration: number;
}

interface DeathFxEntry {
    node: Node;
    startedAt: number;
    duration: number;
}

interface BuildingDestroyFxEntry {
    node: Node;
    startedAt: number;
    duration: number;
}

/**
 * 出生特效的目标总时长（秒）= 1.25s（口径两改：2.0 → 1.6 → 1.25）。
 * 锁总时长、倍速由 `clip.duration / 目标时长` 反推（2.0s ⇒ 1.6×）；只动 `AnimationState.speed`，
 * 不改资产 `_duration`（那是「帧数 / sample」的美术真值，改它等于丢后半段关键帧）。
 * 回收点必须用加速后的时长：wrapMode 是 once，播完停在末帧，按 2.0s 回收会多出 0.75s 冻帧残影。
 */
const SPAWN_FX_TARGET_SECONDS = 1.25;
/**
 * 阵亡特效拿不到 clip 时的兜底显示时长（秒）。
 * 正常路径从 `clip.duration` 读（死亡特效 13 帧 @12fps = 1.0833s）；仅在 prefab 损坏时兜底。
*/
const DEATH_FX_FALLBACK_DURATION = 1.1;
/**
 * 建筑摧毁特效拿不到 clip 时的兜底时长（秒）。
 * 正常路径从 `clip.duration` 读（4 帧 @12fps = 0.3333s）；仅在 prefab 损坏时兜底。
*/
const BUILDING_DESTROY_FX_FALLBACK_DURATION = 0.35;
/**
 * 受击特效的固定总时长（秒）—— 需求「所有职业受击效果总时长固定 0.15s」。
 * 加速只动 `AnimationState.speed`（`clip.duration / 0.15`），不改资产：`_duration` 仍是「帧数 / 18fps」的美术真值。
 * 把时长写进 anim 是截断不是加速（关键帧时间戳按原长度排布）。
 * 不走 `play(name, startTime)`：3.8.8 只有 `play(name?)`；`speed` 只在 `initialize()` 取一次，重算幂等。
 */
const HIT_FX_TARGET_SECONDS = 0.15;
const GENERIC_HIT_SIZE = 48;
const GENERIC_HIT_RADIUS = 15;
const GENERIC_HIT_LINE_WIDTH = 3;

/**
 * 对局特效池：受击闪白、阵亡特效、出生光柱。
 * 三类各自独立的时间轴回收，全部走对象池复用，不 destroy 节点。
 * 受击 / 阵亡挂 mapLayer、自己算坐标；出生光柱挂单位节点下、跟随宿主插值。
 */
export class ZCEffectPool {
    private readonly portalFxNodes = new Map<number, { node: Node; startedAt: number }>();
    private readonly spawnFxNodes: SpawnFxEntry[] = [];
    /**
     * 出生光柱 prefab 烘焙的 `_lscale`，**首次实例化时拍一张快照**。
     * 不能直接读 `node.scale`：节点池化复用，`node.scale` 已被上一轮按倍率改过，再乘一次会「越播越大 / 越小」。
     * 快照只在池 miss、真正 `instantiate(prefab)` 那一拍采一次，之后都按 `快照 × 倍率` 写绝对值。
     */
    private spawnFxBaseScale: { readonly x: number; readonly y: number; readonly z: number } | null = null;
    private readonly hitFxNodes: HitFxEntry[] = [];
    private readonly deathFxNodes: DeathFxEntry[] = [];
    private readonly buildingDestroyFxNodes: BuildingDestroyFxEntry[] = [];
    /** 阵亡去重：单位在快照里消失后 renderUnitSystem 还会再走几帧，不去重会连播好几个。*/
    private readonly deadFxPending = new Set<number>();
    /**
     * 受击去重：已经播过的那几条 fx（存对象引用，不存 `fx.id`）。
     * 模型 `hitFxQueue` 按帧判定过期、渲染世界每帧送整条队列 ⇒ 同一个 fx 至少出现两帧；
     * 每帧 `animation.play()` 会 `setTime(0)` 把动画钉死在起始帧，看着是一坨静止特效。
     * 记录保留到 fx 从模型队列消失（不是动画播完）；用引用而非 id：`nextHitFxId` 换局从 1 重开。
     */
    private readonly hitFxPlayed = new Set<Readonly<ZCHitFx>>();
    /**
     * 受击特效 prefab 的烘焙基准缩放（键 = 池的 key，如 `hitFx:法师`）。
     * 写入 = 基准 × `zcHitFxScale(fx.targetScale)`；必须存基准：节点池化复用，在当前 `scale` 上乘会成平方。
     * 基准在 `instantiate` 那刻读一次就固定（prefab 根的 `_lscale`：射手 0.12418 / 战士 0.29333 /
     * 法师 0.05593 / 坦克 & 中毒 0.07098）。
     */
    private readonly hitFxBakedScales = new Map<string, { x: number; y: number; z: number }>();
    /** `syncHitFx` 的暂存：本帧模型队列里还活着的 fx（用来摘掉 `hitFxPlayed` 里的过期项）。*/
    private readonly hitFxAlive = new Set<Readonly<ZCHitFx>>();
    /**
     * 已经报过「这个职业没有受击 prefab」的 trait。
     * 原先是完全静默的 return（「少一层表现，绝不阻塞结算」），代价是「美术交了图、资源没打进包」时
     * 法师受击一次都不出现，而控制台干干净净。现在按职业各报一次 warn：
     * 有 warn ⇒ 问题在加载侧；没有 warn 但看不到 ⇒ 问题在渲染侧（层级 / 尺寸 / 被挡住）。
     */
    private readonly hitFxMissingWarned = new Set<ZCAttackTrait>();

    private art: Pick<IZCEffectPoolDeps, 'spawnFxPrefab' | 'deathFxPrefab' | 'buildingDestroyFxPrefab' | 'hitFxPrefabs'>;

    constructor(private readonly deps: IZCEffectPoolDeps) { this.art = deps; }

    /**
     * 应用后补美术。按字段合并，不是整对象替换。初始壳是 `spawnFxPrefab/deathFxPrefab/... = null`、`hitFxPrefabs = 空 Map`。
     * 原来 `this.art = art` 直接替换 ⇒ 第一个 job（翻格脉冲，不带任何 prefab）一回来就把首帧已备好的受击 / 出生 / 死亡 / 建筑摧毁全冲成空。
     * 合并规则：`null` / `undefined` 视为「还没加载好」不覆盖；Map 走「旧 + 新」，补丁只能加不能降级。
     */
    setArt(patch: typeof this.art): void {
        const current = this.art;
        const hitFx = patch.hitFxPrefabs;
        let hitFxPrefabs = current.hitFxPrefabs;
        if (hitFx && hitFx.size) {
            const merged = new Map(current.hitFxPrefabs);
            for (const [trait, prefab] of hitFx) merged.set(trait, prefab);
            hitFxPrefabs = merged;
        }
        this.art = {
            spawnFxPrefab: patch.spawnFxPrefab ?? current.spawnFxPrefab,
            deathFxPrefab: patch.deathFxPrefab ?? current.deathFxPrefab,
            buildingDestroyFxPrefab: patch.buildingDestroyFxPrefab ?? current.buildingDestroyFxPrefab,
            hitFxPrefabs,
        };
    }

    private createGenericHit(): Node {
        const node = new Node('GenericHit');
        node.layer = this.deps.mapLayer.layer;
        node.addComponent(UITransform).setContentSize(GENERIC_HIT_SIZE, GENERIC_HIT_SIZE);
        const graphics = node.addComponent(Graphics);
        graphics.strokeColor = ZC_EFFECT_COLORS.genericHitStroke;
        graphics.lineWidth = GENERIC_HIT_LINE_WIDTH;
        graphics.moveTo(-GENERIC_HIT_RADIUS, 0); graphics.lineTo(GENERIC_HIT_RADIUS, 0);
        graphics.moveTo(0, -GENERIC_HIT_RADIUS); graphics.lineTo(0, GENERIC_HIT_RADIUS);
        graphics.stroke();
        return node;
    }

    /** 每帧调用：回收所有播完的特效。 */
    update(now: number): void {
        this.recycleSpawnFx(now);
        this.recycleHitFx(now);
        this.recycleDeathFx(now);
    }

    /**
     * 播放本帧仍然存活的受击特效 —— 幂等：同一个 fx 对象只播一次。
     *
     * 渲染世界每帧把模型层的整条存活队列送进来（队列按 `durationSeconds` 逐帧判过期），
     * 所以去重必须在这一层做。见 `hitFxPlayed` 的注释：不去重 = 每帧 `play()` 把动画钉死在第 0 帧。
    */
    syncHitFx(fxs: readonly Readonly<ZCHitFx>[], now: number): void {
        this.hitFxAlive.clear();
        for (const fx of fxs) this.hitFxAlive.add(fx);
        // 模型队列里已经没有的 ⇒ 这个 fx 彻底结束，从去重表摘掉（否则这 Set 只增不减）。
        for (const fx of this.hitFxPlayed) {
            if (!this.hitFxAlive.has(fx)) this.hitFxPlayed.delete(fx);
        }
        for (const fx of fxs) {
            if (this.hitFxPlayed.has(fx)) continue;
            this.hitFxPlayed.add(fx);
            this.playHitFx(fx, now);
        }
    }

    /**
     * 播放受击闪白特效。挂 mapLayer 而不挂被打单位：被打单位可能同帧被击杀移除，挂宿主会一起没了。
     * 渲染循环里别直接调它 —— 同一个 fx 会跨很多帧躺在模型队列里，逐个调会让动画每帧被 seek 回 0，走 `syncHitFx`。
     * 尺寸不手写：烘在 prefab 根的 `_lscale`（需求「统一缩小 0.7」）；这里写烘焙基准 × `fx.targetScale`，
     * 每次从基准重算，不在节点当前缩放上累乘（池化复用下会逐次缩水）。
     */
    playHitFx(fx: Readonly<ZCHitFx>, now: number): void {
        const prefab = this.art.hitFxPrefabs.get(fx.trait);
        // 这个职业没交资源 ⇒ 跳过这一下（不猜默认职业，也不复用别的职业的闪白）。
        // 但必须留下痕迹：见 `hitFxMissingWarned` 的注释，一行静默 return 会让「资源没打进包」
        // 表现为「特效没做出来」，下一步只能猜。
        if (!prefab && !this.hitFxMissingWarned.has(fx.trait)) {
            this.hitFxMissingWarned.add(fx.trait);
            if (ZCDC_LOG_WARNINGS) console.warn(`[ZCEffectPool] 受击特效缺失：职业「${ZC_ATTACK_TRAIT_NAMES[fx.trait]}」没有加载到 prefab`
                + `（units/effects/受击特效/${ZC_ATTACK_TRAIT_NAMES[fx.trait]}受击/${ZC_ATTACK_TRAIT_NAMES[fx.trait]}受击），这一下只能不播`);
        }
        if (!prefab && !this.deps.allowGenericHitFx) return;
        const key = prefab ? `hitFx:${fx.trait}` : 'hitFx:generic';
        const node = this.deps.pool.acquire(key, () => {
            const created = prefab ? instantiate(prefab) : this.createGenericHit();
            // 建节点的这一瞬间读一次烘焙基准，之后每次播放都从它重算（理由见 `hitFxBakedScales`）。
            const baked = created.scale;
            this.hitFxBakedScales.set(key, { x: baked.x, y: baked.y, z: baked.z });
            return created;
        });
        node.setParent(this.deps.mapLayer);
        node.setSiblingIndex(this.deps.mapLayer.children.length - 1);
        node.layer = this.deps.mapLayer.layer;
        // 尺寸：烘焙基准 × 目标体型（`pvpCard.prefabSize`）。每次播放都按绝对值重写，
        // 不读 node 当前的 scale —— 那是上一次（可能另一个体型）用完剩下的结果。
        const baked = this.hitFxBakedScales.get(key);
        if (baked) {
            node.setScale(
                zcHitFxNodeScale(baked.x, fx.targetScale),
                zcHitFxNodeScale(baked.y, fx.targetScale),
                baked.z,
            );
        }
        // 必须过 mapToViewX/Y：ZCHitFx.x/y 是模型的棋盘坐标，node.setPosition 吃的是视图局部坐标。
 // 建筑 / 城墙的锚点补偿见 `zcHitFxSurfaceLiftY`（建筑图比格心高 15.65px）。
        node.setPosition(
            this.deps.mapToViewX(fx.x),
            this.deps.mapToViewY(fx.y) + zcHitFxSurfaceLiftY(fx.surface),
            0,
        );
        node.name = `HitFx_${fx.trait}_${fx.id}`;
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {
            // 池里复用回来的节点停在上一轮末端。`play()` 内部走 `crossFade(name, 0)`
            // ⇒ 先 `clear()`（stop 掉残留状态）再 `state.play()` ⇒ `setTime(0)` 从第 0 帧重走，
            // 不会先闪一帧旧画面。（不用额外 `stop()`：duration 为 0 时 crossFade 必定 clear。）
            animation.play(clip.name);
            //  统一压到 0.15s：把整段 clip 的播放速率抬到 `clip.duration / 0.15`。
            const state = animation.getState(clip.name);
            if (state) state.speed = clip.duration / HIT_FX_TARGET_SECONDS;
        }
        this.hitFxNodes.push({
            node,
            prefabKey: key,
            startedAt: now,
            //  回收点必须跟着加速后的时长走，不能再用 `clip.duration`：
            // 动画已被压到 0.15s，却还按 0.4444s 回收 ⇒ 后 0.29s 是 Normal(只播一遍) 定住的末帧，
            // 看着就是「闪完了还剩一坨东西杵在角色身上」—— 正是需求1.要消掉的定格。
            // 拿不到 clip（prefab 损坏）时才退回模型层给的兜底时长。
            duration: !prefab || clip ? HIT_FX_TARGET_SECONDS : fx.durationSeconds,
        });
    }

    /**
     * 播放建筑被拆掉的白烟雾爆炸。挂 mapLayer、坐标是该格中心（模型只给 hexId）。
     * 从「废墟 spr 直接切过来」那一帧起补一层交代：建筑消失得有个爆点，否则就是凭空变废墟。
     * 尺寸烘在 prefab 根的 `_lscale`（195×195 @ 0.5641 ⇒ 屏上 110px），这里只写位置、不写 scale。
     */
    playBuildingDestroyFx(x: number, y: number, hexId: number, now: number): void {
        const prefab = this.art.buildingDestroyFxPrefab;
        if (!prefab) return;
        const node = this.deps.pool.acquire('buildingDestroyFx', () => instantiate(prefab));
        node.setParent(this.deps.mapLayer);
        node.setSiblingIndex(this.deps.mapLayer.children.length - 1);
        node.layer = this.deps.mapLayer.layer;
        node.active = true;
        node.setPosition(x, y, 0);
        node.name = `BuildingDestroyFx_${hexId}`;
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {
            // 池里复用回来的节点停在上一轮末尾：先 stop 清残留状态，再从头播。
            animation.stop();
            animation.play(clip.name);
        }
        this.buildingDestroyFxNodes.push({
            node,
            startedAt: now,
            duration: clip ? clip.duration : BUILDING_DESTROY_FX_FALLBACK_DURATION,
        });
    }

    /**
     * 播放阵亡特效。按 unitId 去重，同一次阵亡只播一次。
     * 挂 mapLayer、不挂宿主：宿主 0.45s 后就被移除，挂它身上会中途消失。
     * 尺寸不在这里改：烘在 prefab 根的 `_lscale`（535×1092 @ 0.16448 ⇒ 屏上 88×179.6），改 prefab 才有效；
     * 这里 `setScale` 会覆盖美术烘焙值、池化复用下还会逐次缩水。位置必须写：`x/y` 来自快照，`_lpos` 是 (0,0,0)。
     */
    playDeathFx(x: number, y: number, unitId: number, now: number): void {
        const prefab = this.art.deathFxPrefab;
        if (!prefab) return;
        if (this.deadFxPending.has(unitId)) return;
        this.deadFxPending.add(unitId);
        const node = this.deps.pool.acquire('deathFx', () => instantiate(prefab));
        node.setParent(this.deps.mapLayer);
        node.setSiblingIndex(this.deps.mapLayer.children.length - 1);
        node.layer = this.deps.mapLayer.layer;
        node.setPosition(x, y, 0);
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {
            animation.stop();
            animation.play(clip.name);
        }
        this.deathFxNodes.push({
            node,
            startedAt: now,
            duration: clip ? clip.duration : DEATH_FX_FALLBACK_DURATION,
        });
    }

    /**
     * 中立资源野怪被打下时在**原地**播一次阵亡特效（溶解消失）。
     * 与 `playDeathFx` 同一套节点 / 时间轴，只是不按 unit id 去重 —— 野怪没有 unit id，身份是「那一格」。
     * 去重键取 `-(hexId + 1)`：真实单位 id 恒为正，负数专给地块用，两边永远不会撞。
     * 🔴 复用 `deathFxNodes` 而不另开一张：回收已逐帧在 `recycleDeathFx` 里推，另开一张漏一次就是野怪留在场上。
     */
    playMonsterDeathFx(x: number, y: number, hexId: number, now: number): void {
        const key = -(hexId + 1);
        this.playDeathFx(x, y, key, now);
    }

    /**
     * 播放出生光柱。挂单位节点下，跟随宿主插值移动。
     * 刻意不写 `setPosition`：垂直落位烘在 prefab 的 `_lpos` 里，`setPosition(0,0,0)` 会覆盖掉它且不报错。
     * 缩放**只按倍率写绝对值**（`烘焙值 × scale`）：被收服野怪用 130%，池化复用下不累乘。
     * 播放速度：整段 clip 压进 `SPAWN_FX_TARGET_SECONDS`（1.25s，speed 1.6×），存活时长同步。@param scale 光柱整体倍率（缺省 1）。
     */
    playSpawnFx(host: Node, now: number, scale = 1): void {
        const prefab = this.art.spawnFxPrefab;
        if (!prefab) return;
        const node = this.deps.pool.acquire('spawnFx', () => {
            const created = instantiate(prefab);
            //  快照只采一次（池 miss 时才会走到这个工厂）：所有实例都来自同一个 prefab。
            if (!this.spawnFxBaseScale) {
                this.spawnFxBaseScale = { x: created.scale.x, y: created.scale.y, z: created.scale.z };
            }
            return created;
        });
        node.setParent(host);
        node.setSiblingIndex(host.children.length - 1);
        node.layer = host.layer;
        node.active = true;
        //  缩放一律按「烘焙值 × 倍率」写绝对值、且**每一拍都写**：
        //  · 读旧 `node.scale` 再乘 ⇒ 池化复用时一次比一次大；
        //  · 只在倍率 ≠ 1 时写 ⇒ 复用一个上轮是 130% 的节点，缺省档会留着 130%。
        //  倍率缺省 1 时写进去的正好就是 prefab 的 `_lscale`（`zcds-spawn-fx.test.ts` 钉的值）。
        const base = this.spawnFxBaseScale;
        if (base) node.setScale(base.x * scale, base.y * scale, base.z);
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {
            animation.stop();
            animation.play(clip.name);
            // 加速：把整段 clip 压进 `SPAWN_FX_TARGET_SECONDS`（2.0s → 1.25s ⇒ speed 1.6×）。
            // `speed` 只在 `AnimationState.initialize()` 里从 `clip.speed` 取一次，
            // `play()` / `stop()` 都不重置它 ⇒ 每次播放重算同一个值是幂等的，
            // 节点池化复用也不会累乘（同 `playHitFx` 的口径）。
            const state = animation.getState(clip.name);
            if (state) state.speed = clip.duration / SPAWN_FX_TARGET_SECONDS;
            this.spawnFxNodes.push({
                node,
                host,
                startedAt: now,
                //  回收点 = 加速后的总时长（不是 clip 原速，见 `SPAWN_FX_TARGET_SECONDS` 的说明）。
                duration: SPAWN_FX_TARGET_SECONDS,
            });
            return;
        }
        // 拿不到 clip（prefab 被改坏）：没有动画可播，只按目标时长占位。
        this.spawnFxNodes.push({
            node,
            host,
            startedAt: now,
            duration: SPAWN_FX_TARGET_SECONDS,
        });
    }

    /** 单位实体被移除时，摘掉挂在它身上的出生特效。 不摘的话光柱会跟着宿主进池，直到计时到了才消失 —— 表现为「人没了原地还立着光柱」。 */
    detachSpawnFxOf(host: Node): void {
        for (let i = this.spawnFxNodes.length - 1; i >= 0; i--) {
            if (this.spawnFxNodes[i].host === host) this.recycleSpawnFxEntry(i);
        }
    }

    /** 阵亡单位已从快照移除后，清掉去重记录。*/
    clearDeadFxPending(unitId: number): void {
        this.deadFxPending.delete(unitId);
    }

    /** 传送入口开合，同格同批只播一次，不改地块次数/冷却圆环。*/
    playPortalFx(hexId: number, x: number, y: number, startedAt: number, frame: SpriteFrame): void {
        const existing = this.portalFxNodes.get(hexId);
        if (existing) {
            existing.startedAt = Math.max(existing.startedAt, startedAt);
            return;
        }
        const node = this.deps.pool.acquire('portalFx', () => {
            const root = new Node('PortalFx');
            root.layer = this.deps.mapLayer.layer;
            root.addComponent(UITransform).setContentSize(HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT);
            const sprite = root.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            return root;
        });
        node.getComponent(Sprite).spriteFrame = frame;
        node.setParent(this.deps.mapLayer);
        node.setPosition(x, y + HEX_GRID_CONTENT_LIFT, 0);
        node.setScale(0, 0, 1);
        this.portalFxNodes.set(hexId, { node, startedAt });
    }

    recyclePortalFx(now: number): void {
        for (const [id, entry] of this.portalFxNodes) {
            const progress = (now - entry.startedAt) / ZC_PORTAL_FLIGHT_SECONDS;
            if (progress >= 1) {
                entry.node.removeFromParent();
                this.deps.pool.release('portalFx', entry.node);
                this.portalFxNodes.delete(id);
                continue;
            }
            const scale = Math.sin(Math.PI * Math.max(0, progress));
            entry.node.setScale(scale, scale, 1);
        }
    }

    /** 清空所有特效（换局 / destroy 时调用）。*/
    clear(): void {
        for (const entry of this.portalFxNodes.values()) {
            entry.node.removeFromParent();
            this.deps.pool.release('portalFx', entry.node);
        }
        this.portalFxNodes.clear();
        for (const entry of this.spawnFxNodes) {
            if (!entry.node.isValid) continue;
            entry.node.removeFromParent();
            this.deps.pool.release('spawnFx', entry.node);
        }
        this.spawnFxNodes.length = 0;
        for (const entry of this.hitFxNodes) {
            if (!entry.node.isValid) continue;
            entry.node.removeFromParent();
            this.deps.pool.release(entry.prefabKey, entry.node);
        }
        this.hitFxNodes.length = 0;
        for (const entry of this.deathFxNodes) {
            if (!entry.node.isValid) continue;
            entry.node.removeFromParent();
            this.deps.pool.release('deathFx', entry.node);
        }
        this.deathFxNodes.length = 0;
        for (const entry of this.buildingDestroyFxNodes) {
            if (!entry.node.isValid) continue;
            entry.node.removeFromParent();
            this.deps.pool.release('buildingDestroyFx', entry.node);
        }
        this.buildingDestroyFxNodes.length = 0;
        this.deadFxPending.clear();
        // 去重表显式清掉：换局后模型层推的是全新的 fx 对象，旧局的没必要继续被这两个 Set 持有。
        this.hitFxPlayed.clear();
        this.hitFxAlive.clear();
    }

    /**
     * 销毁所有正在播放的特效节点（渲染世界 `destroy()` 时调用）。
     * 与 `clear()` 的区别：这里直接 destroy、不回池 —— 调用方紧接着会 `pool.destroy()`，回池没意义。
     * 在播节点此刻不在池里，必须显式 destroy，否则会泄漏到下一局。
     */
    destroy(): void {
        for (const entry of this.portalFxNodes.values()) entry.node.destroy();
        this.portalFxNodes.clear();
        for (const entry of this.spawnFxNodes) {
            if (entry.node.isValid) entry.node.destroy();
        }
        this.spawnFxNodes.length = 0;
        for (const entry of this.hitFxNodes) {
            if (entry.node.isValid) entry.node.destroy();
        }
        this.hitFxNodes.length = 0;
        for (const entry of this.deathFxNodes) {
            if (entry.node.isValid) entry.node.destroy();
        }
        this.deathFxNodes.length = 0;
        for (const entry of this.buildingDestroyFxNodes) {
            if (entry.node.isValid) entry.node.destroy();
        }
        this.buildingDestroyFxNodes.length = 0;
        this.deadFxPending.clear();
    }

    /** 回收播完的出生特效。*/
    recycleSpawnFx(now: number): void {
        for (let i = this.spawnFxNodes.length - 1; i >= 0; i--) {
            const entry = this.spawnFxNodes[i];
            if (now < entry.startedAt + entry.duration) continue;
            this.recycleSpawnFxEntry(i);
        }
    }

    /**
     * 把第 index 条出生特效摘下来回池 —— 播完、或它的宿主单位已经没了。
     * 回池前必须 `removeFromParent`：光柱是单位节点的子节点，而单位节点自己也在池里。
     * 不摘就等于把光柱塞进别人的子树，池复用时它会跟着一个无关单位被 setParent，凭空出现在地图中间。
     */
    private recycleSpawnFxEntry(index: number): void {
        const entry = this.spawnFxNodes[index];
        this.spawnFxNodes.splice(index, 1);
        if (!entry.node.isValid) return;
        entry.node.removeFromParent();
        this.deps.pool.release('spawnFx', entry.node);
    }

    /** 回收播完的受击特效。*/
    recycleHitFx(now: number): void {
        for (let i = this.hitFxNodes.length - 1; i >= 0; i -= 1) {
            const entry = this.hitFxNodes[i];
            if (now < entry.startedAt + entry.duration) continue;
            if (entry.node.isValid) {
                entry.node.removeFromParent();
                this.deps.pool.release(entry.prefabKey, entry.node);
            }
            this.hitFxNodes.splice(i, 1);
        }
    }

    /** 回收播完的阵亡特效。*/
    recycleDeathFx(now: number): void {
        for (let i = this.deathFxNodes.length - 1; i >= 0; i -= 1) {
            const entry = this.deathFxNodes[i];
            // 兜底：节点被别处销毁过就直接丢，别回池一个已销毁的壳。
            if (!entry.node.isValid) {
                this.deathFxNodes.splice(i, 1);
                continue;
            }
            if (now < entry.startedAt + entry.duration) continue;
            entry.node.removeFromParent();
            this.deps.pool.release('deathFx', entry.node);
            this.deathFxNodes.splice(i, 1);
        }
    }

    /** 回收播完的建筑摧毁特效（与 `recycleDeathFx` 同口径）。*/
    recycleBuildingDestroyFx(now: number): void {
        for (let i = this.buildingDestroyFxNodes.length - 1; i >= 0; i -= 1) {
            const entry = this.buildingDestroyFxNodes[i];
            if (!entry.node.isValid) {
                this.buildingDestroyFxNodes.splice(i, 1);
                continue;
            }
            if (now < entry.startedAt + entry.duration) continue;
            entry.node.removeFromParent();
            this.deps.pool.release('buildingDestroyFx', entry.node);
            this.buildingDestroyFxNodes.splice(i, 1);
        }
    }
}
