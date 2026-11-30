<template>
  <div class="demo-container">
    <div class="header">
      <h1>🎨 ZanLayer 演示</h1>
      <p class="subtitle">一个功能完整的 Vue 3 弹层组件库</p>
    </div>
    
    <section>
      <h2>基础消息</h2>
      <button @click="openMsg1">成功消息</button>
      <button @click="openMsg2">失败消息</button>
      <button @click="openMsg3">警告消息</button>
      <button @click="openMsg4">详情消息</button>
      <button @click="openMsg5">哭脸消息</button>
      <button @click="openMsg6">笑脸消息</button>
      <button @click="openMsg7">警告图标</button>
    </section>

    <section>
      <h2>确认框</h2>
      <button @click="openConfirm">确认框</button>
    </section>

    <section>
      <h2>加载动画</h2>
      <button @click="loading0">加载 (1)</button>
      <button @click="loading1">加载 (2)</button>
      <button @click="loading2">加载 (3)</button>
    </section>

    <section>
      <h2>模态弹层</h2>
      <button @click="openBase">基础弹层</button>
      <button @click="openSize">指定尺寸</button>
      <button @click="openOffset">指定位置</button>
      <button @click="openIframe">远程窗体</button>
      <button @click="openMaxmin">缩小放大（鼠标悬停按钮查看 Tooltip）</button>
      <button @click="openResize">尺寸拉伸</button>
    </section>

    <section>
      <h2>尺寸控制</h2>
      <button @click="openConstrainedResize">打开尺寸约束弹层</button>
      <button @click="resizeDialogLarge">程序化放大</button>
      <button @click="resizeDialogSmall">程序化缩小</button>
      <button @click="closeResizeDialog">关闭尺寸约束弹层</button>
      <p class="section-tip">先打开，再测试程序化改大小和拖拽拉伸边界。</p>
    </section>

    <section>
      <h2>动画效果</h2>
      <button @click="openAnim0">默认动画</button>
      <button @click="openAnim1">从上掉落</button>
      <button @click="openAnim2">从下飞入</button>
      <button @click="openAnim3">从左飞入</button>
      <button @click="openAnim4">旋转飞入</button>
      <button @click="openAnim5">渐显</button>
      <button @click="openAnim6">抖动</button>
    </section>

    <section>
      <h2>抽屉</h2>
      <button @click="openTopDrawer">上</button>
      <button @click="openBottomDrawer">下</button>
      <button @click="openLeftDrawer">左</button>
      <button @click="openRightDrawer">右</button>
    </section>

    <section>
      <h2>通知消息</h2>
      <button @click="baseNotifyRT">右上位置</button>
      <button @click="baseNotifyRB">右下位置</button>
      <button @click="baseNotifyLT">左上位置</button>
      <button @click="baseNotifyLB">左下位置</button>
      <button @click="NotifySuccess">成功通知</button>
      <button @click="NotifyFailure">失败通知</button>
      <button @click="NotifyWarm">警告通知</button>
      <button @click="NotifyInfo">信息通知</button>
    </section>

    <section>
      <h2>图片预览</h2>
      <button @click="signleImg">查看图片</button>
    </section>

    <section>
      <h2>输入层</h2>
      <button @click="openPrompt">输入框</button>
      <button @click="openPromptTextarea">文本域</button>
    </section>

    <section>
      <h2>Tips 提示 (吸附提示)</h2>
      <div style="display: flex; gap: 20px; align-items: center;">
        <button @mouseenter="showTips1" @mouseleave="hideTips">上方吸附</button>
        <button @mouseenter="showTips2" @mouseleave="hideTips">右侧吸附</button>
        <button @mouseenter="showTips3" @mouseleave="hideTips">下方吸附</button>
        <button @mouseenter="showTips4" @mouseleave="hideTips">左侧吸附</button>
      </div>
      <p style="margin-top: 10px; color: #666; font-size: 12px;">鼠标悬停在按钮上查看吸附提示效果</p>
    </section>

    <section>
      <h2>自定义按钮</h2>
      <button @click="openCustomBtn">自定义按钮</button>
    </section>

    <section>
      <h2>控制方法</h2>
      <button @click="open">打开</button>
      <button @click="close">关闭</button>
      <button @click="closeAll">关闭所有</button>
      <button @click="reset">重置</button>
      <button @click="min">最小化</button>
      <button @click="full">最大化</button>
      <button @click="revert">复原</button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, h } from 'vue'
import { zanLayer } from '../src/index'
import Tips from '../src/component/Tips.vue'

