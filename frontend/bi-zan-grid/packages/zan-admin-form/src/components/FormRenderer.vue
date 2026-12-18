<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type {
  ZanFormCustomComponentRegistry,
  ZanFormData,
  ZanFormField,
  ZanFormSchema,
  ZanFormSection,
  ZanFormSubmitResult
} from '../schema/types';
import { normalizeSchema } from '../schema/normalize';
import { getActiveSchemaFields, isFieldDisabled, isFieldReadonly, isFieldRequired } from '../runtime/dynamic';
import { cloneDefaultValue, deepEqual } from '../runtime/equal';
import { validateForm, type ZanFormValidationError } from '../runtime/validation';
import { buildSubmitPayload } from '../runtime/value-path';
import FormSection from './FormSection.vue';

const props = withDefaults(
  defineProps<{
    schema: ZanFormSchema;
    modelValue?: ZanFormData;
    customComponents?: ZanFormCustomComponentRegistry;
    disabled?: boolean;
    readonly?: boolean;
    submitContext?: ZanFormData;
    showActions?: boolean;
    submitLabel?: string;
    resetLabel?: string;
  }>(),
  {
    modelValue: () => ({}),
    customComponents: () => ({}),
    disabled: false,
    readonly: false,
    submitContext: () => ({}),
    showActions: true,
    submitLabel: 'Submit',
    resetLabel: 'Reset'
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: ZanFormData];
  submit: [result: ZanFormSubmitResult];
  'validation-failed': [errors: ZanFormValidationError[]];
  'field-change': [field: string, value: unknown, values: ZanFormData];
}>();

const formData = reactive<ZanFormData>({});
const activeTabId = ref('');
const validationErrors = ref<ZanFormValidationError[]>([]);

const schemaConfig = computed(() => normalizeSchema(props.schema));
const schemaStyle = computed(() => ({
  '--zan-form-label-width': `${schemaConfig.value.layout?.labelWidth || 96}px`
}));

const activeTab = computed(() => {
  const tabs = schemaConfig.value.tabs || [];
  return tabs.find(tab => tab.id === activeTabId.value) || tabs[0];
});

const visibleSections = computed<ZanFormSection[]>(() => {
  if (schemaConfig.value.tabs?.length) {
    return activeTab.value?.sections || [];
  }
  return schemaConfig.value.sections || [];
});

const fieldErrors = computed(() => {
  return validationErrors.value.reduce<Record<string, string>>((result, error) => {
    result[error.field] ||= error.message;
    return result;
  }, {});
});

function getDefaultValue(field: ZanFormField): unknown {
  if ('defaultValue' in field && field.defaultValue !== undefined) {
    return cloneDefaultValue(field.defaultValue);
  }
  if (field.component === 'checkbox-group') return [];
  if (field.component === 'switch') return false;
  if (field.component === 'input-number') return null;
  return '';
}

function hydrateFormData() {
  const next = buildActiveFormData(props.modelValue || {});
  replaceFormData(next);

  if (schemaConfig.value.tabs?.length && !activeTabId.value) {
    activeTabId.value = schemaConfig.value.tabs[0].id;
  }
}

function buildActiveFormData(source: ZanFormData): ZanFormData {
  let next: ZanFormData = {};

  for (let index = 0; index < 12; index += 1) {
    const values = { ...next, ...source };
    const fields = getActiveSchemaFields(schemaConfig.value, values);
    const activeValues: ZanFormData = {};

    fields.forEach(field => {
      if (field.component === 'divider') return;
      const key = field.field;
      if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
        activeValues[key] = source[key];
      } else if (Object.prototype.hasOwnProperty.call(next, key) && next[key] !== undefined) {
        activeValues[key] = next[key];
      } else {
        activeValues[key] = getDefaultValue(field);
      }
    });

    if (deepEqual(activeValues, next)) return activeValues;
    next = activeValues;
  }

  return next;
}

function replaceFormData(next: ZanFormData) {
  Object.keys(formData).forEach(key => {
    if (!(key in next)) delete formData[key];
  });
  Object.assign(formData, next);
}

watch(() => [props.schema, props.modelValue], hydrateFormData, {
  immediate: true,
  deep: true
});

watch(
  () => schemaConfig.value.tabs?.map(tab => tab.id).join('|'),
  () => {
    const tabs = schemaConfig.value.tabs || [];
    if (tabs.length && !tabs.some(tab => tab.id === activeTabId.value)) {
      activeTabId.value = tabs[0].id;
    }
  },
  { immediate: true }
);

function updateField(field: ZanFormField, value: unknown) {
  if (props.disabled || props.readonly || isFieldDisabled(field, formData) || isFieldReadonly(field, formData)) return;
  replaceFormData(buildActiveFormData({ ...formData, [field.field]: value }));
  const values = { ...formData };
  emit('update:modelValue', values);
  emit('field-change', field.field, value, values);
  const activeFieldKeys = new Set(getActiveSchemaFields(schemaConfig.value, formData).map(item => item.field));
  validationErrors.value = validationErrors.value.filter(error => error.field !== field.field && activeFieldKeys.has(error.field));
}

function resetForm() {
  const defaults = buildActiveFormData({});
  replaceFormData(defaults);
  validationErrors.value = [];
  emit('update:modelValue', { ...formData });
}

function submitForm() {
  const values = buildActiveFormData(formData);
  const errors = validateForm(schemaConfig.value, values);
  validationErrors.value = errors;

  if (errors.length) {
    emit('validation-failed', errors);
    return false;
  }

  emit('submit', {
    values,
    payload: buildSubmitPayload(schemaConfig.value, values, props.submitContext)
  });
  return true;
}

defineExpose({
  resetForm,
  submitForm
});
</script>

<template>
  <form class="zan-form" :style="schemaStyle" @submit.prevent="submitForm">
    <header v-if="schemaConfig.title || schemaConfig.description" class="zan-form__header">
      <h2 v-if="schemaConfig.title" class="zan-form__title">{{ schemaConfig.title }}</h2>
      <p v-if="schemaConfig.description" class="zan-form__description">{{ schemaConfig.description }}</p>
    </header>

    <nav v-if="schemaConfig.tabs?.length" class="zan-form__tabs" aria-label="Form tabs">
      <button
        v-for="tab in schemaConfig.tabs"
        :key="tab.id"
        class="zan-form__tab"
        :class="{ 'zan-form__tab--active': activeTabId === tab.id }"
        type="button"
        @click="activeTabId = tab.id"
      >
        {{ tab.label }}
      </button>
    </nav>

    <FormSection
      v-for="section in visibleSections"
      :key="section.id || section.title"
      :section="section"
      :form-data="formData"
      :field-errors="fieldErrors"
      :custom-components="customComponents"
      :disabled="disabled"
      :readonly="readonly"
      :schema-columns="schemaConfig.layout?.columns || 24"
      :get-field-disabled="isFieldDisabled"
      :get-field-readonly="isFieldReadonly"
      :get-field-required="isFieldRequired"
      @update-field="updateField"
    />

    <footer v-if="showActions && !readonly" class="zan-form__actions">
      <button class="zan-form__button" type="button" :disabled="disabled" @click="resetForm">
        {{ resetLabel }}
      </button>
      <button class="zan-form__button zan-form__button--primary" type="submit" :disabled="disabled">
        {{ submitLabel }}
      </button>
    </footer>
  </form>
</template>
