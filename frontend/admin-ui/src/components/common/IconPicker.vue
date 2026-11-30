<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { NButton, NEmpty, NInput, NModal, NScrollbar, NTag } from 'naive-ui';
import { Icon } from '@iconify/vue';
import { ALL_ICON_ITEMS, ICON_CATEGORIES } from '@/constants/icon-catalog';

interface Props {
  modelValue?: string;
  placeholder?: string;
  autoOpen?: boolean;
  overlayClass?: string;
}

interface Emits {
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: '',
  placeholder: '选择图标',
  autoOpen: false,
  overlayClass: ''
});

const emit = defineEmits<Emits>();

const searchText = ref('');
const selectedCategory = ref('all');
const showPicker = ref(false);
const customIcon = ref('');
const showCustomInput = ref(false);

const filteredIcons = computed(() => {
  let icons = ALL_ICON_ITEMS;

  if (selectedCategory.value !== 'all') {
    icons = icons.filter(item => item.category === selectedCategory.value);
  }

  const rawSearch = searchText.value.trim();
  if (rawSearch) {
    const lowerText = rawSearch.toLowerCase();
    icons = icons.filter(
      item =>
        item.name.toLowerCase().includes(lowerText) ||
        item.icon.toLowerCase().includes(lowerText) ||
        item.cnName.includes(rawSearch)
    );
  }

  return icons;
});

function selectIcon(iconName: string) {
  emit('update:modelValue', iconName);
  emit('change', iconName);
  showPicker.value = false;
}

function useCustomIcon() {
  const value = customIcon.value.trim();
  if (value) {
    selectIcon(value);
  }
}

function clearIcon() {
  emit('update:modelValue', '');
  emit('change', '');
}

function openPicker() {
  showPicker.value = true;
  searchText.value = '';
  selectedCategory.value = 'all';
  customIcon.value = props.modelValue || '';
  showCustomInput.value = false;
}

onMounted(() => {
  if (props.autoOpen) {
    openPicker();
  }
});
</script>

<template>
  <div class="relative">
    <div
      class="flex items-center gap-2 px-2 py-1.5 border border-[var(--n-border-color)] rounded-[var(--n-border-radius)] bg-[var(--n-card-color)] cursor-pointer transition-colors hover:border-[var(--n-border-color-hover)]"
      @click="openPicker"
    >
      <div class="flex-1 flex items-center gap-2 min-h-5">
        <Icon v-if="props.modelValue" :icon="props.modelValue" class="text-16px text-[var(--n-text-color)]" />
        <span v-else class="text-12px text-[var(--n-text-color-disabled)]">{{ placeholder }}</span>
      </div>
      <div class="flex gap-1">
        <NButton v-if="props.modelValue" size="tiny" quaternary @click.stop="clearIcon">清空</NButton>
        <NButton size="tiny" type="primary" @click.stop="openPicker">选择</NButton>
      </div>
    </div>

    <NModal
      v-model:show="showPicker"
      preset="card"
      title="选择图标"
      size="small"
      :class="overlayClass"
      :style="{ width: 'min(740px, calc(100vw - 32px))' }"
      :content-style="{ padding: '12px 16px' }"
    >
      <div class="flex flex-col gap-3">
        <div class="flex items-center gap-3">
          <span class="text-13px font-500 whitespace-nowrap">当前选择:</span>
          <div class="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-6px border border-[var(--n-border-color)] bg-[var(--n-color-hover)]">
            <Icon v-if="props.modelValue" :icon="props.modelValue" class="text-20px" />
            <span v-else class="text-12px opacity-60">未选择</span>
            <span v-if="props.modelValue" class="text-12px flex-1 truncate">{{ props.modelValue }}</span>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <NInput v-model:value="searchText" placeholder="搜索图标（支持中文名称）..." clearable size="small" class="flex-1">
            <template #prefix>
              <Icon icon="carbon:search" />
            </template>
          </NInput>
          <NTag size="small" type="info">共 {{ filteredIcons.length }} 个</NTag>
        </div>

        <div class="flex flex-wrap gap-2">
          <NButton
            size="small"
            :type="selectedCategory === 'all' ? 'primary' : 'default'"
            :secondary="selectedCategory !== 'all'"
            @click="selectedCategory = 'all'"
          >
            全部
          </NButton>
          <NButton
            v-for="(category, key) in ICON_CATEGORIES"
            :key="key"
            size="small"
            :type="selectedCategory === key ? 'primary' : 'default'"
            :secondary="selectedCategory !== key"
            @click="selectedCategory = key"
          >
            <template #icon>
              <span class="inline-block w-2 h-2 rounded-full" :style="{ background: category.color }" />
            </template>
            {{ category.name }}
          </NButton>
          <NButton
            size="small"
            :type="showCustomInput ? 'primary' : 'default'"
            :secondary="!showCustomInput"
            @click="showCustomInput = !showCustomInput"
          >
            自定义
          </NButton>
        </div>

        <div v-if="showCustomInput" class="flex items-center gap-3 p-2.5 rounded-6px border border-[var(--n-border-color)] bg-[var(--n-color-hover)]">
          <NInput
            v-model:value="customIcon"
            placeholder="输入图标名称，如：carbon:home"
            size="small"
            class="flex-1"
            @keyup.enter="useCustomIcon"
          >
            <template #prefix>
              <Icon icon="carbon:code" />
            </template>
          </NInput>
          <div class="w-10 h-8 flex items-center justify-center rounded border border-[var(--n-border-color)] bg-[var(--n-card-color)]">
            <Icon v-if="customIcon" :icon="customIcon" class="text-20px" />
            <span v-else class="text-10px opacity-60">预览</span>
          </div>
          <NButton size="small" type="primary" :disabled="!customIcon.trim()" @click="useCustomIcon">使用</NButton>
        </div>

        <NScrollbar style="height: 320px">
          <NEmpty v-if="filteredIcons.length === 0" size="small" description="未找到匹配的图标" />
          <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2.5 py-1">
            <div
              v-for="item in filteredIcons"
              :key="`${item.category}:${item.icon}`"
              class="icon-item relative flex flex-col items-center p-2.5 cursor-pointer rounded-[var(--n-border-radius)] border border-[var(--n-border-color)] bg-[var(--n-card-color)] transition-all hover:border-[var(--n-border-color-hover)]"
              :class="{ 'icon-item-selected': props.modelValue === item.icon }"
              @click="selectIcon(item.icon)"
            >
              <span class="absolute top-1 right-1 w-1.5 h-1.5 rounded-full" :style="{ background: item.categoryColor }" />
              <Icon :icon="item.icon" class="text-28px mb-1.5" />
              <span class="text-11px text-center break-all leading-tight opacity-75">{{ item.cnName || item.name }}</span>
            </div>
          </div>
        </NScrollbar>
      </div>

      <template #footer>
        <div class="flex justify-end">
          <NButton size="small" @click="showPicker = false">取消</NButton>
        </div>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.icon-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.icon-item-selected {
  border-color: var(--n-color-target);
  background: var(--n-color-hover);
  color: var(--n-color-target);
}
</style>
