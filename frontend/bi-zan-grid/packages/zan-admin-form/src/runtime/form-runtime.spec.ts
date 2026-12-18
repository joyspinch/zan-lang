import { describe, expect, it } from 'vitest';
import type { ZanFormField, ZanFormSchema } from '../schema/types';
import { normalizeSchema } from '../schema/normalize';
import { isVisible } from './condition';
import { getActiveSchemaFields, isFieldDisabled, isFieldReadonly, isFieldRequired } from './dynamic';
import { deepEqual } from './equal';
import { sanitizeFieldProps } from './sanitize-props';
import { validateForm } from './validation';
import { buildSubmitPayload } from './value-path';

const schema: ZanFormSchema = {
  title: 'Price action',
  sections: [
    {
      id: 'main',
      fields: [
        {
          field: 'mode',
          label: 'Mode',
          component: 'radio-group',
          required: true,
          defaultValue: 'fixed',
          options: [
            { label: 'Fixed', value: 'fixed' },
            { label: 'Amount', value: 'amount' }
          ]
        },
        {
          field: 'direction',
          label: 'Direction',
          component: 'select',
          visibleWhen: { field: 'mode', equals: 'amount' },
          required: true
        },
        {
          field: 'value',
          label: 'Value',
          component: 'input-number',
          required: true,
          rules: [{ min: 0, message: 'Value must be positive' }]
        }
      ]
    }
  ],
  submit: {
    map: {
      priceMode: '$form.mode',
      'adjust.direction': '$form.direction',
      value: '$form.value'
    }
  }
};

