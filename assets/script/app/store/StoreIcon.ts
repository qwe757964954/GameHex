import { Sprite } from 'cc';

import { loadStoreIcon } from './StoreArt';

const spriteLoadSeq = new WeakMap<Sprite, number>();

/** 异步把商城图写进 Sprite；携带每 Sprite 序号防乱序回写，并在宿主或 Sprite 销毁时丢弃结果。 */
export function applyStoreIcon(sprite: Sprite, artPath: string, requester: { readonly isValid: boolean }): void {
    const seq = (spriteLoadSeq.get(sprite) ?? 0) + 1;
    spriteLoadSeq.set(sprite, seq);
    void loadStoreIcon(artPath).then((frame) => {
        if (!frame) return;
        if (!requester.isValid || !sprite.isValid) return;
        if (spriteLoadSeq.get(sprite) !== seq) return;
        sprite.spriteFrame = frame;
    });
}
