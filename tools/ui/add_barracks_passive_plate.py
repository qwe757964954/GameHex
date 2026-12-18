# -*- coding: utf-8 -*-
"""兵营信息面板技能格：给「被动」补蓝色药丸底框，并撤掉「N 级解锁」提示（幂等）。

需求（2026-12-08）：

1. 「被动」缺蓝色底框 —— 与卡牌详情同一张药丸底图（`barracks_skill_kind.png`，源自
   `carddetail/upgrade/frame_s_01.png`）。做法是把原 `Passive` 文案收进一个新容器
   `PassiveTag`，容器下先放 `Plate`（Sprite）再放文案，`passiveNode` 改指容器 ——
   这样视图只管容器的显隐，底框自然跟着走，视图代码不需要多一个字段。
2. 「N 级解锁」只保留在卡牌详情：兵营面板里删掉 `Unlock` 节点与 `unlockLabel` 绑定。

规则：
- 每个 `Skill0..3` 结构一致：`PassiveTag`(52×25 @0,-34) → `Plate`(Sprite 52×25) + `Passive`(Label)。
- 已存在 `PassiveTag` 则只校验，不重复插入（`--check` 仅报告差异）。

用法：
    python tools/ui/add_barracks_passive_plate.py [--check]
"""
import base64
import copy
import json
import os
import shutil
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PREFAB = os.path.join(ROOT, 'assets/bundles/battle/ui/ZCBarracksInfo.prefab')
BACKUP_DIR = os.path.join(ROOT, 'tmp/prefab-bak')
SKILL_ITEM_TYPE = '4274efHzMdCgqWUmebhApR4'
SKILL_NAMES = ('Skill0', 'Skill1', 'Skill2', 'Skill3')
# 蓝药丸底图（`barracks_skill_kind.png`，与卡牌详情 `frame_s_01` 同一张，复制进战斗包避免跨 bundle 依赖）。
PLATE_FRAME = '725c3ca7-b196-4d41-af87-5a610bf3bd6f@f9941'
TAG_Y = -34
TAG_SIZE = (52, 25)
# 药丸是蓝底，字必须白（卡牌详情 `SkillKind` 同款）：原来的青色压蓝几乎看不见。
LABEL_COLOR = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}


def file_id() -> str:
    return base64.b64encode(os.urandom(16)).decode().replace('+', 'A').replace('/', 'B')[:22]


def p(text: str) -> None:
    print(text)


def remove_objects(objects, dead):
    """删掉一批对象并把所有 `__id__` 引用重编号（引用断链直接抛 KeyError，不静默留坑）。"""
    dead = set(dead)
    mapping = {}
    kept = []
    for index, item in enumerate(objects):
        if index in dead:
            continue
        mapping[index] = len(kept)
        kept.append(item)

    def remap(value):
        if isinstance(value, dict):
            for key, inner in list(value.items()):
                if key == '__id__' and isinstance(inner, int):
                    value[key] = mapping[inner]
                else:
                    remap(inner)
        elif isinstance(value, list):
            for inner in value:
                remap(inner)

    for item in kept:
        remap(item)
    return kept


def drop_unlock_nodes(objects, skill_id, component):
    """删掉技能格下的 `Unlock` 文案节点，并清掉组件的 `unlockLabel` 绑定。返回删除的对象数。"""
    component.pop('unlockLabel', None)
    unlock_ids = [
        ref['__id__'] for ref in objects[skill_id].get('_children') or []
        if objects[ref['__id__']].get('_name') == 'Unlock'
    ]
    if not unlock_ids:
        return 0
    dead = set()
    for node_id in unlock_ids:
        dead.add(node_id)
        dead.add(objects[node_id]['_prefab']['__id__'])
        for ref in objects[node_id].get('_components') or []:
            dead.add(ref['__id__'])
            prefab_ref = objects[ref['__id__']].get('__prefab')
            if prefab_ref:
                dead.add(prefab_ref['__id__'])
    objects[skill_id]['_children'] = [
        ref for ref in objects[skill_id].get('_children') or [] if ref['__id__'] not in unlock_ids
    ]
    kept = remove_objects(objects, dead)
    objects[:] = kept
    return len(dead)


def label_of(objects, node_id):
    for ref in objects[node_id].get('_components') or []:
        component = objects[ref['__id__']]
        if component.get('__type__') == 'cc.Label':
            return component
    return None


