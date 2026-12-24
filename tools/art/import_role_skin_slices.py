# -*- coding: utf-8 -*-
"""导入「主角皮肤」改版切图到 `assets/bundles/main-pages/image/roleSkin/` 并生成 `.meta`。

来源：`tools/art/sources/role_skin/`（界面切图与由新版主角 Spine `tqzj` 待机帧导出的 `cards/skin_default.png`）。
底栏沿用公共 `tabbar/tabbar_bg`、`tab_bg_on/off` 与 `common/ui/button/btn_back`，勾选图标复用公共 `common/ui/icon/check_green`，不在此导入。

9-slice 边框按 `layout_spec_720x1280.json` 的 `9slice [left, right, top, bottom]` 写入
`borderLeft / borderRight / borderTop / borderBottom`；大背景 `.meta` 标 `packable=false` 不进自动图集，
其余碎图沿用同目录 `auto-atlas.pac`。

用法：`python tools/art/import_role_skin_slices.py`
依赖：Pillow。
"""
from __future__ import annotations

import hashlib
import json
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, 'tools', 'art', 'sources', 'role_skin')
OUT_DIR = os.path.join(ROOT, 'assets', 'bundles', 'main-pages', 'image', 'roleSkin')

IMAGE_VER = '1.0.27'
TEXTURE_VER = '1.0.22'
SPRITE_VER = '1.0.12'
TEXTURE_ID = '6c48a'
SPRITE_ID = 'f9941'

# (源文件相对路径, 输出名, (borderTop, borderBottom, borderLeft, borderRight), packable)
SLICES = [
    ('bg/bg_armory_full_720x1280.png', 'bg_armory_full_720x1280', (0, 0, 0, 0), False),
    ('bg/stage_pedestal.png', 'stage_pedestal', (0, 0, 0, 0), True),
    ('panels/bg_collect_pill.png', 'bg_collect_pill', (12, 12, 22, 22), True),
    ('icons/icon_info.png', 'icon_info', (0, 0, 0, 0), True),
    ('panels/tag_rarity_default.png', 'tag_rarity_default', (10, 10, 14, 14), True),
    ('buttons/btn_arrow_left.png', 'btn_arrow_left', (0, 0, 0, 0), True),
    ('buttons/btn_arrow_right.png', 'btn_arrow_right', (0, 0, 0, 0), True),
    ('panels/widget_skill_frame.png', 'widget_skill_frame', (0, 0, 0, 0), True),
    ('icons/icon_skill_fist.png', 'icon_skill_fist', (0, 0, 0, 0), True),
    ('icons/icon_play_badge.png', 'icon_play_badge', (0, 0, 0, 0), True),
    ('buttons/btn_green_base.png', 'btn_green_base', (20, 24, 24, 24), True),
    ('buttons/btn_yellow_base.png', 'btn_yellow_base', (20, 24, 24, 24), True),
    ('panels/bg_bottom_panel_720x424.png', 'bg_bottom_panel_720x424', (12, 10, 10, 10), False),
    ('cards/card_bg_blue.png', 'card_bg_blue', (0, 0, 0, 0), True),
    ('cards/card_bg_purple.png', 'card_bg_purple', (0, 0, 0, 0), True),
    ('cards/card_bg_gold.png', 'card_bg_gold', (0, 0, 0, 0), True),
    ('cards/card_select_frame.png', 'card_select_frame', (48, 48, 48, 48), True),
    ('cards/skin_default.png', 'skin_default', (0, 0, 0, 0), True),
    ('icons/icon_lock.png', 'icon_lock', (0, 0, 0, 0), True),
    ('icons/icon_star_empty.png', 'icon_star_empty', (0, 0, 0, 0), True),
    ('icons/icon_star_gold.png', 'icon_star_gold', (0, 0, 0, 0), True),
]


def uuid_of(seed: str) -> str:
    h = hashlib.md5(f'role-skin:{seed}'.encode('utf8')).hexdigest()
    return f'{h[0:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:32]}'


def build_image_meta(name: str, root_uuid: str, width: int, height: int,
                     border: tuple[int, int, int, int] = (0, 0, 0, 0),
                     packable: bool = True) -> dict:
    top, bottom, left, right = border
    half_w = width / 2
    half_h = height / 2
    return {
        'ver': IMAGE_VER,
        'importer': 'image',
        'imported': True,
        'uuid': root_uuid,
        'files': ['.json', '.png'],
        'subMetas': {
            TEXTURE_ID: {
                'importer': 'texture',
                'uuid': f'{root_uuid}@{TEXTURE_ID}',
                'displayName': name,
                'id': TEXTURE_ID,
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': root_uuid,
                    'isUuid': True,
                    'visible': False,
                    'minfilter': 'linear',
                    'magfilter': 'linear',
                    'mipfilter': 'none',
                    'anisotropy': 0,
                },
                'ver': TEXTURE_VER,
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
            SPRITE_ID: {
                'importer': 'sprite-frame',
                'uuid': f'{root_uuid}@{SPRITE_ID}',
                'displayName': name,
                'id': SPRITE_ID,
                'name': 'spriteFrame',
                'userData': {
                    'trimThreshold': 1,
                    'rotated': False,
                    'offsetX': 0,
                    'offsetY': 0,
                    'trimX': 0,
                    'trimY': 0,
                    'width': width,
                    'height': height,
                    'rawWidth': width,
                    'rawHeight': height,
                    'borderTop': top,
                    'borderBottom': bottom,
                    'borderLeft': left,
                    'borderRight': right,
                    'packable': packable,
                    'pixelsToUnit': 100,
                    'pivotX': 0.5,
                    'pivotY': 0.5,
                    'meshType': 0,
                    'vertices': {
                        'rawPosition': [
                            -half_w, -half_h, 0,
                            half_w, -half_h, 0,
                            -half_w, half_h, 0,
                            half_w, half_h, 0,
                        ],
                        'indexes': [0, 1, 2, 2, 1, 3],
                        'uv': [0, height, width, height, 0, 0, width, 0],
                        'nuv': [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0],
                        'minPos': [-half_w, -half_h, 0],
                        'maxPos': [half_w, half_h, 0],
                    },
                    'isUuid': True,
                    'imageUuidOrDatabaseUri': f'{root_uuid}@{TEXTURE_ID}',
                    'atlasUuid': '',
                    'trimType': 'none',
                },
                'ver': SPRITE_VER,
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
        },
        'userData': {
            'type': 'sprite-frame',
            'fixAlphaTransparencyArtifacts': False,
            'hasAlpha': True,
            'redirect': f'{root_uuid}@{TEXTURE_ID}',
        },
    }


def save_asset(name: str, image: Image.Image, border: tuple[int, int, int, int] = (0, 0, 0, 0),
               packable: bool = True) -> None:
    png_path = os.path.join(OUT_DIR, f'{name}.png')
    meta_path = png_path + '.meta'
    image.save(png_path)
    meta = build_image_meta(name, uuid_of(name), image.width, image.height, border, packable)
    with open(meta_path, 'w', encoding='utf8') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for rel, name, border, packable in SLICES:
        image = Image.open(os.path.join(SRC_DIR, rel)).convert('RGBA')
        save_asset(name, image, border, packable)
    print('imported', len(SLICES), 'assets into', os.path.relpath(OUT_DIR, ROOT))


if __name__ == '__main__':
    main()