const id = ref()
const resizeDialogId = ref('')

const openMsg1 = () => {
  zanLayer.msg('成功消息', { icon: 1, time: 1000 })
}

const openMsg2 = () => {
  zanLayer.msg('失败消息', { icon: 2, time: 1000 })
}

const openMsg3 = () => {
  zanLayer.msg('警告消息', { icon: 3, time: 1000 })
}

const openMsg4 = () => {
  zanLayer.msg('详情消息', { icon: 4, time: 1000 })
}

const openMsg5 = () => {
  zanLayer.msg('哭脸图标', { icon: 5, time: 1000 })
}

const openMsg6 = () => {
  zanLayer.msg('笑脸图标', { icon: 6, time: 100000 })
}

const openMsg7 = () => {
  zanLayer.msg('警告图标', { icon: 7, time: 1000 })
}

const openConfirm = () => {
  zanLayer.confirm('ZanLayer 已经完成')
}

const loading0 = () => {
  zanLayer.load(0, { time: 3000 })
}

const loading1 = () => {
  zanLayer.load(1, { time: 3000 })
}

const loading2 = () => {
  zanLayer.load(2, { time: 3000 })
}

const openBase = () => {
  zanLayer.open({
    type: 1,
    title: '标题',
    content: '内容'
  })
}

const openSize = () => {
  zanLayer.open({
    type: 1,
    title: '标题',
    area: ['400px', '400px'],
    content: '内容'
  })
}

const openOffset = () => {
  zanLayer.open({
    type: 1,
    title: '标题',
    offset: ['100px', '100px'],
    content: '内容'
  })
}

const openIframe = () => {
  zanLayer.open({
    type: 2,
    title: '标题',
    resize: true,
    area: ['90%', '90%'],
    content: 'https://www.baidu.com'
  })
}

const openMaxmin = () => {
  zanLayer.open({
    type: 1,
    maxmin: true,
    title: '标题',
    content: '内容',
  })
}

const openResize = () => {
  zanLayer.open({
    type: 1,
    title: '标题',
    resize: true,
    content: '内容'
  })
}

const openConstrainedResize = () => {
  if (resizeDialogId.value) {
    zanLayer.close(resizeDialogId.value)
  }

  resizeDialogId.value = zanLayer.open({
    type: 1,
    title: '尺寸约束验证',
    width: 640,
    height: 420,
    minWidth: 480,
    minHeight: 320,
    maxWidth: 900,
    maxHeight: 620,
    resize: true,
    maxmin: true,
    shade: false,
    shadeClose: false,
    content: `
      <div style="padding: 12px; line-height: 1.7;">
        <div><strong>初始尺寸：</strong>640 x 420</div>
        <div><strong>最小尺寸：</strong>480 x 320</div>
        <div><strong>最大尺寸：</strong>900 x 620</div>
        <div style="margin-top: 8px; color: #666;">
          可拖拽右下角测试边界，再点击页面按钮测试程序化改大小。
        </div>
      </div>
    `,
  })
}

const resizeDialogLarge = () => {
  if (!resizeDialogId.value) return
  zanLayer.resize(resizeDialogId.value, {
    width: 880,
    height: 600
  })
}

const resizeDialogSmall = () => {
  if (!resizeDialogId.value) return
  zanLayer.resize(resizeDialogId.value, {
    width: 360,
    height: 220
  })
}

const closeResizeDialog = () => {
  if (!resizeDialogId.value) return
  zanLayer.close(resizeDialogId.value)
  resizeDialogId.value = ''
}

const openTopDrawer = () => {
  zanLayer.drawer({
    title: '标题',
    content: '内容',
    offset: 't'
  })
}

const openBottomDrawer = () => {
  zanLayer.drawer({
    title: '标题',
    content: '内容',
    offset: 'b'
  })
}

const openLeftDrawer = () => {
  zanLayer.drawer({
    title: '标题',
    content: '内容',
    offset: 'l'
  })
}

const openRightDrawer = () => {
  zanLayer.drawer({
    title: '标题',
    content: '内容',
    offset: 'r'
  })
}

const baseNotifyRT = () => {
  zanLayer.notify({
    title: '这是标题',
    content: '默认就是右上，也是用得最多的'
  })
}

const baseNotifyRB = () => {
  zanLayer.notify({
    title: '这是标题',
    content: '默认就是右上，也是用得最多的',
    offset: 'rb',
  })
}

