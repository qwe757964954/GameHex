# -*- coding: utf-8 -*-
"""导入排位赛改版切图包（ranked_ui_slice_pack_720x1280）为 ASCII 资源名。

    python tools/ui/import_ranked_slice_pack.py [切图包目录]

- 复制 PNG 到 assets/bundles/main-pages/image/rankMatch/rm_*；
- 为缺失的 .png.meta 生成确定性 UUID（uuid5）与 sprite-frame 子资源；
- 九宫格边框按实际纹理帧边写入（避免拉伸标题牌与底部边框）：
    rm_panel_cream  664x499  top=122 bottom=90 left=60 right=60
    rm_tray_dark    664x382  top=124 bottom=100 left=60 right=60
    rm_opponent_card 216x316 top=36 bottom=36 left=28 right=28
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_SRC = os.path.join(os.path.expanduser('~'), 'Downloads', 'ranked_ui_slice_pack_720x1280')
ART_DIR = os.path.join(ROOT, 'assets/bundles/main-pages/image/rankMatch')

# src relative path -> (dst stem, width, height, border(top,bottom,left,right))
SLICES = [
    ('bg/ranked_arena_bg.png', 'rm_bg_arena', 720, 1280, (0, 0, 0, 0)),
    ('stage/hero_pedestal_stone.png', 'rm_pedestal_stone', 340, 181, (0, 0, 0, 0)),
    ('stage/podium_top3_stage.png', 'rm_podium_top3', 660, 371, (0, 0, 0, 0)),
    ('frames/opponent_card_frame.png', 'rm_opponent_card', 216, 316, (36, 36, 28, 28)),
    ('frames/section_panel_cream_9slice.png', 'rm_panel_cream', 664, 499, (122, 90, 60, 60)),
    ('frames/reward_tray_dark_9slice.png', 'rm_tray_dark', 664, 382, (124, 100, 60, 60)),
    ('headers/title_ribbon_gold.png', 'rm_title_ribbon', 440, 248, (0, 0, 0, 0)),
    ('badges/rank_badge_bronze.png', 'rm_badge_bronze', 148, 128, (0, 0, 0, 0)),
    ('badges/rank_badge_silver.png', 'rm_badge_silver', 148, 128, (0, 0, 0, 0)),
    ('icons/icon_empty_swords.png', 'rm_icon_empty_swords', 160, 160, (0, 0, 0, 0)),
    ('icons/icon_tab_opponent.png', 'rm_icon_tab_opponent', 96, 96, (0, 0, 0, 0)),
    ('icons/icon_tab_leaderboard.png', 'rm_icon_tab_leaderboard', 96, 96, (0, 0, 0, 0)),
    ('icons/icon_tab_season.png', 'rm_icon_tab_season', 96, 96, (0, 0, 0, 0)),
    ('icons/icon_btn_report.png', 'rm_icon_btn_report', 96, 96, (0, 0, 0, 0)),
    ('icons/icon_btn_rule.png', 'rm_icon_btn_rule', 96, 96, (0, 0, 0, 0)),
    ('icons/icon_btn_reward_preview.png', 'rm_icon_btn_reward_preview', 96, 96, (0, 0, 0, 0)),
]

NS = uuid.UUID('6f0c3f9a-6a59-4d55-9d3b-8d4e5f0a1b2c')


def stable_uuid(name: str) -> str:
    return str(uuid.uuid5(NS, f'pow-rank-match-slice:{name}'))


def build_meta(stem: str, width: int, height: int, border: tuple[int, int, int, int]) -> dict:
    base_uuid = stable_uuid(stem)
    tex_uuid = f'{base_uuid}@6c48a'
    frame_uuid = f'{base_uuid}@f9941'
    hw, hh = width / 2, height / 2
    bt, bb, bl, br = border
    return {
        'ver': '1.0.27',
        'importer': 'image',
        'imported': True,
        'uuid': base_uuid,
        'files': ['.json', '.png'],
        'subMetas': {
            '6c48a': {
                'importer': 'texture',
                'uuid': tex_uuid,
                'displayName': stem,
                'id': '6c48a',
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': base_uuid,
                    'isUuid': True,
                    'visible': False,
                    'minfilter': 'linear',
                    'magfilter': 'linear',
                    'mipfilter': 'none',
                    'anisotropy': 0,
                },
                'ver': '1.0.22',
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
            'f9941': {
                'importer': 'sprite-frame',
                'uuid': frame_uuid,
                'displayName': stem,
                'id': 'f9941',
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
                    'borderTop': bt,
                    'borderBottom': bb,
                    'borderLeft': bl,
                    'borderRight': br,
                    'packable': True,
                    'pixelsToUnit': 100,
                    'pivotX': 0.5,
                    'pivotY': 0.5,
                    'meshType': 0,
                    'vertices': {
                        'rawPosition': [-hw, -hh, 0, hw, -hh, 0, -hw, hh, 0, hw, hh, 0],
                        'indexes': [0, 1, 2, 2, 1, 3],
                        'uv': [0, height, width, height, 0, 0, width, 0],
                        'nuv': [0, 0, 1, 0, 0, 1, 1, 1],
                        'minPos': [-hw, -hh, 0],
                        'maxPos': [hw, hh, 0],
                    },
                    'isUuid': True,
                    'imageUuidOrDatabaseUri': tex_uuid,
                    'atlasUuid': '',
                    'trimType': 'auto',
                },
                'ver': '1.0.12',
                'imported': True,
                'files': ['.json'],
                'subMetas': {},
            },
        },
        'userData': {
            'type': 'sprite-frame',
            'fixAlphaTransparencyArtifacts': False,
            'hasAlpha': True,
            'redirect': tex_uuid,
        },
    }


def main() -> None:
    src_root = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    for rel, stem, width, height, border in SLICES:
        src = os.path.join(src_root, rel)
        if not os.path.exists(src):
            raise SystemExit(f'missing slice: {src}')
        dst = os.path.join(ART_DIR, f'{stem}.png')
        shutil.copyfile(src, dst)
        meta_path = dst + '.meta'
        if not os.path.exists(meta_path):
            with open(meta_path, 'w', encoding='utf8') as handle:
                json.dump(build_meta(stem, width, height, border), handle, ensure_ascii=False, indent=2)
                handle.write('\n')
        print('imported', os.path.relpath(dst, ROOT))


if __name__ == '__main__':
    main()