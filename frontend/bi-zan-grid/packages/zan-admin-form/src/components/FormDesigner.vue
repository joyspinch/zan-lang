<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ZanFormComponentType, ZanFormField, ZanFormSchema } from '../schema/types';
import { normalizeSchema } from '../schema/normalize';

const props = withDefaults(
  defineProps<{
    modelValue?: ZanFormSchema;
  }>(),
  {
    modelValue: () => ({
      title: 'Untitled form',
      layout: { labelWidth: 96, columns: 24 },
      sections: [
        {
          id: 'main',
          title: 'Main',
          fields: []
        }
      ]
    })
  }
);

const emit = defineEmits<{
  'update:modelValue': [schema: ZanFormSchema];
  change: [schema: ZanFormSchema];
}>();

const componentOptions: ZanFormComponentType[] = [
  'input',
  'textarea',
  'input-number',
  'select',
  'radio-group',
  'checkbox-group',
  'switch',
  'date',
  'time',
  'divider',
  'custom'
];

const quickComponents: ZanFormComponentType[] = ['input', 'input-number', 'select', 'radio-group', 'switch'];
const spanPresets = [6, 8, 12, 24];

const EMPTY_SECTION = { id: 'main', title: 'Main', fields: [] as ZanFormField[] };

const schema = ref<ZanFormSchema>(ensureSections(cloneSchema(props.modelValue)));
const jsonDraft = ref('');
const jsonError = ref('');
const selectedFieldIndex = ref(0);

function ensureSections(target: ZanFormSchema): ZanFormSchema {
  if (!Array.isArray(target.sections) || !target.sections.length) {
    target.sections = [{ id: 'main', title: 'Main', fields: [] }];
  }
  return target;
}

const primarySection = computed(() => schema.value.sections?.[0] || EMPTY_SECTION);

const selectedField = computed(() => primarySection.value.fields[selectedFieldIndex.value]);

watch(
  () => props.modelValue,
  value => {
    schema.value = ensureSections(cloneSchema(value));
    jsonDraft.value = JSON.stringify(schema.value, null, 2);
    clampSelectedField();
  },
  { immediate: true, deep: true }
);

function cloneSchema(value: ZanFormSchema): ZanFormSchema {
  return JSON.parse(JSON.stringify(value || {}));
}

function cloneField(field: ZanFormField): ZanFormField {
  return JSON.parse(JSON.stringify(field));
}

function clampSelectedField() {
  const lastIndex = Math.max(primarySection.value.fields.length - 1, 0);
  selectedFieldIndex.value = Math.min(Math.max(selectedFieldIndex.value, 0), lastIndex);
}

function commit() {
  const next = normalizeSchema(schema.value);
  jsonDraft.value = JSON.stringify(next, null, 2);
  emit('update:modelValue', next);
  emit('change', next);
  clampSelectedField();
}

function updateTitle(event: Event) {
  schema.value.title = (event.target as HTMLInputElement).value;
  commit();
}

function updateDescription(event: Event) {
  schema.value.description = (event.target as HTMLTextAreaElement).value;
  commit();
}

function updateColumns(event: Event) {
  const columns = Number((event.target as HTMLInputElement).value || 24);
  schema.value.layout = {
    ...schema.value.layout,
    columns
  };
  commit();
}

function updateLabelWidth(event: Event) {
  const labelWidth = Number((event.target as HTMLInputElement).value || 96);
  schema.value.layout = {
    ...schema.value.layout,
    labelWidth
  };
  commit();
}

function buildField(component: ZanFormComponentType = 'input'): ZanFormField {
  const index = primarySection.value.fields.length + 1;
  const base: ZanFormField = {
    field: `field${index}`,
    label: `Field ${index}`,
    component,
    span: component === 'divider' ? 24 : 12
  };

  if (component === 'select' || component === 'radio-group' || component === 'checkbox-group') {
    base.options = [
      { label: 'Option A', value: 'a' },
      { label: 'Option B', value: 'b' }
    ];
  }

  if (component === 'switch') {
    base.defaultValue = false;
  }

  return base;
}

