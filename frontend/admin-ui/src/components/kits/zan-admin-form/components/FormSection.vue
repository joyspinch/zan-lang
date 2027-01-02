<script setup lang="ts">
import { computed } from 'vue';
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

defineOptions({
  name: 'ZanFormSectionRenderer'
});

const props = withDefaults(
  defineProps<{
    section: ZanFormSection;
    formData: ZanFormData;
    fieldErrors: Record<string, string>;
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

function optionValue(field: ZanFormField, rawValue: string): ZanFormPrimitive {
  const option = field.options?.find(item => String(item.value) === rawValue);
  return option ? option.value : rawValue;
}

function stringValue(value: unknown) {
  return value === undefined || value === null ? '' : String(value);
}

function handleTextInput(field: ZanFormField, event: Event) {
  updateField(field, (event.target as HTMLInputElement | HTMLTextAreaElement).value);
}

function handleNumberInput(field: ZanFormField, event: Event) {
  const value = (event.target as HTMLInputElement).value;
  updateField(field, value === '' ? null : Number(value));
}

function handleSelect(field: ZanFormField, event: Event) {
  updateField(field, optionValue(field, (event.target as HTMLSelectElement).value));
}

function handleSwitch(field: ZanFormField, event: Event) {
  updateField(field, (event.target as HTMLInputElement).checked);
}

function isChecked(field: ZanFormField, value: ZanFormPrimitive) {
  const currentValue = props.formData[field.field];
  return Array.isArray(currentValue) && currentValue.some(item => String(item) === String(value));
}

function handleCheckboxGroup(field: ZanFormField, option: ZanFormOption, event: Event) {
  const checked = (event.target as HTMLInputElement).checked;
  const currentValue = Array.isArray(props.formData[field.field]) ? [...(props.formData[field.field] as unknown[])] : [];
  const nextValue = checked
    ? [...currentValue, option.value]
    : currentValue.filter(item => String(item) !== String(option.value));
  updateField(field, nextValue);
}

function getCustomComponent(field: ZanFormField) {
  return props.customComponents[field.customType || field.component];
}

const activeFields = computed(() => getActiveSectionFields(props.section, props.formData));
</script>

<template>
  <section class="zan-form__section">
    <div v-if="section.title || section.description" class="zan-form__section-header">
      <h3 v-if="section.title" class="zan-form__section-title">{{ section.title }}</h3>
      <p v-if="section.description" class="zan-form__section-description">{{ section.description }}</p>
    </div>

    <div
      class="zan-form__grid"
      :style="{ gridTemplateColumns: `repeat(${getColumnCount(section)}, minmax(0, 1fr))` }"
    >
      <template v-for="field in activeFields" :key="field.field">
        <div
          class="zan-form__field"
          :class="{ 'zan-form__field--error': fieldErrors[field.field] }"
          :style="{ gridColumn: `span ${Math.min(field.span || 24, getColumnCount(section))}` }"
        >
          <div v-if="field.component === 'divider'" class="zan-form__divider">
            <span>{{ field.label }}</span>
          </div>

          <template v-else>
            <label class="zan-form__label" :for="field.field">
              <span>{{ field.label }}</span>
              <b v-if="isFieldRequired(field)" aria-hidden="true">*</b>
            </label>

            <div class="zan-form__control">
              <input
                v-if="field.component === 'input' || field.component === 'text'"
                :id="field.field"
                class="zan-form__input"
                type="text"
                :value="stringValue(formData[field.field])"
                :placeholder="field.placeholder"
                :disabled="isFieldDisabled(field)"
                :readonly="isFieldReadonly(field)"
                v-bind="sanitizeFieldProps(field.props)"
                @input="handleTextInput(field, $event)"
              />

              <textarea
                v-else-if="field.component === 'textarea'"
                :id="field.field"
                class="zan-form__input zan-form__textarea"
                :value="stringValue(formData[field.field])"
                :placeholder="field.placeholder"
                :disabled="isFieldDisabled(field)"
                :readonly="isFieldReadonly(field)"
                v-bind="sanitizeFieldProps(field.props)"
                @input="handleTextInput(field, $event)"
              />

              <input
                v-else-if="field.component === 'input-number'"
                :id="field.field"
                class="zan-form__input"
                type="number"
                :value="stringValue(formData[field.field])"
                :placeholder="field.placeholder"
                :disabled="isFieldDisabled(field)"
                :readonly="isFieldReadonly(field)"
                v-bind="sanitizeFieldProps(field.props)"
                @input="handleNumberInput(field, $event)"
              />

              <select
                v-else-if="field.component === 'select'"
                :id="field.field"
                class="zan-form__input"
                :value="stringValue(formData[field.field])"
                :disabled="isFieldNonInteractive(field)"
                v-bind="sanitizeFieldProps(field.props)"
                @change="handleSelect(field, $event)"
              >
                <option value="">{{ field.placeholder || 'Please select' }}</option>
                <option
                  v-for="option in field.options || []"
                  :key="String(option.value)"
                  :value="String(option.value)"
                  :disabled="option.disabled"
                >
                  {{ option.label }}
                </option>
              </select>

              <div v-else-if="field.component === 'radio-group'" class="zan-form__inline-list">
                <label v-for="option in field.options || []" :key="String(option.value)" class="zan-form__choice">
                  <input
                    type="radio"
                    :name="field.field"
                    :value="String(option.value)"
                    :checked="String(formData[field.field]) === String(option.value)"
                    :disabled="isFieldNonInteractive(field) || option.disabled"
                    @change="updateField(field, option.value)"
                  />
                  <span>{{ option.label }}</span>
                </label>
              </div>

              <div v-else-if="field.component === 'checkbox-group'" class="zan-form__inline-list">
                <label v-for="option in field.options || []" :key="String(option.value)" class="zan-form__choice">
                  <input
                    type="checkbox"
                    :checked="isChecked(field, option.value)"
                    :disabled="isFieldNonInteractive(field) || option.disabled"
                    @change="handleCheckboxGroup(field, option, $event)"
                  />
                  <span>{{ option.label }}</span>
                </label>
              </div>

              <label v-else-if="field.component === 'switch'" class="zan-form__switch">
                <input
                  :id="field.field"
                  type="checkbox"
                  :checked="Boolean(formData[field.field])"
                  :disabled="isFieldNonInteractive(field)"
                  @change="handleSwitch(field, $event)"
                />
                <span></span>
              </label>

              <input
                v-else-if="field.component === 'date' || field.component === 'time'"
                :id="field.field"
                class="zan-form__input"
                :type="field.component"
                :value="stringValue(formData[field.field])"
                :disabled="isFieldDisabled(field)"
                :readonly="isFieldReadonly(field)"
                v-bind="sanitizeFieldProps(field.props)"
                @input="handleTextInput(field, $event)"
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

              <div v-else class="zan-form__unsupported">Unsupported component: {{ field.component }}</div>

              <p v-if="fieldErrors[field.field]" class="zan-form__error">{{ fieldErrors[field.field] }}</p>
              <p v-else-if="field.help" class="zan-form__help">{{ field.help }}</p>
            </div>
          </template>
        </div>
      </template>
    </div>
  </section>
</template>