describe('zan-form runtime', () => {
  it('localizes fallback errors across tabs while preserving explicit rule messages', () => {
    const tabs: ZanFormSchema = {
      tabs: [
        { id: 'first', label: '基本信息', sections: [{ fields: [
          { field: 'name', component: 'input', label: '名称', required: true },
          { field: 'code', component: 'input', label: '编号', rules: [{ min: 3 }] }
        ] }] },
        { id: 'second', label: '联系信息', sections: [{ fields: [
          { field: 'contact', component: 'input', label: '联系人', rules: [{ required: true, message: '请填写联系人' }] }
        ] }] }
      ]
    };
    expect(validateForm(tabs, { code: 'A' }, 'zh-CN').map(error => error.message))
      .toEqual(['名称不能为空', '编号长度不能小于 3', '请填写联系人']);
    expect(validateForm(tabs, {})[0].message).toBe('名称 is required');
  });

  it('normalizes sections and required rules', () => {
    const normalized = normalizeSchema(schema);
    expect(normalized.layout?.labelWidth).toBe(96);
    expect(normalized.sections?.[0].fields[0].span).toBe(24);
    expect(normalized.sections?.[0].fields[0].rules).toEqual([{ required: true }]);
  });

  it('evaluates visibility conditions', () => {
    expect(isVisible({ field: 'mode', equals: 'amount' }, { mode: 'fixed' })).toBe(false);
    expect(isVisible({ field: 'mode', equals: 'amount' }, { mode: 'amount' })).toBe(true);
  });

  it('validates only visible fields', () => {
    expect(validateForm(schema, { mode: 'fixed', value: 1 })).toEqual([]);
    expect(validateForm(schema, { mode: 'amount', value: 1 })).toEqual([
      {
        field: 'direction',
        label: 'Direction',
        message: 'Direction is required'
      }
    ]);
  });

  it('builds submit payload from map expressions', () => {
    expect(buildSubmitPayload(schema, { mode: 'amount', direction: 'increase', value: 3.5 })).toEqual({
      priceMode: 'amount',
      adjust: {
        direction: 'increase'
      },
      value: 3.5
    });
  });

  it('keeps primitive option values in submit payload', () => {
    const primitiveSchema: ZanFormSchema = {
      sections: [
        {
          fields: [
            {
              field: 'enabled',
              label: 'Enabled',
              component: 'select',
              defaultValue: true,
              options: [
                { label: 'Yes', value: true },
                { label: 'No', value: false }
              ]
            },
            {
              field: 'scope',
              label: 'Scope',
              component: 'checkbox-group',
              defaultValue: [1, 'all'],
              options: [
                { label: 'One', value: 1 },
                { label: 'All', value: 'all' }
              ]
            }
          ]
        }
      ],
      submit: {
        map: {
          enabled: '$form.enabled',
          scope: '$form.scope'
        }
      }
    };

    expect(buildSubmitPayload(primitiveSchema, { enabled: false, scope: [1, 'all'] })).toEqual({
      enabled: false,
      scope: [1, 'all']
    });
  });

  it('does not write undefined mapped payload fields', () => {
    expect(buildSubmitPayload(schema, { mode: 'fixed', value: 1 })).toEqual({
      priceMode: 'fixed',
      value: 1
    });
  });

  it('uses conditional field state during validation and rendering decisions', () => {
    const field = {
      field: 'limit',
      label: 'Limit',
      component: 'input-number',
      requiredWhen: { field: 'mode', equals: 'limited' },
      disabledWhen: { field: 'mode', equals: 'auto' },
      readonlyWhen: { field: 'locked', equals: true }
    } satisfies ZanFormField;

    expect(isFieldRequired(field, { mode: 'limited' })).toBe(true);
    expect(isFieldRequired(field, { mode: 'auto' })).toBe(false);
    expect(isFieldDisabled(field, { mode: 'auto' })).toBe(true);
    expect(isFieldReadonly(field, { locked: true })).toBe(true);

    const conditionalSchema: ZanFormSchema = {
      sections: [{ fields: [field] }]
    };

    expect(validateForm(conditionalSchema, { mode: 'limited' }).map(error => error.field)).toEqual(['limit']);
    expect(validateForm(conditionalSchema, { mode: 'auto' })).toEqual([]);
  });

  it('can map submit payload from form values and action context', () => {
    const actionSchema: ZanFormSchema = {
      sections: [
        {
          fields: [
            {
              field: 'price',
              label: 'Price',
              component: 'input-number'
            }
          ]
        }
      ],
      submit: {
        map: {
          'data.price': '$form.price',
          'meta.tab': '$context.tab',
          rows: '$context.selectedRows'
        }
      }
    };

    expect(buildSubmitPayload(actionSchema, { price: 1.2 }, { tab: 'Keyword', selectedRows: [{ id: 1 }, { id: 2 }] })).toEqual({
      data: {
        price: 1.2
      },
      meta: {
        tab: 'Keyword'
      },
      rows: [{ id: 1 }, { id: 2 }]
    });
  });

  it('activates option children and ignores inactive branch validation', () => {
    const dynamicSchema: ZanFormSchema = {
      sections: [
        {
          id: 'main',
          fields: [
            {
              field: 'scene',
              label: 'Scene',
              component: 'radio-group',
              defaultValue: 'crowd',
              required: true,
              options: [
                {
                  label: 'Crowd',
                  value: 'crowd',
                  fields: [
                    {
                      field: 'crowdType',
                      label: 'Crowd type',
                      component: 'radio-group',
                      defaultValue: 'oldCustomer',
                      required: true,
                      options: [
                        {
                          label: 'Old customer',
                          value: 'oldCustomer',
                          fields: [
                            {
                              field: 'days',
                              label: 'Days',
                              component: 'input-number',
                              required: true
                            }
                          ]
                        },
                        {
                          label: 'Custom',
                          value: 'custom',
                          fields: [
                            {
                              field: 'customCrowd',
                              label: 'Custom crowd',
                              component: 'input',
                              required: true
                            }
                          ]
                        }
                      ]
                    }
                  ]
                },
                {
                  label: 'Keyword',
                  value: 'keyword',
                  fields: [
                    {
                      field: 'keywordText',
                      label: 'Keyword',
                      component: 'input',
                      required: true
                    }
                  ]
                }
              ]
            }
          ]
        }
      ],
      submit: {
        includeFormData: true
      }
    };

    expect(getActiveSchemaFields(dynamicSchema, { scene: 'crowd', crowdType: 'oldCustomer' }).map(field => field.field)).toEqual([
      'scene',
      'crowdType',
      'days'
    ]);
    expect(validateForm(dynamicSchema, { scene: 'crowd', crowdType: 'oldCustomer' }).map(error => error.field)).toEqual([
      'days'
    ]);
    expect(validateForm(dynamicSchema, { scene: 'keyword' }).map(error => error.field)).toEqual([
      'keywordText'
    ]);
  });

  it('blocks prototype pollution in submit mapping and condition paths', () => {
    const hostileSchema: ZanFormSchema = {
      sections: [{ fields: [{ field: 'name', label: 'Name', component: 'input' }] }],
      submit: {
        map: {
          '__proto__.polluted': '$form.name',
          'constructor.prototype.polluted': '$form.name',
          safe: '$form.name'
        }
      }
    };

    const payload = buildSubmitPayload(hostileSchema, { name: 'ok' });
    expect(payload).toEqual({ safe: 'ok' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(isVisible({ field: '__proto__.toString', exists: true }, {})).toBe(false);
  });

  it('strips dangerous DOM event and HTML injection keys from field.props', () => {
    const safe = sanitizeFieldProps({
      maxlength: 20,
      clearable: true,
      innerHTML: '<img src=x onerror=alert(1)>',
      outerHTML: '<b>bad</b>',
      onClick: () => {},
      onFocus: () => {},
      onVnodeMounted: () => {}
    });

    expect(safe).toEqual({ maxlength: 20, clearable: true });
  });

  it('validates array min/max by element count, treats NaN as empty, and skips dividers', () => {
    const validationSchema: ZanFormSchema = {
      sections: [
        {
          fields: [
            { field: 'sep', label: 'Section', component: 'divider', required: true },
            { field: 'count', label: 'Count', component: 'input-number', required: true },
            {
              field: 'tags',
              label: 'Tags',
              component: 'checkbox-group',
              rules: [{ min: 2, max: 3 }]
            }
          ]
        }
      ]
    };

    expect(validateForm(validationSchema, { count: Number.NaN, tags: ['a'] }).map(e => e.field)).toEqual(['count', 'tags']);
    expect(validateForm(validationSchema, { count: 5, tags: ['alpha', 'beta'] })).toEqual([]);
    expect(validateForm(validationSchema, { count: 5, tags: ['a', 'b', 'c', 'd'] }).map(e => e.field)).toEqual(['tags']);
  });

  it('compares nested objects regardless of key order and handles cycles safely', () => {
    expect(deepEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    const circularA: Record<string, unknown> = { x: 1 };
    circularA.self = circularA;
    const circularB: Record<string, unknown> = { x: 1 };
    circularB.self = circularB;
    expect(deepEqual(circularA, circularB)).toBe(true);
  });
});
