# 溪岸书店发货台

一个可部署在静态站点子目录下的单页应用。`src/Orders.html` 是页面，`Orders.css` 提供明暗主题和窄屏布局，`Orders.zan` 处理当班人、路由、筛选和订单状态。

在解压后的 SDK 根目录运行以下命令。源码仓库将 `toolchain/zanc` 换为 `build/zanc`。Windows 也可以直接调用 `.\toolchain\zanc.exe`。

```sh
./toolchain/zanc templates/web/web-orders/src/Orders.zan --auto-stdlib --target web --publish -o ../orders-site
python -m http.server 8080 --bind 127.0.0.1 --directory ../orders-site
```

打开 <http://127.0.0.1:8080/>，输入姓名，进入概览。点击“处理待发货订单”，发货后切换到全部订单可撤销。前进、后退和刷新能还原 URL 中的筛选条件。可直接打开 <http://127.0.0.1:8080/#/orders?open=1>，登记后会进入待发货列表。交班后下一位值班人可继续当前页面中的订单。

## 刷新、交班与本机数据

| 数据 | 保存位置 | 恢复方式 |
| --- | --- | --- |
| 值班人 | SessionStorage 的 `orders.clerk` | 同一标签页刷新后继续当班，交班后删除。请使用演示昵称。 |
| 筛选偏好 | LocalStorage 的 `orders.open` | `#/orders` 使用上次手动选择的筛选，`?open=0` 查看全部，`?open=1` 只看待发货。 |
| 发货状态 | IndexedDB 的 `orders.sent.<单号>` | 发货和撤销按单号保存，刷新或新标签页打开时重新读取。 |

静态站点的每个部署目录都有自己的键前缀和数据库。访问同一站点时请保持协议、主机、端口和目录一致。不同标签页不会实时同步，操作同一订单时以最后一次成功写入为准。浏览器拒绝读写、配额不足时页面会提示，未保存的更改只在本次页面中有效。模板清单声明 `Native`，因为异步等待通过 Web 宿主的 `extern` 接口完成。

值班登记只演示表单校验，任何人都能读取静态文件。接入真实系统时，用服务端会话验证身份，在服务端校验每次操作的权限并持久化订单。不要将密钥、凭证或敏感数据写入浏览器存储、URL 或发布产物。

`data-route="/"` 负责概览，`data-route="/orders"` 负责订单，`data-route="*"` 接收未知路径。`OnRoute(string route)` 读取包含查询串的片段，`Form.Navigate("/orders?open=1")` 切换筛选。部署时不需要服务器重写路径。上传整个输出目录，保留原文件与 `.gz` 副本，配置方法见[静态站点部署指南](../../../examples/web_counter/README.md#上线与排查)。
