# DesktopCompanion — Zan 吉祥物「大肥鹅」透明无边框置顶桌宠（23 帧多态动画）

真正的桌面宠物示例：启动即以**逐像素透明无边框置顶窗体**落脚在系统任务栏上方，拥有 **23 帧透明 PNG 精灵动画**：
- **4 帧双向摇摆鹅步**（`goose_walk_r1..r4` / `goose_walk_l1..l4`）沿任务栏自主巡逻；
- **4 帧灵动待机微表情**（站立 / 自然眨眼 / 歪头挥翅 / 张嘴嘎嘎）；
- **2 帧拍翅开心、2 帧鼓腮嚼牛角包、2 帧吹泡呼吸打盹、泡泡理毛清洁、拎起悬空扑腾**；
- **3 套实时换装**（焦糖贝雷帽+圆框镜 / 小黄雨衣+雨伞 / 星光围巾+专注徽章）；
- **悬停防抖停步**：鼠标靠近立即原地停步，底栏带 2 秒缓冲方便轻松点击；右键/双击或点「面板」弹出独立 `ChildWindow` 控制全部 6 个 `Zan.Companion` 子命名空间。

## 编译与运行

在仓库根目录执行一键脚本（自动内嵌 2 份 HTML 与全部 23 张透明 PNG 精灵）：

```powershell
pwsh -NoProfile -File examples/desktop_companion/build.ps1 -Out _scratch/zan_goose_pet_v3.exe
.\_scratch\zan_goose_pet_v3.exe
```
