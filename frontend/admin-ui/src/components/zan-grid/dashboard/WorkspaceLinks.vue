<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { useAuthStore } from '@/store/modules/auth';
import { useRouteStore } from '@/store/modules/route';
import { useShellStore } from '@/store/modules/shell';
import { getScopedLocalStorageItem, setScopedLocalStorageItem } from '@/utils/auth/account';
import { $t } from '@/locales';
import type { QuickLinkItem } from './monitor-formatters';

const props = defineProps<{ links: QuickLinkItem[]; allowed: Set<string> }>();
const emit = defineEmits<{ navigate: [path: string] }>();
const routes = useRouteStore();
const auth = useAuthStore();
const shell = useShellStore();
const group = ref('');
const search = ref('');
const compact = ref(false);
const active = ref(-1);
const grid = ref<HTMLElement>();
const pins = ref<string[]>([]);
const sessionOnly = ref(false);
const scope = computed(() => [shell.tenantId, shell.companyCode, auth.userInfo.UserID].join(':'));
const storageKey = computed(() => 'workspace-pins:' + scope.value);

watch(scope, () => {
  pins.value = [];
  compact.value = false;
  sessionOnly.value = false;
  group.value = '';
  search.value = '';
  if (!auth.userInfo.UserID) return;
  try {
    compact.value = getScopedLocalStorageItem('workspace-compact:' + scope.value) === true;
    const saved = getScopedLocalStorageItem<unknown>(storageKey.value);
    if (Array.isArray(saved)) pins.value = [...new Set(saved.filter(p => typeof p === 'string'))];
  } catch {
    sessionOnly.value = true;
  }
}, { immediate: true });

function label(menu: App.Global.Menu) {
  return menu.i18nKey ? $t(menu.i18nKey) : menu.label;
}

// Preserve custom descriptions. Some dashboards only send the group as a subtitle.
const shortcutHints = new Map([
  ['/admin/dashboard/boss', '企业经营概览'],
  ['/admin/dashboard/ops', '运营数据与任务'],
  ['/admin/lifecycle/workbench', '业务进度跟踪'],
  ['/admin/ecbi', '订单与销售分析'],
  ['/admin/ecbi/profit', '分店铺核算毛利'],
  ['/admin/ecbi/orders', '订单明细与导入']
]);

const directory = computed(() => {
  const items = new Map<string, QuickLinkItem & { glyph?: App.Global.Menu['icon']; category: string }>();
  const shortcuts = new Map(props.links.map(link => [link.path, link]));
  function visit(menu: App.Global.Menu, category: string) {
    if (menu.children?.length) {
      menu.children.forEach(child => visit(child, category));
    } else if (props.allowed.has(menu.routePath)) {
      const path = menu.routePath;
      const link = shortcuts.get(path);
      items.set(path, {
        path, label: label(menu), category, glyph: menu.icon,
        icon: 'mdi:view-grid-outline', color: 'var(--zan-accent)', bg: 'var(--zan-active)', ...link,
        desc: link?.desc && link.desc !== category ? link.desc : shortcutHints.get(path) || category
      });
    }
  }
  routes.menus.forEach(menu => visit(menu, label(menu)));
  for (const link of props.links) {
    if (props.allowed.has(link.path) && !items.has(link.path)) items.set(link.path, { ...link, category: link.desc });
  }
  return items;
});

const groups = computed(() => [...new Set([...directory.value.values()].map(e => e.category).filter(Boolean))]);
const query = computed(() => search.value.trim().toLocaleLowerCase());
const atHome = computed(() => !query.value && !group.value);
const dailyPaths = ['/admin/oa/todocenter', '/admin/flow/tasks', '/admin/collab/tasks', '/admin/oa/calendar',
  '/admin/oa/reports', '/admin/oa/docs', '/admin/bitable', '/admin/oa/formfill', '/admin/oa/announcements'];

function resolve(paths: string[]) {
  return [...new Set(paths)].flatMap(path => {
    const item = directory.value.get(path);
    return item ? [item] : [];
  });
}

