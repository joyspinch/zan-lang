# Loading Animation & Tips 修复

## 修复时间
2026-02-04

## 问题描述
1. 加载弹窗动画异常 - 加载动画没有正常显示
2. Tips 提示没有演示示例

## 修复内容

### 1. 加载动画修复

**问题原因:**
- `.zan-layer-content` 设置了 `min-width: 200px` 和 `min-height: 100px`，导致加载动画容器尺寸被强制放大
- 加载动画的容器尺寸应该由各自的 loading 类型控制

**解决方案:**
将 `min-width` 和 `min-height` 限制仅应用于对话框和页面类型：

```css
.zan-layer-content {
  position: relative;
  flex: 1 1 auto;
}

.zan-layer-dialog .zan-layer-content,
.zan-layer-page .zan-layer-content {
  min-width: 200px;
  min-height: 100px;
}
```

**加载动画样式优化:**
- `loading0`: 三点闪烁动画 (60x24px)
- `loading1`: 单圆环旋转动画 (40x40px)
- `loading2`: 双圆环旋转动画 (40x40px)

所有加载动画都有：
- 深色半透明背景 `rgba(0, 0, 0, 0.7)`
- 白色动画元素
- 圆角容器 `border-radius: 100%`
- 适当的内边距

### 2. Tips 提示演示

在 `demo/App.vue` 中添加了 Tips 提示演示：

```vue
<section>
  <h2>Tips 提示</h2>
  <button @click="openTips1">上方提示</button>
  <button @click="openTips2">右侧提示</button>
  <button @click="openTips3">下方提示</button>
  <button @click="openTips4">左侧提示</button>
</section>
```

**实现方法:**
使用 `zanLayer.msg()` 配合 `offset` 参数实现不同位置的提示：
- 上方: `offset: ['100px', 'auto']`
- 右侧: `offset: ['auto', 'calc(100% - 200px)']`
- 下方: `offset: ['calc(100% - 100px)', 'auto']`
- 左侧: `offset: ['auto', '100px']`

## 测试方法

1. 点击"加载 (1)"、"加载 (2)"、"加载 (3)"按钮
   - 应该看到三种不同的加载动画
   - 动画应该流畅运行
   - 背景应该是深色半透明
   - 动画元素应该是白色

2. 点击 Tips 提示按钮
   - 应该在指定位置显示消息提示
   - 提示应该带有图标
   - 2秒后自动关闭

## 文件修改

- `packages/zan-layer/src/styles/index.css` - 修复加载动画样式
- `packages/zan-layer/demo/App.vue` - 添加 Tips 演示

## 状态
✅ 已完成并测试
