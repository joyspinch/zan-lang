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
