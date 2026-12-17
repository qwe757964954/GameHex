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

export interface IZCEffectPoolDeps {

    readonly pool: ZCNodePool<Node>;

    readonly mapLayer: Node;
    readonly spawnFxPrefab: Prefab | null;
    readonly deathFxPrefab: Prefab | null;

    readonly buildingDestroyFxPrefab: Prefab | null;
    readonly allowGenericHitFx?: boolean;
    readonly hitFxPrefabs: ReadonlyMap<ZCAttackTrait, Prefab>;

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

const SPAWN_FX_TARGET_SECONDS = 1.25;

const DEATH_FX_FALLBACK_DURATION = 1.1;

const BUILDING_DESTROY_FX_FALLBACK_DURATION = 0.35;

const HIT_FX_TARGET_SECONDS = 0.15;
const GENERIC_HIT_SIZE = 48;
const GENERIC_HIT_RADIUS = 15;
const GENERIC_HIT_LINE_WIDTH = 3;

export class ZCEffectPool {
    private readonly portalFxNodes = new Map<number, { node: Node; startedAt: number }>();
    private readonly spawnFxNodes: SpawnFxEntry[] = [];

    private spawnFxBaseScale: { readonly x: number; readonly y: number; readonly z: number } | null = null;
    private readonly hitFxNodes: HitFxEntry[] = [];
    private readonly deathFxNodes: DeathFxEntry[] = [];
    private readonly buildingDestroyFxNodes: BuildingDestroyFxEntry[] = [];

    private readonly deadFxPending = new Set<number>();

    private readonly hitFxPlayed = new Set<Readonly<ZCHitFx>>();

    private readonly hitFxBakedScales = new Map<string, { x: number; y: number; z: number }>();

    private readonly hitFxAlive = new Set<Readonly<ZCHitFx>>();

    private readonly hitFxMissingWarned = new Set<ZCAttackTrait>();

    private art: Pick<IZCEffectPoolDeps, 'spawnFxPrefab' | 'deathFxPrefab' | 'buildingDestroyFxPrefab' | 'hitFxPrefabs'>;

    constructor(private readonly deps: IZCEffectPoolDeps) { this.art = deps; }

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

    update(now: number): void {
        this.recycleSpawnFx(now);
        this.recycleHitFx(now);
        this.recycleDeathFx(now);
    }

    syncHitFx(fxs: readonly Readonly<ZCHitFx>[], now: number): void {
        this.hitFxAlive.clear();
        for (const fx of fxs) this.hitFxAlive.add(fx);

        for (const fx of this.hitFxPlayed) {
            if (!this.hitFxAlive.has(fx)) this.hitFxPlayed.delete(fx);
        }
        for (const fx of fxs) {
            if (this.hitFxPlayed.has(fx)) continue;
            this.hitFxPlayed.add(fx);
            this.playHitFx(fx, now);
        }
    }

    playHitFx(fx: Readonly<ZCHitFx>, now: number): void {
        const prefab = this.art.hitFxPrefabs.get(fx.trait);

        if (!prefab && !this.hitFxMissingWarned.has(fx.trait)) {
            this.hitFxMissingWarned.add(fx.trait);
            if (ZCDC_LOG_WARNINGS) console.warn(`[ZCEffectPool] 受击特效缺失：职业「${ZC_ATTACK_TRAIT_NAMES[fx.trait]}」没有加载到 prefab`
                + `（units/effects/受击特效/${ZC_ATTACK_TRAIT_NAMES[fx.trait]}受击/${ZC_ATTACK_TRAIT_NAMES[fx.trait]}受击），这一下只能不播`);
        }
        if (!prefab && !this.deps.allowGenericHitFx) return;
        const key = prefab ? `hitFx:${fx.trait}` : 'hitFx:generic';
        const node = this.deps.pool.acquire(key, () => {
            const created = prefab ? instantiate(prefab) : this.createGenericHit();

            const baked = created.scale;
            this.hitFxBakedScales.set(key, { x: baked.x, y: baked.y, z: baked.z });
            return created;
        });
        node.setParent(this.deps.mapLayer);
        node.setSiblingIndex(this.deps.mapLayer.children.length - 1);
        node.layer = this.deps.mapLayer.layer;

        const baked = this.hitFxBakedScales.get(key);
        if (baked) {
            node.setScale(
                zcHitFxNodeScale(baked.x, fx.targetScale),
                zcHitFxNodeScale(baked.y, fx.targetScale),
                baked.z,
            );
        }

        node.setPosition(
            this.deps.mapToViewX(fx.x),
            this.deps.mapToViewY(fx.y) + zcHitFxSurfaceLiftY(fx.surface),
            0,
        );
        node.name = `HitFx_${fx.trait}_${fx.id}`;
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {

            animation.play(clip.name);

            const state = animation.getState(clip.name);
            if (state) state.speed = clip.duration / HIT_FX_TARGET_SECONDS;
        }
        this.hitFxNodes.push({
            node,
            prefabKey: key,
            startedAt: now,

            duration: !prefab || clip ? HIT_FX_TARGET_SECONDS : fx.durationSeconds,
        });
    }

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

