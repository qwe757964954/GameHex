# -*- coding: utf-8 -*-
"""战士通用剑气（第 49 批 → 序列帧改版）散图 -> 序列帧壳 Prefab。

## 需求

「菇八戒的【战士通用剑气】技能没有播放后续的序列帧动画，只有飞行中的第 1-24 动画阶段。
 生成 1_23~1_24 / 持续飞行 1_24 定格 / 接触目标或达到极限距离 1_24~1_34。」

即整段是**一条三段式序列帧**：

    t ∈ [0, 2/24)        生成：1_23 → 1_24
    t ∈ [2/24, flight)   飞行：定格 1_24（跟着弹体走）
    t ∈ [flight, flight + 10/24)  命中：1_24 → 1_34（一次性，播完即藏）

时间轴在 `assets/script/app/zcds/model/ZCWarriorQiFx.ts`（纯函数、可单测），
本脚本只负责**素材与壳**：

  · 12 张帧按**统一并集框**裁空白 + 等比缩放，写进 `<set>/` 根目录（散图，不打包图集）；
  · prefab 是**单节点壳**（UITransform + Sprite，没有 `cc.Animation`）——
    三段式的「飞行段多长」由逻辑层的事件时长决定，`cc.Animation` 表达不了（同冰山陨落）。

## 为什么是散图不是图集

第 49 批那版是 `atlas/` + `.pac` + 单帧循环 clip。现在要逐帧换图：
`.pac` 的 `removeImageInBundle` 会把原图移出 bundle，运行时 `loadDir` 一张都拿不到
⇒ 必须走「散图 + 扫目录」这条路（与 `急冻瓜_冰山陨落` 完全一致）。

## 尺寸口径（贴图就是屏上尺寸，`_lscale` 恒为 1）

1_24 的内容框是 382×437，第 49 批把它缩到屏上 123×141（横向对齐旧残影 120 宽）。
序列帧不能逐帧各自裁切 —— 那样每帧内容中心都会跳。所以：

    并集框 = (247, 62, 1626, 642) = 1379×580（12 帧 alpha bbox 的并集）
    CONTENT_SCALE = 123 / 382 = 0.322  ⇒  画布 444×187

1_24 在画布里的内容仍是 123×141，与改版前一个像素不差；命中段的「剑光向前扫」
是素材自带的轨迹（1_24 内容中心 → 1_34 内容中心 = 683 源 px ≈ 220 屏上 px）。

## 锚点补偿

并集框比 1_24 那张宽得多，画布中心不是剑光中心：1_24 内容中心在画布内 1159 源 px
（= 373 屏上 px），比画布中心（222）右 151 px。所以根节点 `_lpos.x = -151.2`，
把「飞行定格帧的剑光中心」对准宿主原点 —— 弹体坐标就是剑光中心。
🔴 这个偏移必须留在 `_lpos` 里而不是挪素材：宿主按弹道转角，本地 −X 正好是飞行方向。
"""
import hashlib
import json
import os
import shutil

from PIL import Image

import build_dart_attack_fx as base

ROOT = base.ROOT
PROJECTILES_DIR = base.PROJECTILES_DIR
SET_NAME = '战士通用剑气'
SET_DIR = os.path.join(PROJECTILES_DIR, SET_NAME)
SRC_CACHE = os.path.join(ROOT, 'tmp', 'projectile_src', SET_NAME)

#  用户点名的三段帧：1_23 起、1_24 定格、1_34 收尾，共 12 张。
FRAMES = [f'070-1-Skill_1_{i}.png' for i in range(23, 35)]
HOLD_FRAME = '070-1-Skill_1_24.png'

#  12 帧 alpha bbox 的并集（源 px）。逐帧各裁会把斩击轨迹压扁，必须用同一张框。
UNION_BOX = (247, 62, 1626, 642)
UNION_W = UNION_BOX[2] - UNION_BOX[0]
UNION_H = UNION_BOX[3] - UNION_BOX[1]

