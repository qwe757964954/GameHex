# -*- coding: utf-8 -*-
"""风炮菇 / 水手菇的子弹与命中：散图 -> 图集 + 序列帧动画 + 统一格式 Prefab（第 59 批）。

## 需求（2026-11-27）

> 「风炮菇的子弹更换成【风炮菇_子弹】，子弹飞行过程中播放循环动画，且子弹带三角形拖尾
>  （白色拖尾），子弹打中目标命中效果使用【风炮菇_子弹命中】。
>  水手菇的子弹更换成【水手菇_子弹】，子弹飞行过程中播放循环动画，且子弹带三角形拖尾
>  （蓝色拖尾），子弹打中目标命中效果使用【水手菇_子弹命中】。制作格式统一的预制。」

四个 Set 一起做，结构与 `冰法师通用子弹` / `战士通用剑气` / `玉米射手_普攻` 完全同构：

    <set>/atlas/<帧>.png + <set>/atlas/<set>.pac     auto-atlas 自动图集
    <set>/anim/<set>-loop|once.anim                  序列帧动画（弹体循环 / 命中一次性）
    <set>/<set>.prefab                               战斗特效 Prefab（两级：根 + offset）

| Set | 用在哪 | 帧 | 采样 | wrap |
| :-- | :-- | :-- | --: | --: |
| `风炮菇_子弹` | 68013 风炮菇普攻 30401 的弹体 | `vfx_bullet_blue_01-idle_00..11`（12） | 12 | 2 Loop |
| `风炮菇_子弹命中` | 同上，打中目标那一下 | `vfx_bullet_blue_01-hit_00..11`（12） | 28 | 1 Normal |
| `水手菇_子弹` | 68011 水手菇普攻 30261 的弹体 | `vfx_bullet_frog_01-idle_0..5`（6） | 12 | 2 Loop |
| `水手菇_子弹命中` | 同上，打中目标那一下 | `vfx_bullet_frog_01-hit_02..11`（10） | 24 | 1 Normal |

## 🔴 朝向：素材正前方就是 **+X**，`facingOffsetDegrees` 一律 0

- `水手菇_子弹` 一眼可辨：**圆头在右、小水滴尾在左** ⇒ 朝 +X，拖尾从 -X 接上去正好
  （用户给的示意就是「蓝色拖尾在左、红箭头朝右」）。
- `风炮菇_子弹` 是一团圆头的气团，四边等宽、没有尖端 ⇒ 朝哪边都不违和，取 +X 与全批一致。

所以 `ZCEffectCatalog` 里这两条**不写 `flight`**；实机若看是倒着飞，改目录那条 spec，
**不要**回头转 prefab（本脚本会整份覆盖）。

## 尺寸口径：与「卡牌常用子弹」同一套（等效直径 33.6 / 长边封顶 67.2）

用户口径只说「制作格式统一的预制」，没说改大小，所以弹体沿用第 57/58 批那套观感：

| Set | 源并集框 | 画布（= 并集，不放大） | 缩放 | 屏上 |
| :-- | :-- | :-- | --: | :-- |
| 风炮菇_子弹 | 116×130 | 116×130 | 0.274 | **31.8×35.6** |
| 水手菇_子弹 | 153×82 | 153×82 | 0.300 | **45.9×24.6** |
| 风炮菇_子弹命中 | 303×355 | 303×355 | 0.282 | **85×100** |
| 水手菇_子弹命中 | 247×289 | 247×289 | 0.346 | **85×100** |

  · 弹体：`min(33.6/√(w·h), 67.2/max(w,h))` —— 与 `build_card_bullet_fx.py` 同一个公式，
    所以这四颗和七颗卡牌子弹看上去一样大；
  · 命中：长边归一到 **100 屏上 px**（参照既有命中：磁电菇 62×80 / 冰法师 88×128 /
    雷弹 183×175），比弹体大一圈，炸开才有层次；
  · **画布取并集框原尺寸、不做 256 放大** —— 源图本来就小，放大只涨图集体积不涨清晰度。

## 🔴 命中的采样必须抬高：命中事件只活 0.35s

`ZCAttackResolutionSystem.pushImpactEffect` 把命中事件的 `durationSeconds` 写死 **0.35s**
（「不要长到盖住下一次普攻」）。按 12fps 播 12 帧要 1.0s ⇒ 只看得见 4 帧，像闪了一下。

所以两份命中把采样抬到「整段刚好 ≈ 0.4s」：风炮菇 12 帧 @28 = **0.429s**、
水手菇 10 帧 @24 = **0.417s**。这是既有口径，不是新发明 ——
`镭射飞龙_导弹技能命中` 就是 12 帧 @26 = 0.462s。

弹体不要跟着抬：它是循环的，12 帧 @12fps = 1.0s、6 帧 @12fps = 0.5s，
弹道飞一段能看到完整两三轮呼吸感，快了就成了频闪。

拖尾**不进 prefab**：它由 `ZCEffectCatalog.ZC_EFFECT_TRAIL_SPECS` 按路径登记、视图用
`Graphics` 画在宿主节点上。四条都不写 spec 的 `nodeScale` ⇒ 宿主 scale = 1
⇒ 拖尾数字的「本地 px」就是「屏上 px」，与那七颗共用同一组长度/收缩曲线。

可重入：已存在的 .png / .pac / .anim 一律跳过，只有 prefab 每次重写（结构是确定的）。

用法：`python tools/fx/build_mushroom_bullet_fx.py`
"""

