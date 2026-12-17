/**
 * 调试探针：找出场景里挂着已释放贴图（`texture === null`）的 Sprite 并置空，避免
 * `Batcher2D` 因坏帧打断整屏渲染。
 *
 * 仅调试构建执行；资源引用归属应由各自作用域/缓存负责，本文件不再常驻全场景扫描。
 */

import { director, Node, Sprite } from 'cc';
import { DEBUG } from 'cc/env';

export interface IBrokenSpriteFrame {
    /** 场景内节点路径，可直接在层级面板定位。 */
    readonly path: string;
    /** 坏帧的 SpriteFrame.name。 */
    readonly frame: string;
    /** 帧资产 uuid（可反查是哪个 png）。 */
    readonly uuid: string;
    /** `false` = 帧已被 destroy（`Batcher2D` 的 assert 命中的就是这种）。 */
    readonly frameValid: boolean;
    /** 帧还在但贴图已解绑（`getGFXTexture` 空指针命中的就是这种）。 */
    readonly textureNull: boolean;
}

/** 找出场景里挂着已释放贴图的 Sprite 并置空；仅调试构建执行。 */
export function findDeadSpriteFrames(limit = 20): IBrokenSpriteFrame[] {
    if (!DEBUG) return [];
    const scene = director.getScene();
    if (!scene) return [];
    const hits: IBrokenSpriteFrame[] = [];
    const walk = (node: Node): void => {
        if (hits.length >= limit) return;
        const sprite = node.getComponent(Sprite);
        const frame = sprite?.spriteFrame;
        if (sprite && frame && !frame.texture) {
            hits.push({
                path: pathOf(node),
                frame: frame.name || '(unnamed)',
                uuid: frame.uuid,
                frameValid: frame.isValid,
                textureNull: true,
            });
            // 让渲染器跳过空帧 —— Batcher2D 会跳过空帧，一张坏图不能拖垮整屏。
            sprite.spriteFrame = null;
        }
        for (const child of node.children) walk(child);
    };
    walk(scene);
    return hits;
}

function pathOf(node: Node): string {
    const parts: string[] = [];
    let current: Node | null = node;
    while (current?.isValid && current.parent) {
        parts.unshift(current.name || '(unnamed)');
        current = current.parent;
    }
    return parts.join('/') || '(scene)';
}