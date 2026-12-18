import { Sprite } from 'cc';

import { loadStoreIcon } from './StoreArt';

const spriteLoadSeq = new WeakMap<Sprite, number>();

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
