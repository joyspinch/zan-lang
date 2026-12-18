# 发布静态 HTML、CSS 和 WebAssembly

`Counter.html` 提供浏览器直接显示的首屏，`Counter.css` 负责样式。`Counter.zan`
中的 `Form` 处理点击和输入。编译器生成浏览器端的 JavaScript 和 WASM，
无需手写 JavaScript 或运行应用服务器。

## 从解压后的 SDK 试用

在 SDK 根目录执行。示例把网页写到 SDK 旁边的 `counter-site` 目录，请使用空目录。

Windows PowerShell

```powershell
.\toolchain\zanc.exe .\examples\web_counter\Counter.zan --auto-stdlib --target web --publish -o ..\counter-site
python -m http.server 8080 --bind 127.0.0.1 --directory ..\counter-site
```

Linux 和 macOS

```sh
./toolchain/zanc examples/web_counter/Counter.zan --auto-stdlib --target web --publish -o ../counter-site
python3 -m http.server 8080 --bind 127.0.0.1 --directory ../counter-site
```

从源码仓库运行时将编译器路径改为 `build/zanc`。自己的项目可在任意目录调用
SDK 编译器的绝对路径，把输入换成自己的 `.zan` 入口。`-o` 指向输出目录。

打开 <http://127.0.0.1:8080/>，点击加号，修改计数名称，勾选锁定后确认按钮禁用，
解除锁定后清零。Python 仅用于本地预览。`file://` 会受到浏览器模块和来源限制。

## 改成自己的页面

- 入口声明一个 `partial class` 继承 `Form`，视图采用同名 HTML 或 `[HtmlView("...")]`，
  同名 CSS 自动发布。把首屏文字直接写进 HTML，下载 WASM 期间页面仍能阅读。
- `bind` 双向同步字段，`:text` 和 `:disabled` 根据字段更新元素。
  `@click` 连接无参或单 `string` 参数方法，`data-arg` 指定参数。
  `Main` 和事件方法应及时返回。平台专用代码用 `#if WEB` 和 `#if !WEB` 区分。
- 一个字段可以绑定多个元素。事件结束时 WASM 只传变化值，输入框和标题会同步更新。
  单页表单也支持异步请求和文本列表。依赖自有绘制循环的 Canvas 应用沿用
  `--target wasm32` 和对应宿主。

## 扩展为阅读记录

在 `Counter.html` 的 `main` 内加入以下两行，在 `assets/` 放入 UTF-8 文本文件 `note.txt`。

```html
<button @click="LoadNote">加载阅读记录</button>
<ol :items="notes"></ol>
```

在 `Counter.zan` 顶部加入 `using System.Collections.Generic;`，将以下成员放进 `Counter` 类后重新发布。

```zan
private List<string> notes = new List<string>();
private void LoadNote() { Form.GetText("assets/note.txt", this.OnNote); }
private void OnNote(int status, string body) {
    if (status == 200) { this.notes.Add(body); }
    else { this.notes.Add(status == 0 ? "请求失败" : "HTTP " + Convert.ToString(status)); }
}
```

浏览器按页面地址解析相对路径。`Form.GetText` 立即返回，回调按实际完成顺序执行。
网络或跨域失败时状态为 `0`，正文为空。列表按下标更新 `li`，正文只作为文本显示。

## 上线与排查

1. 每次发布到新的空目录。输出包括 `index.html`、`app.css`、`zan-web.js`、
   `app.wasm` 和 `assets/`。所有资源都对访客公开。只上传输出目录的内容，
   用相对地址引用 `assets/`，可整体部署到网站子路径。
2. 使用 HTTP(S) 静态托管，`.js` 提供 JavaScript MIME 类型，`.wasm` 使用
   `application/wasm`。发布器自动为 CSS、JS、WASM 和 HTML/CSS 引用的本地图片添加内容版本。
   让 CDN 按完整查询串区分缓存，`index.html` 建议用 `Cache-Control: no-cache` 配合 ETag。
   文件名固定，整套产物一起切换。代码中的 `GetText` 地址和自带查询串的资源自行管理缓存。
3. 需要支持 ES 模块和 WebAssembly 的浏览器。无需跨源隔离、Worker 或共享内存。
   页面能显示却不能交互时，查看 `<html data-zan="ready">` 是否出现。
   `data-zan="error"` 表示启动失败。检查浏览器控制台和网络面板，确认脚本及
   WASM 返回正确文件，未被站点的 HTML 回退规则替换。
