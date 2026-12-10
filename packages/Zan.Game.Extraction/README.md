# Zan.Game.Extraction

搜打撤（extraction shooter）玩法层：数据驱动的物品目录、网格背包与装备、
校验过的背包操作、掉落表、护甲穿透、撤离点，以及弹道/肢体/条件撤离区。
`using Zan.Game.Extraction;` 即可；只依赖 Zan.Json。渲染、网络、AI 不在本包。

## 内容

| 领域 | 类型 |
|---|---|
| 物品目录（JSON） | `ItemCatalog`（`LoadJson` / `Get` / `Make` / `AmmoFor` / `Fill`）、`ItemDef`、`ItemCategory`、`ContainerDef`、`LootTable` |
| 背包 | `ItemStack`（数量、耐久、弹匣、朝向、内部格子、是否已搜出）、`GridInventory`（放置/旋转/堆叠/取弹）、`Loadout`（6 装备槽 + 口袋 + 安全箱 + 胸挂/背包格子） |
| 操作 | `InventoryOps.Move` / `Quick` / `Detach` / `Locate`，目标编码 `InvTarget` |
| 战斗结算 | `ArmorModel.Resolve` → `ArmorHit`（防护等级 × 耐久 vs 穿透；钝伤） |
| 撤离 | `ExtractPoint`、`ExtractKind`（常开/随机/条件）、`ExtractProgress`（每人读条）；2D 条件撤离状态机 `ExtractZone` |
| 其他 | `BallisticSolver`、`LimbBody` |

所有判定都是纯数据运算：权威侧（主机/单机）执行，客户端只发操作，便于联机。

## 数据格式

```json
{
  "calibers": ["9mm", "5.8mm"],
  "items": [
    {"id": 1, "name": "手枪", "short": "P", "w": 2, "h": 1, "cat": "weapon",
     "value": 400, "weapon": 1, "sidearm": true, "mag": 13, "caliber": 0,
     "icon": "icons/1.png", "model": "service_pistol"},
    {"id": 10, "name": "9mm 普通弹", "cat": "ammo", "stack": 60, "caliber": 0, "tier": 0, "pen": 14},
    {"id": 20, "name": "警用防弹衣", "w": 3, "h": 3, "cat": "armor", "tier": 2, "durability": 45},
    {"id": 33, "name": "帆布挎包", "w": 2, "h": 2, "cat": "bag", "gridW": 3, "gridH": 3},
    {"id": 41, "name": "急救包", "h": 2, "cat": "med", "heal": 45, "stopBleed": true, "useTime": 3.5}
  ],
  "lootTables": {"tool": [[10, 10], [41, 5]]},
  "containers": [{"key": "tool", "name": "工具箱", "w": 4, "h": 2, "table": "tool", "min": 1, "max": 3, "empty": 0.12}]
}
```

- `cat`：weapon / ammo / armor / helmet / rig / bag / med / loot / key。
- `icon` 图标图片路径、`model` 3D 模型名（都可省略，由游戏决定怎么用：常见做法是
  用 `Zan.Game.Render3D.ModelThumbnail` 把模型离线烘成图标）。
- 武器 `weapon` 是游戏侧武器表索引；`sidearm` 决定能否进副武器槽。
- `lootTables` 每项 `[物品 id, 权重]`；`Fill(grid, 容器key, rng, tierBoost)` 中
  `tierBoost` 按稀有度放大权重（高价值区用）。新掉落物 `Found = false`，需要搜索。

## 武器配件

- 配件物品 `"cat":"mod"` + `"mod":{"slot":"sight|muzzle|grip|mag|stock","recoil","spread","ads","zoom","noise","move","mag"}`（倍率 1 = 不变，`mag` 为弹匣加量）。
- 武器 `"mods":["sight","muzzle",...]` 声明可装槽位；`ItemStack.Mods[ModSlot]` 存已装配件，`ModTotals()` 合计属性。
- `InventoryOps.AttachMod / DetachMod`（同槽旧配件自动换下）；配件随武器存档、计入价值。

## 局外（存档 / 结算 / 商人）

- `PlayerProfile`：钱、仓库网格、当前配装、战绩；`ToJson()` / `FromJson(cat, text)` 往返（胸挂/背包内部格子递归保存，目录删掉的物品读档时丢弃，格子尺寸变化时自动重新摆放）。
- `TakeKitForRaid()` 进局交出配装；`SettleRaid(kit, survived, kills)`：撤离整套带回，阵亡/失踪只留安全箱。
- 商人在同一个 JSON 的 `traders` 里：`{"key","name","desc","sell":玩家买价倍率,"buy":玩家卖价倍率,"cats":[收购类别],"stock":[出售物品 id]}`。
  `Traders.Buy/Sell/PriceToBuy/PriceToSell`；装着东西的容器不收，弹药按整组出售。
  进阶货架 `"tiers":[{"rep":声望,"level":玩家等级,"stock":[ids]}]`，`Traders.Unlocked(t, profile, id)` 判断能否购买。
- 档案另存经验 `Xp`、各商人声望（`RepOf/AddRep`）与任务进度 `Quests`；旧存档没有这些字段照常读入。

## 任务与成长

- `Progression`：等级曲线（第 n 级累计 500·n·(n+1) 经验）、`RaidXp(record)` 一局经验（撤离、按击杀标签、带出价值）。
- `RaidRecord`：游戏在结算时填写——是否撤离、撤离点名、击杀标签列表、到过的区域、带出价值。
- `QuestBook.Load(json)` 读 `"quests":[{id,trader,title,desc,level,requires:[],obj:[{type,target,item,count,survive,text}],reward:{money,xp,rep,items:[[id,n]]}}]`。
  目标类型：`kill`（按标签计数）、`extract`（指定撤离点）、`visit`（到过区域）、`hand`（交付物品，按仓库现有数量算进度）；`survive:true` 只算活着出来的那局。
- `Status / Accept / ApplyRaid / ProgressOf / Complete`：交任务时扣交付物、发钱/经验/声望/物品；奖励放不下则整单撤回，交付物放回原位。

## 测试

`tests/conformance/extraction_inventory.zan`（目录加载、放置/旋转/堆叠、槽位规则、
取弹、背包操作、固定种子掉落、护甲、撤离读条）、`extraction_profile.zan`（存档往返、结算、商人）、`extraction_quests.zan`（任务解锁/推进/奖励/撤回、等级、声望货架）、`game_extraction_tycoon.zan`。