#  1_24 那张的内容宽 = 382 源 px，第 49 批的口径是屏上 123 px ⇒ 整段共用这一个比例。
CONTENT_SCALE = 123 / 382
CANVAS_W = round(UNION_W * CONTENT_SCALE)
CANVAS_H = round(UNION_H * CONTENT_SCALE)

#  1_24 内容中心相对并集框左沿的源 px 位置 → 画布内偏移 → 根节点补偿。
HOLD_CENTER_SRC_X = (1215 + 1597) / 2 - UNION_BOX[0]
HOLD_CENTER_CANVAS_X = HOLD_CENTER_SRC_X * CANVAS_W / UNION_W
PREFAB_POS_X = round(CANVAS_W / 2 - HOLD_CENTER_CANVAS_X, 1)

LAYER_UI_2D = 33554432   # 1 << 25


def _write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)


def _read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def _source_frame(name):
    """原图（1646×673）只在两处：tmp 缓存、以及改版前的 atlas/。"""
    for candidate in (os.path.join(SRC_CACHE, name), os.path.join(SET_DIR, 'atlas', name)):
        if os.path.isfile(candidate):
            return candidate
    raise RuntimeError(f'缺原图: {name}（找过 tmp/projectile_src 与 atlas/）')


def _frame_uuid(name):
    """沿用工程里已注册的 uuid：atlas/ → 根目录 → 新建。"""
    for candidate in (os.path.join(SET_DIR, 'atlas', name + '.meta'),
                      os.path.join(SET_DIR, name + '.meta'),
                      os.path.join(SRC_CACHE, name + '.meta')):
        if os.path.isfile(candidate):
            uuid = _read_json(candidate).get('uuid')
            if uuid:
                return uuid
    raise RuntimeError(f'缺 meta，无法沿用 uuid: {name}')


def build_frames():
    """统一框裁空白 + 等比缩到画布，写进 `<set>/` 根目录。"""
    os.makedirs(SET_DIR, exist_ok=True)
    for name in FRAMES:
        dst = os.path.join(SET_DIR, name)
        with Image.open(_source_frame(name)) as im:
            im = im.convert('RGBA').crop(UNION_BOX).resize((CANVAS_W, CANVAS_H), Image.LANCZOS)
            im.save(dst, 'PNG', optimize=True)
        _write_json(dst + '.meta', base.build_sprite_frame_meta(
            _frame_uuid(name), os.path.splitext(name)[0], CANVAS_W, CANVAS_H))
        print(f'[帧] {name} -> {CANVAS_W}x{CANVAS_H}')


