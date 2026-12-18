import type { SpriteFrame } from 'cc';
import { loadFrameArt } from '../card/CardLineupIcons';
import { QUALITY_FRAME_NAMES } from './QualityFrameArt';

export async function loadQualityFrameMap(): Promise<Map<string, SpriteFrame>> {
    const frames = new Map<string, SpriteFrame>();
    await Promise.all(QUALITY_FRAME_NAMES.map(async (name) => {
        const frame = await loadFrameArt(name);
        if (frame) frames.set(name, frame);
    }));
    return frames;
}
