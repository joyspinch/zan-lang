import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFilterComponentProps,
  filterControlValue,
  getFilterPlaceholder,
  isInstantFilterType
} from './filter-bar-helpers.ts';

test('filterControlValue returns existing values and safe controlled defaults for empty types', () => {
  assert.equal(filterControlValue({ Field: 'name' }, { name: 'abc' }), 'abc');
  assert.equal(filterControlValue({ field: 'count' }, { count: 0 }), 0);
  assert.deepEqual(filterControlValue({ Field: 'tags', Type: 'checkboxgroup' }, {}), []);
  assert.deepEqual(filterControlValue({ Field: 'items', Type: 'transfer' }, {}), []);
  assert.deepEqual(filterControlValue({ Field: 'range', Type: 'slider', min: 10, max: 50, props: { range: true } }, {}), [10, 50]);
  assert.equal(filterControlValue({ Field: 'score', Type: 'slider', min: 5 }, {}), 5);
  assert.equal(filterControlValue({ Field: 'stars', Type: 'rate' }, {}), 0);
  assert.equal(filterControlValue({ Field: 'enabled', Type: 'switch', uncheckedValue: '0' }, {}), '0');
  assert.equal(filterControlValue({ Field: 'keyword', Type: 'input' }, {}), null);
});

test('isInstantFilterType and getFilterPlaceholder classify input vs selection controls', () => {
  assert.equal(isInstantFilterType('select'), true);
  assert.equal(isInstantFilterType('DateTimeRange'), true);
  assert.equal(isInstantFilterType('input'), false);
  assert.equal(isInstantFilterType(''), false);

  assert.equal(getFilterPlaceholder({ Placeholder: '自定义提示', Name: '名称' }), '自定义提示');
  assert.equal(getFilterPlaceholder({ Type: 'select', Name: '状态' }), '请选择状态');
  assert.equal(getFilterPlaceholder({ type: 'input', label: '关键词' }), '请输入关键词');
});

test('buildFilterComponentProps configures select, date/datetime, switch, slider, and passthrough flags', () => {
  const selectProps = buildFilterComponentProps(
    { Type: 'select', Multiple: true, disabled: false, size: 'small' },
    () => [{ label: '全部', value: '' }]
  );
  assert.equal(selectProps.clearable, true);
  assert.equal(selectProps.filterable, true);
  assert.equal(selectProps.multiple, true);
  assert.equal(selectProps.disabled, false);
  assert.equal(selectProps.size, 'small');
  assert.deepEqual(selectProps.options, [{ label: '全部', value: '' }]);

  const dateProps = buildFilterComponentProps({ Type: 'datetime' });
  assert.equal(dateProps.type, 'datetime');
  assert.equal(dateProps.format, 'yyyy-MM-dd HH:mm:ss');
  assert.equal(dateProps.valueFormat, 'yyyy-MM-dd HH:mm:ss');

  const inputDefault = buildFilterComponentProps({});
  assert.equal(inputDefault.clearable, true);

  const switchProps = buildFilterComponentProps({ Type: 'switch' });
  assert.equal(switchProps.checkedValue, true);
  assert.equal(switchProps.uncheckedValue, false);
});
