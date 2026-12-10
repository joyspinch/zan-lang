# Zan.Sdk.Alimama

阿里妈妈与淘系商家商业化 API 的 **Zan 官方标准化无头 SDK**，覆盖万相台无界（`One`）、达摩盘（`Dmp`）、千牛/卖家/MTOP/素材中心（`Shop`）、生意参谋（`Sycm`）与淘鲜达供应商（`Hemaos`）共 **5 大领域、17 个模块、185 个接口**。

## 核心特性

- **完全无头化（Headless-First）**：零 GUI、零数据库、零全局静态状态，适配服务端后台任务、CLI 工具与多租户 Agent 并发调度。
- **实例级多租户会话隔离**：`AlimamaCookieJar`（两阶段域名匹配 + `.taobao.com` 跨域漫游兜底 + `Set-Cookie` 自动回写）与 `AlimamaSession` 全实例级隔离，通过 `WithSession` / `WithCookies` / `WithTokens` 派生独立店铺客户端。
- **严格一文件一公开类型**：全部 249 个 `.zan` 文件与 `Zan.Sdk.Taobao` / `Zan.Sdk.Jd` / `Zan.Sdk.OceanEngine` 规范完全一致，支持 `zanc --auto-stdlib` 按命名空间自动发现按需加载。
- **健壮传输层**：统一基于 `HttpClient.SendAsync` / `SendBytesAsync`（保留真实 HTTP 状态码与完整 `Set-Cookie`）；内置 HTTP `429`/`503` 指数退避重试、`ExternalCallPolicy`、TLS pinning/mTLS、`PlainHttpMode()` 本地 Mock 测试支持，以及防 `double` 精度丢失的 `int64` JSON 读写。

## 领域与接口覆盖

| 领域 | 模块数 | 接口数 | 典型网关与协议 |
|---|---:|---:|---|
| `One` | 13（Core / CampaignGroup / Campaign / AdGroup / Keyword / WordPackage / Crowd / AdZone / Creative / Items / Solution / TrendTheme / Ai） | 116 | `one.alimama.com` / `ai.alimama.com` / `chuangyi.alimama.com`（JSON、`info.ok`、`_aem_uid` / `csrfId` / `loginPointId`） |
| `Dmp` | 1 | 23 | `dmp.taobao.com` / `dmp.advgateway.taobao.com` / `dmp-gateway.alimama.com`（`_tb_token_` / `_csrf` / `X-XSRF-TOKEN` + 可插拔 `DynamicTokenProvider`） |
| `Shop` | 1 | 32 | `h5api.m.taobao.com`（MTOP H5 MD5 签名 + JSONP 剥壳）、`sale.taobao.com`、`myseller.taobao.com`、OSS Multipart 上传 |
| `Sycm` | 1 | 13 | `sycm.taobao.com`（`transit-id` 透传、时间戳 `_`、`code == 0`） |
| `Hemaos` | 1 | 1 | `txcs.tmall.com/supplier/secondSuppliers` |
| **合计** | **17** | **185** | 机器可读目录见 `catalog/endpoints.json` |

## 目录结构