function addField(component: ZanFormComponentType = 'input') {
  primarySection.value.fields.push(buildField(component));
  selectedFieldIndex.value = primarySection.value.fields.length - 1;
  commit();
}

function selectField(index: number) {
  selectedFieldIndex.value = index;
}

function duplicateField(index: number) {
  const field = primarySection.value.fields[index];
  primarySection.value.fields.splice(index + 1, 0, {
    ...cloneField(field),
    field: `${field.field}Copy`,
    label: `${field.label} Copy`
  });
  selectedFieldIndex.value = index + 1;
  commit();
}

function removeField(index: number) {
  primarySection.value.fields.splice(index, 1);
  selectedFieldIndex.value = Math.max(index - 1, 0);
  commit();
}

function moveField(index: number, direction: -1 | 1) {
  const nextIndex = index + direction;
  const fields = primarySection.value.fields;
  if (nextIndex < 0 || nextIndex >= fields.length) return;
  const [field] = fields.splice(index, 1);
  fields.splice(nextIndex, 0, field);
  selectedFieldIndex.value = nextIndex;
  commit();
}

function updateField(index: number, patch: Partial<ZanFormField>) {
  ensureSections(schema.value);
  const current = schema.value.sections![0].fields[index];
  const nextField: ZanFormField = {
    ...current,
    ...patch
  };
  if (patch.required === false && Array.isArray(nextField.rules)) {
    nextField.rules = nextField.rules.filter(rule => !rule.required);
  }
  schema.value.sections![0].fields[index] = nextField;
  commit();
}

function updateSelectedField(patch: Partial<ZanFormField>) {
  if (!selectedField.value) return;
  updateField(selectedFieldIndex.value, patch);
}

function clearFieldKey(index: number, key: keyof ZanFormField) {
  const next = cloneField(primarySection.value.fields[index]);
  delete next[key];
  primarySection.value.fields[index] = next;
  commit();
}

function parseJsonValue(value: string, emptyValue: unknown = undefined): { ok: true; value: unknown } | { ok: false; error: string } {
  const text = value.trim();
  if (!text) return { ok: true, value: emptyValue };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Invalid JSON'
    };
  }
}

function updateFieldJson(index: number, key: keyof ZanFormField, value: string, emptyValue: unknown = undefined) {
  const parsed = parseJsonValue(value, emptyValue);
  if (!parsed.ok) {
    jsonError.value = parsed.error;
    return;
  }
  jsonError.value = '';

  if (parsed.value === undefined) {
    clearFieldKey(index, key);
    return;
  }

  updateField(index, { [key]: parsed.value } as Partial<ZanFormField>);
}

function formatFieldValue(value: unknown) {
  if (value === undefined) return '';
  return JSON.stringify(value, null, 2);
}

function applyJsonDraft() {
  try {
    const next = JSON.parse(jsonDraft.value);
    schema.value = ensureSections(normalizeSchema(next));
    jsonError.value = '';
    commit();
  } catch (error) {
    jsonError.value = error instanceof Error ? error.message : 'Invalid JSON';
  }
}
</script>

