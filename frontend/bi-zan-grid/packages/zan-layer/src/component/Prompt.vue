<script lang="ts" setup>
import { computed, ref, watch } from 'vue'

export interface PromptProps {
  promptValue?: string
  formType?: 0 | 1 | 2 | 'text' | 'password' | 'textarea'
  maxLength?: number
  placeholder?: string
}

defineOptions({
  name: 'Prompt',
})

const props = withDefaults(defineProps<PromptProps>(), {
  formType: 'text',
  placeholder: '',
})

const inputValue = ref(props.promptValue)

watch(
  () => props.promptValue,
  (nextVal) => {
    if (nextVal !== inputValue.value) {
      inputValue.value = nextVal
    }
  }
)

const multiLine = computed(() => {
  switch (typeof props.formType) {
    case 'string':
      return props.formType === 'textarea'
    case 'number':
      return props.formType === 2
    default:
      return false
  }
})
const isPassword = computed(
  () => props.formType == 1 || props.formType == 'password'
)
const emits = defineEmits(['update:promptValue'])
</script>

<template>
  <template v-if="multiLine">
    <textarea
      @input="$emit('update:promptValue', inputValue)"
      v-model="inputValue"
      :maxlength="props.maxLength"
      :placeholder="props.placeholder"
      class="zan-textarea"
    />
  </template>
  <template v-else>
    <input
      @input="$emit('update:promptValue', inputValue)"
      v-model="inputValue"
      :type="isPassword ? 'password' : 'text'"
      :maxlength="props.maxLength"
      :placeholder="props.placeholder"
      class="zan-input"
    />
  </template>
</template>