```text
Zan.Sdk.Alimama/
├── zan.pkg                          # 包清单（依赖 Zan.Json / Zan.Net / Zan.Security）
├── catalog/endpoints.json           # 185 接口确定性目录清单
├── scripts/generate_alimama_sdk.py  # 确定性代码生成与 --check 校验脚本
├── src/Zan/Sdk/Alimama/                 # 共 249 个 .zan 文件（严格一文件一公开类型）
│   ├── AlimamaClient.zan            # 顶层无头客户端 + BootstrapAsync + 逃生舱
│   ├── AlimamaSdk.zan               # 全量 5 域一站式聚合入口
│   ├── AlimamaTransport.zan         # 异步 HTTP/HTTPS 传输层与重试
│   ├── AlimamaSession.zan           # 实例级多租户会话与令牌自动提取
│   ├── AlimamaCookieJar.zan         # 实例级两阶段域名匹配 Cookie 罐
│   ├── AlimamaSign.zan              # MTOP H5 MD5 签名 / JSONP 剥壳 / Form 编码
│   ├── AlimamaMultipart.zan         # 字节安全 multipart/form-data 构造器
│   ├── AlimamaJson.zan              # int64 无损 JSON 辅助函数
│   ├── AlimamaRequestSpec.zan       # 声明式传输请求描述符
│   ├── AlimamaResponse.zan          # 多协议统一信封解包（One/MTOP/Sycm/Raw）
│   ├── AlimamaException.zan         # 强类型异常（含 IsAuthExpired / IsRateLimited）
│   ├── BizCode.zan / AlimamaGateway.zan / ... # 全部枚举、委托与核心辅类各自独立文件
│   ├── Models/                      # 10 个独立业务实体（CampaignModel.zan / PagedListModel.zan 等）
│   ├── One/
│   │   ├── OneClient.zan
│   │   └── Api/<Module>/            # 13 子模块：One<Module>Api.zan + 同目录独立 *Request.zan（116 个）
│   └── {Dmp,Shop,Sycm,Hemaos}/
│       ├── <Domain>Client.zan
│       └── Api/                     # <Domain>Api.zan + 同目录独立 *Request.zan（69 个）
└── tests/
    ├── sdk_alimama_modules.zan      # 全量 5 域 17 模块编译与 Builder 契约单测
    └── sdk_alimama_e2e.zan          # 本地 HttpServer Mock 网关无头端到端测试
```

## 快速上手（无头模式 & 多租户）

```zan
using System;
using Zan.Sdk.Alimama;
using Zan.Sdk.Alimama.Models;
using Zan.Sdk.Alimama.One.Api.Campaign;
using Zan.Sdk.Alimama.Dmp.Api;

public class HeadlessDemo {
    public static async void Main() {
        // 1. 共享底层传输配置，派生两个完全隔离的店铺租户
        AlimamaClient baseClient = new AlimamaClient()
            .Timeout(15000)
            .MaxRetries(2);

        AlimamaSdk shopA = new AlimamaSdk(baseClient)
            .WithCookies("_tb_token_=xxx; _m_h5_tk=tok_1700000000; cookie2=...", ".taobao.com");

        AlimamaSdk shopB = new AlimamaSdk(baseClient)
            .WithCookies("_tb_token_=yyy; cookie2=...", ".taobao.com");

        // 2. 自动引导换取 csrfId / loginPointId（调用 /member/checkAccess.json）
        MemberAccessInfo info = await shopA.BootstrapAsync();
        Console.WriteLine("已登录店铺: " + info.NickName + " csrf=" + info.CsrfId);

        // 3. 强类型分页查询计划与报表（int64 ID 无精度丢失）
        PagedListModel page = await shopA.One().Campaign().GetPageAsync(
            new CampaignGetRequest()
                .BizCode(BizCode.OnebpSearch)
                .StartTime("2026-12-01")
                .EndTime("2026-12-02")
                .PageSize(50));

        List<CampaignModel> camps = page.AsCampaigns();
        for (int i = 0; i < camps.Count; i = i + 1) {
            Console.WriteLine(camps[i].CampaignName + " click=" + Convert.ToString(camps[i].Report.Click));
        }

        // 4. DMP 达摩盘与 Shop MTOP H5 同客户端直接调用
        AlimamaResponse dmpCats = await shopA.Dmp().Api().DmpShopProfileOptionAsync(
            new DmpShopProfileOptionRequest().Option(DmpShopProfileOption.MainCategory));

        AlimamaResponse mtopResp = await shopA.BaseClient.CallMtopAsync(
            "mtop.taobao.sell.pc.manage.async", "1.0", "{\"page\":1,\"size\":20}");
    }
}
```

## 验证命令

```bash
# 1. 校验生成代码与目录清单一致
python packages/Zan.Sdk.Alimama/scripts/generate_alimama_sdk.py --check

# 2. 直接通过 --auto-stdlib 编译运行测试（自动按需发现 Zan.Sdk.Alimama 包）
zanc packages/Zan.Sdk.Alimama/tests/sdk_alimama_modules.zan --auto-stdlib --check-leaks -o /tmp/sdk_alimama_mod.exe && /tmp/sdk_alimama_mod.exe
zanc packages/Zan.Sdk.Alimama/tests/sdk_alimama_e2e.zan --auto-stdlib --check-leaks -o /tmp/sdk_alimama_e2e.exe && /tmp/sdk_alimama_e2e.exe
```