<template>
  <div class="zan-form-designer">
    <section class="zan-form-designer__panel">
      <div class="zan-form-designer__toolbar">
        <div>
          <h2 class="zan-form-designer__title">Form Designer</h2>
          <p class="zan-form-designer__description">Configure fields and JSON branches for schema-driven forms.</p>
        </div>
        <div class="zan-form-designer__toolbar-actions">
          <button
            v-for="component in quickComponents"
            :key="component"
            class="zan-form__button"
            type="button"
            @click="addField(component)"
          >
            + {{ component }}
          </button>
        </div>
      </div>

      <div class="zan-form-designer__grid">
        <label class="zan-form-designer__control">
          <span>Title</span>
          <input class="zan-form__input" :value="schema.title" @input="updateTitle" />
        </label>
        <label class="zan-form-designer__control">
          <span>Columns</span>
          <input class="zan-form__input" type="number" min="1" max="24" :value="schema.layout?.columns || 24" @input="updateColumns" />
        </label>
        <label class="zan-form-designer__control">
          <span>Label width</span>
          <input class="zan-form__input" type="number" min="60" :value="schema.layout?.labelWidth || 96" @input="updateLabelWidth" />
        </label>
        <label class="zan-form-designer__control zan-form-designer__control--full">
          <span>Description</span>
          <textarea class="zan-form__input zan-form__textarea" :value="schema.description" rows="2" @input="updateDescription"></textarea>
        </label>
      </div>
    </section>

    <section class="zan-form-designer__workspace">
      <aside class="zan-form-designer__panel zan-form-designer__field-browser">
        <div class="zan-form-designer__section-title-row">
          <h3 class="zan-form-designer__subtitle">Fields</h3>
          <button class="zan-form__button zan-form__button--primary" type="button" @click="addField()">Add</button>
        </div>

        <div v-if="primarySection.fields.length" class="zan-form-designer__field-list">
          <button
            v-for="(field, index) in primarySection.fields"
            :key="`${field.field}-${index}`"
            class="zan-form-designer__field-row"
            :class="{ 'zan-form-designer__field-row--active': selectedFieldIndex === index }"
            type="button"
            @click="selectField(index)"
          >
            <span class="zan-form-designer__field-index">{{ index + 1 }}</span>
            <span class="zan-form-designer__field-main">
              <strong>{{ field.label || field.field }}</strong>
              <small>{{ field.field }} · {{ field.component }} · span {{ field.span || 24 }}</small>
            </span>
          </button>
        </div>

        <p v-else class="zan-form-designer__empty">No fields yet.</p>
      </aside>

      <section class="zan-form-designer__panel zan-form-designer__editor">
        <template v-if="selectedField">
          <div class="zan-form-designer__field-head">
            <strong>{{ selectedField.label || selectedField.field }}</strong>
            <div class="zan-form-designer__field-actions">
              <button class="zan-form__button" type="button" :disabled="selectedFieldIndex <= 0" @click="moveField(selectedFieldIndex, -1)">Up</button>
              <button class="zan-form__button" type="button" :disabled="selectedFieldIndex >= primarySection.fields.length - 1" @click="moveField(selectedFieldIndex, 1)">Down</button>
              <button class="zan-form__button" type="button" @click="duplicateField(selectedFieldIndex)">Duplicate</button>
              <button class="zan-form__button zan-form__button--danger" type="button" @click="removeField(selectedFieldIndex)">Remove</button>
            </div>
          </div>

          <div class="zan-form-designer__grid zan-form-designer__grid--field">
            <label class="zan-form-designer__control">
              <span>Field</span>
              <input class="zan-form__input" :value="selectedField.field" @input="updateSelectedField({ field: ($event.target as HTMLInputElement).value })" />
            </label>
            <label class="zan-form-designer__control">
              <span>Label</span>
              <input class="zan-form__input" :value="selectedField.label" @input="updateSelectedField({ label: ($event.target as HTMLInputElement).value })" />
            </label>
            <label class="zan-form-designer__control">
              <span>Component</span>
              <select class="zan-form__input" :value="selectedField.component" @change="updateSelectedField({ component: ($event.target as HTMLSelectElement).value as ZanFormComponentType })">
                <option v-for="item in componentOptions" :key="item" :value="item">{{ item }}</option>
              </select>
            </label>
            <label class="zan-form-designer__control">
              <span>Span</span>
              <input class="zan-form__input" type="number" min="1" max="24" :value="selectedField.span || 24" @input="updateSelectedField({ span: Number(($event.target as HTMLInputElement).value || 24) })" />
            </label>
            <label class="zan-form-designer__control">
              <span>Placeholder</span>
              <input class="zan-form__input" :value="selectedField.placeholder || ''" @input="updateSelectedField({ placeholder: ($event.target as HTMLInputElement).value || undefined })" />
            </label>
            <label class="zan-form-designer__control">
              <span>Custom type</span>
              <input class="zan-form__input" :value="selectedField.customType || ''" @input="updateSelectedField({ customType: ($event.target as HTMLInputElement).value || undefined })" />
            </label>
            <label class="zan-form-designer__control zan-form-designer__control--full">
              <span>Help</span>
              <input class="zan-form__input" :value="selectedField.help || ''" @input="updateSelectedField({ help: ($event.target as HTMLInputElement).value || undefined })" />
            </label>
            <label class="zan-form-designer__check">
              <input type="checkbox" :checked="selectedField.required" @change="updateSelectedField({ required: ($event.target as HTMLInputElement).checked })" />
              <span>Required</span>
            </label>
            <label class="zan-form-designer__check">
              <input type="checkbox" :checked="selectedField.disabled" @change="updateSelectedField({ disabled: ($event.target as HTMLInputElement).checked })" />
              <span>Disabled</span>
            </label>
            <label class="zan-form-designer__check">
              <input type="checkbox" :checked="selectedField.readonly" @change="updateSelectedField({ readonly: ($event.target as HTMLInputElement).checked })" />
              <span>Readonly</span>
            </label>
          </div>

          <div class="zan-form-designer__preset-row">
            <span>Span presets</span>
            <button
              v-for="span in spanPresets"
              :key="span"
              class="zan-form__button"
              type="button"
              @click="updateSelectedField({ span })"
            >
              {{ span }}
            </button>
          </div>

          <div class="zan-form-designer__advanced-grid">
            <details class="zan-form-designer__options" open>
              <summary>Options JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.options || [])"
                rows="5"
                @change="updateFieldJson(selectedFieldIndex, 'options', ($event.target as HTMLTextAreaElement).value, [])"
              ></textarea>
            </details>

            <details class="zan-form-designer__options">
              <summary>Default value JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.defaultValue)"
                rows="3"
                @change="updateFieldJson(selectedFieldIndex, 'defaultValue', ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </details>

            <details class="zan-form-designer__options">
              <summary>Visible condition JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.visibleWhen)"
                rows="4"
                @change="updateFieldJson(selectedFieldIndex, 'visibleWhen', ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </details>

            <details class="zan-form-designer__options">
              <summary>Props JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.props)"
                rows="4"
                @change="updateFieldJson(selectedFieldIndex, 'props', ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </details>

            <details class="zan-form-designer__options">
              <summary>Rules JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.rules || [])"
                rows="4"
                @change="updateFieldJson(selectedFieldIndex, 'rules', ($event.target as HTMLTextAreaElement).value, [])"
              ></textarea>
            </details>

            <details class="zan-form-designer__options">
              <summary>Children branches JSON</summary>
              <textarea
                class="zan-form__input zan-form__textarea"
                :value="formatFieldValue(selectedField.children || [])"
                rows="6"
                @change="updateFieldJson(selectedFieldIndex, 'children', ($event.target as HTMLTextAreaElement).value, [])"
              ></textarea>
            </details>
          </div>
        </template>

        <p v-else class="zan-form-designer__empty">Select or add a field.</p>
      </section>
    </section>

    <section class="zan-form-designer__panel">
      <div class="zan-form-designer__toolbar">
        <div>
          <h3 class="zan-form-designer__subtitle">Schema JSON</h3>
          <p class="zan-form-designer__description">Use this for tabs, sections, submit mapping, and bulk schema edits.</p>
        </div>
        <button class="zan-form__button" type="button" @click="applyJsonDraft">Apply JSON</button>
      </div>
      <textarea v-model="jsonDraft" class="zan-form-designer__json" spellcheck="false"></textarea>
      <p v-if="jsonError" class="zan-form__error">{{ jsonError }}</p>
    </section>
  </div>
</template>