def ensure_passive_tag(objects, skill_id):
    """把 `Passive` 文案收进 `PassiveTag` 容器，并在其下铺一层蓝药丸底图。返回 (tag 节点 id, 是否新增)。"""
    passive_id = None
    tag_id = None
    for ref in objects[skill_id].get('_children') or []:
        child = objects[ref['__id__']]
        if child.get('_name') == 'PassiveTag':
            tag_id = ref['__id__']
        elif child.get('_name') == 'Passive':
            passive_id = ref['__id__']
    if tag_id is not None:
        # 已经收进容器：只把文案颜色对齐成药丸上的白字。
        for ref in objects[tag_id].get('_children') or []:
            if objects[ref['__id__']].get('_name') == 'Passive':
                label = label_of(objects, ref['__id__'])
                if label is not None and label.get('_color') != LABEL_COLOR:
                    label['_color'] = dict(LABEL_COLOR)
        return tag_id, False
    if passive_id is None:
        raise SystemExit('FAIL %s 找不到 Passive 文案节点' % objects[skill_id].get('_name'))

    template_id = None
    for ref in objects[skill_id].get('_children') or []:
        if objects[ref['__id__']].get('_name') == 'EmptyFrame':
            template_id = ref['__id__']
            break
    if template_id is None:
        raise SystemExit('FAIL %s 找不到 EmptyFrame 模板' % objects[skill_id].get('_name'))

    template = objects[template_id]
    ut_template_id = next(ref['__id__'] for ref in template['_components']
                          if objects[ref['__id__']].get('__type__') == 'cc.UITransform')
    sprite_template_id = next(ref['__id__'] for ref in template['_components']
                              if objects[ref['__id__']].get('__type__') == 'cc.Sprite')
    ut_template = objects[ut_template_id]
    sprite_template = objects[sprite_template_id]

    base = len(objects)
    (tag_node_id, tag_ut_id, tag_ut_prefab_id, tag_prefab_id,
     plate_node_id, plate_ut_id, plate_ut_prefab_id, plate_sprite_id, plate_sprite_prefab_id,
     plate_prefab_id) = range(base, base + 10)

    tag_node = copy.deepcopy(template)
    tag_node['_name'] = 'PassiveTag'
    tag_node['_active'] = True
    tag_node['_parent'] = {'__id__': skill_id}
    tag_node['_children'] = [{'__id__': plate_node_id}]
    tag_node['_components'] = [{'__id__': tag_ut_id}]
    tag_node['_prefab'] = {'__id__': tag_prefab_id}
    tag_node['_lpos'] = {'__type__': 'cc.Vec3', 'x': 0, 'y': TAG_Y, 'z': 0}

    tag_ut = copy.deepcopy(ut_template)
    tag_ut['node'] = {'__id__': tag_node_id}
    tag_ut['__prefab'] = {'__id__': tag_ut_prefab_id}
    tag_ut['_contentSize'] = {'__type__': 'cc.Size', 'width': TAG_SIZE[0], 'height': TAG_SIZE[1]}
    tag_ut_prefab = copy.deepcopy(objects[ut_template['__prefab']['__id__']])
    tag_ut_prefab['fileId'] = file_id()

    plate_node = copy.deepcopy(template)
    plate_node['_name'] = 'Plate'
    plate_node['_active'] = True
    plate_node['_parent'] = {'__id__': tag_node_id}
    plate_node['_children'] = []
    plate_node['_components'] = [{'__id__': plate_ut_id}, {'__id__': plate_sprite_id}]
    plate_node['_prefab'] = {'__id__': plate_prefab_id}
    plate_node['_lpos'] = {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0}

    plate_ut = copy.deepcopy(ut_template)
    plate_ut['node'] = {'__id__': plate_node_id}
    plate_ut['__prefab'] = {'__id__': plate_ut_prefab_id}
    plate_ut['_contentSize'] = {'__type__': 'cc.Size', 'width': TAG_SIZE[0], 'height': TAG_SIZE[1]}
    plate_ut_prefab = copy.deepcopy(objects[ut_template['__prefab']['__id__']])
    plate_ut_prefab['fileId'] = file_id()

    plate_sprite = copy.deepcopy(sprite_template)
    plate_sprite['node'] = {'__id__': plate_node_id}
    plate_sprite['__prefab'] = {'__id__': plate_sprite_prefab_id}
    plate_sprite['_spriteFrame'] = {'__uuid__': PLATE_FRAME, '__expectedType__': 'cc.SpriteFrame'}
    plate_sprite['_type'] = 0
    plate_sprite['_sizeMode'] = 0
    plate_sprite['_color'] = {'__type__': 'cc.Color', 'r': 255, 'g': 255, 'b': 255, 'a': 255}
    plate_sprite_prefab = copy.deepcopy(objects[sprite_template['__prefab']['__id__']])
    plate_sprite_prefab['fileId'] = file_id()

    plate_prefab = copy.deepcopy(objects[template['_prefab']['__id__']])
    plate_prefab['fileId'] = file_id()
    tag_prefab = copy.deepcopy(plate_prefab)
    tag_prefab['fileId'] = file_id()

    objects.extend([tag_node, tag_ut, tag_ut_prefab, tag_prefab,
                    plate_node, plate_ut, plate_ut_prefab, plate_sprite, plate_sprite_prefab,
                    plate_prefab])

    # 文案收进容器、居中；容器占原文案在技能格子节点里的位置（绘制序不变）。
    objects[passive_id]['_parent'] = {'__id__': tag_node_id}
    objects[passive_id]['_lpos'] = {'__type__': 'cc.Vec3', 'x': 0, 'y': 0, 'z': 0}
    objects[tag_node_id]['_children'].append({'__id__': passive_id})
    label = label_of(objects, passive_id)
    if label is not None:
        label['_color'] = dict(LABEL_COLOR)
    children = objects[skill_id]['_children']
    for index, ref in enumerate(children):
        if ref['__id__'] == passive_id:
            children[index] = {'__id__': tag_node_id}
            break
    return tag_node_id, True


