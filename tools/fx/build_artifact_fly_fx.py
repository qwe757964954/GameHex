# -*- coding: utf-8 -*-
"""生成神器充能飞行粒子的到达暖环贴图（白色柔边圆环，可被 Sprite 染色）。"""
import json
import math
import os
import uuid

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, 'assets', 'bundles', 'battle', 'image', 'effects', 'artifact_fly_fx')
PNG_NAME = 'artifact_fly_ring.png'
SIZE = 128
RING_RADIUS_RATIO = 0.8
SIGMA = 3.6


def _write_json(path, data):
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write('\n')


def _ensure_dir_meta():
    meta_path = OUT_DIR + '.meta'
    if os.path.exists(meta_path):
        return
    _write_json(meta_path, {
        'ver': '1.2.0',
        'importer': 'directory',
        'imported': True,
        'uuid': str(uuid.uuid4()),
        'files': [],
        'subMetas': {},
        'userData': {},
    })


def _ensure_png_meta(raw_width, raw_height):
    meta_path = os.path.join(OUT_DIR, PNG_NAME + '.meta')
    if os.path.exists(meta_path):
        return
    image_uuid = str(uuid.uuid4())
    half_w = raw_width / 2.0
    half_h = raw_height / 2.0
    _write_json(meta_path, {
        'ver': '1.0.27',
        'importer': 'image',
        'imported': True,
        'uuid': image_uuid,
        'files': ['.json', '.png'],
        'subMetas': {
            '6c48a': {
                'importer': 'texture',
                'uuid': f'{image_uuid}@6c48a',
                'displayName': 'artifact_fly_ring',
                'id': '6c48a',
                'name': 'texture',
                'userData': {
                    'wrapModeS': 'clamp-to-edge',
                    'wrapModeT': 'clamp-to-edge',
                    'imageUuidOrDatabaseUri': image_uuid,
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
                'uuid': f'{image_uuid}@f9941',
                'displayName': 'artifact_fly_ring',
                'id': 'f9941',
                'name': 'spriteFrame',
                'userData': {
                    'trimThreshold': 1,
                    'rotated': False,
                    'offsetX': 0,
                    'offsetY': 0,
                    'trimX': 0,
                    'trimY': 0,
                    'width': raw_width,
                    'height': raw_height,
                    'rawWidth': raw_width,
                    'rawHeight': raw_height,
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
                            -half_w, -half_h, 0,
                            half_w, -half_h, 0,
                            -half_w, half_h, 0,
                            half_w, half_h, 0,
                        ],
                        'indexes': [0, 1, 2, 2, 1, 3],
                        'uv': [0, raw_height, raw_width, raw_height, 0, 0, raw_width, 0],
                        'nuv': [0, 0, 1, 0, 0, 1, 1, 1],
                        'minPos': [-half_w, -half_h, 0],
                        'maxPos': [half_w, half_h, 0],
                    },
                    'isUuid': True,
                    'imageUuidOrDatabaseUri': f'{image_uuid}@6c48a',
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
            'redirect': f'{image_uuid}@6c48a',
        },
    })


def build():
    os.makedirs(OUT_DIR, exist_ok=True)
    image = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    pixels = image.load()
    center = (SIZE - 1) / 2.0
    limit = SIZE / 2.0
    ring_radius = limit * RING_RADIUS_RATIO
    for y in range(SIZE):
        for x in range(SIZE):
            radius = math.hypot(x - center, y - center)
            if radius >= limit:
                continue
            offset = (radius - ring_radius) / SIGMA
            alpha = round(255 * math.exp(-0.5 * offset * offset))
            if alpha > 0:
                pixels[x, y] = (255, 255, 255, min(255, alpha))
    image.save(os.path.join(OUT_DIR, PNG_NAME))
    _ensure_dir_meta()
    _ensure_png_meta(SIZE, SIZE)


if __name__ == '__main__':
    build()