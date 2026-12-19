# 原生回调与宿主启动

维护平台绑定、宿主入口或图形后端时，先确认目标架构、导出符号和初始化顺序。应用界面使用标准控件，以下检查针对底层实现。

## 回调与结构体

- 原生回调静态方法标 `[UnmanagedCallersOnly]`，用 `NativeMemory.FunctionPointer(Cls.M)` 取指针。需要在 Zan 内调用的逻辑提取到普通方法，让回调和普通调用共用。Objective-C 运行时可用 `class_addMethod` 注册实现。
- 按真实签名验证参数和返回。大于 16 字节的非 HFA 结构按值传参时，AAPCS64 传调用方副本的指针，x86_64 SysV 将副本放在栈上。单独核对浮点聚合类型及 `InvokeWithCC<Struct>`。
- Apple x86_64 上返回 CGRect 等大型结构的消息用 `objc_msgSend_stret`，arm64 使用 `objc_msgSend`。分别运行两种架构的测试。

## 宿主先于用户入口启动

- Android NativeActivity 的 NDK glue 提供 `ANativeActivity_onCreate`，Zan 导出 `android_main`。生成的 `main` 完成静态初始化前，只用无初始化器的原生数值字段和直链原生调用，避免访问字符串、对象或单例。调用生成的 `main` 时由本库句柄解析符号，同模块声明同名 extern 会影响入口生成。需在用户入口前执行的初始化用 `[ModuleInitializer]`。
- iOS 目标导出 `zan_ios_host_main` 后，编译器在运行时和静态初始化后将控制交给宿主，并传入用户入口。主线程运行 `UIApplicationMain`，UIKit 和 CALayer 操作派回主线程。验证启动、用户参数和退出清理。
- macOS 自动化要验证应用是否激活，再检查按键和菜单快捷键。检查应用菜单可查找 `terminate:` 项。处理 `mouseExited` 时核对跟踪区所有者，避免把标题栏按钮误判成内容视图。更新子图层时按需要禁用隐式动画。

## 图形后端

- `Gui.Platform` 通过抽象接口与图形层协作。需要原生 GL 入口时直接从对应库解析符号，避免平台层反向引用 `Gui.Graphics`。
- `GuiGlBatcher.SetClip` 应按表面保存裁剪。用两个表面加嵌套图层验证裁剪恢复。局部绘制完成后还原全幅视口并调用 `batcher.InvalidateState()`。半分辨率模糊贴回时将 UV 限制到结果区最后一个纹素中心，检查 GL 和 Metal 的边缘像素。