const pinned = computed(() => resolve(pins.value));
const daily = computed(() => resolve(dailyPaths).filter(item => !pins.value.includes(item.path)));
// 仅匹配已授权目录中的路径。任务用语只用于查找，不自动提交操作。
const taskNames = new Map([
  ['/admin/oa/todocenter', '待办清单 加提醒 记待办 今天要做'],
  ['/admin/flow/tasks', '待我审批 处理审批 审核申请'],
  ['/admin/collab/tasks', '分配任务 派任务 建任务'],
  ['/admin/oa/calendar', '日历 安排会议 新建日程 约会 看日程'],
  ['/admin/oa/reports', '写日报 写周报 写月报 提交汇报 抄送'],
  ['/admin/oa/docs', '写文档 新建文档 共享文档 资料库'],
  ['/admin/bitable', '建表格 建表 导入 CSV 导出 CSV 多维表 数据表 台账'],
  ['/admin/oa/formfill', '填表 发起申请 提交表单'],
  ['/admin/oa/announcements', '看公告 查公告 发布公告']
]);
const matches = computed(() => [...directory.value.values()].filter(item =>
  !query.value || [item.label, item.path, item.category, item.desc, taskNames.get(item.path) || '']
    .some(s => s.toLocaleLowerCase().replace(/\s+/g, '').includes(query.value.replace(/\s+/g, '')))
));
const entries = computed(() => {
  if (atHome.value && (pinned.value.length || props.links.length)) {
    return resolve([...pins.value, ...props.links.map(link => link.path)]);
  }
  return group.value ? matches.value.filter(item => item.category === group.value) : matches.value;
});

watch(entries, () => { active.value = -1; });
watch(groups, names => {
  if (group.value && !names.includes(group.value)) group.value = '';
});

function toggleLayout() {
  compact.value = !compact.value;
  try {
    if (auth.userInfo.UserID) setScopedLocalStorageItem('workspace-compact:' + scope.value, compact.value);
  } catch {
    sessionOnly.value = true;
  }
}

function togglePin(path: string) {
  if (!directory.value.has(path)) return;
  const active = pinned.value.map(item => item.path);
  pins.value = active.includes(path) ? active.filter(p => p !== path) : [path, ...active];
  try {
    if (auth.userInfo.UserID) setScopedLocalStorageItem(storageKey.value, pins.value);
  } catch {
    sessionOnly.value = true;
  }
}

function reset() {
  group.value = '';
  search.value = '';
}

function onSearchKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Escape') {
    if (search.value) search.value = '';
    else group.value = '';
    return;
  }
  const count = entries.value.length;
  if (!query.value || !count) return;
  if (event.key === 'Enter') {
    const match = entries.value[count === 1 ? 0 : active.value];
    if (match && !event.repeat) emit('navigate', match.path);
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const start = active.value === -1 && step < 0 ? 0 : active.value;
  active.value = (start + step + count) % count;
  nextTick(() => grid.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }));
}
</script>

