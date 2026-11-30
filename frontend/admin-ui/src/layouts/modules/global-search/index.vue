<script lang="ts" setup>
import { defineAsyncComponent, ref, watch } from 'vue';
import { useBoolean } from '@sa/hooks';
import { $t } from '@/locales';

defineOptions({ name: 'GlobalSearch' });

const SearchModal = defineAsyncComponent(() => import('./components/search-modal.vue'));

const { bool: show, toggle } = useBoolean();
const modalMounted = ref(false);
watch(show, visible => {
  if (visible) modalMounted.value = true;
});
</script>

<template>
  <ButtonIcon :tooltip-content="$t('common.search')" @click="toggle">
    <icon-uil-search />
  </ButtonIcon>
  <SearchModal v-if="modalMounted" v-model:show="show" />
</template>

<style lang="scss" scoped></style>
