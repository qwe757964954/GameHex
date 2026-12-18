"""一次性生成巡逻宝箱 3/4 级序列帧特效的 prefab / anim / meta。

格式完全对齐 assets/resources/ui/territory/TerritoryCampfire.*（同一套 cc 序列化字段）。
帧数 30、sample 20 ⇒ _duration 1.5s、wrapMode 2（Loop）。
"""
import glob
import json
import os
import random
import string
import uuid

ROOT = 'D:/Alan/Project/POW/Demo3.8'
UI_DIR = os.path.join(ROOT, 'assets/resources/ui/territory')
PIC_DIR = os.path.join(ROOT, 'assets/resources/image/territory/effect_pic')

SIZE = 340          # 节点 contentSize（宝箱本体 192，光环外扩到此）
SAMPLE = 20         # 每秒帧数
ALPHABET = string.ascii_letters + string.digits


def file_id() -> str:
    return ''.join(random.choice(ALPHABET) for _ in range(22))


def frames_of(folder: str) -> list[str]:
    metas = sorted(glob.glob(os.path.join(PIC_DIR, folder, '*.png.meta')))
    out = []
    for path in metas:
        meta = json.load(open(path, encoding='utf-8'))
        out.append(meta['uuid'] + '@f9941')
    return out


def write_meta(path: str, ver: str, importer: str, asset_uuid: str, files: list[str], user_data: dict) -> None:
    meta = {
        'ver': ver,
        'importer': importer,
        'imported': True,
        'uuid': asset_uuid,
        'files': files,
        'subMetas': {},
        'userData': user_data,
    }
    with open(path, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(meta, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def build(node_name: str, frames: list[str]) -> None:
    anim_uuid = str(uuid.uuid4())
    prefab_uuid = str(uuid.uuid4())
    duration = len(frames) / SAMPLE
    times = [round(index / SAMPLE, 6) for index in range(len(frames))]

    anim = {
        '__type__': 'cc.AnimationClip',
        '_name': node_name,
        '_objFlags': 0,
        '_native': '',
        'sample': SAMPLE,
        'speed': 1,
        'wrapMode': 2,
        'events': [],
        '_duration': duration,
        '_keys': [],
        '_stepness': 0,
        'curveDatas': {},
        '_curves': [],
        '_commonTargets': [],
        '_hash': 0,
        '_tracks': [{
            '__type__': 'cc.animation.ObjectTrack',
            '_binding': {
                '__type__': 'cc.animation.TrackBinding',
                'path': {
                    '__type__': 'cc.animation.TrackPath',
                    '_paths': [
                        {'__type__': 'cc.animation.ComponentPath', 'component': 'cc.Sprite'},
                        'spriteFrame',
                    ],
                },
                'proxy': None,
            },
            '_channel': {
                '__type__': 'cc.animation.Channel',
                '_curve': {
                    '__type__': 'cc.ObjectCurve',
                    '_times': times,
                    '_values': [{'__uuid__': frame} for frame in frames],
                },
            },
        }],
    }

    prefab = [
        {
            '__type__': 'cc.Prefab',
            '_name': node_name,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_native': '',
            'data': {'__id__': 1},
            'optimizationPolicy': 0,
            'persistent': False,
        },
        {
            '__type__': 'cc.Node',
            '_name': node_name,
            '_objFlags': 0,
            '__editorExtras__': {},
            '_parent': None,
            '_children': [],
            '_active': True,
            '_components': [{'__id__': 2}, {'__id__': 4}, {'__id__': 6}],
            '_prefab': {'__id__': 8},
            '_lpos': {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0},
            '_lrot': {'__type__': 'cc.Quat', 'x': 0, 'y': 0, 'z': 0, 'w': 1},
            '_lscale': {'__type__': 'cc.Vec3', 'x': 1, 'y': 1, 'z': 1},
            '_mobility': 0,
            '_layer': 33554432,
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
            '_contentSize': {'__type__': 'cc.Size', 'width': float(SIZE), 'height': float(SIZE)},
            '_anchorPoint': {'__type__': 'cc.Vec2', 'x': 0.5, 'y': 0.5},
            '_id': '',
        },
        {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id()},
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
            '_spriteFrame': {'__uuid__': frames[0], '__expectedType__': 'cc.SpriteFrame'},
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
        {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id()},
        {
            '__type__': 'cc.Animation',
            '_name': '',
            '_objFlags': 0,
            '__editorExtras__': {},
            'node': {'__id__': 1},
            '_enabled': True,
            '__prefab': {'__id__': 7},
            'playOnLoad': True,
            '_clips': [{'__uuid__': anim_uuid, '__expectedType__': 'cc.AnimationClip'}],
            '_defaultClip': {'__uuid__': anim_uuid, '__expectedType__': 'cc.AnimationClip'},
            '_id': '',
        },
        {'__type__': 'cc.CompPrefabInfo', 'fileId': file_id()},
        {
            '__type__': 'cc.PrefabInfo',
            'root': {'__id__': 1},
            'asset': {'__id__': 0},
            'fileId': file_id(),
            'instance': None,
            'targetOverrides': None,
            'nestedPrefabInstanceRoots': None,
        },
    ]

    prefab_path = os.path.join(UI_DIR, node_name + '.prefab')
    anim_path = os.path.join(UI_DIR, node_name + '.anim')
    with open(anim_path, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(anim, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    with open(prefab_path, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(prefab, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    write_meta(anim_path + '.meta', '2.0.4', 'animation-clip', anim_uuid, ['.bin'], {'name': node_name})
    write_meta(prefab_path + '.meta', '1.1.50', 'prefab', prefab_uuid, ['.json'], {'syncNodeName': node_name})
    print(node_name, 'frames', len(frames), 'duration', duration, 'anim', anim_uuid, 'prefab', prefab_uuid)


random.seed(20251203)
build('TerritoryMonsterBoxAuraLv3', frames_of('aura_purple'))
build('TerritoryMonsterBoxAuraLv4', frames_of('aura_gold'))
