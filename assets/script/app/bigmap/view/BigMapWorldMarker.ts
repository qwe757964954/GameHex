import { _decorator, Color, Component, Graphics, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { bigMapMarkerLayout, type IBigMapMarkerHitArea } from './BigMapWorldLayout';
import { BIGMAP_MARKER_BADGE_OUTLINE } from './BigMapTheme';
import { paintMapMarkerBadge } from '../../common/MapMarkerBadge';

const { ccclass, property } = _decorator;

/**
 *据点标记：建筑图 + 名条（徽章数字 + 名字）+ 其上的「谁占着」小旗 + 主城头像。
 *
 *布局口径（2026-11-02 蓝湖「大地图3」）：
 *· 名条压在建筑下方，顶边与建筑底边齐平（见 `bigMapMarkerLayout`）；
 *· 名条底是整条贴图（四张按归属分：野怪蓝 / 关卡红 / 己方绿 / 他人灰），
 *  左端徽章位写等级或关卡号，右侧写据点名 —— 贴图尺寸不同，位置全部按
 *  当前那张的 `rect` 现算，不写死；
 *· 缺图时（美术未导入）退回手画角标：`paintMapMarkerBadge` + 单色底，
 *  只写数字，名字和旗子自动隐藏，绝不出现「空白条」。
 */
@ccclass('BigMapWorldMarker')
export class BigMapWorldMarker extends Component {
    @property({ type: Sprite, group: '图标' }) icon: Sprite = null!;
    /** 名条底图（蓝湖四张 `plate_*`）。字段名沿用 `badge`，历史原因：它原来是手画角标的底。 */
    @property({ type: Sprite, group: '名条' }) private badge: Sprite = null!;
    /** 徽章位数字（等级 / 关卡号）。 */
    @property({ type: Label, group: '名条' }) private label: Label = null!;
    /** 条右侧的据点名。 */
    @property({ type: Label, group: '名条' }) private nameLabel: Label = null!;
    /** 名条的手画兜底底板：只在没贴图时显示。 */
    @property({ type: Graphics, group: '名条' }) private badgeBackground: Graphics = null!;
    /** 占据者（小旗 + 名字）整段；没有占据者时整段隐藏。 */
    @property({ type: Node, group: '占据者' }) private occupantRoot: Node = null!;
    @property({ type: Sprite, group: '占据者' }) private occupantFlag: Sprite = null!;
    @property({ type: Label, group: '占据者' }) private occupantLabel: Label = null!;
    @property({ type: Node, group: '玩家头像' }) private portraitRoot: Node = null!;
    @property({ type: Sprite, group: '玩家头像' }) private portrait: Sprite = null!;
    @property({ group: '名条', tooltip: '名字到条右端的内边距' }) private nameRightPad = 10;

    /**
     *`render()` 算出的原始命中框（不含头像外扩）。
     *
     *建筑上方的头像会把命中框往上撑 120px（`setPortrait`）。撑的动作必须以这份基框为输入而不是
     *拿 `markerLayout` 就地累加 —— 否则「只换头像、不重跑 `render()`」的调用（换装 / 玩家改名
     *之类）每调一次就再撑 120px，命中框和头像偏移量一起漂走，且从界面上看不出根因。
     */
    private baseLayout: Omit<IBigMapMarkerHitArea, 'hexId'> = { width: 0, height: 0 };
    private markerLayout: Omit<IBigMapMarkerHitArea, 'hexId'> = { width: 0, height: 0 };

    get hitArea(): Omit<IBigMapMarkerHitArea, 'hexId'> { return this.markerLayout; }

    /**
     *@param frame 建筑图（据点/野怪/主城）。
     *@param plate 名条贴图；`null` 时退回手画角标。
     *@param level 徽章位文字（等级 / 关卡号 / 空串）。
     *@param name 条右侧的据点名（空串 = 不显示，给只有角标的旧口径兜底）。
     *@param occupant 占据者名字（空串 = 整段隐藏）。
     *@param tint 只有手画兜底用它上色；有贴图时贴图自带的颜色才是真源。
     */
    render(
        frame: SpriteFrame | null,
        plate: SpriteFrame | null,
        level: string,
        name: string,
        occupant: string,
        tint: Color,
        width: number,
    ): void {
        this.node.setScale(1, 1, 1);
        this.icon.spriteFrame = frame;
        this.icon.node.active = !!frame;
        const scale = frame ? width / frame.rect.width : 1;
        //`rect` 在「图集还没就绪」时可能是 0×0，退回 `originalSize` 才不会把名条设成 0 尺寸。
        const plateWidth = plate ? (plate.rect.width || plate.originalSize.width) : 0;
        const plateHeight = plate ? (plate.rect.height || plate.originalSize.height) : 0;
        this.markerLayout = bigMapMarkerLayout(
            frame ? width : 0,
            frame ? frame.rect.height * scale : 0,
            plateWidth || undefined,
            plateHeight || undefined,
        );
        this.baseLayout = this.markerLayout;
        this.portraitRoot.active = false;
        this.icon.color = Color.WHITE;
        this.icon.node.setScale(scale, scale, 1);
        this.icon.node.setPosition(frame ? -frame.offset.x * scale : 0,
            (frame ? -frame.offset.y * scale : 0) + (this.markerLayout.iconY ?? 0), 0);

        const badgeTransform = this.badge.node.getComponent(UITransform);
        this.badge.node.setPosition(0, this.markerLayout.badgeY ?? 0, 0);
        this.badge.trim = false;
        this.badge.sizeMode = Sprite.SizeMode.CUSTOM;
        // `plate` 为 null 时不要把 `spriteFrame` 赋成 null —— 那会连 prefab 里
        //`Badge` 预置的底图（plate_city）一起清掉，界面上只剩光秃秃的文字，看起来就是「边框丢了」。
        if (plate) {
            this.badge.spriteFrame = plate;
            if (badgeTransform) badgeTransform.setContentSize(plateWidth, plateHeight);
        }
        //手画底板只在真的没图时画：有图还画会把贴图整个盖住（老 bug 的形态）。
        //必须按名条整条尺寸画（不是 88×30 的小角标）—— 缺图时也要是「一整条」，
        //否则界面上还是光秃秃的文字，看不出到底是缺图还是节点没渲染。
        this.badgeBackground.enabled = !plate && !this.badge.spriteFrame;
        if (this.badgeBackground.enabled) {
            const fallbackWidth = plateWidth || 202;
            const fallbackHeight = plateHeight || 56;
            const bgTransform = this.badgeBackground.node.getComponent(UITransform);
            if (bgTransform) bgTransform.setContentSize(fallbackWidth, fallbackHeight);
            if (badgeTransform) badgeTransform.setContentSize(fallbackWidth, fallbackHeight);
            paintMapMarkerBadge(this.badgeBackground, tint, BIGMAP_MARKER_BADGE_OUTLINE, fallbackWidth, fallbackHeight);
        }

        //一次性诊断已定位问题（`Badge` 的 Sprite 在 prefab 里 `_enabled=false`），探针移除。

        this.label.string = level;

        this.nameLabel.string = name;
        this.nameLabel.node.active = name !== '';
        const nameTransform = this.nameLabel.node.getComponent(UITransform);
        if (nameTransform) {
            // 左边缘与锚点取自 prefab；右边缘只留 `nameRightPad`，宽度随名条贴图现算。
            const nameX = this.nameLabel.node.position.x;
            nameTransform.setContentSize(
                plateWidth ? plateWidth / 2 - this.nameRightPad - nameX : 0,
                plateHeight || nameTransform.height,
            );
        }

        this.occupantRoot.active = occupant !== '';
        this.occupantLabel.string = occupant;
        this.occupantRoot.setPosition(0, (this.markerLayout.iconY ?? 0) + this.markerLayout.height / 2 - 6, 0);
    }

    /** 「这格是谁占的」小旗 + 名字：贴在建筑顶边，旗在左、名字在右。 */
    setOccupantFlag(frame: SpriteFrame | null): void {
        this.occupantFlag.spriteFrame = frame;
        this.occupantFlag.node.active = frame !== null;
        if (!frame) return;
        const flagWidth = this.occupantFlag.node.getComponent(UITransform).width;
        const scale = flagWidth / Math.max(1, frame.rect.width);
        this.occupantFlag.node.setScale(scale, scale, 1);
    }

    /** 复用「占据者」的文本显示驻守玩家血量，避开相邻格的名条。 */
    setStatusLine(text: string): void {
        this.occupantRoot.active = text !== '';
        this.occupantFlag.node.active = false;
        this.occupantLabel.string = text;
        this.occupantRoot.setPosition(0, this.baseLayout.height > 0 ? this.baseLayout.iconY ?? 0 : 132, 0);
    }

    setPortrait(frame: SpriteFrame | null, maxHeight?: number): void {
        this.portrait.spriteFrame = frame;
        this.portraitRoot.active = frame !== null;
        const base = this.baseLayout;
        const iconY = base.iconY ?? 0;
        const iconTop = iconY + base.height / 2;
        const portraitSpace = 120;
        if (frame) {
            this.portraitRoot.setPosition(0, iconTop + portraitSpace / 2, 0);
        }
        const layout = frame ? { ...base, height: base.height + portraitSpace, iconY: iconY + portraitSpace / 2 } : base;
        const badgeBottom = (base.badgeY ?? 0) - (base.badgeHeight ?? 0) / 2;
        // 驻守格上下相邻时整组缩放，预留头像高度，避免头像加载后布局跳动。
        const scale = maxHeight === undefined ? 1 : Math.min(1, maxHeight / (iconTop + portraitSpace - badgeBottom));
        this.node.setScale(scale, scale, 1);
        this.markerLayout = scale === 1 ? layout : {
            width: layout.width * scale,
            height: layout.height * scale,
            iconY: (layout.iconY ?? 0) * scale,
            badgeY: (layout.badgeY ?? 0) * scale,
            badgeHeight: (layout.badgeHeight ?? 0) * scale,
            badgeWidth: (layout.badgeWidth ?? 0) * scale,
        };
    }
}