import json
import os
import shutil

from PIL import Image

import build_dart_attack_fx as base

#  结构模板：两级节点（根 + offset），与全工程 40+ 个投射物特效同构。
base.PREFAB_TEMPLATE = '玉米射手_普攻'
base.PREFAB_POS = (0.0, 0.0)     # 投射物不抬高，锚点由事件坐标给
base.PREFAB_COLOR = None          # 不染色

SETS = [
    {
        'name': '风炮菇_子弹',
        'frames': [f'vfx_bullet_blue_01-idle_{i:02d}.png' for i in range(12)],
        'union': (2, 1, 118, 131),
        'scale': 0.274,
        'sample': 12,
        'wrap': 2,               # Loop：飞行中一直转
        'clip': '-loop',
        'screen': '31.8×35.6',
    },
    {
        'name': '风炮菇_子弹命中',
        'frames': [f'vfx_bullet_blue_01-hit_{i:02d}.png' for i in range(12)],
        'union': (1, 0, 304, 355),
        'scale': 0.282,
        'sample': 28,
        'wrap': 1,               # Normal：一次性，播完停在末帧
        'clip': '-once',
        'screen': '85×100',
    },
    {
        'name': '水手菇_子弹',
        'frames': [f'vfx_bullet_frog_01-idle_{i}.png' for i in range(6)],
        'union': (3, 2, 156, 84),
        'scale': 0.300,
        'sample': 12,
        'wrap': 2,
        'clip': '-loop',
        'screen': '45.9×24.6',
    },
    {
        'name': '水手菇_子弹命中',
        'frames': [f'vfx_bullet_frog_01-hit_{i:02d}.png' for i in range(2, 12)],
        'union': (2, 3, 249, 292),
        'scale': 0.346,
        'sample': 24,
        'wrap': 1,
        'clip': '-once',
        'screen': '85×100',
    },
]


def canvas_of(union):
    """画布 = 并集框本身（源图不放大）。"""
    return union[2] - union[0], union[3] - union[1]


def prepare_frames(spec, atlas_dir, canvas_w, canvas_h):
    """按**并集框**裁掉画布空白后写进 `atlas/`，并把源图搬到 `tmp/` 之外。

    逐帧各自裁会让每帧内容大小不同 ⇒ 播放时主体一跳一跳；按并集框裁，
    所有帧共用同一套裁切与尺寸，主体才稳。源图搬走后不留在 bundle 里被打包
    （图集已经有了），原始尺寸仍留在 `tmp/projectile_src/<set>/` 可重跑。
    """
    set_dir = os.path.join(base.PROJECTILES_DIR, spec['name'])
    os.makedirs(atlas_dir, exist_ok=True)
    src_cache = os.path.join(base.ROOT, 'tmp', 'projectile_src', spec['name'])
    for name in spec['frames']:
        dst = os.path.join(atlas_dir, name)
        dst_meta = dst + '.meta'
        src = os.path.join(set_dir, name)
        if not os.path.isfile(dst):
            if not os.path.isfile(src):
                raise RuntimeError(f'缺帧: {src}')
            with Image.open(src) as im:
                im = im.convert('RGBA').crop(spec['union']).resize((canvas_w, canvas_h), Image.LANCZOS)
                im.save(dst, 'PNG', optimize=True)
            print(f"  [裁] {name} -> {canvas_w}x{canvas_h}")
        #  meta 一律重写成「整帧不裁剪的 sprite-frame」（trimType: none）
        old_uuid = None
        if os.path.isfile(dst_meta):
            with open(dst_meta, encoding='utf-8') as handle:
                old_uuid = json.load(handle).get('uuid')
        if not old_uuid and os.path.isfile(src + '.meta'):
            with open(src + '.meta', encoding='utf-8') as handle:
                old_uuid = json.load(handle).get('uuid')
        base.write_json(dst_meta, base.build_sprite_frame_meta(
            old_uuid or base.new_uuid(), os.path.splitext(name)[0], canvas_w, canvas_h))
        for stale in (src, src + '.meta'):
            if os.path.isfile(stale):
                os.makedirs(src_cache, exist_ok=True)
                shutil.move(stale, os.path.join(src_cache, os.path.basename(stale)))


