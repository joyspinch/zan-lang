import { audiences, setupCommand, projectPrompt } from './onboarding.js';
import { ecosystemGroups, standardLibrary } from './ecosystem.js';
import { searchItems, downloadsUrl } from './content.js';
import { differences, platforms } from './capabilities.js';

const $ = (selector) => document.querySelector(selector);
const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const downloadLink = (label) => `<a class="text-link" href="${downloadsUrl}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;

function keyboardTabs(container, select) {
  const buttons = [...container.querySelectorAll('[role="tab"]')];
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button));
    button.addEventListener('keydown', (event) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
      buttons[nextIndex].focus();
      select(buttons[nextIndex]);
    });
  });
}

function selectTab(button, panel) {
  const changed = button.getAttribute('aria-selected') !== 'true';
  [...button.parentElement.querySelectorAll('[role="tab"]')].forEach((item) => {
    item.setAttribute('aria-selected', String(item === button));
    item.tabIndex = item === button ? 0 : -1;
  });
  panel.setAttribute('aria-labelledby', button.id);
  return changed;
}

function initAudiences() {
  const introductions = {
    developer: '用熟悉的类、泛型和 async/await，试做一个原生工具或服务。',
    beginner: '先说出你想做什么，复制一句话给 AI，让它带你完成第一个作品。',
    agent: '从本地 SDK 查询真实接口，用编译与运行结果推进开发。',
  };
  const panel = $('#audience-panel');
  const render = (button) => {
    const item = audiences[button.dataset.audience];
    const changed = selectTab(button, panel);
    panel.innerHTML = `<div class="audience-lead"><p class="eyebrow">${item.eyebrow}</p><h3>${item.title}</h3><p>${introductions[button.dataset.audience] || item.description}</p><a class="button button-primary" href="${item.href}"${item.href.startsWith('./') ? ' target="_blank"' : ''}>${item.action} ${icon('arrow')}</a></div><div class="audience-points">${item.points.map(([title, description]) => `<details class="detail-disclosure"><summary>${title}</summary><p>${description}</p></details>`).join('')}</div><div class="audience-boundary"><details class="detail-disclosure"><summary>这条路径适合我吗？了解准备与边界</summary><p>${item.description}</p><p>${item.boundary}</p></details></div>`;
    if (changed) panel.dispatchEvent(new CustomEvent('zan:panel-change', { bubbles: true }));
  };
  keyboardTabs($('.audience-tabs'), render);
  render($('#audience-developer'));
}

function initDifferences() {
  const previews = {
    'MARKUP → 138 NATIVE CONTROLS': ['写 HTML/CSS，直出原生硬件加速控件', '138 个原生控件 + D3D12/Vulkan/Metal 2D/3D，彻底告别打包 Chromium。'],
    'COMPILER-LEVEL BINDING & ADT': ['双向 Binding<T> 与泛型 ADT 进编译器', '编译期静态检查的双向数据绑定与穷尽 switch 模式匹配，少写样板代码。'],
    'ARC WITHOUT LIFETIME TAX': ['无 GC 停顿，也无生命周期标注税', 'MIR 层 ARC 优化 + 8B 对象页，调试退出自动打印完整孤儿引用环路径。'],
    'EXACT NAMESPACE PRUNING': ['全源码透明，按 using 精确裁剪', 'using X; 绝不级联拉入 X.Y 子命名空间，88 包按需编译零膨胀。'],
    'SELF-HOSTED FULL-STACK TOOLCHAIN': ['纯 Zan 自举，一条命令直出多端产物', '编译器/运行时/LSP/DAP 全纯 Zan 主干，内置 APK v2 / IPA / HAP 打包。'],
    'EVIDENCE-FIRST AI WORKFLOW': ['源码、索引与诊断直连 AI 工具链', '拒绝盲猜：通过 zan-mcp 与 --api 查真实签名、读实现源码、跑编译验证。'],
  };
  $('#difference-cards').innerHTML = differences.map((item, index) => {
    const [title, description] = previews[item.label] || [item.title, item.description];
    return `<article class="difference-card"><p class="eyebrow">0${index + 1} / ${item.label}</p><h3>${escape(title)}</h3><p>${escape(description)}</p><details class="detail-disclosure"><summary>展开技术实现与边界</summary><p>${escape(item.description)}</p><div class="difference-detail">${escape(item.detail)}</div>${downloadLink('获取 SDK 与相关包')}</details></article>`;
  }).join('');
}

function initSetup() {
  $('#ai-setup').innerHTML = `<article class="setup-card"><span class="setup-number">01</span><h3>下载并解压 Zan SDK</h3><p>按发布仓库的当前说明获取 Windows SDK，完整解压后从终端调用编译器。</p>${downloadLink('获取 Zan SDK')}<small>这是已打包的开发工具，日常使用无需自行编译工具链。</small><details class="detail-disclosure"><summary>检查目录与获取方式</summary><p>以 <code>D:\\Zan</code> 为例，确认 SDK 包含 <code>tools/zan-mcp.exe</code> 与 <code>toolchain/zanc.exe</code>。</p><p>保留完整目录与随附的 DLL、toolchain、stdlib；项目放在 SDK 目录之外。其他系统与额外包的可用情况以发布仓库说明为准。</p></details></article><article class="setup-card"><span class="setup-number">02</span><h3>初始化 AI 接入</h3><p>替换示例路径，在 PowerShell 中运行。</p><div class="setup-command"><pre id="init-command">${escape(setupCommand)}</pre><button class="copy-action" data-copy-target="init-command">复制 PowerShell 命令 ↗</button></div><details class="detail-disclosure"><summary>会安装什么？已有配置如何处理？</summary><p>安装项目规则、技能，以及 Claude Code、Cursor、VS Code 的配置。已有文件默认跳过，不会自动合并配置；它还不会创建应用代码。</p></details></article><article class="setup-card"><span class="setup-number">03</span><h3>连接并确认</h3><p>用 AI 编辑器打开项目，启用 MCP，让 AI 调用 <code>zan_start_here</code>。</p><button class="text-link" data-guide="ai">查看三个编辑器的具体配置 ↗</button><details class="detail-disclosure"><summary>确认项目与排查连接</summary><p>打开 <code>D:\\work\\hello-zan</code>（替换为实际项目路径），按客户端提示启用项目 MCP，确认工具看到的是这个项目。</p><p>若工具没有出现：检查配置中的 SDK 路径、项目目录及客户端启用状态。已有 MCP 配置时，请手动合并 zan 节点。</p></details></article>`;
  const idea = $('#project-idea');
  const custom = $('#project-custom');
  const updatePrompt = () => { $('#project-prompt').textContent = projectPrompt(idea.value, custom.value); };
  idea.addEventListener('change', () => {
    custom.value = '';
    updatePrompt();
  });
  custom.addEventListener('input', updatePrompt);
  updatePrompt();
  const oldPromptButton = $('#copy-ai-prompt');
  const replacement = oldPromptButton.cloneNode(true);
  oldPromptButton.replaceWith(replacement);
  replacement.dataset.copyTarget = 'project-prompt';
  const copyFeedback = new WeakMap();
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-copy-target]');
    if (!button) return;
    const target = document.getElementById(button.dataset.copyTarget);
    if (!target) return;
    const feedback = copyFeedback.get(button) || { nodes: [...button.childNodes].map(node => node.cloneNode(true)), timer: 0 };
    window.clearTimeout(feedback.timer);
    copyFeedback.set(button, feedback);
    try {
      await navigator.clipboard.writeText(target.textContent);
      button.textContent = '已复制 ✓';
    } catch {
      for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      }
      const range = document.createRange();
      range.selectNodeContents(target);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      button.textContent = '已选中文本，请按 Ctrl/Cmd+C';
    }
    window.clearTimeout(feedback.timer);
    feedback.timer = window.setTimeout(() => {
      button.replaceChildren(...feedback.nodes);
      copyFeedback.delete(button);
    }, 2500);
  });
}

function initPlatforms() {
  const boundaries = {
    windows: '主力平台（D3D12 2D/3D 已落地）；ARM64 待实体机验收，老旧 CPU 用 --cpu-profile baseline。',
    linux: '静态 musl ELF 服务端已验证；GUI 需 X11/XWayland，ARM64 实体机 GUI 待验收。',
    macos: 'Cocoa/Metal 3/WKWebView 已实现；完整实机验收与 Apple 公证交付链持续完善。',
    android: '纯 Zan 原生 APK v2 调试签名已落地；上架需正式签名密钥并按机型实测。',
    ios: 'UIKit GUI 与 --emit-ipa 已实现；真机验收与 App Store 正式签名需单独准备。',
    openharmony: '纯 Zan --emit-hap 一键打包与模拟器 GUI 已落地；ARM64 真机与上架签名需复验。',
    wasi: '单线程模型，原生网络与 SharedTable 不完整；正式发布需整合宿主。',
  };
  const tabs = $('#platform-tabs');
  const panel = $('#platform-panel');
  tabs.innerHTML = platforms.map((item, index) => `<button role="tab" id="platform-${item.id}" aria-controls="platform-panel" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-platform="${item.id}">${item.title}</button>`).join('');
  function render(button) {
    const item = platforms.find((platform) => platform.id === button.dataset.platform);
    const changed = selectTab(button, panel);
    panel.innerHTML = `<div class="platform-lead"><span class="platform-badge">${item.status}</span><h3>${item.title}</h3><p>${item.description}</p><code>${item.arch}</code><p class="boundary">${boundaries[item.id] || item.limit}</p></div><details class="detail-disclosure"><summary>${item.title} 的编译、运行与交付证据</summary><dl class="platform-facts"><div><dt>编译</dt><dd>${item.compile}</dd></div><div><dt>运行</dt><dd>${item.run}</dd></div><div><dt>界面</dt><dd>${item.gui}</dd></div><div><dt>交付</dt><dd>${item.ship}</dd></div><div><dt>边界</dt><dd class="boundary">${item.limit}</dd></div></dl></details>`;
    if (changed) panel.dispatchEvent(new CustomEvent('zan:panel-change', { bubbles: true }));
  }
  keyboardTabs(tabs, render);
  render($('#platform-' + platforms[0].id));
}

function initEcosystem() {
  const uses = {
    desktop: '138 原生控件、HTML/CSS 界面、GPU 3D/CAD 与免 FFmpeg 音视频。',
    server: '全栈协议、原生 Web、DAG 工作流与多人实时协同服务端。',
    data: '多数据库/ORM/ZanDb、BM25 与零 GUI 无头 Excel/Word/PPT/多维表。',
    game: '固定步长无头仿真核与 7 大可复用玩法组件包。',
    system: '桌面集成、国密加密、目录监视、结构化日志与原子更新。',
    integration: '大模型 RAG/Agent、8 大商业与安防 SDK、Lua 与测试基准工具。',
  };
  $('#ecosystem-map').innerHTML = ecosystemGroups.map((item) => `<article class="ecosystem-domain">${icon(item.icon)}<h3>${item.title}</h3><p>${uses[item.id] || item.description}</p><span class="domain-package-count">${item.packages.length} 个扩展包</span><button type="button" class="text-link domain-explore" data-explore-category="${item.id}" aria-controls="packages-grid" aria-label="探索${escape(item.title)}的 ${item.packages.length} 个包">探索 ${item.packages.length} 个包 ${icon('arrow')}</button><details class="detail-disclosure"><summary>查看${item.title}包与应用思路</summary><p>${item.description}</p><div class="domain-example"><strong>应用思路：</strong>${item.example}<small>项目方向示意，不代表已有成品或生产验证。</small></div><div class="domain-packages">${item.packages.map((name) => `<span>${name}</span>`).join('')}</div></details></article>`).join('');
  $('#stdlib-foundation').innerHTML = `<h3>System：所有应用的公共基础</h3><p>核心标准库随 SDK 提供，扩展能力按包引入。</p><details class="detail-disclosure"><summary>查看 ${standardLibrary.length} 项标准库基础能力</summary><p>包名与命名空间不同，部分扩展包也使用 System.* 命名空间。</p><div class="stdlib-list">${standardLibrary.map((item) => `<div><h4>${item.title}</h4><p>${item.description}</p></div>`).join('')}</div></details>`;
}

function enhanceGuides() {
  searchItems.push(...[
    ['为什么选择 Zan', '开发者、新手、AI 智能体的三条入门路径', 'why-zan', 'spark'],
    ['用 AI 开始', '复制一句话，让 AI 引导下载 SDK、准备环境并做出作品', 'ai-start', 'spark'],
    ['下载 SDK 与相关包', '官方发布、版本说明与可用的 SDK', 'start', 'box'],
    ['原生平台支持', 'Windows Linux macOS Android iOS OpenHarmony WASI', 'platforms', 'chip'],
    ['Zan 的差异化', '按需编译、源码驱动、界面与应用交付', 'difference', 'code'],
  ].map(([title, description, section, iconName]) => ({ title, description, section, kind: 'SECTION', icon: iconName })));
}

[initAudiences, initDifferences, initSetup, initPlatforms, initEcosystem, enhanceGuides].forEach((init) => {
  try { init(); } catch (error) { console.error('Zan site section failed:', init.name, error); }
});
