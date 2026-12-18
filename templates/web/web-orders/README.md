# 溪岸书店发货台

一个可部署在静态站点子目录下的单页应用。`src/Orders.html` 是页面，`Orders.css` 提供明暗主题和窄屏布局，`Orders.zan` 处理当班人、路由、筛选和订单状态。

在解压后的 SDK 根目录运行以下命令。源码仓库将 `toolchain/zanc` 换为 `build/zanc`。Windows 也可以直接调用 `.\toolchain\zanc.exe`。

```sh
./toolchain/zanc templates/web/web-orders/src/Orders.zan --auto-stdlib --target web --publish -o ../orders-site
python -m http.server 8080 --bind 127.0.0.1 --directory ../orders-site
```

打开 <http://127.0.0.1:8080/>，输入姓名，进入概览。点击“处理待发货订单”，发货后切换到全部订单可撤销。前进、后退和刷新能还原 URL 中的筛选条件。可直接打开 <http://127.0.0.1:8080/#/orders?open=1>，登记后会进入待发货列表。交班后下一位值班人可继续当前页面中的订单。

值班登记只演示表单校验，任何人都能读取静态文件。刷新后样本数据重置。接入真实系统时，用服务端会话验证身份，在服务端校验每次操作的权限并持久化订单。不要将密钥、个人资料或凭证写入 URL 或发布产物。

`data-route="/"` 负责概览，`data-route="/orders"` 负责订单，`data-route="*"` 接收未知路径。`OnRoute(string route)` 读取包含查询串的片段，`Form.Navigate("/orders?open=1")` 切换筛选。部署时不需要服务器重写路径。上传整个输出目录，保留原文件与 `.gz` 副本，配置方法见[静态站点部署指南](../../../examples/web_counter/README.md#上线与排查)。
