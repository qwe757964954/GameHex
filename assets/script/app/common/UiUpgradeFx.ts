import { instantiate, Node, Prefab, sp, UITransform } from 'cc';
import type { AssetService } from '../../core/asset/AssetService';
import {
    UI_UPGRADE_FX_PREFAB,
    UI_UPGRADE_FX_SECONDS,
    type UiUpgradeAnimation,
} from './UiUpgradeFxTable';

export class UiUpgradeFx {
    private prefab: Prefab | null = null;
    private loaded = false;
    private node: Node | null = null;
    private hideAt = 0;
    private generation = 0;

    private pending: UiUpgradeAnimation | null = null;

    constructor(private readonly host: Node) { }

    public get playing(): boolean {
        return this.hideAt > 0;
    }

    public load(assets: AssetService): void {
        if (this.loaded) return;
        this.loaded = true;
        const generation = this.generation;
        assets.load(UI_UPGRADE_FX_PREFAB, Prefab)
            .then((prefab) => {
                if (generation !== this.generation) return;
                this.prefab = prefab?.isValid ? prefab : null;
                const pending = this.pending;
                this.pending = null;
                if (pending && this.prefab) this.play(pending);
            })
            .catch((error: unknown) => {
                if (generation === this.generation) {
                    console.warn('[UiUpgradeFx] 字特效预制加载失败，跳过特效', error);
                }
            });
    }

    public play(animation: UiUpgradeAnimation): boolean {
        const node = this.ensureNode();
        if (!node) {
            this.pending = animation;
            return false;
        }
        const skeleton = node.getComponent(sp.Skeleton);
        if (!skeleton) {
            console.warn('[UiUpgradeFx] 字特效预制缺少 sp.Skeleton，跳过特效');
            return false;
        }
        node.active = true;
        try {
            skeleton.setAnimation(0, animation, false);
            this.hideAt = performance.now() + UI_UPGRADE_FX_SECONDS * 1000;
            return true;
        } catch (error) {
            console.warn('[UiUpgradeFx] 字特效播放失败', error);
            node.active = false;
            this.hideAt = 0;
            return false;
        }
    }

    public step(): void {
        if (this.hideAt <= 0) return;
        if (performance.now() < this.hideAt) return;
        this.hideAt = 0;
        if (this.node && this.node.isValid) this.node.active = false;
    }

    public reset(): void {
        this.hideAt = 0;
        this.pending = null;
        if (this.node && this.node.isValid) this.node.destroy();
        this.node = null;
        this.prefab = null;
        this.loaded = false;
        this.generation += 1;
    }

    private ensureNode(): Node | null {
        const host = this.host;
        if (!host || !host.isValid) return null;
        let node = this.node;
        if (node && node.isValid && node.parent === host) {
            node.setSiblingIndex(host.children.length - 1);
            return node;
        }
        if (node && node.isValid) node.destroy();
        this.node = null;
        const prefab = this.prefab;
        if (!prefab) return null;
        try {
            node = instantiate(prefab);
            host.addChild(node);
            const transform = host.getComponent(UITransform);
            const centerX = transform ? transform.width * (0.5 - transform.anchorX) : 0;
            const centerY = transform ? transform.height * (0.5 - transform.anchorY) : 0;
            node.setPosition(centerX, centerY, 0);
            node.active = false;
            this.node = node;
            return node;
        } catch (error) {
            console.warn('[UiUpgradeFx] 字特效实例化失败，跳过特效', error);
            return null;
        }
    }
}
