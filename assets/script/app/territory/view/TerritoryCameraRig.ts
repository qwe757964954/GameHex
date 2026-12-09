import { Vec3, type Node, type UITransform } from 'cc';
import { clamp01Finite } from '../../../core/math/Scalar';

interface ITerritoryChestCameraBase {
    readonly origin: Vec3;
    readonly layerOrigin: Vec3;
    readonly basePos: Vec3;
    readonly baseScale: Vec3;
}

/**
 * 地图内容层推镜控制器：记录开演前基准坐标，按 `(scale, focus)` 写偏移并在收工时原样还原。
 */
export class TerritoryCameraRig {
    private base: ITerritoryChestCameraBase | null = null;
    private active = false;

    get isActive(): boolean {
        return this.active;
    }

    /** 开演前采样一次 `MapLayer` 与焦点在覆盖层坐标系的基准；采样失败时清空激活态。 */
    capture(layer: Node, overlayTransform: UITransform | null, origin: Vec3): void {
        if (!overlayTransform || !overlayTransform.isValid || !layer?.isValid) {
            this.base = null;
            this.active = false;
            return;
        }
        const layerOrigin = overlayTransform.convertToNodeSpaceAR(layer.getWorldPosition(), new Vec3());
        this.base = {
            origin: new Vec3(origin.x, origin.y, 0),
            layerOrigin,
            basePos: layer.position.clone(),
            baseScale: layer.scale.clone(),
        };
        this.active = true;
    }

    /** 将 `scale` 与 `focus`（0 = 原位，1 = 屏幕中心）写入 `MapLayer`，热点内不分配 Vec3。 */
    apply(layer: Node, scale: number, focus: number, origin?: Vec3): void {
        const base = this.base;
        if (!base || !this.active || !layer?.isValid) return;
        const k = Number.isFinite(scale) && scale > 0 ? scale : 1;
        const f = clamp01Finite(focus);
        layer.setScale(base.baseScale.x * k, base.baseScale.y * k, 1);
        const ox = origin ? origin.x : base.origin.x;
        const oy = origin ? origin.y : base.origin.y;
        const lx = ox - base.layerOrigin.x;
        const ly = oy - base.layerOrigin.y;
        const targetX = ox * (1 - f) - k * lx;
        const targetY = oy * (1 - f) - k * ly;
        layer.setPosition(
            base.basePos.x + (targetX - base.layerOrigin.x),
            base.basePos.y + (targetY - base.layerOrigin.y),
            base.basePos.z,
        );
    }

    /** 幂等还原 `MapLayer` 位置与缩放；须在放开输入锁之前调用。 */
    restore(layer: Node): void {
        this.active = false;
        const base = this.base;
        this.base = null;
        if (!base || !layer?.isValid) return;
        layer.setScale(base.baseScale.x, base.baseScale.y, base.baseScale.z);
        layer.setPosition(base.basePos);
    }
}
