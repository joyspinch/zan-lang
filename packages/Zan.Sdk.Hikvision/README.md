# Zan.Sdk.Hikvision - 海康威视全栈 SDK（零 DLL 纯 Zan 协议栈 + 原生绑定）

`Zan.Sdk.Hikvision` 为 Zan 提供海康威视设备、开放平台与工业相机的完整接入能力，严格按子命名空间精确裁剪（用到哪套只 `using` 对应命名空间）。

## 零海康 DLL 纯 Zan 协议栈（推荐，跨平台免部署原生库）

- **`Zan.Sdk.Hikvision`**：统一异常（`HikvisionException`）、RTSP 地址构造（`HikvisionRtsp`）、PTZ 命令常量（`HikvisionPtzCommand`）、时间与原生内存工具（`HikvisionUtil`）。
- **`Zan.Sdk.Hikvision.Discovery`**：纯 Zan **SADP**（UDP 37020）局域网一键扫描海康设备（型号、IP、MAC、序列号、端口、激活状态）。
- **`Zan.Sdk.Hikvision.Isapi`**：纯 Zan **ISAPI**（HTTP/HTTPS + 自动 RFC 2617/7616 Digest MD5/SHA-256），覆盖设备管理、抓图、PTZ、录像查询下载、门禁远程开门/人员/卡片/人脸 URL 与 **`multipart/form-data` 二进制直传**、通行记录、**车牌识别 ANPR (`IsapiAnprEvent`)**、**双向语音对讲**、**热成像测温**，以及 **`IsapiAlertSubscriber`** 长连接实时告警推送流（含指数退避断线重连 `ListenWithReconnectAsync`）。
- **`Zan.Sdk.Hikvision.Rtsp`**：纯 Zan **RTSP / RTP-over-TCP** 客户端（`RtspClient.FromUrl`、Digest/Basic 认证、`OPTIONS/DESCRIBE/SETUP/PLAY/GET_PARAMETER 心跳/ReconnectAsync 重连/TEARDOWN` + RFC 6184 **H.264** 与 RFC 7798 **H.265/HEVC** 重组为 Annex-B 裸流帧）。
- **`Zan.Sdk.Hikvision.Artemis`**：纯 Zan **综合安防管理平台 / 开放平台**（iSecure Center / Artemis HTTPS OpenAPI，AK/SK HMAC-SHA256 签名）。
- **`Zan.Sdk.Hikvision.GigEVision`**：纯 Zan **AIA GigE Vision 工业相机协议栈**（GVCP UDP 3956 发现/控制权/心跳保活/寄存器与 GenICam URL 读取 + GVSP 图像流重组），直接对接海康机器人网口工业相机，无需 `MvCameraControl.dll`。

## 可选原生动态库绑定（未部署库时安全降级返回 false）

- **`Zan.Sdk.Hikvision.HCNet`**：动态加载 `HCNetSDK.dll` / `libhcnetsdk.so` / `libhcnetsdk.dylib`（适用于仅支持 8000 私有协议的旧设备）。
- **`Zan.Sdk.Hikvision.Mvs`**：动态加载 `MvCameraControl.dll` / `libMvCameraControl.so` / `libMvCameraControl.dylib`（适用于 USB3 / CameraLink 工业相机）。

---

## 快速上手（零 DLL 纯 Zan 示例）

### 1. SADP 局域网扫描海康设备

```zan
using System;
using Zan.Sdk.Hikvision.Discovery;

List<SadpDeviceInfo> devs = await SadpDiscovery.DiscoverAsync(1500);
for (int i = 0; i < devs.Count; i = i + 1) {
    Console.WriteLine(devs[i].DeviceDescription + " @ " + devs[i].Ipv4Address);
}
```

### 2. ISAPI 控制 + 实时告警流订阅

```zan
using System;
using Zan.Sdk.Hikvision.Isapi;

IsapiClient cam = new IsapiClient("192.168.1.64", 80, "admin", "password123");
IsapiDeviceInfo info = await cam.GetDeviceInfoAsync();
byte[] jpeg = await cam.CaptureSnapshotBytesAsync(101);
await cam.OpenDoorAsync(1);

// 长连接实时监听移动侦测/人脸/门禁告警（零 DLL 替代布防）
IsapiAlertSubscriber sub = new IsapiAlertSubscriber("192.168.1.64", 80, "admin", "password123");
await sub.ListenAsync((IsapiAlertEvent ev) => {
    Console.WriteLine(ev.EventType + " ch=" + Convert.ToString(ev.ChannelId));
    return true;
}, 0);
```

### 3. 纯 Zan RTSP 拉流并解包 H.264 Annex-B 帧

```zan
using System;
using Zan.Sdk.Hikvision.Rtsp;

using (RtspClient rtsp = new RtspClient("192.168.1.64", 554, "/Streaming/Channels/101", "admin", "password123")) {
    RtspSdpInfo sdp = await rtsp.OpenStreamAsync();
    RtspH264Assembler h264 = new RtspH264Assembler();
    RtspRtpPacket pkt = await rtsp.ReadNextRtpPacketAsync(0, 5000);
    if (pkt != null) {
        byte[] nalu = h264.PushRtpPayload(pkt.Payload);
        if (nalu != null) { Console.WriteLine("NALU bytes=" + Convert.ToString(nalu.Length)); }
    }
    await rtsp.TeardownAsync();
}
```

### 4. 纯 Zan GigE Vision 工业相机（无需 MvCameraControl.dll）

```zan
using System;
using System.Net.Sockets;
using Zan.Sdk.Hikvision.GigEVision;

List<GigECameraInfo> cams = await GigEVisionClient.DiscoverAsync(1200);
using (GigEVisionClient cam = new GigEVisionClient(cams[0].CurrentIp)) {
    await cam.AcquireControlAsync();
    string xmlUrl = await cam.GetFirstGenICamUrlAsync();
    using (UdpClient streamSock = UdpClient.Bind("0.0.0.0", 50010)) {
        await cam.ConfigureStreamAsync("192.168.1.10", 50010, 1500);
        GvspFrame frame = await GigEVisionClient.ReceiveFrameAsync(streamSock, 3000);
        if (frame != null) {
            Console.WriteLine(Convert.ToString(frame.Width) + "x" + Convert.ToString(frame.Height));
        }
    }
    await cam.ReleaseControlAsync();
}
```

### 5. 综合安防平台 Artemis OpenAPI

```zan
using System;
using Zan.Sdk.Hikvision.Artemis;

ArtemisClient artemis = new ArtemisClient("10.0.0.10", 443, "YOUR_APP_KEY", "YOUR_APP_SECRET");
string previewUrl = await artemis.GetPreviewUrlAsync("camera-index-001", 0, "rtsp", 1);
```
