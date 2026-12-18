import { Sprite } from 'cc';
import { HeadArt } from '../HeadArt';

export class FriendAvatarLoader {
    private appliedId = '';

    private generation = 0;

    constructor(private readonly getSprite: () => Sprite | null) {}

    apply(avatarId: string): void {
        if (this.appliedId === avatarId) return;
        this.appliedId = avatarId;

        const sprite = this.getSprite();
        if (!sprite || !sprite.isValid) return;
        if (!avatarId) {
            sprite.spriteFrame = null;
            return;
        }

        const generation = ++this.generation;
        const previous = sprite.spriteFrame;
        void HeadArt.loadHeadFrame(avatarId).then((frame) => {
            if (generation !== this.generation) return;
            if (!sprite.isValid) return;
            if (this.appliedId !== avatarId) return;
            if (frame) {
                sprite.spriteFrame = frame;
                return;
            }
            if (previous && sprite.spriteFrame === previous) sprite.spriteFrame = null;
        });
    }

    invalidate(): void {
        this.generation += 1;
        this.appliedId = '';
    }
}
