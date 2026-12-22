import { Button, Director, director, Node, Prefab, instantiate } from 'cc';
import { LaunchProgressPage } from './LaunchProgressPage';

export const LAUNCH_UPDATE_WEIGHT = 0.6;

const NODE_NAME = 'LaunchProgress';

const nodePrefabs = new WeakMap<Node, Prefab>();

export class LaunchProgressUI {
    readonly node: Node;

    private readonly page: LaunchProgressPage;

    static ensure(host: Node): LaunchProgressUI | null {
        const existed = host.getChildByName(NODE_NAME);
        if (!existed) return null;
        const page = existed.getComponent(LaunchProgressPage);
        if (!page) {
            existed.destroy();
            releaseNodePrefab(existed);
            return null;
        }
        return new LaunchProgressUI(existed, page);
    }

    static createFromPrefab(prefab: Prefab, host: Node): LaunchProgressUI | null {
        const node = instantiate(prefab);
        node.setParent(host);
        node.setPosition(0, 0, 0);
        const page = node.getComponent(LaunchProgressPage);
        if (!page) {
            console.error('[LaunchProgressUI] LaunchProgress.prefab 缺少 LaunchProgressPage 组件');
            node.destroy();
            return null;
        }
        prefab.addRef();
        nodePrefabs.set(node, prefab);
        page.setPrefabCleanup(() => releaseNodePrefab(node));
        return new LaunchProgressUI(node, page);
    }

    private constructor(node: Node, page: LaunchProgressPage) {
        this.node = node;
        this.page = page;
    }

    setStatus(message: string): void {
        this.page.setStatus(message);
    }

    get currentRatio(): number {
        return this.page.currentRatio;
    }

    setProgress(ratio: number | null): void {
        this.page.setProgress(ratio);
    }

    bindRetry(handler: () => void, target: object): void {
        this.ensureButton();
        this.node.off(Button.EventType.CLICK, handler, target);
        this.node.on(Button.EventType.CLICK, handler, target);
    }

    unbindRetry(handler: () => void, target: object): void {
        if (!this.node.isValid) return;
        this.node.off(Button.EventType.CLICK, handler, target);
    }

    private ensureButton(): Button {
        const existed = this.node.getComponent(Button);
        if (existed) return existed;
        const button = this.node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        button.target = null;
        return button;
    }

    hide(): void {
        this.node.active = false;
    }

    show(): void {
        this.node.active = true;
    }

    release(): void {
        if (this.node.isValid) this.node.destroy();
        releaseNodePrefab(this.node);
    }
}

function releaseNodePrefab(node: Node): void {
    const prefab = nodePrefabs.get(node);
    if (!prefab) return;
    nodePrefabs.delete(node);
    if (!prefab.isValid) return;
    director.once(Director.EVENT_AFTER_DRAW, () => {
        if (prefab.isValid) prefab.decRef();
    });
}