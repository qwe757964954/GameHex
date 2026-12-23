import { _decorator, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { bigMapMarkerLayout, type IBigMapMarkerHitArea } from './BigMapWorldLayout';

const { ccclass, property } = _decorator;

@ccclass('BigMapWorldMarker')
export class BigMapWorldMarker extends Component {
    @property({ type: Sprite, group: '图标' }) icon: Sprite = null!;

    @property({ type: Sprite, group: '名条' }) private badge: Sprite = null!;

    @property({ type: Label, group: '名条' }) private label: Label = null!;

    @property({ type: Label, group: '名条' }) private nameLabel: Label = null!;

    @property({ type: Node, group: '占据者' }) private occupantRoot: Node = null!;
    @property({ type: Sprite, group: '占据者' }) private occupantFlag: Sprite = null!;
    @property({ type: Label, group: '占据者' }) private occupantLabel: Label = null!;
    @property({ type: Node, group: '玩家头像' }) private portraitRoot: Node = null!;
    @property({ type: Sprite, group: '玩家头像' }) private portrait: Sprite = null!;
    @property({ group: '名条', tooltip: '名字到条右端的内边距' }) private nameRightPad = 10;

    private baseLayout: Omit<IBigMapMarkerHitArea, 'hexId'> = { width: 0, height: 0 };
    private markerLayout: Omit<IBigMapMarkerHitArea, 'hexId'> = { width: 0, height: 0 };

    get hitArea(): Omit<IBigMapMarkerHitArea, 'hexId'> { return this.markerLayout; }

    render(
        frame: SpriteFrame | null,
        plate: SpriteFrame | null,
        level: string,
        name: string,
        occupant: string,
        width: number,
    ): void {
        this.node.setScale(1, 1, 1);
        this.icon.spriteFrame = frame;
        this.icon.node.active = !!frame;
        const scale = frame ? width / frame.rect.width : 1;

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

        if (plate) {
            this.badge.spriteFrame = plate;
            if (badgeTransform) badgeTransform.setContentSize(plateWidth, plateHeight);
        }

        this.label.string = level;

        this.nameLabel.string = name;
        this.nameLabel.node.active = name !== '';
        const nameTransform = this.nameLabel.node.getComponent(UITransform);
        if (nameTransform) {

            const nameX = this.nameLabel.node.position.x;
            nameTransform.setContentSize(
                plateWidth ? plateWidth / 2 - this.nameRightPad - nameX : 0,
                plateHeight || nameTransform.height,
            );
        }

        this.occupantRoot.active = occupant !== '';
        this.occupantLabel.overflow = Label.Overflow.SHRINK;
        this.occupantLabel.enableWrapText = false;
        this.occupantLabel.string = occupant;
        this.occupantRoot.setPosition(0, (this.markerLayout.iconY ?? 0) + this.markerLayout.height / 2 - 6, 0);
    }

    setOccupantFlag(frame: SpriteFrame | null): void {
        this.occupantFlag.spriteFrame = frame;
        this.occupantFlag.node.active = frame !== null;
        if (!frame) return;
        const flagWidth = this.occupantFlag.node.getComponent(UITransform).width;
        const scale = flagWidth / Math.max(1, frame.rect.width);
        this.occupantFlag.node.setScale(scale, scale, 1);
    }

    setPortrait(frame: SpriteFrame | null, maxHeight?: number): void {
        this.portrait.spriteFrame = frame;
        this.portraitRoot.active = frame !== null;
        const base = this.baseLayout;
        const iconY = base.iconY ?? 0;
        const iconTop = iconY + base.height / 2;

        const compact = maxHeight !== undefined;
        const portraitSpace = compact ? 0 : 120;
        this.portraitRoot.setScale(compact ? 0.62 : 1, compact ? 0.62 : 1, 1);
        if (frame) {
            if (compact) this.portraitRoot.setPosition(base.width * 0.38, iconTop - 35, 0);
            else this.portraitRoot.setPosition(0, iconTop + portraitSpace / 2, 0);
        }
        const layout = compact ? { ...base, width: Math.max(base.width, base.badgeWidth ?? 0) }
            : frame ? { ...base, height: base.height + portraitSpace, iconY: iconY + portraitSpace / 2 } : base;
        const badgeBottom = (base.badgeY ?? 0) - (base.badgeHeight ?? 0) / 2;

        const scale = compact ? Math.min(1, maxHeight / Math.max(layout.width, iconTop - badgeBottom)) : 1;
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
