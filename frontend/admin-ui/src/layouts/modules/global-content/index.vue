<script setup lang="ts">
import { computed, defineComponent, type Component } from 'vue';
import { useRoute } from 'vue-router';
import { LAYOUT_SCROLL_EL_ID } from '@/constants/app';
import { useAppStore } from '@/store/modules/app';
import { useThemeStore } from '@/store/modules/theme';
import { useTabStore } from '@/store/modules/tab';

defineOptions({
  name: 'GlobalContent'
});

interface Props {
  /** Show padding for content */
  showPadding?: boolean;
}

withDefaults(defineProps<Props>(), {
  showPadding: true
});

const appStore = useAppStore();
const themeStore = useThemeStore();
const tabStore = useTabStore();
const route = useRoute();
const tabId = computed(() => tabStore.getTabIdByRoute(route));

// KeepAlive admits and prunes by name, but looks up instances by key. Query
// tabs share a route component, so give each a stable name for its lifetime.
const queryViews = computed<Map<string, Component>>(previous => {
  const views = new Map<string, Component>();
  for (const id of tabStore.cacheList) {
    if (!id.includes('?')) continue;
    views.set(id, previous?.get(id) ?? defineComponent({
      name: id,
      setup: (_, { slots }) => () => slots.default?.()[0]
    }));
  }
  return views;
});
const queryView = computed(() => queryViews.value.get(tabId.value));

function resetScroll() {
  const el = document.querySelector(`#${LAYOUT_SCROLL_EL_ID}`);

  el?.scrollTo({ left: 0, top: 0 });
}
</script>

<template>
  <RouterView v-slot="{ Component }">
    <Transition
      :name="themeStore.page.animateMode"
      :css="themeStore.page.animate && !tabStore.reloadingId"
      mode="out-in"
      @before-leave="appStore.setContentXScrollable(true)"
      @after-leave="resetScroll"
      @after-enter="appStore.setContentXScrollable(false)"
    >
      <KeepAlive :include="tabStore.cacheList" :max="10">
        <component :is="queryView" v-if="queryView" :key="tabId">
          <component :is="Component" :class="{ 'zan-content': showPadding }" class="flex-grow bg-layout" />
        </component>
        <component
          :is="Component"
          v-else-if="Component && tabStore.reloadingId !== tabId"
          :key="tabId"
          :class="{ 'zan-content': showPadding }"
          class="flex-grow bg-layout"
        />
      </KeepAlive>
    </Transition>
  </RouterView>
</template>

<style></style>