def build_prefab():
    """单节点壳：UITransform + Sprite，没有 Animation（三段由视图按事件秒数换帧）。"""
    prefab_path = os.path.join(SET_DIR, f'{SET_NAME}.prefab')
    meta_path = prefab_path + '.meta'
    prefab_uuid = _read_json(meta_path)['uuid'] if os.path.isfile(meta_path) else None
    if not prefab_uuid:
        raise RuntimeError(f'缺 prefab meta，无法沿用 uuid: {meta_path}')

    def file_id(purpose):
        return hashlib.md5(f'{prefab_uuid}:{purpose}'.encode('utf-8')).hexdigest()[:20]

    hold_frame_uuid = _frame_uuid(HOLD_FRAME)
    config = [
        {
            '__type__': 'cc.Prefab',
            '_name': SET_NAME,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_native': '',
            'data': {'__id__': 1},
            'optimizationPolicy': 0,
            'persistent': False,
        },
        {
            '__type__': 'cc.Node',
            '_name': SET_NAME,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_parent': None,
            '_children': [],
            '_active': True,
            '_components': [{'__id__': 2}, {'__id__': 4}],
            '_prefab': {'__id__': 6},
            '_lpos': {'__type__': 'cc.Vec3', 'x': PREFAB_POS_X, 'y': 0, 'z': 0},
            '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
            '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
            '_mobility': 0,
            '_layer': LAYER_UI_2D,
            '_euler': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
            '_id': '',
        },
        {
            '__type__': 'cc.UITransform',
            '_name': '',
            '_objFlags': 0,
            '__editorExtras__': {},
            'node': {'__id__': 1},
            '_enabled': True,
            '__prefab': {'__id__': 3},
            '_contentSize': {'__type__': 'cc.Size', 'width': CANVAS_W, 'height': CANVAS_H},
            '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
            '_id': '',
        },
        {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id('uitransform')},
        {
            '__type__': 'cc.Sprite',
            '_name': '',
            '_objFlags': 0,
            '__editorExtras__': {},
            'node': {'__id__': 1},
            '_enabled': True,
            '__prefab': {'__id__': 5},
            '_customMaterial': None,
            '_srcBlendFactor': 2,
            '_dstBlendFactor': 4,
            '_color': {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255},
            '_spriteFrame': {
                '__uuid__': f'{hold_frame_uuid}@f9941',
                '__expectedType__': 'cc.SpriteFrame',
            },
            '_type': 0,
            '_fillType': 0,
            '_sizeMode': 0,
            '_fillCenter': {'__type__': 'cc.Vec2', 'x': 0, 'y': 0},
            '_fillStart': 0,
            '_fillRange': 0,
            '_isTrimmedMode': False,
            '_useGrayscale': False,
            '_atlas': None,
            '_id': '',
        },
        {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id('sprite')},
        {
            '__type__': 'cc.PrefabInfo',
            'root': {'__id__': 1},
            'asset': {'__id__': 0},
            'fileId': file_id('root'),
            'instance': None,
            'targetOverrides': None,
            'nestedPrefabInstanceRoots': None,
        },
    ]
    _write_json(prefab_path, config)
    _write_json(meta_path, {
        'ver': '1.1.50',
        'importer': 'prefab',
        'imported': True,
        'uuid': prefab_uuid,
        'files': ['.json'],
        'subMetas': {},
        'userData': {'syncNodeName': SET_NAME},
    })
    print(f'[prefab] {SET_NAME}.prefab  {CANVAS_W}x{CANVAS_H} scale=1 pos=({PREFAB_POS_X}, 0)'
          f' 首帧={os.path.splitext(HOLD_FRAME)[0]}')


def drop_legacy():
    """改版前的图集 / 单帧 clip 一律清掉：`.pac` 的 removeImageInBundle 会把帧移出 bundle。"""
    for name in ('atlas', 'anim'):
        path = os.path.join(SET_DIR, name)
        if os.path.isdir(path):
            shutil.rmtree(path)
            meta = path + '.meta'
            if os.path.isfile(meta):
                os.remove(meta)
            print(f'[清理] {name}/')
    #  1_35~1_37 之类不在本段的散图搬出 bundle（`removeImageInBundle` 管不到散图）。
    wanted = set(FRAMES)
    os.makedirs(SRC_CACHE, exist_ok=True)
    for entry in sorted(os.listdir(SET_DIR)):
        stem = entry[:-5] if entry.endswith('.meta') else entry
        if not stem.lower().endswith('.png') or stem in wanted:
            continue
        shutil.move(os.path.join(SET_DIR, entry), os.path.join(SRC_CACHE, entry))
        print(f'[缓存] {entry} -> tmp/projectile_src/{SET_NAME}/')


if __name__ == '__main__':
    build_frames()
    build_prefab()
    drop_legacy()
    print(f'\n完成。特效路径 = units/projectiles/{SET_NAME}/{SET_NAME}')
    print(f'画布 {CANVAS_W}x{CANVAS_H}（1_24 内容仍 123x141）、根节点 _lpos.x={PREFAB_POS_X}、'
          f'朝向偏移 180°（美术凸面 -X）')
