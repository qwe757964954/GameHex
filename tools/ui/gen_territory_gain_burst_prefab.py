# -*- coding: utf-8 -*-
"""生成「领地格心喷发」的粒子 prefab（`ui/territory/TerritoryGainBurst`）。

运行时 `TerritoryGainBurst` 只绑定 prefab 里预挂的 12 颗 `Sprite` + `UIOpacity`，
逐帧写位置 / 缩放 / 角度 / 透明度；节点与组件都不再由代码创建。

用法：`python tools/ui/gen_territory_gain_burst_prefab.py`
（幂等：每次都整份重写 prefab / meta）

## 节点树

```
TerritoryGainBurst        64×64  inactive（一次喷发一个实例，池化复用）
└── GainBurstParticle_0..11  64×64  inactive
    ├── cc.Sprite          CUSTOM + trim=false + 无图（图由 play() 注入）
    └── cc.UIOpacity       255（每颗各自淡出，不能共用根上一个）
```

⚠️ 尺寸 64 是需求默认值；改大小只改本脚本的 `ICON_SIZE` 后重跑（或直接在编辑器改 prefab）。
"""
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PREFAB_DIR = os.path.join(ROOT, "assets", "resources", "ui", "territory")
PREFAB_NAME = "TerritoryGainBurst"
SCRIPT = "assets/script/app/territory/view/TerritoryGainBurst.ts"
SCRIPT_META = os.path.join(ROOT, SCRIPT + ".meta")
MODEL = os.path.join(ROOT, "assets", "script", "app", "territory", "view", "TerritoryResourceGain.ts")

ICON_SIZE = 64
UI_2D = 33554432
BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def read_particle_count():
    """粒子数以模型常量为唯一真源，避免脚本 / prefab 各写一个 12。"""
    with open(MODEL, "r", encoding="utf-8") as handle:
        match = re.search(r"export const TERRITORY_GAIN_BURST_COUNT = (\d+);", handle.read())
    if not match:
        raise RuntimeError("TerritoryResourceGain.ts 里找不到 TERRITORY_GAIN_BURST_COUNT")
    return int(match.group(1))


def uuid_of(seed):
    digest = hashlib.md5(seed.encode("utf-8")).hexdigest()
    return "%s-%s-%s-%s-%s" % (
        digest[0:8], digest[8:12], digest[12:16], digest[16:20], digest[20:32],
    )


def compress_uuid(uuid):
    """Cocos 的压缩 uuid：前 5 个 hex 原样，其余 27 个 hex（108 bit）按 6 bit 查表。"""
    raw = uuid.replace("-", "")
    head, rest = raw[:5], raw[5:]
    bits = bin(int(rest, 16))[2:].zfill(len(rest) * 4)
    return head + "".join(BASE64[int(bits[i:i + 6], 2)] for i in range(0, len(bits), 6))


def file_id(seed):
    digest = hashlib.md5(seed.encode("utf-8")).digest()
    return "".join(BASE64[byte % 64] for byte in digest)[:22]


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write("\n")