def build_set(spec):
    name = spec['name']
    set_dir = os.path.join(base.PROJECTILES_DIR, name)
    if not os.path.isdir(set_dir):
        raise RuntimeError(f'目录不存在: {set_dir}')
    atlas_dir = os.path.join(set_dir, 'atlas')
    anim_dir = os.path.join(set_dir, 'anim')
    os.makedirs(anim_dir, exist_ok=True)
    for folder in (atlas_dir, anim_dir):
        meta_path = folder + '.meta'
        if not os.path.isfile(meta_path):
            base.write_json(meta_path, base.build_dir_meta(base.new_uuid()))

    canvas_w, canvas_h = canvas_of(spec['union'])
    prepare_frames(spec, atlas_dir, canvas_w, canvas_h)

    #  图集
    pac_path = os.path.join(atlas_dir, f'{name}.pac')
    if not os.path.isfile(pac_path):
        pac, pac_meta = base.build_pac(base.existing_uuid(pac_path + '.meta'))
        base.write_json(pac_path, pac)
        base.write_json(pac_path + '.meta', pac_meta)
        print(f'  [pac] atlas/{name}.pac')
    else:
        print('  [跳过] 已存在 pac')

    #  动画：靠模块级常量控制采样与循环位（`build_loop_anim` 读的是它们）
    base.SAMPLE = spec['sample']
    base.WRAP_LOOP = spec['wrap']
    clip_name = f"{name}{spec['clip']}"
    anim_path = os.path.join(anim_dir, f'{clip_name}.anim')
    if not os.path.isfile(anim_path):
        uuids = [f"{base.frame_uuid(atlas_dir, frame)}@f9941" for frame in spec['frames']]
        clip, anim_meta = base.build_loop_anim(clip_name, uuids, base.existing_uuid(anim_path + '.meta'))
        base.write_json(anim_path, clip)
        base.write_json(anim_path + '.meta', anim_meta)
        print(f"  [anim] anim/{clip_name}.anim  sample={spec['sample']} "
              f"frames={len(spec['frames'])} dur={clip['_duration']:.3f}s wrap={spec['wrap']}")
    else:
        print('  [跳过] 已存在 anim')

    #  prefab 每次重写（内容确定，重跑只是刷成模板口径）
    prefab_path = os.path.join(set_dir, f'{name}.prefab')
    with open(anim_path + '.meta', encoding='utf-8') as handle:
        anim_uuid = json.load(handle)['uuid']
    first_uuid = base.frame_uuid(atlas_dir, spec['frames'][0])
    prefab_uuid = base.existing_uuid(prefab_path + '.meta')
    base.PREFAB_SCALE = spec['scale']
    prefab = base.build_prefab(name, first_uuid, canvas_w, canvas_h, anim_uuid, prefab_uuid)
    base.write_json(prefab_path, prefab)
    base.write_json(prefab_path + '.meta', {
        'ver': '1.1.50',
        'importer': 'prefab',
        'imported': True,
        'uuid': prefab_uuid,
        'files': ['.json'],
        'subMetas': {},
        'userData': {'syncNodeName': name},
    })
    print(f"  [prefab] {name}.prefab  {canvas_w}x{canvas_h} scale={spec['scale']} 屏上 {spec['screen']}")


def main():
    for spec in SETS:
        print(f"\n===== {spec['name']} =====")
        build_set(spec)
    print('\n完成。特效路径：')
    for spec in SETS:
        print(f"  units/projectiles/{spec['name']}/{spec['name']}")
    print('\n朝向：素材正前方 +X ⇒ 目录 spec 不写 flight（facingOffsetDegrees 缺省 0）。')


if __name__ == '__main__':
    main()
