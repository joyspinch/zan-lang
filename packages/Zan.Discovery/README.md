# Zan.Discovery

全平台局域网设备与服务发现包，纯 Zan 实现 RFC 6762/6763 **mDNS / DNS-SD**（Bonjour / ZeroConf）与 **SSDP / UPnP** 协议编解码及 UDP 组播探测。

## 命名空间

- `Zan.Discovery`：`DiscoveredService`、`IDiscoveryTransport`、`UdpDiscoveryTransport`、`LanDiscoveryClient`
- `Zan.Discovery.Mdns`：`MdnsRecord`、`MdnsPacket`（PTR/SRV/TXT/A 记录编解码与 `0xC0` 标签指针解压缩）
- `Zan.Discovery.Ssdp`：`SsdpMessage`、`SsdpPacket`（`M-SEARCH` / `NOTIFY` / HTTP 200 响应编解码）
- `Zan.Discovery.Testing`：`MockDiscoveryTransport`（无网络内存组播仿真）
