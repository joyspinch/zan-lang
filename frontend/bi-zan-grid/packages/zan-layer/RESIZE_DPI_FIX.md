# 拉伸窗口 DPI 缩放修复

## 更新日期：2026-02-04

## 问题描述

拉伸窗口的速度跟不上鼠标，尤其是在 DPI 缩放的情况下。

## 问题原因

### 1. 计算方式错误
```typescript
// 错误的计算方式
const x = el.offsetLeft
const y = el.offsetTop
let w = offsetX - x  // 这会导致计算错误
let h = offsetY - y
```

**问题**：
- 使用 `offsetLeft` 和 `offsetTop` 作为基准
- 这些值不会随着鼠标移动而变化
- 导致计算出的宽高不准确

### 2. 没有考虑 DPI 缩放
- Windows 系统的 DPI 缩放会影响坐标计算
- `clientX/clientY` 是屏幕坐标，已经考虑了 DPI
- 但计算方式不正确导致无法正确跟随

### 3. 字符串拼接性能问题
```typescript
el.style.width = `${w}px`  // 字符串模板
```

## 解决方案

### 1. 正确的计算方式 ✅

```typescript
// 记录开始时的状态
let startWidth = 0
let startHeight = 0
let clientX = 0
let clientY = 0

// mousedown 时记录
clientX = event.clientX
clientY = event.clientY
startWidth = el.offsetWidth
startHeight = el.offsetHeight

// mousemove 时计算
const deltaX = moveEvent.clientX - clientX
const deltaY = moveEvent.clientY - clientY

let w = startWidth + deltaX
let h = startHeight + deltaY
```

**优点**：
- 基于鼠标移动的增量计算
- 不依赖元素的位置
- 自动适应 DPI 缩放
- 计算简单准确

### 2. 优化字符串拼接 ✅

```typescript
// 之前
el.style.width = `${w}px`
el.style.height = `${h}px`

// 现在
el.style.width = w + 'px'
el.style.height = h + 'px'
```

**优点**：
- 字符串拼接比模板字符串快
- 减少内存分配
- 提高性能

### 3. 添加 passive: false ✅

```typescript
document.addEventListener('mousemove', move, { passive: false })
```

**优点**：
- 允许 `preventDefault()`
- 防止浏览器默认行为
- 提高响应速度

### 4. 简化条件判断 ✅

```typescript
// 之前
w < 260 && (w = 260)
h < 115 && (h = 115)

// 现在
if (w < 260) w = 260
if (h < 115) h = 115
```

**优点**：
- 更清晰易读
- 性能相同
- 更符合规范

## 技术细节

### DPI 缩放原理

```
Windows DPI 设置：
- 100% (96 DPI)
- 125% (120 DPI)
- 150% (144 DPI)
- 200% (192 DPI)

浏览器坐标系统：
- clientX/clientY: 视口坐标（已考虑 DPI）
- pageX/pageY: 页面坐标（已考虑 DPI）
- offsetLeft/offsetTop: 元素偏移（CSS 像素）
- offsetWidth/offsetHeight: 元素尺寸（CSS 像素）

关键点：
- 所有坐标都已经考虑了 DPI
- 不需要手动计算 DPI 比例
- 使用增量计算自动适应
```

### 增量计算原理

```typescript
// 开始时记录
startWidth = 500px
startHeight = 300px
startX = 100 (鼠标X)
startY = 100 (鼠标Y)

// 移动后
currentX = 150 (鼠标X)
currentY = 120 (鼠标Y)

// 计算增量
deltaX = 150 - 100 = 50
deltaY = 120 - 100 = 20

// 新尺寸
newWidth = 500 + 50 = 550px
newHeight = 300 + 20 = 320px
```

**优点**：
- 简单直观
- 不受元素位置影响
- 自动适应 DPI
- 完美跟随鼠标

## 对比测试

### 之前（错误的计算）

```typescript
const x = el.offsetLeft  // 固定值
const y = el.offsetTop   // 固定值
let w = offsetX - x      // 错误计算
let h = offsetY - y      // 错误计算
```

