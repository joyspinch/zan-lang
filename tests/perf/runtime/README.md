# 运行时持续负载测试

每轮新建并清空 4096 项的 List、Dictionary、HashSet，拼接中文字符，验证异常捕获和 finally，取消一个延时任务，再汇合 64 个让出过执行权的任务。轮间等待约 100 毫秒，不强制修剪分配器。默认仅运行 60 秒，长测显式指定时长。

在仓库根目录使用已构建的编译器。Windows 编译按工作区共享锁规则执行，独立运行阶段不占用构建锁。监控脚本依赖 Python 3 和 psutil。

```powershell
New-Item -ItemType Directory -Force build/perf/runtime | Out-Null
pwsh -File scripts/build_gate.ps1 -Command 'build/zanc.exe tests/perf/runtime/soak.zan --auto-stdlib --no-packages --publish -O2 -o build/perf/runtime/soak.exe'
$env:ZAN_CO_WORKERS = '4'
python -B tests/perf/runtime/soak.py build/perf/runtime/soak.exe --seconds 86400 --out build/test-out/soak-24h.csv
```

脚本启用 `ZAN_RT_HARD=1`。采样列包括墙钟秒、工作集、Windows 私有字节、线程、句柄或文件描述符和累计进程 CPU 秒。短测每秒采样，超过一分钟时每十秒采样。输出中的工作时长分位数涵盖每轮计算和任务汇合，不含轮间等待。退出非零、计数错乱、提前结束、超时或缺少成功标记均视为失败。资源曲线供对比预热后趋势，需结合系统负载解读，未设跨平台的固定内存阈值。

## Linux TCP 和 HTTP 回环

恢复锁定的 Zan.Net 及其依赖后，在仓库根目录用普通用户运行。需要 Python 3.11 和可读的自身进程 `/proc` 信息。测试仅绑定 `127.0.0.1:19481`，建议使用独立的 Linux 网络命名空间，先启用其中的回环设备。

```bash
mkdir -p build/perf/runtime build/test-out
build/zanc tests/perf/runtime/LinuxLoopback.zan --auto-stdlib --publish -O2 -o build/perf/runtime/loopback
ZAN_IO_URING=0 python3 -I -B tests/perf/runtime/loopback.py build/perf/runtime/loopback \
  --repeat 4 --clients 32 --rounds 500 >build/test-out/loopback.jsonl
```

- 每个连接同时最多有一条在途消息。默认 3 批连接，每批先预热 25 次。每轮反转模式和调度线程的执行顺序。取消 `ZAN_IO_URING=0` 可测平台默认路径。
- `fresh` 在每次 TCP 接收后重建 16 KiB 缓冲，`reuse` 在每条连接内复用。两者均逐字节核对含连接编号和序号的二进制回包。`http` 校验 HTTP/1.1 长连接的状态码、长度和回显路径。任一响应错误、超时或服务端计数不符都会使测试失败。
- `rps` 统计测量窗口内的往返次数，不含建连、预热和批间等待。延迟单位为微秒，含客户端处理与事件循环排队。客户端和服务端共享主机，结果不能直接用作公网容量指标。
- 用 `--waves 300 --clients 32 --rounds 10 --warmup 2 --modes reuse http --workers 4 --repeat 1` 观察重连。每个非末批断开 100 毫秒后记录服务端的文件描述符、常驻内存和线程数。内存采样包含分配器保留的页面。

### 并发取消监听与端口复用

复用 Zan.Net 的 `tcp_listener_cancel` 金标。四个等待中的 accept 被取消后，监听器应能立即重新绑定并接收新连接。每个进程另做 32 次停止与重启。请在独立网络命名空间中运行，确保回环端口 39745 空闲。

```bash
mkdir -p build/perf/runtime
build/zanc packages/Zan.Net/tests/conformance/tcp_listener_cancel.zan --auto-stdlib --pkg-dir packages -O2 -o build/perf/runtime/accept_restart
python3 -I -B tests/perf/runtime/accept_restart.py build/perf/runtime/accept_restart --repeat 40
```

脚本分别使用 1、4 个调度线程和默认、强制 epoll 两种配置。内核不支持或禁用 io_uring 时，默认配置也可能使用 epoll。需要验证实际后端时，用 `strace -f -e io_uring_setup,io_uring_enter,epoll_wait` 观察该测试程序的系统调用。

### 反复接收、超时与重新注册

在同一条回环连接上交替验证提前到达的数据和 30 毫秒空闲超时，共 8 轮。最后确认对端关闭返回 EOF。使用空闲的 Linux 主机，超时检测允许 2 毫秒计时误差和至多 500 毫秒的总等待时间。每次运行应输出 `ok` 并以 0 退出。

```bash
set -e
mkdir -p build/perf/runtime
build/zanc tests/perf/runtime/RecvDeadline.zan --auto-stdlib --pkg-dir packages -O2 -o build/perf/runtime/deadline
for backend in 1 0; do
  for workers in 1 4; do
    ZAN_IO_URING=$backend ZAN_CO_WORKERS=$workers timeout 10s build/perf/runtime/deadline
  done
done
```

支持 `IORING_FEAT_EXT_ARG` 的 Linux 内核可在 `io_uring_enter` 上直接限时等待。用 `strace -f -e io_uring_enter` 检查有界阻塞调用是否带 `IORING_ENTER_EXT_ARG`。旧内核沿用独立超时请求。追踪会扰动调度，吞吐与延迟需另行测量。
