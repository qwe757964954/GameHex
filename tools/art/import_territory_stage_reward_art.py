# -*- coding: utf-8 -*-
"""导入领地关卡首通奖励展示美术：四色光圈序列帧（24 帧）+ 7 类资源图标 × 3 档。

来源（2026-12-18 美术交付）：
  `F:/豆包生成/豆包生成/领地资源奖励效果/奖励光_四色_v3/光圈_<绿|蓝|紫|金>/光圈_<色>_00..23.png`
  `F:/豆包生成/豆包生成/领地资源奖励效果/资源图标/奖励_<资源名>_<1|2|3>档.png`

落点：`assets/resources/image/territory/stage_reward/`（随 `image/territory` 的 auto-atlas 合批）
  - `reward_aura_<green|blue|purple|gold>_00..23.png`（164×120，光圈，锚点中心=地块中心）
  - `奖励_<资源名>_<1..3>档.png`（164×120，图标；`幻灵玉` 按游戏内道具名改为 `钻石`）

`.meta` 由脚本按文件名 md5 生成固定 uuid（同 `tools/art/gen_territory_chest_open_assets.py` 口径），
幂等：重复执行整份重写 meta、覆盖 png。
"""
import hashlib
import json
import os
import shutil
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_ROOT = r'F:/豆包生成/豆包生成/领地资源奖励效果'
AURA_SRC = os.path.join(SRC_ROOT, '奖励光_四色_v3')
ICON_SRC = os.path.join(SRC_ROOT, '资源图标')
DEST = os.path.join(ROOT, 'assets', 'resources', 'image', 'territory', 'stage_reward')

AURA_COLORS = {
    '绿': 'green',
    '蓝': 'blue',
    '紫': 'purple',
    '金': 'gold',
}
AURA_FRAMES = 24
ICON_NAMES = [
    '体力',
    '卡牌碎片_金色',
    '大量铜钱',
    '幻灵玉',
    '种族经验球_随机',
    '经验值',
    '铜币',
]
ICON_RENAME = {'幻灵玉': '钻石'}
ICON_TIERS = (1, 2, 3)


def uuid_of(seed):
    h = hashlib.md5(seed.encode('utf-8')).hexdigest()
    return '%s-%s-%s-%s-%s' % (h[0:8], h[8:12], h[12:16], h[16:20], h[20:32])


def png_size(path):
    with open(path, 'rb') as handle:
        handle.read(16)
        return struct.unpack('>II', handle.read(8))


def write_json(path, data):
    with open(path, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def image_meta(name, width, height):
    uuid = uuid_of(name)
    return {
        'ver': '1.0.27',
        'importer': 'image',
        'imported': True,
        'uuid': uuid,
        'files': ['.json', '.png'],
        'subMetas': {
            '6c48a': {
                'importer': 'texture',
                'uuid': uuid + '@6c48a',
                'displayName': name.rsplit('.', 1)[0],
                'id': '6c48a',
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': uuid,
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
                'uuid': uuid + '@f9941',
                'displayName': name.rsplit('.', 1)[0],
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
                    'borderTop': 0,
                    'borderBottom': 0,
                    'borderLeft': 0,
                    'borderRight': 0,
                    'packable': True,
                    'pixelsToUnit': 100,
                    'pivotX': 0.5,
                    'pivotY': 0.5,
                    'meshType': 0,
                    'vertices': {
                        'rawPosition': [
                            -width / 2, -height / 2, 0,
                            width / 2, -height / 2, 0,
                            -width / 2, height / 2, 0,
                            width / 2, height / 2, 0,
                        ],
                        'indexes': [0, 1, 2, 2, 1, 3],
                        'uv': [0, height, width, height, 0, 0, width, 0],
                        'nuv': [0, 0, 1, 0, 0, 1, 1, 1],
                        'minPos': [-width / 2, -height / 2, 0],
                        'maxPos': [width / 2, height / 2, 0],
                    },
                    'isUuid': True,
                    'imageUuidOrDatabaseUri': uuid + '@6c48a',
                    'atlasUuid': '',
                    'trimType': 'none',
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
            'redirect': uuid + '@6c48a',
        },
    }


def install(src, dest_name):
    if not os.path.isfile(src):
        raise FileNotFoundError(src)
    width, height = png_size(src)
    if (width, height) != (164, 120):
        raise ValueError('%s 尺寸 %sx%s 应为 164x120' % (src, width, height))
    shutil.copyfile(src, os.path.join(DEST, dest_name))
    write_json(os.path.join(DEST, dest_name + '.meta'), image_meta(dest_name, width, height))


def main():
    os.makedirs(DEST, exist_ok=True)
    dir_meta = os.path.join(DEST + '.meta')
    if not os.path.isfile(dir_meta):
        write_json(dir_meta, {
            'ver': '1.2.0',
            'importer': 'directory',
            'imported': True,
            'uuid': uuid_of('stage_reward_dir'),
            'files': [],
            'subMetas': {},
            'userData': {},
        })
    count = 0
    for color_cn, color_en in AURA_COLORS.items():
        for index in range(AURA_FRAMES):
            src = os.path.join(AURA_SRC, '光圈_' + color_cn, '光圈_%s_%02d.png' % (color_cn, index))
            install(src, 'reward_aura_%s_%02d.png' % (color_en, index))
            count += 1
    for name in ICON_NAMES:
        dest_name = ICON_RENAME.get(name, name)
        for tier in ICON_TIERS:
            src = os.path.join(ICON_SRC, '奖励_%s_%d档.png' % (name, tier))
            install(src, '奖励_%s_%d档.png' % (dest_name, tier))
            count += 1
    print('导入完成：%d 张 → %s' % (count, os.path.relpath(DEST, ROOT)))


if __name__ == '__main__':
    main()