class Builder:
    def __init__(self):
        self.items = []
        self._seed = 0

    def add(self, obj):
        self.items.append(obj)
        return len(self.items) - 1

    @staticmethod
    def ref(index):
        return {"__id__": index}

    def next_id(self, kind):
        self._seed += 1
        return file_id("%s#%d" % (kind, self._seed))

    def node(self, name, parent, pos, size, active=True):
        node = self.add({
            "__type__": "cc.Node",
            "_name": name,
            "_objFlags": 0,
            "__editorExtras__": {},
            "_parent": self.ref(parent) if parent is not None else None,
            "_children": [],
            "_active": active,
            "_components": [],
            "_prefab": None,
            "_lpos": {"__type__": "cc.Vec3", "x": pos[0], "y": pos[1], "z": 0},
            "_lrot": {"__type__": "cc.Quat", "x": 0, "y": 0, "z": 0, "w": 1},
            "_lscale": {"__type__": "cc.Vec3", "x": 1, "y": 1, "z": 1},
            "_mobility": 0,
            "_layer": UI_2D,
            "_euler": {"__type__": "cc.Vec3", "x": 0, "y": 0, "z": 0},
            "_id": "",
        })
        self.comp(node, {
            "__type__": "cc.UITransform",
            "_contentSize": {"__type__": "cc.Size", "width": size[0], "height": size[1]},
            "_anchorPoint": {"__type__": "cc.Vec2", "x": 0.5, "y": 0.5},
        })
        if parent is not None:
            self.items[parent]["_children"].append(self.ref(node))
        return node

    def comp(self, node, body):
        comp = {"__type__": body.pop("__type__"), "_name": "", "_objFlags": 0, "__editorExtras__": {}}
        comp["node"] = self.ref(node)
        comp["_enabled"] = True
        comp["__prefab"] = None
        comp.update(body)
        comp["_id"] = ""
        comp_id = self.add(comp)
        info_id = self.add({"__type__": "cc.CompPrefabInfo", "fileId": self.next_id(comp["__type__"])})
        comp["__prefab"] = self.ref(info_id)
        self.items[node]["_components"].append(self.ref(comp_id))
        return comp_id

    def sprite(self, node):
        return self.comp(node, {
            "__type__": "cc.Sprite",
            "_customMaterial": None,
            "_srcBlendFactor": 2,
            "_dstBlendFactor": 4,
            "_color": {"__type__": "cc.Color", "r": 255, "g": 255, "b": 255, "a": 255},
            "_spriteFrame": None,
            "_type": 0,
            "_fillType": 0,
            "_sizeMode": 0,
            "_fillCenter": {"__type__": "cc.Vec2", "x": 0, "y": 0},
            "_fillStart": 0,
            "_fillRange": 0,
            "_isTrimmedMode": False,
            "_useGrayscale": False,
            "_atlas": None,
        })

    def uiopacity(self, node, opacity=255):
        return self.comp(node, {"__type__": "cc.UIOpacity", "_opacity": opacity})

    def prefab_info(self, node, root=1):
        info = {
            "__type__": "cc.PrefabInfo",
            "root": self.ref(root),
            "asset": self.ref(0),
            "fileId": self.next_id("node"),
            "instance": None,
            "targetOverrides": None,
            "nestedPrefabInstanceRoots": None,
        }
        info_id = self.add(info)
        self.items[node]["_prefab"] = self.ref(info_id)


def build_prefab(script_uuid, particle_count):
    b = Builder()
    b.add({
        "__type__": "cc.Prefab",
        "_name": PREFAB_NAME,
        "_objFlags": 0,
        "__editorExtras__": {},
        "_native": "",
        "data": b.ref(1),
        "optimizationPolicy": 0,
        "persistent": False,
    })

    root = b.node(PREFAB_NAME, None, (0, 0), (ICON_SIZE, ICON_SIZE), active=False)
    b.prefab_info(root)

    sprites = []
    for index in range(particle_count):
        particle = b.node(
            "GainBurstParticle_%d" % index,
            root,
            (0, 0),
            (ICON_SIZE, ICON_SIZE),
            active=False,
        )
        sprites.append(b.sprite(particle))
        b.uiopacity(particle)
        b.prefab_info(particle)

    # 脚本引用最后回填：所有 Sprite 组件都已存在。
    b.comp(root, {
        "__type__": compress_uuid(script_uuid),
        "particles": [b.ref(sprite) for sprite in sprites],
    })
    return b.items


def main():
    with open(SCRIPT_META, "r", encoding="utf-8") as handle:
        script_uuid = json.load(handle)["uuid"]
    particle_count = read_particle_count()

    items = build_prefab(script_uuid, particle_count)
    prefab_path = os.path.join(PREFAB_DIR, PREFAB_NAME + ".prefab")
    write_json(prefab_path, items)
    write_json(prefab_path + ".meta", {
        "ver": "1.1.50",
        "importer": "prefab",
        "imported": True,
        "uuid": uuid_of(PREFAB_NAME + ".prefab"),
        "files": [".json"],
        "subMetas": {},
        "userData": {"syncNodeName": PREFAB_NAME, "hasIcon": False},
    })
    print("prefab %s (%d 条序列化对象, cid %s)"
          % (prefab_path, len(items), compress_uuid(script_uuid)))


if __name__ == "__main__":
    main()
