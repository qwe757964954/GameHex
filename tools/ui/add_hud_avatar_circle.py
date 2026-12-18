#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""给战斗内「圆盘 + 头像」两处（HUD 玩家行、排行榜行）的 HeadIcon 补 CircleAvatar 组件。

背景：`zcA 88/74` 的尺寸口径是对的（与击杀/神器/传说 banner 同源），但 banner 的 `Head` 节点挂了
`CircleAvatar`（圆裁 shader），HUD 行与排行行漏挂 ⇒ 玩家头像按方图整块铺在圆盘上，四角溢出圆环。

幂等：已挂过 CircleAvatar 的节点跳过。组件参数与 banner 保持一致（radius 0.5 / feather 0.4 / cover）。

用法：python tools/ui/add_hud_avatar_circle.py [--check]
"""

import json
import os
import random
import shutil
import string
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPT_META = os.path.join(ROOT, 'assets/script/engine/CircleAvatar.ts.meta')
BAK_DIR = os.path.join(ROOT, 'tmp/prefab-bak')

TARGETS = [
    'assets/bundles/battle/ui/ZCGameHudPlayerRow.prefab',
    'assets/bundles/battle/ui/ZCGameRankRow.prefab',
]

# 与 ZCGameKillBanner.prefab / ZCGameArtifactBanner.prefab / ZCGameLegendBanner.prefab 的 Head 同值。
COMPONENT_PROPS = {'radius': 0.5, 'feather': 0.4, 'cover': True}

FILE_ID_ALPHABET = string.ascii_letters + string.digits + '+/'


REFERENCE_PREFAB = 'assets/bundles/battle/ui/ZCGameKillBanner.prefab'


def load_script_uuid():
    with open(SCRIPT_META, encoding='utf-8') as fp:
        return json.load(fp)['uuid']


def comp_type_id(_uuid):
    """压缩 uuid 的映射规则由编辑器内部实现，这里不自行推导 —— 直接从已挂好的击杀 banner prefab 里抄。"""
    with open(os.path.join(ROOT, REFERENCE_PREFAB), encoding='utf-8') as fp:
        doc = json.load(fp)
    for obj in doc:
        type_id = obj.get('__type__')
        if isinstance(type_id, str) and set(obj) >= {'radius', 'feather', 'cover'}:
            return type_id
    raise RuntimeError('在 %s 里没找到 CircleAvatar 组件' % REFERENCE_PREFAB)


def new_file_id(existing):
    while True:
        fid = ''.join(random.choice(FILE_ID_ALPHABET) for _ in range(22))
        if fid not in existing:
            existing.add(fid)
            return fid


def node_name_of(doc, node):
    return node.get('_name') or ''


def find_head_nodes(doc):
    """返回所有名为 HeadIcon、且父节点名为 HeadFrame 的节点下标。"""
    parents = {}
    for i, obj in enumerate(doc):
        if obj.get('__type__') == 'cc.Node':
            parents[i] = obj
    hits = []
    for i, obj in enumerate(doc):
        if obj.get('__type__') != 'cc.Node' or node_name_of(doc, obj) != 'HeadIcon':
            continue
        parent = obj.get('_parent')
        if not isinstance(parent, dict):
            continue
        parent_node = doc[parent['__id__']]
        if node_name_of(doc, parent_node) != 'HeadFrame':
            continue
        hits.append(i)
    return hits


def patch(path, type_id):
    abspath = os.path.join(ROOT, path)
    with open(abspath, encoding='utf-8') as fp:
        raw = fp.read()
    doc = json.loads(raw)

    targets = find_head_nodes(doc)
    if not targets:
        return path, 'skip: no HeadIcon/HeadFrame', False

    existing_ids = set()
    for obj in doc:
        if isinstance(obj.get('fileId'), str):
            existing_ids.add(obj['fileId'])
    for obj in doc:
        if isinstance(obj.get('_id'), str) and obj['_id']:
            existing_ids.add(obj['_id'])

    changed = False
    for node_index in targets:
        node = doc[node_index]
        comps = node.setdefault('_components', [])
        already = any(doc[comp['__id__']].get('__type__') == type_id for comp in comps)
        if already:
            print('  [skip] node %d already has CircleAvatar' % node_index)
            continue

        info_index = len(doc)
        doc.append({'__type__': 'cc.CompPrefabInfo', 'fileId': new_file_id(existing_ids)})
        comp_index = len(doc)
        component = {'__type__': type_id, '_name': '', '_objFlags': 0, '__editorExtras__': {}}
        component['_enabled'] = True
        component.update(COMPONENT_PROPS)
        component['_id'] = ''
        component['node'] = {'__id__': node_index}
        component['__prefab'] = {'__id__': info_index}
        doc.append(component)
        comps.append({'__id__': comp_index})
        changed = True
        print('  [add] node %d (%s) -> comp %d / info %d' % (node_index, node.get('_name'), comp_index, info_index))

    if not changed:
        return path, 'skip: nothing to add', False

    text = json.dumps(doc, ensure_ascii=False, indent=2)
    # 保持编辑器同样的文本形状：2 空格缩进、中文不转义、文件末尾不带换行。
    with open(abspath, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(text)
    return path, 'patched (%d node)' % len(targets), True


def main():
    check_only = '--check' in sys.argv
    uuid = load_script_uuid()
    type_id = comp_type_id(uuid)
    print('CircleAvatar uuid=%s -> __type__=%s' % (uuid, type_id))
    if check_only:
        for path in TARGETS:
            with open(os.path.join(ROOT, path), encoding='utf-8') as fp:
                doc = json.load(fp)
            hits = find_head_nodes(doc)
            for i in hits:
                has = any(doc[c['__id__']].get('__type__') == type_id for c in doc[i]['_components'])
                print('%s node %d CircleAvatar=%s' % (path, i, has))
        return 0

    os.makedirs(BAK_DIR, exist_ok=True)
    stamp = time.strftime('%Y%m%d%H%M%S')
    for path in TARGETS:
        abspath = os.path.join(ROOT, path)
        shutil.copy2(abspath, os.path.join(BAK_DIR, os.path.basename(path) + '.bak-' + stamp))
        name, msg, changed = patch(path, type_id)
        print('%s -> %s' % (name, msg))
    return 0


if __name__ == '__main__':
    sys.exit(main())
