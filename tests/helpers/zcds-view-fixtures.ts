import { easing } from 'cc';
import { ZC_RUNTIME_CONFIG } from '../../assets/script/app/zcds/model/ZCRuntimeConfigStore';
import * as pvpQualityBonus from '../../assets/script/app/zcds/model/ZCPvpQualityBonus';
import { rarityOfTier } from '../../assets/script/app/zcds/model/ZCCombatCatalog';
import { zcMonsterPosition } from '../../assets/script/app/zcds/model/systems/ZCNeutralFeatureSystem';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ZC_HEX_CONFIG, ZC_OWNER_ORDER, ZCCityMode, ZCDepth, ZCOwner, ZCTendency, ownersForPlayerCount } from '../../assets/script/app/zcds/model/ZCMapConfig';
import {
    neutralResourceItemOf,
    neutralResourceVisualOf,
    ZCNeutralResourceType,
    ZCNeutralResourceVisual,
} from '../../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import {
    setZCIceSlamFrames,
    zcIceSlamFrameAt,
    zcIceSlamFrames,
} from '../../assets/script/app/zcds/view/ZCIceSlamFrames';
import {
    setZCWarriorQiFrames,
    zcWarriorQiFrameAt,
    zcWarriorQiFrames,
} from '../../assets/script/app/zcds/view/ZCWarriorQiFrames';