const baseNotifyLT = () => {
  zanLayer.notify({
    title: '这是标题',
    content: '默认就是右上，也是用得最多的',
    offset: 'lt',
  })
}

const baseNotifyLB = () => {
  zanLayer.notify({
    title: '这是标题',
    content: '默认就是右上，也是用得最多的',
    offset: 'lb',
  })
}

const NotifySuccess = () => {
  zanLayer.notify({
    title: 'Success',
    content: '这是一个成功通知',
    icon: 1
  })
}

const NotifyFailure = () => {
  zanLayer.notify({
    title: 'Error',
    content: '这是一个错误通知',
    icon: 2
  })
}

const NotifyWarm = () => {
  zanLayer.notify({
    title: 'Warning',
    content: '这是一个警告通知',
    icon: 3
  })
}

const NotifyInfo = () => {
  zanLayer.notify({
    title: 'Question',
    content: '这是一个信息通知',
    icon: 4
  })
}

const signleImg = () => {
  zanLayer.photos({
    imgList: [{ src: 'https://picsum.photos/800/600', alt: 'ZanLayer' }]
  })
}

const openPrompt = () => {
  zanLayer.prompt({
    title: '请输入密码',
    formType: 'password',
    value: '123',
    maxLength: 32,
    yes(layero, data) {
      zanLayer.msg('你输入了：' + data)
      zanLayer.close(layero)
    }
  })
}

const openPromptTextarea = () => {
  zanLayer.prompt({
    title: '输入内容',
    formType: 'textarea',
    value: 'SomeContent',
    btn: [
      {
        text: '提交',
        callback(layero, data) {
          zanLayer.msg('你输入了：' + data)
          zanLayer.close(layero)
        }
      }
    ]
  })
}

const openCustomBtn = () => {
  zanLayer.open({
    type: 1,
    title: '自定义按钮',
    content: '你如何看待 ZanLayer 的发布',
    btn: [
      {
        text: '站着看',
        callback: (id) => {
          zanLayer.msg('站着看')
          zanLayer.close(id)
        }
      },
      {
        text: '坐着看',
        callback: (id) => {
          zanLayer.msg('坐着看')
          zanLayer.close(id)
        }
      }
    ]
  })
}

const open = () => {
  id.value = zanLayer.open({ title: '标题', content: '内容', shade: false, maxmin: true })
}

const close = () => {
  zanLayer.close(id.value)
}

const closeAll = () => {
  zanLayer.closeAll()
}

const reset = () => {
  zanLayer.reset(id.value)
}

const min = () => {
  zanLayer.min(id.value)
}

const full = () => {
  zanLayer.full(id.value)
}

const revert = () => {
  zanLayer.revert(id.value)
}

const openAnim0 = () => {
  zanLayer.open({
    type: 1,
    title: '默认动画',
    content: '默认缩放动画',
    anim: 0
  })
}

const openAnim1 = () => {
  zanLayer.open({
    type: 1,
    title: '从上掉落',
    content: '从上掉落动画',
    anim: 1
  })
}

const openAnim2 = () => {
  zanLayer.open({
    type: 1,
    title: '从下飞入',
    content: '从下飞入动画',
    anim: 2
  })
}

const openAnim3 = () => {
  zanLayer.open({
    type: 1,
    title: '从左飞入',
    content: '从左飞入动画',
    anim: 3
  })
}

const openAnim4 = () => {
  zanLayer.open({
    type: 1,
    title: '旋转飞入',
    content: '旋转飞入动画',
    anim: 4
  })
}

const openAnim5 = () => {
  zanLayer.open({
    type: 1,
    title: '渐显',
    content: '渐显动画',
    anim: 5
  })
}

const openAnim6 = () => {
  zanLayer.open({
    type: 1,
    title: '抖动',
    content: '抖动动画',
    anim: 6
  })
}

let tipsIds = {}
let tipsTimers = {}

const showTips1 = (e) => {
  const key = 'tips1'
  if (tipsTimers[key]) clearTimeout(tipsTimers[key])
  if (tipsIds[key]) return
  
  const btn = e.target
  if (!btn) return
  const rect = btn.getBoundingClientRect()
  
  // 上方提示：按钮上方，居中对齐
  tipsIds[key] = zanLayer.open({
    type: 1,
    title: false,
    closeBtn: false,
    shade: false,
    layerClasses: 'zan-layer-tips',
    content: h(Tips, { content: '这是上方的吸附提示', direction: 'top' }),
    offset: [(rect.top - 50) + 'px', (rect.left + rect.width / 2 - 75) + 'px'],
    area: ['150px', 'auto'],
    time: 0,
    anim: -1
  })
}

