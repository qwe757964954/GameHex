import { Layers, type Node, type Prefab, type SpriteFrame } from 'cc';
import {
    GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
    GUIDE_INTRO_SKIP_NORMAL_RESOURCE,
    GUIDE_INTRO_SKIP_PRESSED_RESOURCE,
    resolveGuideIntroSkipLayout,
    resolveGuideIntroTimeoutMs,
    type GuideIntroVideoConfig,
    type GuideIntroVideoResult,
} from '../../../core/guide/GuideIntroVideo';
import { GuideIntroPreparation, GuideIntroVideoCoordinator } from '../../guide/application/GuideIntroVideoCoordinator';
import { GuideIntroVideoView } from '../../guide/ui/GuideIntroVideoView';
import {
    createGuideIntroPlayer,
    resolveGuideIntroVideoSource,
    resolveGuideIntroPlatform,
    resolveGuideIntroSafeViewport,
    resolveGuideIntroSkipImageUrls,
} from '../../../platform/guide/GuideIntroVideoFactory';

export interface GuideIntroSkipFrames {
    readonly normal: SpriteFrame;
    readonly pressed: SpriteFrame;
}

export interface GuideIntroVideoLaunchInput {
    readonly config: GuideIntroVideoConfig;
    readonly canvas: Node;
    readonly skipFrames: GuideIntroSkipFrames | null;
    readonly prefab: Prefab | null;
}

export class GuideIntroVideoLauncher {
    private coordinator: GuideIntroVideoCoordinator | null = null;
    private cancelled = false;

    constructor(
        private readonly input: GuideIntroVideoLaunchInput,
        private readonly preparation = new GuideIntroPreparation(),
    ) {
    }

    async launch(): Promise<GuideIntroVideoResult> {
        if (this.cancelled) return 'error';
        const url = await this.preparation.wait(
            resolveGuideIntroVideoSource(this.input.config),
            GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS,
        );
        if (this.cancelled) return 'error';
        const canvas = this.input.canvas;
        if (!url || !canvas?.isValid) return 'error';
        const platform = resolveGuideIntroPlatform();
        const { viewport, safeTop } = resolveGuideIntroSafeViewport();
        const skipLayout = resolveGuideIntroSkipLayout(viewport, safeTop);
        const skipImageUrls = resolveGuideIntroSkipImageUrls(this.input.skipFrames);
        const viewLayer = platform === 'wechatgame' ? Layers.Enum.UI_3D : Layers.Enum.UI_2D;
        const coordinator = new GuideIntroVideoCoordinator({
            createPlayer: createGuideIntroPlayer,
            mountSkipLayer: (onSkip) => {
                const prefab = this.input.prefab;
                if (!prefab) return null;
                const normalFrame = this.input.skipFrames?.normal ?? null;
                const pressedFrame = this.input.skipFrames?.pressed ?? normalFrame;
                const view = GuideIntroVideoView.mount(prefab, canvas, {
                    normalFrame,
                    pressedFrame,
                    layout: skipLayout,
                    skipEnabled: this.input.config.skipEnabled,
                    viewLayer,
                    onSkip,
                });
                return view ? { destroy: () => view.destroySelf() } : null;
            },
        });
        this.coordinator = coordinator;
        try {
            return await coordinator.run({
                config: this.input.config,
                platform,
                url,
                skipLayout,
                skipFrames: {
                    normalResource: GUIDE_INTRO_SKIP_NORMAL_RESOURCE,
                    pressedResource: GUIDE_INTRO_SKIP_PRESSED_RESOURCE,
                },
                ...(skipImageUrls ? { skipImageUrls } : {}),
                canvasHost: canvas,
            }, this.preparation.remaining(resolveGuideIntroTimeoutMs(this.input.config)));
        } finally {
            if (this.coordinator === coordinator) this.coordinator = null;
            coordinator.dispose();
        }
    }

    cancel(): void {
        this.cancelled = true;
        this.preparation.cancel();
        this.coordinator?.dispose();
    }
}