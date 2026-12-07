# Zan.Sdk.Hikvision - 海康威视全栈 SDK

`Zan.Sdk.Hikvision` 为 Zan 提供海康威视设备与平台接入的模块化 SDK，严格遵循按子命名空间精确裁剪原则（用到哪一套协议只 `using` 对应子命名空间，零无关依赖）：

- **`Sdk.Hikvision`**：统一异常（`HikvisionException`）、RTSP 实时/回放地址构造（`HikvisionRtsp`）、PTZ 云台命令常量（`HikvisionPtzCommand`）、时间与原生小端编解码工具（`HikvisionUtil`）。
- **`Sdk.Hikvision.Isapi`**：设备原生 ISAPI 协议（HTTP/HTTPS + 自动 RFC 2617/7616 Digest MD5/SHA-256 认证，零原生 DLL 依赖），覆盖设备信息/通道、JPEG 抓图、云台与预置点/巡航、录像检索与下载、报警事件与 HTTP 推送、门禁远程开门/人员/卡片/人脸/通行记录及任意 XML/JSON 透传。
- **`Sdk.Hikvision.Artemis`**：海康综合安防管理平台 / 开放平台（iSecure Center / Artemis HTTPS OpenAPI），内置 AK/SK HMAC-SHA256 签名，覆盖区域/监控点/编码设备、视频取流/抓图、云台控制、录像回放、事件订阅、人员与门禁控门/通行记录及通用接口透传。
- **`Sdk.Hikvision.HCNet`**：设备网络 SDK（`HCNetSDK.dll` / `libhcnetsdk.so` / `libhcnetsdk.dylib`）跨平台动态加载绑定，未部署原生库时安全降级返回 `false`。覆盖登录（V40）、实时预览、抓图（文件/内存）、云台/预置点/巡航、录像查询与按时间下载、报警布防与回调、门禁控门及 `NET_DVR_STDXMLConfig` 透传。
- **`Sdk.Hikvision.Mvs`**：海康机器人 MVS 工业相机 SDK（`MvCameraControl.dll` / `libMvCameraControl.so` / `libMvCameraControl.dylib`）动态加载绑定。覆盖 GigE/USB3 相机枚举、句柄与开关设备、同步/回调抓帧、GenICam 节点参数（曝光/增益/触发模式/软触发）读写。

---

## 快速上手

### 1. 设备原生 ISAPI（无 DLL 依赖）

```zan
using System;
using Sdk.Hikvision;
using Sdk.Hikvision.Isapi;

class IsapiDemo {
    static async void Main() {
        IsapiClient cam = new IsapiClient("192.168.1.64", 80, "admin", "password123");
        IsapiDeviceInfo info = await cam.GetDeviceInfoAsync();
        Console.WriteLine(info.Model + " / " + info.SerialNumber);

        // 抓取主码流 JPEG 图片
        byte[] jpeg = await cam.CaptureSnapshotBytesAsync(101);
        Console.WriteLine("snapshot bytes=" + Convert.ToString(jpeg.Length));

        // 门禁远程开门
        await cam.OpenDoorAsync(1);
    }
}
```

### 2. 海康综合安防平台 Artemis OpenAPI

```zan
using System;
using Sdk.Hikvision.Artemis;

class ArtemisDemo {
    static async void Main() {
        ArtemisClient artemis = new ArtemisClient("10.0.0.10", 443, "YOUR_APP_KEY", "YOUR_APP_SECRET");
        string rtspUrl = await artemis.GetPreviewUrlAsync("camera-index-001", 0, "rtsp", 1);
        Console.WriteLine("preview=" + rtspUrl);
    }
}
```

### 3. HCNetSDK 原生动态库

```zan
using System;
using Sdk.Hikvision;
using Sdk.Hikvision.HCNet;

class HCNetDemo {
    static void Main() {
        using (HCNetClient sdk = new HCNetClient()) {
            if (!sdk.Initialize("")) {
                Console.WriteLine("HCNetSDK load failed: " + sdk.LastError);
                return;
            }
            HCNetDeviceInfo dev = sdk.LoginV40("192.168.1.64", 8000, "admin", "password123");
            sdk.PtzControlWithSpeed(dev.UserId, 1, HikvisionPtzCommand.PanRight, false, 4);
            sdk.Logout(dev.UserId);
        }
    }
}
```

### 4. MVS 工业相机原生动态库

```zan
using System;
using Sdk.Hikvision.Mvs;

class MvsDemo {
    static void Main() {
        using (MvsClient mvs = new MvsClient()) {
            if (!mvs.Initialize("")) {
                Console.WriteLine("MVS load failed: " + mvs.LastError);
                return;
            }
            List<MvsDeviceInfo> cams = mvs.EnumDevices(MvsDeviceInfo.TLayerGige | MvsDeviceInfo.TLayerUsb);
            Console.WriteLine("cameras=" + Convert.ToString(cams.Count));
        }
    }
}
```