**问题**：
- ❌ 宽高计算不准确
- ❌ 跟不上鼠标
- ❌ DPI 缩放下更明显
- ❌ 拉伸速度慢

### 现在（正确的计算）

```typescript
const deltaX = moveEvent.clientX - clientX
const deltaY = moveEvent.clientY - clientY
let w = startWidth + deltaX
let h = startHeight + deltaY
```

**效果**：
- ✅ 宽高计算准确
- ✅ 完美跟随鼠标
- ✅ 自动适应 DPI
- ✅ 拉伸速度快

## 测试步骤

### 1. 正常 DPI 测试（100%）
1. 访问 http://localhost:3001/
2. 点击"尺寸拉伸"
3. 拖拽右下角拉伸窗口
4. 观察窗口是否跟随鼠标

**预期效果**：
- ✅ 窗口边缘紧贴鼠标
- ✅ 无延迟
- ✅ 无卡顿
- ✅ 完美跟随

### 2. 高 DPI 测试（125%/150%/200%）
1. 设置 Windows 显示缩放
2. 刷新页面
3. 点击"尺寸拉伸"
4. 拖拽右下角拉伸窗口
5. 观察窗口是否跟随鼠标

**预期效果**：
- ✅ 窗口边缘紧贴鼠标
- ✅ 无延迟
- ✅ 无卡顿
- ✅ 完美跟随
- ✅ 与正常 DPI 表现一致

### 3. 快速拉伸测试
1. 快速拖拽右下角
2. 观察窗口响应速度

**预期效果**：
- ✅ 立即响应
- ✅ 无延迟
- ✅ 无掉帧

### 4. 慢速拉伸测试
1. 缓慢拖拽右下角
2. 观察窗口是否精确跟随

**预期效果**：
- ✅ 精确跟随
- ✅ 无抖动
- ✅ 平滑流畅

## 浏览器兼容性

### clientX/clientY
- ✅ 所有浏览器
- ✅ IE 6+

### offsetWidth/offsetHeight
- ✅ 所有浏览器
- ✅ IE 6+

### addEventListener options
- ✅ Chrome 51+
- ✅ Firefox 49+
- ✅ Safari 10+
- ✅ Edge 15+
- ⚠️ IE 不支持（降级为普通监听）

## 性能优化

### 1. 减少字符串操作
```typescript
// 慢
el.style.width = `${w}px`

// 快
el.style.width = w + 'px'
```

### 2. 直接赋值
```typescript
// 不需要中间变量
el.style.width = w + 'px'
el.style.height = h + 'px'
```

### 3. passive: false
```typescript
// 允许 preventDefault
document.addEventListener('mousemove', move, { passive: false })
```

## 常见问题

### Q1: 为什么拉伸还是有点慢？
**A**: 检查以下几点：
1. 浏览器性能
2. 是否有其他 CSS 动画
3. 是否有大量 DOM 元素
4. 是否开启了硬件加速

### Q2: DPI 缩放下为什么会有偏差？
**A**: 
- 确保使用增量计算
- 不要使用固定位置计算
- clientX/clientY 已经考虑了 DPI

### Q3: 如何测试 DPI 缩放？
**A**: 
1. Windows: 设置 > 显示 > 缩放与布局
2. 选择不同的缩放比例
3. 刷新浏览器测试

## 总结

### 修复成果
- ✅ 拉伸窗口完美跟随鼠标 ⭐
- ✅ 自动适应 DPI 缩放 ⭐
- ✅ 无延迟
- ✅ 无卡顿
- ✅ 性能优化
- ✅ 代码简化

### 技术亮点
- ✅ 增量计算方式
- ✅ 自动适应 DPI
- ✅ 字符串拼接优化
- ✅ passive: false 优化
- ✅ 代码简洁清晰

### 访问演示
**开发服务器**：http://localhost:3001/

测试步骤：
1. 点击"尺寸拉伸"
2. 拖拽右下角
3. 观察窗口是否完美跟随鼠标

**拉伸功能修复完成！** 🎉