<template>
  <section class="workspace-links" :class="{ compact }" aria-label="应用与快捷入口">
    <div class="workspace-head">
      <div class="heading">
        <h3>工作应用</h3>
        <span v-if="!query">{{ atHome ? directory.size : entries.length }} 个{{ atHome ? '可用' : '匹配' }}</span>
      </div>
      <div class="search-tools">
        <NInput v-model:value="search" :input-props="{ 'aria-label': '搜索应用或分类' }" clearable placeholder="搜应用或任务，如写周报" class="directory-search"
          @keydown="onSearchKey" @blur="active = -1">
          <template #prefix><icon-lucide-search class="opacity-60" /></template>
        </NInput>
        <button type="button" class="layout" :aria-pressed="compact" aria-label="紧凑列表"
          :title="compact ? '切换到图标视图' : '切换到紧凑列表'" @click="toggleLayout">
          <icon-lucide-layout-grid v-if="compact" />
          <icon-lucide-list v-else />
        </button>
      </div>
    </div>
    <div v-if="query" class="search-feedback" role="status">
      <span>{{ entries.length }} 个匹配{{ active >= 0 ? ' · ' + entries[active]?.label : '' }}</span>
      <span v-if="entries.length === 1">回车打开应用</span>
      <span v-if="entries.length > 1">↑ ↓ 选择　回车打开</span>
    </div>
    <nav aria-label="应用分类">
      <button type="button" :aria-pressed="!group" @click="group = ''">{{ query || !links.length ? '全部' : '常用' }}</button>
      <button v-for="name in groups" :key="name" type="button" :aria-pressed="group === name" @click="group = name">
        {{ name }}
      </button>
    </nav>
    <div v-if="sessionOnly" role="status">浏览器未允许保存，固定项和视图设置仅在当前页面有效。</div>
    <div v-if="entries.length" class="directory" :class="{ split: atHome && daily.length && links.length }">
      <div>
        <div v-if="atHome && links.length" class="subhead">
          <h4>{{ pinned.length ? '已固定与快捷入口' : '快捷入口' }}</h4>
          <span>点星标固定到前面</span>
        </div>
        <div ref="grid" class="app-grid">
          <div v-for="(entry, index) in entries" :key="entry.path" class="app-tile" :class="{ selected: active === index }">
            <button type="button" class="entry" :title="entry.label" @click="emit('navigate', entry.path)">
              <span class="glyph" :style="{ color: entry.color, background: entry.bg }">
                <component :is="entry.glyph" v-if="entry.glyph" />
                <SvgIcon v-else :icon="entry.icon" />
              </span>
              <span class="caption">
                <strong>{{ entry.label }}</strong>
                <small v-if="entry.desc">{{ entry.desc }}</small>
              </span>
            </button>
            <button type="button" class="pin" :aria-pressed="pins.includes(entry.path)"
              :aria-label="(pins.includes(entry.path) ? '取消固定' : '固定') + entry.label"
              :title="pins.includes(entry.path) ? '取消固定' : '固定到常用'" @click="togglePin(entry.path)">
              <icon-lucide-star />
            </button>
          </div>
        </div>
      </div>
      <aside v-if="atHome && daily.length && links.length">
        <div class="subhead"><h4>日常办公</h4></div>
        <div class="daily">
          <button v-for="item in daily" :key="item.path" type="button" @click="emit('navigate', item.path)">
            <component :is="item.glyph" v-if="item.glyph" />
            <SvgIcon v-else :icon="item.icon" />
            {{ item.label }}
          </button>
        </div>
      </aside>
    </div>
    <div v-else class="empty">
      <span>{{ group ? '当前分类没有匹配的应用。' : '没有找到可用的应用。' }}</span>
      <button v-if="group && matches.length" class="cross-group" type="button" @click="group = ''">
        查看全部分类的 {{ matches.length }} 个结果
      </button>
      <button v-else-if="group || query" type="button" @click="reset">清除筛选</button>
    </div>
  </section>
</template>