const showTips2 = (e) => {
  const key = 'tips2'
  if (tipsTimers[key]) clearTimeout(tipsTimers[key])
  if (tipsIds[key]) return
  
  const btn = e.target
  if (!btn) return
  const rect = btn.getBoundingClientRect()
  
  // 右侧提示：按钮右侧，垂直居中
  tipsIds[key] = zanLayer.open({
    type: 1,
    title: false,
    closeBtn: false,
    shade: false,
    layerClasses: 'zan-layer-tips',
    content: h(Tips, { content: '这是右侧的吸附提示', direction: 'right' }),
    offset: [(rect.top + rect.height / 2 - 20) + 'px', (rect.right + 10) + 'px'],
    area: ['150px', 'auto'],
    time: 0,
    anim: -1
  })
}

const showTips3 = (e) => {
  const key = 'tips3'
  if (tipsTimers[key]) clearTimeout(tipsTimers[key])
  if (tipsIds[key]) return
  
  const btn = e.target
  if (!btn) return
  const rect = btn.getBoundingClientRect()
  
  // 下方提示：按钮下方，居中对齐
  tipsIds[key] = zanLayer.open({
    type: 1,
    title: false,
    closeBtn: false,
    shade: false,
    layerClasses: 'zan-layer-tips',
    content: h(Tips, { content: '这是下方的吸附提示', direction: 'bottom' }),
    offset: [(rect.bottom + 10) + 'px', (rect.left + rect.width / 2 - 75) + 'px'],
    area: ['150px', 'auto'],
    time: 0,
    anim: -1
  })
}

const showTips4 = (e) => {
  const key = 'tips4'
  if (tipsTimers[key]) clearTimeout(tipsTimers[key])
  if (tipsIds[key]) return
  
  const btn = e.target
  if (!btn) return
  const rect = btn.getBoundingClientRect()
  
  // 左侧提示：按钮左侧，垂直居中
  tipsIds[key] = zanLayer.open({
    type: 1,
    title: false,
    closeBtn: false,
    shade: false,
    layerClasses: 'zan-layer-tips',
    content: h(Tips, { content: '这是左侧的吸附提示', direction: 'left' }),
    offset: [(rect.top + rect.height / 2 - 20) + 'px', (rect.left - 160) + 'px'],
    area: ['150px', 'auto'],
    time: 0,
    anim: -1
  })
}

const hideTips = (e) => {
  // 根据按钮确定要关闭哪个 tips
  const btn = e.target
  const text = btn.textContent
  let key = ''
  
  if (text.includes('上方')) key = 'tips1'
  else if (text.includes('右侧')) key = 'tips2'
  else if (text.includes('下方')) key = 'tips3'
  else if (text.includes('左侧')) key = 'tips4'
  
  if (!key) return
  
  // 延迟关闭，避免鼠标移动到提示框时闪烁
  tipsTimers[key] = setTimeout(() => {
    if (tipsIds[key]) {
      zanLayer.close(tipsIds[key])
      delete tipsIds[key]
    }
  }, 100)
}
</script>

<style scoped>
.demo-container {
  padding: 15px;
  max-width: 1200px;
  margin: 0 auto;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

.header {
  text-align: center;
  margin-bottom: 20px;
  padding: 20px 0;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 6px;
  color: white;
}

h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 600;
}

.subtitle {
  margin: 8px 0 0;
  font-size: 14px;
  opacity: 0.9;
}

section {
  margin-bottom: 15px;
  padding: 15px;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  transition: all 0.3s;
}

section:hover {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}

h2 {
  font-size: 16px;
  color: #333;
  margin: 0 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid #f0f0f0;
  font-weight: 500;
}

.section-tip {
  margin: 8px 4px 0;
  color: #666;
  font-size: 12px;
}

button {
  margin: 4px;
  padding: 6px 12px;
  background: #16baaa;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.3s;
  font-weight: 500;
}

button:hover {
  background: #13a89e;
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(22, 186, 170, 0.3);
}

button:active {
  background: #0f8c82;
  transform: translateY(0);
}

lay-button {
  display: inline-block;
  margin: 4px;
  padding: 6px 12px;
  background: #16baaa;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.3s;
  font-weight: 500;
}

lay-button:hover {
  background: #13a89e;
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(22, 186, 170, 0.3);
}

lay-button:active {
  background: #0f8c82;
  transform: translateY(0);
}
</style>
