<script setup lang="ts">
import { computed } from 'vue';
import {
  NCheckbox,
  NCheckboxGroup,
  NDatePicker,
  NDivider,
  NFormItemGi,
  NGi,
  NGrid,
  NInput,
  NInputNumber,
  NRadio,
  NRadioGroup,
  NSelect,
  NSpace,
  NSwitch,
  NTimePicker
} from 'naive-ui';
import type {
  ZanFormCustomComponentRegistry,
  ZanFormData,
  ZanFormField,
  ZanFormOption,
  ZanFormPrimitive,
  ZanFormSection
} from '../schema/types';
import { getActiveSectionFields } from '../runtime/dynamic';
import { sanitizeFieldProps } from '../runtime/sanitize-props';
import type { ZanFormValidationError } from '../runtime/validation';

defineOptions({
  name: 'ZanNaiveFormSection'
});

const props = withDefaults(
  defineProps<{
    section: ZanFormSection;
    formData: ZanFormData;
    fieldErrors: Record<string, ZanFormValidationError>;
    customComponents?: ZanFormCustomComponentRegistry;
    disabled?: boolean;
    readonly?: boolean;
    schemaColumns?: number;
    getFieldDisabled?: (field: ZanFormField, values: ZanFormData) => boolean;
    getFieldReadonly?: (field: ZanFormField, values: ZanFormData) => boolean;
    getFieldRequired?: (field: ZanFormField, values: ZanFormData) => boolean;
  }>(),
  {
    customComponents: () => ({}),
    disabled: false,
    readonly: false,
    schemaColumns: 24,
    getFieldDisabled: undefined,
    getFieldReadonly: undefined,
    getFieldRequired: undefined
  }
);

const emit = defineEmits<{
  'update-field': [field: ZanFormField, value: unknown];
}>();

function getColumnCount(section: ZanFormSection) {
  return section.columns || props.schemaColumns || 24;
}

function updateField(field: ZanFormField, value: unknown) {
  emit('update-field', field, value);
}

function isFieldDisabled(field: ZanFormField) {
  return props.disabled || Boolean(props.getFieldDisabled?.(field, props.formData)) || Boolean(field.disabled);
}

function isFieldReadonly(field: ZanFormField) {
  return props.readonly || Boolean(props.getFieldReadonly?.(field, props.formData)) || Boolean(field.readonly);
}

function isFieldNonInteractive(field: ZanFormField) {
  return isFieldDisabled(field) || isFieldReadonly(field);
}

function isFieldRequired(field: ZanFormField) {
  return Boolean(props.getFieldRequired?.(field, props.formData)) || Boolean(field.required);
}

function encodeNaiveOptionValue(value: ZanFormPrimitive): string | number {
  if (typeof value === 'number' || typeof value === 'string') return value;
  return JSON.stringify({ __zanFormValue: value });
}

function decodeNaiveOptionValue(field: ZanFormField, value: string | number | null) {
  const option = field.options?.find(item => encodeNaiveOptionValue(item.value) === value);
  return option ? option.value : value;
}

function toNaiveOptions(options: ZanFormOption[] = []) {
  return options.map(option => ({
    ...option,
    label: option.label,
    value: encodeNaiveOptionValue(option.value),
    children: option.children?.map(child => ({
      ...child,
      label: child.label,
      value: encodeNaiveOptionValue(child.value)
    }))
  }));
}