<style scoped>
.workspace-links { container-type: inline-size; padding: 18px; border: 1px solid var(--zan-line); border-radius: var(--zan-radius); }
.workspace-head, .subhead, .heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
h3 { font-size: 17px; font-weight: 650; white-space: nowrap; }
h4 { font-size: 14px; font-weight: 600; }
.heading span, .subhead span { font-size: 12px; color: var(--zan-muted); }
.subhead { margin-bottom: 12px; }
.search-tools { display: flex; gap: 6px; min-width: 0; width: min(350px, 68%); }
.directory-search { min-width: 0; flex: 1; }
.search-feedback { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; font-size: 12px; color: var(--zan-muted); margin-top: 8px; }
.layout { border: 1px solid var(--zan-line); border-radius: 6px; display: grid; place-items: center; width: 36px; font-size: 18px; }
.layout:hover, .layout[aria-pressed=true], .app-tile.selected { background: var(--zan-active); color: var(--zan-accent); }
nav { margin: 12px 0 16px; padding-bottom: 12px; border-bottom: 1px solid var(--zan-line); display: flex; flex-wrap: wrap; gap: 4px; }
button { background: transparent; color: inherit; }
nav button { padding: 6px 11px; font-size: 13px; border-radius: 6px; color: var(--zan-muted); }
nav button[aria-pressed='true'] { background: var(--zan-active); color: var(--zan-accent); font-weight: 600; }
nav button:hover, .daily button:hover { background: var(--zan-subtle); }
.directory { display: grid; gap: 20px; grid-template-columns: minmax(0, 1fr); }
.app-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 10px; }
.app-tile { display: flex; align-items: center; background: var(--zan-surface); border-radius: var(--zan-radius); border: 1px solid var(--zan-line); }
.app-tile.selected, .app-tile:hover, .app-tile:focus-within { border-color: var(--zan-accent); }
.entry { display: flex; flex: 1; min-width: 0; align-items: center; gap: 12px; padding: 14px 0 14px 14px; text-align: left; }
button:focus-visible { outline: 2px solid var(--zan-accent); outline-offset: 1px; }
.pin { padding: 10px; color: var(--zan-muted); opacity: .7; font-size: 16px; }
.pin:hover, .pin[aria-pressed='true'] { color: var(--zan-accent); opacity: 1; }
.pin[aria-pressed='true'] svg { fill: currentColor; }
.glyph { width: 40px; height: 40px; flex: none; border-radius: 10px; display: grid; place-items: center; font-size: 21px; }
.caption { display: grid; gap: 3px; min-width: 0; }
.caption strong { font-size: 15px; font-weight: 600; }
.caption small { font-size: 12px; color: var(--zan-muted); }
.caption > * { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.daily { display: grid; grid-template-columns: repeat(auto-fit, minmax(122px, 1fr)); gap: 4px; }
.daily button { padding: 7px; display: flex; align-items: center; gap: 9px; text-align: left; border-radius: 6px; }
.daily button :deep(svg) { color: var(--zan-accent); font-size: 17px; }
.empty { padding: 24px 0; color: var(--zan-muted); text-align: center; }
.empty button { color: var(--zan-accent); }
@container (min-width: 820px) {
  .split { grid-template-columns: minmax(0, 1fr) minmax(286px, 31%); }
  aside { border-left: 1px solid var(--zan-line); padding-left: 18px; }
}
@media (max-width: 640px) {
  .workspace-links { padding: 10px; }
}
@container (max-width: 690px) {
  nav { margin: 8px 0 12px; padding-bottom: 8px; display: grid; grid-template-columns: repeat(auto-fit, minmax(74px, 1fr)); gap: 2px; }
  nav button { padding: 8px 2px; }
  .pin, .daily button, .layout { min-height: 40px; min-width: 40px; }
  .subhead { margin-bottom: 8px; }
}
@container (max-width: 455px) {
  .heading span { display: none; }
  .app-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .app-tile { position: relative; }
  .pin { position: absolute; top: 0; right: 0; }
  .entry { padding: 8px 5px; flex-direction: column; text-align: center; gap: 5px; }
  .glyph { width: 32px; height: 32px; font-size: 18px; }
  .caption { max-width: 100%; }
  .caption strong { font-size: 14px; }
}
.compact .app-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 4px 12px; }
.compact .app-tile { border-radius: 4px; }
.compact .pin { position: static; }
.compact .entry { flex-direction: row; gap: 8px; padding: 7px 0 7px 8px; text-align: left; }
.compact .glyph { width: 28px; height: 28px; border-radius: 6px; font-size: 16px; }
.compact .caption { flex: 1; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.compact .caption strong { font-size: 14px; }
.compact .caption small { max-width: 9em; }
@container (max-width: 280px) {
  .workspace-head { flex-wrap: wrap; }
  .search-tools { width: 100%; }
  .app-grid { grid-template-columns: 1fr; }
  .compact .caption { grid-template-columns: 1fr; }
}
</style>
