import { instantiate, Node, Prefab, sp, UITransform } from 'cc';
import {
    zcUiBannerCenterOf,
    zcUiBannerClipSecondsOf,
    zcUiBannerTimeScale,
} from './ZCUISpineBannerStyle';

export interface IZCUISpineBannerNode {
    readonly root: Node;
    readonly skeleton: sp.Skeleton;
}

export interface IZCUISpineBannerOptions {

    readonly durationSeconds?: number;

    readonly centerY?: number;

    readonly name?: string;
}

function applyLayerRecursive(node: Node, layer: number): void {
    node.layer = layer;
    for (const child of node.children) {
        applyLayerRecursive(child, layer);
    }
}

export function createZCUISpineBannerNode(
    prefab: Prefab,
    animation: string,
    parent: Node,
    options: IZCUISpineBannerOptions = {},
): IZCUISpineBannerNode {
    const root = instantiate(prefab);
    if (options.name) root.name = options.name;
    applyLayerRecursive(root, parent.layer);
    root.setParent(parent);
    root.setSiblingIndex(parent.children.length - 1);

    const skeleton = root.getComponent(sp.Skeleton);
    skeleton.timeScale = zcUiBannerTimeScale(
        zcUiBannerClipSecondsOf(skeleton.skeletonData, animation),
        options.durationSeconds ?? 0,
    );
    skeleton.setAnimation(0, animation, skeleton.loop);

    const transform = parent.getComponent(UITransform);
    const basePosition = root.position;
    root.setPosition(
        zcUiBannerCenterOf(transform?.width ?? 0, transform?.anchorX ?? 0.5) + basePosition.x,
        zcUiBannerCenterOf(transform?.height ?? 0, transform?.anchorY ?? 0.5) + basePosition.y + (options.centerY ?? 0),
        basePosition.z,
    );
    return { root, skeleton };
}

export function destroyZCUISpineBanner(node: IZCUISpineBannerNode | null): void {
    if (!node) return;
    node.skeleton.clearTracks();
    if (node.root.isValid) node.root.destroy();
}

export function isZCUISpineBannerAlive(node: IZCUISpineBannerNode | null): boolean {
    return node !== null && node.root.isValid;
}
