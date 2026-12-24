import { Prefab, SpriteFrame } from 'cc';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IControllerResources } from '../../../framework/controller/ControllerBase';
import { RefUtil } from '../../../framework/ref/RefUtil';
import { spriteFramePathOf } from '../../ArtPaths';
import { parseGuideIntroVideoConfig, type GuideIntroVideoConfig } from '../../../core/guide/GuideIntroVideo';
import { GUIDE_INTRO_SKIP_NORMAL_FRAME, GUIDE_INTRO_SKIP_PRESSED_FRAME, GUIDE_INTRO_TABLE } from '../model/GuideIntroVideoConfig';
import { GUIDE_PORTRAIT_ENTRIES, GUIDE_OPTION_BUTTON_FRAME, groupGuideDialogLines, parseGuideDialogLines, type GuideDialogLine } from '../model/GuideDialogConfig';
import { parseGuideSteps, type GuideStep } from '../model/GuideStepConfig';

const GUIDE_STEP_TABLE = 'guideStep';
const GUIDE_DIALOG_TABLE = 'guideDialog';

export async function loadGuideIntroConfig(): Promise<GuideIntroVideoConfig> {
    try {
        const rows = await RefUtil.instance.getRefAllAsync(GUIDE_INTRO_TABLE);
        if (!Array.isArray(rows) || rows.length === 0) {
            console.warn(`[GuideLoader] 开场视频表 ${GUIDE_INTRO_TABLE} 为空或未打进包，本次不播开场视频`);
        }
        return parseGuideIntroVideoConfig(Array.isArray(rows) ? rows : []);
    } catch (error) {
        console.warn(`[GuideLoader] 开场视频表 ${GUIDE_INTRO_TABLE} 加载失败，本次不播开场视频`, error);
        return parseGuideIntroVideoConfig([]);
    }
}

export async function loadGuideIntroSkipFrames(
    resources: Pick<IControllerResources, 'assets'>,
    scope?: ResourceScope,
): Promise<{ readonly normal: SpriteFrame; readonly pressed: SpriteFrame } | null> {
    const loadOptions = scope ? { scope } : undefined;
    const paths: readonly [string, string] = [
        spriteFramePathOf(GUIDE_INTRO_SKIP_NORMAL_FRAME),
        spriteFramePathOf(GUIDE_INTRO_SKIP_PRESSED_FRAME),
    ];
    try {
        const [normal, pressed] = await Promise.all([
            resources.assets.load(paths[0], SpriteFrame, loadOptions),
            resources.assets.load(paths[1], SpriteFrame, loadOptions).catch(() => null),
        ]);
        if (!normal) {
            console.warn(`[GuideLoader] 跳过按钮切图缺失：${paths.join(' / ')}`);
            return null;
        }
        return { normal, pressed: pressed ?? normal };
    } catch (error) {
        console.warn(`[GuideLoader] 跳过按钮切图加载失败：${paths.join(' / ')}`, error);
        return null;
    }
}

export async function loadGuideIntroVideoPrefab(
    resources: Pick<IControllerResources, 'assets'>,
    scope?: ResourceScope,
): Promise<Prefab | null> {
    const path = 'ui/Guide/GuideIntroVideo';
    const loadOptions = scope ? { scope } : undefined;
    try {
        const value = await resources.assets.load(path, Prefab, loadOptions);
        if (value) return value;
        console.warn(`[GuideLoader] 开场视频 prefab 为空：${path}`);
    } catch (error) {
        console.warn(`[GuideLoader] 开场视频 prefab 加载失败：${path}`, error);
    }
    return null;
}

export async function loadGuideSteps(): Promise<GuideStep[]> {
    try {
        const rows = await RefUtil.instance.getRefAllAsync(GUIDE_STEP_TABLE);
        if (!Array.isArray(rows) || rows.length === 0) {
            console.warn(`[GuideLoader] 引导表 ${GUIDE_STEP_TABLE} 为空或未打进包，本次不做引导`);
            return [];
        }
        const steps = parseGuideSteps(rows);
        if (steps.length === 0) {
            console.warn(`[GuideLoader] 引导表解析后为空（原始 ${rows.length} 行），检查 stepId / completeCond 列名`);
        }
        return steps;
    } catch (error) {
        console.warn(`[GuideLoader] 引导表 ${GUIDE_STEP_TABLE} 加载失败，本次不做引导`, error);
        return [];
    }
}

export async function loadGuideDialog(): Promise<{
    lines: readonly GuideDialogLine[];
    groups: ReadonlyMap<string, readonly GuideDialogLine[]>;
}> {
    try {
        const rows = await RefUtil.instance.getRefAllAsync(GUIDE_DIALOG_TABLE);
        const lines = Array.isArray(rows) ? parseGuideDialogLines(rows) : [];
        if (lines.length === 0) {
            console.warn(`[GuideLoader] 台词表 ${GUIDE_DIALOG_TABLE} 为空或未打进包，对话条将不可见`);
        }
        return { lines, groups: groupGuideDialogLines(lines) };
    } catch (error) {
        console.warn(`[GuideLoader] 台词表 ${GUIDE_DIALOG_TABLE} 加载失败，对话条将不可见`, error);
        return { lines: [], groups: new Map() };
    }
}

export async function loadGuideOptionButton(
    resources: Pick<IControllerResources, 'assets'>,
    scope?: ResourceScope,
): Promise<SpriteFrame | null> {
    const path = spriteFramePathOf(GUIDE_OPTION_BUTTON_FRAME);
    const loadOptions = scope ? { scope } : undefined;
    try {
        const value = await resources.assets.load(path, SpriteFrame, loadOptions);
        if (value) return value;
        console.warn(`[GuideLoader] 选项按钮底图为空：${path}`);
    } catch (error) {
        console.warn(`[GuideLoader] 选项按钮底图加载失败：${path}`, error);
    }
    return null;
}

export async function loadGuidePortraits(
    resources: Pick<IControllerResources, 'assets'>,
    scope?: ResourceScope,
): Promise<Map<string, SpriteFrame | Prefab>> {
    const loaded = new Map<string, SpriteFrame | Prefab>();
    const loadOptions = scope ? { scope } : undefined;
    await Promise.all(GUIDE_PORTRAIT_ENTRIES.map(async ({ speaker, kind, asset }) => {
        const path = kind === 'sprite' ? spriteFramePathOf(asset) : asset;
        try {
            const value = kind === 'sprite'
                ? await resources.assets.load(path, SpriteFrame, loadOptions)
                : await resources.assets.load(path, Prefab, loadOptions);
            if (value) loaded.set(asset, value);
            else console.warn(`[GuideLoader] 立绘为空：${asset}`);
        } catch (error) {
            console.warn(`[GuideLoader] 立绘加载失败：${path}（${speaker}）`, error);
        }
    }));
    return loaded;
}
