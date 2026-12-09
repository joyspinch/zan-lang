# DesktopCompanion — Zan.Companion 全量 GUI 桌面示例

基于 `Zan.Gui`（声明式 HTML/CSS 纯 Flex 流式布局，零自绘）与 `Zan.Companion` 全部 6 个子命名空间构建的桌面伴侣工作台示例：

- **`Desktop.Companion`**：`CompanionAdaptiveFramePacer`（省电与活跃帧率档位调度）
- **`Desktop.Companion.Appearance`**：`CompanionWardrobeManager`（槽位穿戴/解锁/套装/序列化）、`CompanionDialogueEngine`（条件台词气泡）、`CompanionWeatherMoodAdapter`（天气穿搭与语态建议）
- **`Desktop.Companion.Gameplay`**：`CompanionNeedsSimulator`（四维养成与情绪状态）、`CompanionAffectionBondTree`（羁绊等级与里程碑解锁）、`CompanionDailyQuestBoard`（每日任务与全勤奖励）、`CompanionPetShopCatalog`（折扣/库存/好感门槛原子购买）
- **`Desktop.Companion.Wellness`**：`CompanionPomodoroSession`（番茄专注连击结算）、`CompanionHydrationTracker`（饮水目标进度）
- **`Desktop.Companion.Storage`**：`CompanionRingEventLog`（O(1) 环形审计日志）、`CompanionStateStore`（后台 `Task.Run` + `app.Post` 异步 FNV-1a 原子存档与 `.bak` 自愈）
- **`Desktop.Companion.Platform`**：`CompanionPlatformRegistry`（跨平台 OS 能力与快捷键适配）

## 编译与运行

在仓库根目录执行：

```powershell
.\build\zanc.exe examples\desktop_companion\src\DesktopCompanion.zan examples\desktop_companion\src\CompanionAvatarSvg.zan --auto-stdlib --embed examples\desktop_companion\src\DesktopCompanion.html=src/DesktopCompanion.html --subsystem windows -o _scratch\desktop_companion.exe
.\_scratch\desktop_companion.exe
```