            animation.stop();
            animation.play(clip.name);
        }
        this.buildingDestroyFxNodes.push({
            node,
            startedAt: now,
            duration: clip ? clip.duration : BUILDING_DESTROY_FX_FALLBACK_DURATION,
        });
    }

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

    playMonsterDeathFx(x: number, y: number, hexId: number, now: number): void {
        const key = -(hexId + 1);
        this.playDeathFx(x, y, key, now);
    }

    playSpawnFx(host: Node, now: number, scale = 1): void {
        const prefab = this.art.spawnFxPrefab;
        if (!prefab) return;
        const node = this.deps.pool.acquire('spawnFx', () => {
            const created = instantiate(prefab);

            if (!this.spawnFxBaseScale) {
                this.spawnFxBaseScale = { x: created.scale.x, y: created.scale.y, z: created.scale.z };
            }
            return created;
        });
        node.setParent(host);
        node.setSiblingIndex(host.children.length - 1);
        node.layer = host.layer;
        node.active = true;

        const base = this.spawnFxBaseScale;
        if (base) node.setScale(base.x * scale, base.y * scale, base.z);
        const animation = node.getComponent(Animation);
        const clip = animation ? (animation.defaultClip ?? null) : null;
        if (animation && clip) {
            animation.stop();
            animation.play(clip.name);

            const state = animation.getState(clip.name);
            if (state) state.speed = clip.duration / SPAWN_FX_TARGET_SECONDS;
            this.spawnFxNodes.push({
                node,
                host,
                startedAt: now,

                duration: SPAWN_FX_TARGET_SECONDS,
            });
            return;
        }

        this.spawnFxNodes.push({
            node,
            host,
            startedAt: now,
            duration: SPAWN_FX_TARGET_SECONDS,
        });
    }

    detachSpawnFxOf(host: Node): void {
        for (let i = this.spawnFxNodes.length - 1; i >= 0; i--) {
            if (this.spawnFxNodes[i].host === host) this.recycleSpawnFxEntry(i);
        }
    }

    clearDeadFxPending(unitId: number): void {
        this.deadFxPending.delete(unitId);
    }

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

        this.hitFxPlayed.clear();
        this.hitFxAlive.clear();
    }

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

    recycleSpawnFx(now: number): void {
        for (let i = this.spawnFxNodes.length - 1; i >= 0; i--) {
            const entry = this.spawnFxNodes[i];
            if (now < entry.startedAt + entry.duration) continue;
            this.recycleSpawnFxEntry(i);
        }
    }

    private recycleSpawnFxEntry(index: number): void {
        const entry = this.spawnFxNodes[index];
        this.spawnFxNodes.splice(index, 1);
        if (!entry.node.isValid) return;
        entry.node.removeFromParent();
        this.deps.pool.release('spawnFx', entry.node);
    }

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

    recycleDeathFx(now: number): void {
        for (let i = this.deathFxNodes.length - 1; i >= 0; i -= 1) {
            const entry = this.deathFxNodes[i];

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
