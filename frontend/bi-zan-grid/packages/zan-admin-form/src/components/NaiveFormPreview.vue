<script setup lang="ts">
import { ref } from 'vue';
import type { ZanFormData, ZanFormSchema, ZanFormSubmitResult } from '../schema/types';
import FormDesigner from './FormDesigner.vue';
import FormRenderer from './FormRenderer.vue';
import NaiveFormRenderer from './NaiveFormRenderer.vue';

const props = withDefaults(
  defineProps<{
    initialSchema?: ZanFormSchema;
  }>(),
  {
    initialSchema: () => ({
      title: '推广方案配置',
      description: 'JSON 配置驱动的父子级联动表单。',
      layout: { labelWidth: 82, columns: 24 },
      sections: [
        {
          id: 'main',
          title: '营销场景',
          fields: [
            {
              field: 'scene',
              label: '场景名称',
              component: 'radio-group',
              span: 24,
              required: true,
              defaultValue: 'crowd',
              options: [
                {
                  label: '全站推广',
                  value: 'global',
                  fields: [
                    {
                      field: 'globalGoal',
                      label: '推广目标',
                      component: 'radio-group',
                      span: 24,
                      defaultValue: 'scale',
                      options: [
                        { label: '快速起量', value: 'scale' },
                        { label: '控本投放', value: 'cost' }
                      ]
                    }
                  ]
                },
                {
                  label: '人群推广',
                  value: 'crowd',
                  sections: [
                    {
                      id: 'crowd-plan',
                      title: '人群方案',
                      fields: [
                        {
                          field: 'goal',
                          label: '营销目标',
                          component: 'radio-group',
                          span: 24,
                          defaultValue: 'oldCustomer',
                          required: true,
                          options: [
                            {
                              label: '常客转化',
                              value: 'oldCustomer',
                              fields: [
                                {
                                  field: 'customerType',
                                  label: '常客类型',
                                  component: 'radio-group',
                                  span: 24,
                                  defaultValue: 'store',
                                  options: [
                                    {
                                      label: '店铺老客',
                                      value: 'store',
                                      fields: [
                                        {
                                          field: 'customerDays',
                                          label: '常客定义',
                                          component: 'select',
                                          span: 12,
                                          defaultValue: '365-buy',
                                          options: [
                                            { label: '近365天店铺已购买人群', value: '365-buy' },
                                            { label: '近180天店铺加购人群', value: '180-cart' }
                                          ]
                                        },
                                        {
                                          field: 'excludeRecent',
                                          label: '过滤策略',
                                          component: 'select',
                                          span: 12,
                                          defaultValue: 'no-touch',
                                          options: [
                                            { label: '不考虑触达次数', value: 'no-touch' },
                                            { label: '过滤7天已触达', value: '7d-touched' }
                                          ]
                                        }
                                      ]
                                    },
                                    {
                                      label: '宝贝老客',
                                      value: 'item',
                                      fields: [
                                        {
                                          field: 'itemCrowdRule',
                                          label: '宝贝规则',
                                          component: 'select',
                                          span: 12,
                                          defaultValue: 'item-buy',
                                          options: [
                                            { label: '购买过同类宝贝', value: 'item-buy' },
                                            { label: '浏览过同类宝贝', value: 'item-view' }
                                          ]
                                        }
                                      ]
                                    }
                                  ]
                                }
                              ]
                            },
                            {
                              label: '人群拉新',
                              value: 'newCustomer',
                              fields: [
                                {
                                  field: 'newCustomerScope',
                                  label: '拉新范围',
                                  component: 'checkbox-group',
                                  span: 24,
                                  defaultValue: ['lookalike'],
                                  options: [
                                    { label: '相似人群', value: 'lookalike' },
                                    { label: '行业兴趣', value: 'industry' },
                                    { label: '竞品关注', value: 'competitor' }
                                  ]
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  ]
                },
                {
                  label: '关键词推广',
                  value: 'keyword',
                  fields: [
                    {
                      field: 'keywordSource',
                      label: '关键词来源',
                      component: 'select',
                      span: 12,
                      defaultValue: 'system',
                      options: [
                        { label: '系统推荐词', value: 'system' },
                        { label: '自定义词库', value: 'custom' }
                      ]
                    },
                    {
                      field: 'keywordLimit',
                      label: '加词数量',
                      component: 'input-number',
                      span: 12,
                      defaultValue: 50,
                      props: { min: 1, max: 200, step: 1 }
                    }
                  ]
                }
              ]
            },
            {
              field: 'productMode',
              label: '选择商品',
              component: 'radio-group',
              span: 24,
              defaultValue: 'custom',
              options: [
                {
                  label: '自定义选品',
                  value: 'custom',
                  fields: [
                    {
                      field: 'productCount',
                      label: '商品数量',
                      component: 'input-number',
                      span: 12,
                      defaultValue: 20,
                      props: { min: 1, max: 200, step: 1 }
                    }
                  ]
                },
                {
                  label: '智能选品',
                  value: 'smart',
                  fields: [
                    {
                      field: 'productRule',
                      label: '选品规则',
                      component: 'select',
                      span: 12,
                      defaultValue: 'high-roi',
                      options: [
                        { label: '高投产商品', value: 'high-roi' },
                        { label: '新品潜力商品', value: 'new-item' }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              field: 'budgetType',
              label: '预算类型',
              component: 'radio-group',
              span: 24,
              defaultValue: 'daily',
              options: [
                {
                  label: '每日预算',
                  value: 'daily',
                  fields: [
                    {
                      field: 'dailyBudget',
                      label: '每日预算',
                      component: 'input-number',
                      span: 12,
                      defaultValue: 60,
                      required: true,
                      props: { min: 1, step: 1 }
                    }
                  ]
                },
                {
                  label: '周期预算',
                  value: 'period',
                  fields: [
                    {
                      field: 'periodBudget',
                      label: '周期预算',
                      component: 'input-number',
                      span: 12,
                      defaultValue: 300,
                      required: true,
                      props: { min: 1, step: 1 }
                    },
                    {
                      field: 'periodDays',
                      label: '投放天数',
                      component: 'input-number',
                      span: 12,
                      defaultValue: 7,
                      props: { min: 1, step: 1 }
                    }
                  ]
                }
              ]
            },
            {
              field: 'planName',
              label: '计划名称',
              component: 'input',
              span: 12,
              defaultValue: '人群推广_20260522'
            },
            {
              field: 'smartOptimize',
              label: '智能创编',
              component: 'switch',
              span: 12,
              defaultValue: true,
              children: [
                {
                  values: [true],
                  fields: [
                    {
                      field: 'optimizeTarget',
                      label: '优化目标',
                      component: 'select',
                      span: 12,
                      defaultValue: 'roi',
                      options: [
                        { label: '投产优先', value: 'roi' },
                        { label: '成交成本优先', value: 'cost' }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ],
      submit: {
        map: {
          scene: '$form.scene',
          goal: '$form.goal',
          customerType: '$form.customerType',
          customerDays: '$form.customerDays',
          excludeRecent: '$form.excludeRecent',
          productMode: '$form.productMode',
          productCount: '$form.productCount',
          productRule: '$form.productRule',
          budgetType: '$form.budgetType',
          dailyBudget: '$form.dailyBudget',
          periodBudget: '$form.periodBudget',
          periodDays: '$form.periodDays',
          planName: '$form.planName',
          smartOptimize: '$form.smartOptimize',
          optimizeTarget: '$form.optimizeTarget'
        }
      }
    })
  }
);

const schema = ref<ZanFormSchema>(props.initialSchema);
const nativeValues = ref<ZanFormData>({});
const naiveValues = ref<ZanFormData>({});
const nativeSubmitResult = ref<ZanFormSubmitResult | null>(null);
const naiveSubmitResult = ref<ZanFormSubmitResult | null>(null);
</script>

<template>
  <div class="zan-naive-form-preview">
    <FormDesigner v-model="schema" class="zan-naive-form-preview__designer" />

    <section class="zan-naive-form-preview__runtime">
      <div class="zan-naive-form-preview__panel">
        <h3>Naive UI</h3>
        <NaiveFormRenderer
          v-model="naiveValues"
          :schema="schema"
          size="small"
          submit-label="提交"
          reset-label="重置"
          @submit="naiveSubmitResult = $event"
        />
        <div class="zan-form-preview__result">
          <h3>Naive payload</h3>
          <pre>{{ JSON.stringify(naiveSubmitResult?.payload || {}, null, 2) }}</pre>
        </div>
      </div>

      <div class="zan-naive-form-preview__panel">
        <h3>Native</h3>
        <FormRenderer
          v-model="nativeValues"
          :schema="schema"
          submit-label="提交"
          reset-label="重置"
          @submit="nativeSubmitResult = $event"
        />
        <div class="zan-form-preview__result">
          <h3>Native payload</h3>
          <pre>{{ JSON.stringify(nativeSubmitResult?.payload || {}, null, 2) }}</pre>
        </div>
      </div>
    </section>
  </div>
</template>
