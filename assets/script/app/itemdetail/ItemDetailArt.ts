import { qualityFrameNameOfLevel } from '../common/QualityFrameArt';

/** 品质框 1..7 档统一复用全局品质框 `image/frame/common_img_pzk_0N`（与 `QualityFrameArt` 同一套 canonical）。 */
export const QUALITY_FRAME_ART_DIR = 'frame';

export function qualityFrameArtPath(suffix: string): string {
    return `${QUALITY_FRAME_ART_DIR}/${qualityFrameNameOfLevel(Number(suffix))}`;
}