def main() -> int:
    check_only = '--check' in sys.argv
    objects = json.load(open(PREFAB, encoding='utf-8'))

    skill_ids = {}
    for index, item in enumerate(objects):
        if item.get('__type__') == 'cc.Node' and item.get('_name') in SKILL_NAMES:
            skill_ids[item['_name']] = index
    missing = [name for name in SKILL_NAMES if name not in skill_ids]
    if missing:
        p('FAIL 缺少技能格节点：%s' % missing)
        return 1

    changed = 0
    for name in SKILL_NAMES:
        skill_id = skill_ids[name]
        component = next((item for item in objects
                          if item.get('__type__') == SKILL_ITEM_TYPE
                          and (item.get('node') or {}).get('__id__') == skill_id), None)
        if component is None:
            p('FAIL %s 没有 ZCBarracksSkillItemView 组件' % name)
            return 1

        dropped = 0
        if not check_only:
            dropped = drop_unlock_nodes(objects, skill_id, component)
        elif any(objects[ref['__id__']].get('_name') == 'Unlock'
                 for ref in objects[skill_id].get('_children') or []):
            dropped = 1
        if 'unlockLabel' in component:
            dropped = max(dropped, 1)
            if not check_only:
                component.pop('unlockLabel', None)

        if check_only:
            has_tag = any(objects[ref['__id__']].get('_name') == 'PassiveTag'
                          for ref in objects[skill_id].get('_children') or [])
            p('%s：Unlock=%s PassiveTag=%s' % (name, '有（待删）' if dropped else '无',
                                              '有' if has_tag else '缺'))
            changed += dropped + (0 if has_tag else 1)
            continue

        # 刷新列表里的节点下标：删对象后重编号，前面的 skill_ids 需要重算。
        skill_ids = {item['_name']: i for i, item in enumerate(objects)
                     if item.get('__type__') == 'cc.Node' and item.get('_name') in SKILL_NAMES}
        skill_id = skill_ids[name]
        component = next(item for item in objects
                         if item.get('__type__') == SKILL_ITEM_TYPE
                         and (item.get('node') or {}).get('__id__') == skill_id)
        tag_id, created = ensure_passive_tag(objects, skill_id)
        component['passiveNode'] = {'__id__': tag_id}
        changed += dropped + (1 if created else 0)
        p('%s：删除 Unlock %d 个对象，PassiveTag=%s（%s）' % (
            name, dropped, tag_id, '新建' if created else '已有'))

    if check_only:
        p('check 完成，待修 %d 处' % changed)
        return 0 if changed == 0 else 2

    if changed == 0:
        p('无需修改')
        return 0

    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = time.strftime('%Y%m%d%H%M%S')
    shutil.copy2(PREFAB, os.path.join(BACKUP_DIR, 'ZCBarracksInfo.prefab.bak-%s' % stamp))
    with open(PREFAB, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(objects, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    p('已写回 %s（备份 tmp/prefab-bak/ZCBarracksInfo.prefab.bak-%s）' % (PREFAB, stamp))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