export function loadViews() {
    class Color {
        static WHITE = new Color(255, 255, 255);
        constructor(public r: number, public g: number, public b: number, public a = 255) {}
        set(r: number, g: number, b: number, a = 255) {
            this.r = r; this.g = g; this.b = b; this.a = a;
            return this;
        }
        clone() { return new Color(this.r, this.g, this.b, this.a); }
    }
    class UIRenderer {
        isValid = true;
        private readonly baseColor = Color.WHITE.clone();
        get color() { return this.baseColor; }
        set color(value: Color) { this.baseColor.set(value.r, value.g, value.b, value.a); }
    }
    class FakeNode {
        static EventType = { TOUCH_END: 'touch-end' };
        active = true;
        isValid = true;
        /** 与引擎同义：本节点与所有祖先都 `active` 才为真（隐藏的按钮不展示飞行粒子）。 */
        get activeInHierarchy(): boolean {
            let current: FakeNode | null = this;
            while (current) {
                if (!current.active) return false;
                current = current.parent;
            }
            return true;
        }
        layer = 1;
        children: FakeNode[] = [];
        parent: FakeNode | null = null;
        position = { x: 0, y: 0, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } };
        /**
         * 世界坐标。桩里没有父级变换链（也没有 scale/rotate），所以直接等于局部 `position`
         * —— 地块翻面的透视材质要按格心**世界坐标**做变形，用例得读得到它。
         */
        get worldPosition() { return this.position; }
        get worldScale() { return this.scale; }
        size = { width: 24, height: 4 };
        private components = new Map<any, any>();
        constructor(public name = '') {}
        on() {}
        off() {}
        getChildByName(name: string) { return this.children.find((child) => child.name === name) ?? null; }
        getComponentInChildren() { return null; }
        getComponentsInChildren<T>(type: new () => T): T[] {
            const matched = [...this.components.values()].filter(component => component instanceof type);
            for (const child of this.children) matched.push(...child.getComponentsInChildren(type));
            return matched;
        }
        /** 与引擎同义：先从当前位置摘出、再插到目标索引（地块「抬升到顶层 / 归位」要看它）。 */
        setSiblingIndex(index: number) {
            if (!this.parent) return;
            const siblings = this.parent.children;
            const current = siblings.indexOf(this);
            if (current >= 0) siblings.splice(current, 1);
            siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, this);
        }
        getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
        rotation = { x: 0, y: 0, z: 0 };
        setRotationFromEuler(x: number, y: number, z: number) { this.rotation = { x, y, z }; }
        getComponent(type?: any) {
            if (this.components.has(type)) return this.components.get(type);
            if (type?.name === 'Graphics') return null;
            // `UIOpacity` 必须与引擎同义：没挂过就是 null（视图按「懒挂」处理，
            // 靠这个返回值决定要不要 `addComponent`）。这里若回退到下面那个通用桩，
            // 每次 `getComponent` 都会给一个**新对象**，写进去的透明度当场就丢了。
            if (type?.name === 'UIOpacity') return null;
            const node = this;
            return {
                // 视图层按「本节点 UITransform 的 contentSize」决定绘制尺寸（吐司底 / 选点确认按钮
                // 的圆角矩形都不存宽高，改 prefab 就生效），所以桩必须把 size 读出去。
                get width() { return node.size.width; },
                get height() { return node.size.height; },
                get contentSize() { return node.size; },
                setContentSize: (width: number, height: number) => { this.size = { width, height }; },
            };
        }
        addComponent(type: any) {
            const component = new type();
            if (component instanceof Graphics || component instanceof UIRenderer) Object.assign(component, { node: this });
            this.components.set(type, component);
            return component;
        }
        /** 与 `setParent` 等价，但保留「同一个父」的语义（视图里两种写法都有用）。 */
        addChild(child: FakeNode) {
            child.setParent(this);
        }
        setParent(parent: FakeNode) {
            if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
            this.parent = parent;
            parent.children.push(this);
        }
        /** 与引擎 `Node.removeFromParent` 同义。出生特效回池前必须摘宿主，否则会跟着别人进池。 */
        removeFromParent() {
            if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
            this.parent = null;
        }
        setPosition(x: number | { x: number; y: number; z: number }, y?: number, z?: number) {
            this.position.x = typeof x === 'number' ? x : x.x;
            this.position.y = typeof x === 'number' ? y! : x.y;
            this.position.z = typeof x === 'number' ? z! : x.z;
        }
        setScale(x: number | { x: number; y: number; z: number }, y?: number, z?: number) {
            this.scale.x = typeof x === 'number' ? x : x.x;
            this.scale.y = typeof x === 'number' ? y! : x.y;
            this.scale.z = typeof x === 'number' ? z! : x.z;
        }
        // 视图层按帧尺寸缩放资源图标（`resourceIconScale`），桩要能观测缩放结果。
        scale = { x: 1, y: 1, z: 1, clone() { return { x: this.x, y: this.y, z: this.z }; } };
        destroy() {
            this.isValid = false;
            // 贴近引擎语义：销毁后不再挂在父节点上。
            if (this.parent) {
                this.parent.children = this.parent.children.filter((child) => child !== this);
                this.parent = null;
            }
        }
    }
    class Graphics {
        static LineCap = { BUTT: 0, ROUND: 1, SQUARE: 2 };
        lineWidth = 1;
        lineCap = Graphics.LineCap.BUTT;
        strokeColor: Color | null = null;
        commands: Array<{
            kind: string; x?: number; y?: number; radius?: number; width?: number; height?: number;
            /** `stroke()` 当时的线宽 / 颜色快照：一条线要叠多笔（外发光）时得逐笔断言。 */
            lineWidth?: number; color?: { r: number; g: number; b: number; a: number } | null;
        }> = [];
        fillColor: Color | null = null;
        clear() { this.commands = []; }
        moveTo(x: number, y: number) { this.commands.push({ kind: 'moveTo', x, y }); }
        lineTo(x: number, y: number) { this.commands.push({ kind: 'lineTo', x, y }); }
        /** 闭合当前路径（`ZCHexView.pathHexTop` 的六边形描边 / 填充）。 */
        close() { this.commands.push({ kind: 'close' }); }
        /** 地块激活光效的圆环绘制（`ZCHexView.drawActivationGlow`）。 */
        circle(x: number, y: number, radius: number) { this.commands.push({ kind: 'circle', x, y, radius }); }
        /** 圆角矩形（吐司底 / 选点确认按钮底板）：记录左下角、宽高与圆角，供用例算回尺寸。 */
        roundRect(x: number, y: number, width: number, height: number, radius: number) {
            this.commands.push({ kind: 'roundRect', x, y, radius, width, height });
        }
        /** 直角矩形（血条扣血白条）：记录左下角与宽高。 */
        rect(x: number, y: number, width: number, height: number) {
            this.commands.push({ kind: 'rect', x, y, width, height });
        }
        fill() { this.commands.push({ kind: 'fill', color: this.fillColor }); }
        /** 与引擎同义：一笔 stroke 按**当前** lineWidth / strokeColor 生成，路径随即不再复用。 */
        stroke() {
            const color = this.strokeColor;
            this.commands.push({
                kind: 'stroke',
                lineWidth: this.lineWidth,
                color: color ? { r: color.r, g: color.g, b: color.b, a: color.a } : null,
            });
        }
    }
    class Material {
        isValid = true;
        /** 引擎里是「从 effect 反查」的 getter；桩里做成可写字段，便于断言「按 effect 克隆」。 */
        effectAsset: any = null;
        readonly properties = new Map<string, unknown>();
        /** `ZCHexView` 建材质时调（`new Material().initialize({ effectAsset })`）。 */
        initialize(info: any) {
            if (info && info.effectAsset) this.effectAsset = info.effectAsset;
        }
        copy(source: Material) {
            this.effectAsset = source.effectAsset;
            source.properties.forEach((value, key) => this.properties.set(key, value));
        }
        setProperty(name: string, value: unknown) { this.properties.set(name, value); }
        destroy() { this.isValid = false; }
    }
    class Vec2 {
        constructor(public x: number, public y: number) {}
    }
    class Vec4 {
        constructor(public x: number, public y: number, public z: number, public w: number) {}
    }
    const cc = {
        easing,
        game: { totalTime: 0 },
        _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {}, disallowMultiple: (value: unknown) => value },
        Color, Component: class { node = new FakeNode(); }, Animation: class {}, sp: { Skeleton: class {}, SkeletonData: class {} }, Graphics, ProgressBar: class {},
        UIRenderer,
        Sprite: class extends UIRenderer { static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 }; static Type = { SLICED: 0, TILED: 1, FILLED: 2, SIMPLE: 3 }; },
        Button: class { static EventType = { CLICK: 'click' }; },
        SpriteFrame: class {}, Label: class {}, Material, Prefab: class {}, Node: FakeNode, Vec4, Vec2,
        /**
         * 与引擎同义：`UIRenderer` 类组件（Graphics / Sprite）都强制带一份 `UITransform`，
         * 运行时新挂节点时会 `setContentSize` 定绘制范围 —— 桩必须接得住，否则新挂画布的
         * 代码路径在用例里会直接抛。
         */
        UITransform: class {
            contentSize = { width: 100, height: 100 };
            get width() { return this.contentSize.width; }
            get height() { return this.contentSize.height; }
            setContentSize(width: number, height: number) { this.contentSize = { width, height }; }
        },
        /** 局部透明度（卡牌评语延迟出现 / 金币图标淡出都会懒挂它）。 */
        UIOpacity: class { opacity = 255; isValid = true; },
        Vec3: class {
            static ZERO = new this(0, 0, 0);
            static ONE = new this(1, 1, 1);
            constructor(public x: number, public y: number, public z: number) {}
            /** 与引擎 `Vec3.set` 同签名（原地写回并返回自身）。视图层复用同一个实例算缩放。 */
            set(x: number, y: number, z: number) {
                this.x = x; this.y = y; this.z = z;
                return this;
            }
        },
        instantiate: (prefab: any) => prefab.make(),
    };
    const presentationArt = {
        unitVisualPrefabs: new Map<string, any>(), cardArtFrames: new Map<string, any>(),
        legendRoleArtFrames: new Map<string, unknown>(),
        buildingFramesByCardId: new Map<string, any>(), buildingFrames: new Map<string, any>(),
        legendPortraitFrames: new Map<string, any>(),
    };
    /** 用例注入资源查询端口，夹具不再伪造当前 Procedure。 */
    function setArtQueries(queries: {
        resolveUnitPrefab?: (id: string) => any; resolveCardArt?: (id: string) => any;
        resolveLegendRoleArt?: (id: string) => any;
        resolveBuildingFrame?: (id: string | null, building: string) => any;
        resolveLegendPortrait?: (owner: string) => any;
    }) {
        presentationArt.unitVisualPrefabs.get = queries.resolveUnitPrefab ?? (() => undefined);
        presentationArt.cardArtFrames.get = queries.resolveCardArt ?? (() => undefined);
        presentationArt.legendRoleArtFrames.get = queries.resolveLegendRoleArt ?? (() => undefined);
        presentationArt.buildingFramesByCardId.get = id => queries.resolveBuildingFrame?.(id, 'barracks');
        presentationArt.buildingFrames.get = key => queries.resolveBuildingFrame?.(null, key === 'hq-base' ? 'hq' : 'barracks');
        presentationArt.legendPortraitFrames.get = queries.resolveLegendPortrait ?? (() => undefined);
    }
    const cache: Record<string, any> = {
        cc,
        '../model/systems/ZCNeutralFeatureSystem': { zcMonsterPosition },
        './ZCRuntimeConfigStore': { ZC_RUNTIME_CONFIG },
        '../model/ZCGameModel': { ZC_HEX_CONFIG, ZC_SIMULATION_STEP_SECONDS: 0.05 },
        // 视图直接值导入 `ZC_OWNER_ORDER`（横幅落位按席位次序排格）。`load` 只认 `./X`
        // 这种同层相对名，`../model/ZCMapConfig` 会落到 `zcds/ui/` 那个兜底分支去读不存在的文件，
        // 所以这里显式挂真源 —— 与文件顶部已经 import 的 `ZC_HEX_CONFIG` 同一个来源。
        '../model/ZCMapConfig': { ZC_OWNER_ORDER, ZCOwner, ZCCityMode, ZCDepth, ZCTendency, ownersForPlayerCount },
        //  诊断总开关：`ZCDCLogSwitch.ts` 在 **zcds 根目录**（不在 `view/` 也不在 `ui/`），
        //  `load()` 只按名字查那两个目录 ⇒ 报「Missing view fixture module ./ZCDCLogSwitch」，
        //  表现是**整组视图用例一起红**（2026-11-05 加导弹日志开关时踩到）。
        //  用例里不需要打这些日志 ⇒ 全关。
        //  冰山序列帧的持有者是**模块级全局**（`ZCCombatEffectView` 只调 `zcIceSlamFrames()`）。
        //  夹具对 `./X` 是「转译自己那份」，那样用例 `setZCIceSlamFrames([...])` 写的是另一份
        //  模块、视图永远读到空数组 ⇒ 行为用例会变成「必然不播」的假红。这里挂真源实例。
        './ZCIceSlamFrames': { setZCIceSlamFrames, zcIceSlamFrames, zcIceSlamFrameAt },
        //  战士通用剑气的 12 帧同理：模块级全局，必须挂真源，否则用例 `setZCWarriorQiFrames([...])`
        //  写的是另一份模块、视图永远读到空数组 ⇒ 换帧用例变成「必然不播」的假红。
        './ZCWarriorQiFrames': { setZCWarriorQiFrames, zcWarriorQiFrames, zcWarriorQiFrameAt },
        './ZCDCLogSwitch': {
            ZCDC_LOG_DIAGNOSTICS: false,
            ZCDC_LOG_WARNINGS: true,
            ZCDC_LOG_MISSILE: false,
        },
        //  中立资源**必须挂真源**：`load()` 会把 `../model/X` 解析到 `zcds/model/X.ts`
        //  并**另跑一份模块**，那份的 `catalog` 是空的 ⇒ 用例 `installZCNeutralTestCatalog()`
        //  装进本进程目录的资源项，视图查不到（表现是资源格子退化成地块图标 / 0.8 缩放）。
        //  与 `ZCMapConfig` 同款处理：挂同一个模块实例，读的就是同一份目录。
        '../model/ZCNeutralResourceGroup': {
            neutralResourceItemOf,
            neutralResourceVisualOf,
            ZCNeutralResourceType,
            ZCNeutralResourceVisual,
        },
        //  视图会值导入 `ProcedureGame`（卡面图 / 建筑帧改由控制器按 id 现取，2026-10-16）—— 夹具给一个
        //  **可写的假控制器**：用例按需 `ProcedureGame.current = fakeController`，缺省 null（视图回退建筑图）。
        '../model/ZCCombatCatalog': {
            findCatalogCard: () => undefined,
            resolveUnitDefinition: () => ({}),
            luckTextOfTier: () => '',
            rarityNameOfTier: (tier: number) => `tier-${tier}`,
            // 视图按品级选图时要先把对局档位还原成品级；挂真源，避免夹具手抄反序算法。
            rarityOfTier,
            ZCAttackTrait: { Archer: 1, Warrior: 2, Mage: 3, Tank: 4 },
            ZCCardRarity: { Gold: 4, Purple: 3, Blue: 2, Green: 1 },
            ZC_ATTACK_TRAIT_NAMES: { 1: '射手', 2: '战士', 3: '法师', 4: '坦克' },
            ZCCombatEventType: { Melee: 1, Projectile: 2, Area: 3 },
            // `ZCGameRenderWorld.resolveBuildingFrame` 会问卡表的 buildIcon；桩里给空串
            // ⇒ 回退到「兵营 / 主城」的通用图分支，不抛错。
            getCardBuildIcon: () => '',
        },
    };
    const load = (name: string): any => {
        if (cache[name]) return cache[name];
        if (name === './ZCPvpQualityBonus' || name === '../model/ZCPvpQualityBonus') return pvpQualityBonus;
        if (name === './ZCCombatCatalog') return cache['../model/ZCCombatCatalog'];
        // `RunAwayUnitItem` 与 model 同层，值导入写的是 `./ZCNeutralResourceGroup`；
        // 必须复用同一份模块实例，否则目录是空的（见上方 `../model/...` 的说明）。
        if (name === './ZCNeutralResourceGroup') return cache['../model/ZCNeutralResourceGroup'];
        // ⚠️ 必须用 `join` 规范化，不能字符串拼接：`name` 可能是跨层相对路径
        // （如 `../../../core/hex/HexGridLayout`），拼接时 `..` 会少回落一层
        // （`zcds/view/../../core` → `app/core`），于是去读一个不存在的文件 ——
        // 症状是**整组用例一起红**，而且报错指向的是「模块不存在」这种看起来像产品代码的问题
        // （2026-09-30 实测：core/hex 抽取落地后一次红 33 条）。
        //  视图会**值导入**的框架纯 TS 小模块：`EventMgr` 自己又 `import './EventBus'` —— 这种
        // 没有目录信息的裸名字，本夹具的 `load()` 按名字查表 + 只认 `zcds/view|ui` 两个目录，
        // 会落到 `zcds/ui/EventBus.ts` 报「Missing view fixture module」并让整组用例一起红
        // （2026-10-16 事件中控落地时踩到）。显式映射一层，别让它去猜。
        const FRAMEWORK_FALLBACK: Record<string, string> = {
            './EventBus': 'assets/script/framework/event/EventBus.ts',
            './EventMgr': 'assets/script/framework/event/EventMgr.ts',
            // `ZCCombatEffectFlight` 在 model 内引用同层目录，夹具只按 view|ui 查 `./X`。
            './ZCGameTypes': 'assets/script/app/zcds/model/ZCGameTypes.ts',
            './ZCBulletWobble': 'assets/script/app/zcds/model/ZCBulletWobble.ts',
            './ZCEffectCatalog': 'assets/script/app/zcds/model/ZCEffectCatalog.ts',
            './ZCEffectTuning': 'assets/script/app/zcds/model/ZCEffectTuning.ts',
            './ZCEnumValues': 'assets/script/app/zcds/model/ZCEnumValues.ts',
            // P2-6 把 sin 噪声下沉到 core 后，view/model 里的相对路径别名。
            '../math/Scalar': 'assets/script/core/math/Scalar.ts',
            // 统计行 / 纯函数组件会从 ui 值导入 model 的伤害格式化模块，后者再取 ZCOwner。
            './ZCMapConfig': 'assets/script/app/zcds/model/ZCMapConfig.ts',
            '../model/ZCBattlePresentationQueue': 'assets/script/app/zcds/model/ZCBattlePresentationQueue.ts',
            '../model/ZCProjectileDropCurve': 'assets/script/app/zcds/model/ZCProjectileDropCurve.ts',
            '../model/ZCSkillAnnounceRules': 'assets/script/app/zcds/model/ZCSkillAnnounceRules.ts',
        };
        const relative = name.replace(/^\.\//, '');
        const viewPath = join('assets/script/app/zcds/view', `${relative}.ts`);
        const uiPath = join('assets/script/app/zcds/ui', `${relative}.ts`);
        const path = existsSync(viewPath) ? viewPath
            : existsSync(uiPath) ? uiPath
                : FRAMEWORK_FALLBACK[name] ?? '';
        if (!existsSync(path)) throw new Error(`Missing view fixture module ${name} at ${path}`);
        const code = ts.transpileModule(readFileSync(path, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText;
        // ⚠️ `console` 必须**显式透传**：`runInNewContext` 建的是另一个 realm，里面的 `console`
        // 不是本进程那个对象。视图层「卡面图缺失」这类开发日志要用例断言（见 zcds-progress.test.ts），
        // 不透传的话用例去替换 `console.warn` 就抓不到任何记录 —— 表现为「日志 0 次」，
        // 而代码其实在正常打日志。
        const context = { exports: {} as any, require: load, console };
        runInNewContext(code, context);
        // 渲染测试的装配边界与正式运行一致，独立组件使用每个 fixture 自己的资源表。
        const viewName = name === './ZCUnitView' ? 'ZCUnitView' : name === './ZCCardRevealView' ? 'ZCCardRevealView' : null;
        if (viewName) {
            const View = context.exports[viewName];
            context.exports[viewName] = class extends View {
                constructor() {
                    super(); this.setPresentationArt(presentationArt);
                    if (viewName === 'ZCCardRevealView') this.guideAnchor = new (load('../../guide/ui/GuideFocusAnchor').GuideFocusAnchor)();
                }
            };
        }
        if (name === './ZCGameRenderWorld') {
            const World = context.exports.ZCGameRenderWorld;
            context.exports.ZCGameRenderWorld = class extends World {
                constructor(options: object) { super({ presentationArt, ...options }); }
            };
        }
        return cache[name] = context.exports;
    };
    // `spriteFrame` 是血条按阵营换图后新增的读取点（原来只读 `color` 染色）。
    const bar = () => ({ node: new FakeNode(), progress: 0, totalLength: 24, barSprite: { node: new FakeNode(), color: null as any, spriteFrame: null as any } });

    /**
     * 构造一个**真实的** `ZCEffectPool`（连同它内部用的 `ZCNodePool`），供特效行为测试使用。
     *
     * 测试只通过公开 API（play / recycle / detach / clear / destroy 各方法）+ 观察节点挂点 / 坐标
     * 来验证，不再访问渲染世界或特效池的私有字段。资源与正式流程一致，在构造时传入。
     * `mapToViewX/Y` 默认给一个非恒等的可辨识换算，便于断言「坐标确实过了换算」。
     */
    function makeEffectPool(init?: {
        mapLayer?: any;
        spawnFxPrefab?: any;
        deathFxPrefab?: any;
        buildingDestroyFxPrefab?: any;
        hitFxPrefabs?: Map<any, any>;
        mapToViewX?: (x: number) => number;
        mapToViewY?: (y: number) => number;
    }) {
        const { ZCNodePool } = load('./ZCNodePool');
        const { ZCEffectPool } = load('./ZCEffectPool');
        const mapLayer = init?.mapLayer ?? new FakeNode('MapLayer');
        const pool = new ZCNodePool();
        const effectPool = new ZCEffectPool({
            pool,
            mapLayer,
            spawnFxPrefab: init?.spawnFxPrefab ?? null,
            deathFxPrefab: init?.deathFxPrefab ?? null,
            buildingDestroyFxPrefab: init?.buildingDestroyFxPrefab ?? null,
            hitFxPrefabs: init?.hitFxPrefabs ?? new Map(),
            // 默认非恒等：棋盘坐标 (x,y) 加一个可辨识偏移，证明特效确实过了换算。
            mapToViewX: init?.mapToViewX ?? ((x: number) => x + 100),
            mapToViewY: init?.mapToViewY ?? ((y: number) => y + 50),
        });
        return { effectPool, pool, mapLayer };
    }

    /** 真实渲染器，测试通过墙层里的 Sprite 观察输出。 */
    function makeWallRenderer(missingFrame?: string) {
        const { ZCWallGeometry, ZC_WALL_PARTS } = load('./ZCWallGeometry');
        const { ZCWallRenderer } = load('./ZCWallRenderer');
        const wallGeometry = new ZCWallGeometry();
        wallGeometry.setMap(ZC_HEX_CONFIG);
        const wallLayer = new FakeNode('WallLayer');
        const frames = new Map();
        for (const skin of [0, 1, 2]) {
            for (const part of ZC_WALL_PARTS) {
                const name = 'wallSkin_' + skin + '_' + part;
                if (name !== missingFrame) frames.set(name, { name, originalSize: { width: 216, height: 204 } });
            }
        }
        const renderer = new ZCWallRenderer({ wallGeometry, wallLayer, frames });
        return { renderer, wallGeometry, wallLayer };
    }

    return { load, bar, FakeNode, cc, setArtQueries, presentationArt, makeEffectPool, makeWallRenderer };
}