function toNumberValue(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toTextValue(value: unknown) {
  return value === undefined || value === null ? '' : String(value);
}

function toNullableTextValue(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return String(value);
}

function toChoiceValue(field: ZanFormField) {
  const value = props.formData[field.field] as ZanFormPrimitive | null | undefined;
  if (value === undefined || value === null || value === '') return null;
  return encodeNaiveOptionValue(value);
}

function toCheckboxValue(field: ZanFormField) {
  const value = props.formData[field.field];
  if (!Array.isArray(value)) return [];
  return value.map(item => encodeNaiveOptionValue(item as ZanFormPrimitive));
}

function updateChoiceField(field: ZanFormField, value: string | number | null) {
  updateField(field, decodeNaiveOptionValue(field, value));
}

function updateCheckboxField(field: ZanFormField, value: Array<string | number>) {
  updateField(field, value.map(item => decodeNaiveOptionValue(field, item)));
}

function getCustomComponent(field: ZanFormField) {
  return props.customComponents[field.customType || field.component];
}

function getFeedback(field: ZanFormField) {
  return props.fieldErrors[field.field]?.message || field.help;
}

function getValidationStatus(field: ZanFormField) {
  return props.fieldErrors[field.field] ? 'error' : undefined;
}

function getItemRule(field: ZanFormField) {
  if (!isFieldRequired(field)) return undefined;
  return {
    required: true,
    message: `${field.label}不能为空`
  };
}

const activeFields = computed(() => getActiveSectionFields(props.section, props.formData));
</script>

<template>
  <section class="zan-naive-form__section">
    <div v-if="section.title || section.description" class="zan-naive-form__section-header">
      <h3 v-if="section.title">{{ section.title }}</h3>
      <p v-if="section.description">{{ section.description }}</p>
    </div>

    <NGrid :cols="getColumnCount(section)" :x-gap="8" :y-gap="0" responsive="screen">
      <template v-for="field in activeFields" :key="field.field">
        <NGi
          v-if="field.component === 'divider'"
          :span="Math.min(field.span || 24, getColumnCount(section))"
        >
          <NDivider class="zan-naive-form__divider">
            {{ field.label }}
          </NDivider>
        </NGi>

        <NFormItemGi
          v-else
          :span="Math.min(field.span || 24, getColumnCount(section))"
          :label="field.label"
          :path="field.field"
          :required="isFieldRequired(field)"
          :rule="getItemRule(field)"
          :feedback="getFeedback(field)"
          :show-feedback="fieldErrors[field.field] ? true : undefined"
          :validation-status="getValidationStatus(field)"
        >
          <div class="zan-naive-form__control-stack" :data-zan-field="field.field">
            <NInput
              v-if="field.component === 'input' || field.component === 'text'"
              :value="toTextValue(formData[field.field])"
              :placeholder="field.placeholder"
              :disabled="isFieldDisabled(field)"
              :readonly="isFieldReadonly(field)"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateField(field, $event)"
            />

            <NInput
              v-else-if="field.component === 'textarea'"
              type="textarea"
              :value="toTextValue(formData[field.field])"
              :placeholder="field.placeholder"
              :disabled="isFieldDisabled(field)"
              :readonly="isFieldReadonly(field)"
              v-bind="{ rows: 2, ...sanitizeFieldProps(field.props) }"
              @update:value="updateField(field, $event)"
            />

            <NInputNumber
              v-else-if="field.component === 'input-number'"
              :value="toNumberValue(formData[field.field])"
              :placeholder="field.placeholder"
              :disabled="isFieldDisabled(field)"
              :readonly="isFieldReadonly(field)"
              class="zan-naive-form__full"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateField(field, $event)"
            />

            <NSelect
              v-else-if="field.component === 'select'"
              :value="toChoiceValue(field)"
              :options="toNaiveOptions(field.options)"
              :placeholder="field.placeholder"
              :disabled="isFieldNonInteractive(field)"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateChoiceField(field, $event)"
            />

            <NRadioGroup
              v-else-if="field.component === 'radio-group'"
              :value="toChoiceValue(field)"
              :disabled="isFieldNonInteractive(field)"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateChoiceField(field, $event)"
            >
              <NSpace :size="[10, 4]" :wrap="true">
                <NRadio
                  v-for="option in field.options || []"
                  :key="String(option.value)"
                  :value="encodeNaiveOptionValue(option.value)"
                  :disabled="option.disabled"
                >
                  {{ option.label }}
                </NRadio>
              </NSpace>
            </NRadioGroup>

            <NCheckboxGroup
              v-else-if="field.component === 'checkbox-group'"
              :value="toCheckboxValue(field)"
              :disabled="isFieldNonInteractive(field)"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateCheckboxField(field, $event)"
            >
              <NSpace :size="[10, 4]" :wrap="true">
                <NCheckbox
                  v-for="option in field.options || []"
                  :key="String(option.value)"
                  :value="encodeNaiveOptionValue(option.value)"
                  :disabled="option.disabled"
                >
                  {{ option.label }}
                </NCheckbox>
              </NSpace>
            </NCheckboxGroup>

            <NSwitch
              v-else-if="field.component === 'switch'"
              :value="Boolean(formData[field.field])"
              :disabled="isFieldNonInteractive(field)"
              v-bind="sanitizeFieldProps(field.props)"
              @update:value="updateField(field, $event)"
            />

            <NDatePicker
              v-else-if="field.component === 'date'"
              :formatted-value="toNullableTextValue(formData[field.field])"
              type="date"
              value-format="yyyy-MM-dd"
              :placeholder="field.placeholder"
              :disabled="isFieldNonInteractive(field)"
              class="zan-naive-form__full"
              v-bind="sanitizeFieldProps(field.props)"
              @update:formatted-value="updateField(field, $event || '')"
            />

            <NTimePicker
              v-else-if="field.component === 'time'"
              :formatted-value="toNullableTextValue(formData[field.field])"
              value-format="HH:mm:ss"
              :placeholder="field.placeholder"
              :disabled="isFieldNonInteractive(field)"
              class="zan-naive-form__full"
              v-bind="sanitizeFieldProps(field.props)"
              @update:formatted-value="updateField(field, $event || '')"
            />

            <component
              :is="getCustomComponent(field)"
              v-else-if="field.component === 'custom' && getCustomComponent(field)"
              :field="field"
              :model-value="formData[field.field]"
              :form-data="formData"
              :disabled="isFieldDisabled(field)"
              :readonly="isFieldReadonly(field)"
              @update:model-value="updateField(field, $event)"
            />

            <NInput v-else :value="`Unsupported component: ${field.component}`" readonly disabled />
          </div>
        </NFormItemGi>
      </template>
    </NGrid>
  </section>
</template>
