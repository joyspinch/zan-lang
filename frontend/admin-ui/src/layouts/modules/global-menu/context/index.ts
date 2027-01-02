import { computed } from 'vue';
import { useRoute } from 'vue-router';

export function useMenu() {
  const route = useRoute();

  const selectedKey = computed(() => {
    const { hideInMenu, activeMenu } = route.meta;
    const name = route.name as string;
    return (hideInMenu ? activeMenu : name) || name;
  });

  return {
    selectedKey
  };
}
