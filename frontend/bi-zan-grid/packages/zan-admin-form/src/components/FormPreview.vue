<script setup lang="ts">
import { ref } from 'vue';
import type { ZanFormData, ZanFormSchema, ZanFormSubmitResult } from '../schema/types';
import FormDesigner from './FormDesigner.vue';
import FormRenderer from './FormRenderer.vue';

const props = withDefaults(
  defineProps<{
    initialSchema?: ZanFormSchema;
  }>(),
  {
    initialSchema: () => ({
      title: 'Campaign price form',
      description: 'Example schema for a batch action form.',
      layout: { labelWidth: 96, columns: 24 },
      sections: [
        {
          id: 'main',
          title: 'Price settings',
          fields: [
            {
              field: 'mode',
              label: 'Mode',
              component: 'radio-group',
              span: 24,
              required: true,
              defaultValue: 'fixed',
              options: [
                { label: 'Fixed', value: 'fixed' },
                { label: 'Amount', value: 'amount' },
                { label: 'Percent', value: 'percent' }
              ]
            },
            {
              field: 'direction',
              label: 'Direction',
              component: 'select',
              span: 12,
              visibleWhen: { field: 'mode', in: ['amount', 'percent'] },
              options: [
                { label: 'Increase', value: 'increase' },
                { label: 'Decrease', value: 'decrease' }
              ]
            },
            {
              field: 'value',
              label: 'Value',
              component: 'input-number',
              span: 12,
              required: true,
              props: { min: 0, step: 0.01 }
            }
          ]
        }
      ],
      submit: {
        map: {
          priceMode: '$form.mode',
          direction: '$form.direction',
          value: '$form.value'
        }
      }
    })
  }
);

const schema = ref<ZanFormSchema>(props.initialSchema);
const values = ref<ZanFormData>({});
const submitResult = ref<ZanFormSubmitResult | null>(null);
</script>

<template>
  <div class="zan-form-preview">
    <FormDesigner v-model="schema" class="zan-form-preview__designer" />
    <section class="zan-form-preview__runtime">
      <FormRenderer v-model="values" :schema="schema" @submit="submitResult = $event" />
      <div class="zan-form-preview__result">
        <h3>Submit payload</h3>
        <pre>{{ JSON.stringify(submitResult?.payload || {}, null, 2) }}</pre>
      </div>
    </section>
  </div>
</template>
