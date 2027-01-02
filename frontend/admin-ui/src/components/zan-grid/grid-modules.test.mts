import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCellValue,
  inferColumnValueTypeFromSample,
  resolveColumnAggFormula,
  resolveColumnAggFunc,
  resolveColumnValueType
} from './table-core/column-helpers';
import {
  buildNavigateParams,
  isServerMenuSeparator,
  normalizeNavigateTarget,
  resolveServerMenuRowRequirement
} from './composables/useZanContextMenu';
import {
  buildLiveSeriesRows,
  buildOverviewKpis,
  metricTarget,
  computeLatencyGrade,
  computeSuccessRatePct,
  fmtDurUs,
  fmtUptimeMs,
  makeTickFormatter
} from './dashboard/monitor-formatters';
import {
  buildBodyExample,
  buildCurlPreview,
  deriveBlock,
  deriveSection,
  extractOpenApiParams,
  extractOpenApiResponses,
  isApiEndpoint,
  parseTextParams
} from './api-docs/api-docs-parser';
import {
  applyDynamicFieldRules,
  buildFallbackFormConfig,
  collectAllSchemaFields,
  decorateSchemaLabels,
  expandBatchRowsSchema,
  normalizeFormSubmitData
} from './forms/general-form-schema';

test('dynamic rules copy only the affected paths and preserve nested rule precedence', () => {
  const when = { field: 'mode', equals: 'manual' };
  const note = { field: 'note', component: 'input', props: { size: 'small' }, propsWhen: [
    { when, label: '手工备注', props: { rows: 2 } },
    { when, label: '备注详情', help: '可留空', props: { rows: 3 } }
  ] };
  const branch = { field: 'region', component: 'select', optionsWhen: [
    { when, options: [{ Label: '北区', Value: 0, sections: [{ fields: [note] }] }] },
    { when, options: [{ label: '重复', value: 1 }] }
  ] };
  const other = { field: 'kind', component: 'select', options: [{ label: 'A', value: 1 }] };
  const schema: any = { tabs: [{ sections: [{ fields: [branch, other] }] }, { sections: [] }] };
  assert.equal(applyDynamicFieldRules(schema, {}), schema);
  const resolved: any = applyDynamicFieldRules(schema, { mode: 'manual' });
  assert.equal(resolved.tabs[1], schema.tabs[1]);
  const fields = resolved.tabs[0].sections[0].fields;
  assert.equal(fields[1], other);
  assert.equal(fields[0].options[0].value, 0);
  const nested = fields[0].options[0].sections[0].fields[0];
  assert.equal(nested.label, '备注详情');
  assert.equal(nested.help, '可留空');
  assert.deepEqual(nested.props, { size: 'small', rows: 3 });
  assert.deepEqual(note.props, { size: 'small' });
  assert.equal(applyDynamicFieldRules(schema, { mode: 'auto' }), schema);
  assert.deepEqual(collectAllSchemaFields(schema, true).map(f => f.field), ['region', 'note', 'kind']);
});

test('editing omits dormant field values from the read response and keeps metadata and explicit mappings', () => {
  const base = { id: 10, revision: 3, comment: '旧备注', limit: 12 };
  const schema: any = { sections: [{ fields: [
    { field: 'mode', component: 'select', children: [{ values: ['manual'], fields: [
      { field: 'comment', component: 'input' }, { field: 'limit', component: 'input-number' }
    ] }] }
  ] }] };
  const result = normalizeFormSubmitData(base, { mode: 'auto', limit: 0 }, schema, [], { activeValues: { mode: 'auto' } });
  assert.deepEqual(result, { id: 10, revision: 3, mode: 'auto', limit: 0 });
  assert.equal(base.comment, '旧备注');
});

test('column-helpers infers types from samples and formats cell values', () => {
  const sample = [
    { amount: '1,234.50', createdAt: '2026-11-27T10:00:00Z', name: 'Alice' },
    { amount: 99, createdAt: '2026-11-28T10:00:00Z', name: 'Bob' }
  ];

  assert.equal(inferColumnValueTypeFromSample(sample, 'amount'), 'number');
  assert.equal(inferColumnValueTypeFromSample(sample, 'createdAt'), 'date');
  assert.equal(inferColumnValueTypeFromSample(sample, 'name'), null);

  assert.equal(resolveColumnValueType({ field: 'amount' }, 'amount', { amount: 'number' }), 'number');
  assert.equal(resolveColumnValueType({ field: 'x', dataType: 'decimal' }, 'x', {}), 'number');
  assert.equal(resolveColumnValueType({ field: 'd', component: 'datetime' }, 'd', {}), 'date');
  assert.equal(resolveColumnValueType({ field: 'name' }, 'name', {}), 'text');

  assert.equal(formatCellValue({ field: 'createdAt', type: 'date' }, sample[0]), '2026-11-27');
  assert.equal(formatCellValue({ field: 'missing' }, sample[0]), '-');
  assert.equal(resolveColumnAggFunc({ aggFunc: 'SUM' }), 'sum');
  assert.equal(resolveColumnAggFormula({ aggFormula: 'SUM(a)/COUNT(a)' }, 'custom'), 'SUM(a)/COUNT(a)');
  assert.equal(resolveColumnAggFormula({ aggFormula: 'SUM(a)' }, 'sum'), undefined);
});

test('context menu helpers resolve navigate targets, paramsMap, separators, and row requirements', () => {
  assert.equal(normalizeNavigateTarget('navigate:/admin/orders'), '/admin/orders');
  assert.equal(normalizeNavigateTarget('edit'), '');

  assert.deepEqual(
    buildNavigateParams({ paramsMap: { userId: 'id', dept: 'deptId' } }, [{ id: 10, deptId: 'd1' }]),
    { userId: '10', dept: 'd1' }
  );
  assert.deepEqual(buildNavigateParams({}, [{ id: 1 }, { id: 2 }]), { id: '1', ids: '1,2' });

  assert.equal(isServerMenuSeparator({ name: '-' }), true);
  assert.equal(isServerMenuSeparator({ menuItem: 'separator' }), true);
  assert.equal(isServerMenuSeparator({ name: '编辑' }), false);

  assert.equal(resolveServerMenuRowRequirement({ Choose: true }), true);
  assert.equal(resolveServerMenuRowRequirement({ LayerConfig: { needRow: true } }), true);
  assert.equal(resolveServerMenuRowRequirement({ name: '新增' }), false);
});

test('monitor-formatters formats durations, uptimes, latency grades, series, and KPIs', () => {
  assert.equal(fmtDurUs(0), '0 µs');
  assert.equal(fmtDurUs(450), '450 µs');
  assert.equal(fmtDurUs(12500), '12.5 ms');
  assert.equal(fmtDurUs(2500000), '2.50 s');

  assert.equal(fmtUptimeMs(3661000), '01:01:01');
  assert.equal(fmtUptimeMs(90061000), '1天 01:01:01');

  assert.equal(computeSuccessRatePct(100, 2), 98);
  assert.equal(computeSuccessRatePct(0, 0), 100);
  assert.equal(computeLatencyGrade(0), '空闲待命');
  assert.equal(computeLatencyGrade(15000), '响应极快');
  assert.equal(computeLatencyGrade(50000), '运行流畅');
  assert.equal(computeLatencyGrade(250000), '建议排查慢接口');

  const rows = buildLiveSeriesRows([{ t: 10, req: 12, avg_us: 3450 }]);
  assert.deepEqual(rows, [{ label: '10s', rps: 12, avgMs: 3.45 }]);

  const tickFmt = makeTickFormatter(20, 5);
  assert.equal(tickFmt('00:00', 0), '00:00');
  assert.equal(tickFmt('00:19', 19), '00:19');

  const kpis = buildOverviewKpis({ requests: 500, errors: 0, avg: '12 ms', users: 10 }, 60000, true, 100, '响应极快');
  assert.equal(kpis.length, 5);
  assert.equal(kpis[3].value, '00:01:00');
});

test('cached views preserve scoped styles and keep route names independent', async () => {
  const { transformZanRoutesToVueRoutes } = await import('../../router/routes/zan-routes');
  const view = { name: 'Shared', __scopeId: 'data-v-test', render() {} };
  const routes = transformZanRoutesToVueRoutes(
    ['orders', 'accounts'].map(name => ({ name, path: `/${name}`, component: 'layout.base$view.vlist' })),
    { base: {} as any },
    { vlist: async () => view as any }
  );
  const views = await Promise.all(routes.map(route => (route.children![0].component as any)()));
  assert.deepEqual(views.map(item => item.name), ['/orders', '/accounts']);
  assert.ok(views.every(item => item.__scopeId === view.__scopeId && item.render === view.render));
  assert.equal(view.name, 'Shared');
});

test('business metrics retain zero counts and drill down only to registered routes', () => {
  const stats = [{ label: '待审核', value: 0, path: '/admin/review?state=pending', tone: 'warning' }];
  const cards = buildOverviewKpis({ showUsersCard: false, stats }, 0, false, 100, '', false);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].value, 0);
  assert.equal(cards[0].tone, 'warning');
  const allowed = new Set(['/admin/review']);
  assert.equal(metricTarget(cards[0].path, allowed), stats[0].path);
  for (const path of [undefined, '', '/admin/hidden', '//example.com', 'https://example.com']) {
    assert.equal(metricTarget(path, allowed), undefined);
  }
});

test('api-docs-parser parses OpenAPI schemas, text params, sections, and cURL previews', () => {
  assert.equal(deriveSection('/admin/system/users'), '/admin');
  assert.equal(deriveBlock('/admin/system/users'), '/admin/system');
  assert.equal(deriveBlock('/api/{id}'), '/api');

  assert.equal(isApiEndpoint('GET', '/api/users'), true);
  assert.equal(isApiEndpoint('GET', '/login'), false);
  assert.equal(isApiEndpoint('GET', '/favicon.ico'), false);

  const parsed = parseTextParams('id:integer*  status:string=active', 'query');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].required, true);
  assert.equal(parsed[1].defaultVal, 'active');

  const opParams = extractOpenApiParams({
    parameters: [{ name: 'page', in: 'query', required: false, schema: { type: 'integer', default: 1 } }],
    requestBody: {
      content: {
        'application/json': {
          schema: {
            required: ['name'],
            properties: {
              name: { type: 'string', description: '名称' },
              enabled: { type: 'boolean', default: true }
            }
          }
        }
      }
    }
  });
  assert.equal(opParams.length, 3);
  const bodyJson = JSON.parse(buildBodyExample(opParams));
  assert.deepEqual(bodyJson, { name: '', enabled: true });

  const responses = extractOpenApiResponses({}, 'OK', '{"code":0}');
  assert.equal(responses.length, 1);
  assert.equal(responses[0].contentType, 'application/json');

  const curl = buildCurlPreview(
    {
      key: 'POST:/api/demo',
      method: 'POST',
      path: '/api/demo',
      title: 'Demo',
      authText: '需要登录',
      section: '/api',
      block: '/api/demo',
      action: '',
      params: opParams,
      bodyExample: buildBodyExample(opParams),
      responses,
      responsesText: '',
      sample: ''
    },
    'http://localhost:8099'
  );
  assert.ok(curl.includes('curl -X POST "http://localhost:8099/api/demo?page=1"'));
  assert.ok(curl.includes('Cookie: zan_sid='));
  assert.ok(curl.includes('Content-Type: application/json'));
});

test('general-form-schema expands batch-rows, decorates {count}, builds fallback config, and normalizes submit data', () => {
  const baseSchema: any = {
    sections: [
      {
        title: '批量修改 {count} 条',
        fields: [
          {
            field: 'items',
            label: '新名称',
            component: 'batch-rows',
            props: { sourceField: 'name', targetField: 'newName' }
          },
          { field: 'tags', label: '标签', component: 'select' },
          { field: 'matrix', label: '时段', component: 'custom' }
        ]
      }
    ]
  };

  const decorated = decorateSchemaLabels(baseSchema, 2);
  assert.equal(decorated.sections?.[0]?.title, '批量修改 2 条');

  const { schema: expanded, metas } = expandBatchRowsSchema(decorated, [
    { id: 101, name: '旧A' },
    { id: 102, name: '旧B' }
  ]);
  assert.equal(metas.length, 1);
  assert.equal(metas[0].entries.length, 2);
  assert.equal(collectAllSchemaFields(expanded).length, 6);

  const normalized = normalizeFormSubmitData(
    { tenantId: 1 },
    {
      __batch_src_0_0: '旧A',
      __batch_dst_0_0: '新A',
      __batch_src_0_1: '旧B',
      __batch_dst_0_1: '新B',
      __divider_1: 'ignore',
      tags: ['a', 'b'],
      matrix: [1, 2]
    },
    expanded,
    metas
  );

  assert.deepEqual(normalized.items, [
    { id: 101, newName: '新A' },
    { id: 102, newName: '新B' }
  ]);
  assert.equal(normalized.__batch_src_0_0, undefined);
  assert.equal(normalized.__divider_1, undefined);
  assert.equal(normalized.tags, 'a,b');
  assert.deepEqual(normalized.matrix, [1, 2]);

  const fallback = buildFallbackFormConfig(
    [
      { field: 'id', type: 'int', headerName: 'ID' },
      { field: 'title', type: 'text', headerName: '标题' },
      { field: 'status', type: 'dict', headerName: '状态', dictKey: 'Status' }
    ],
    { title: '编辑' }
  );
  assert.equal(fallback.formItems?.length, 2);
  assert.equal(fallback.formItems?.[0].field, 'title');
  assert.equal(fallback.formItems?.[1].component, 'select');
});

test('legacy overview opens only permitted business modules and respects explicitly disabled links', () => {
  const stats = [{ label: '待我审批', value: '0' }, { label: '部门活跃任务', value: '4' },
    { label: '待我审批', path: '' }, { label: '未知任务' }];
  const cards = buildOverviewKpis({ stats }, 0, false, 100, '', false);
  const allowed = new Set(['/admin/flow/tasks', '/admin/system/users']);
  assert.deepEqual(cards.map(card => metricTarget(card.path, allowed)),
    ['/admin/system/users', '/admin/flow/tasks', undefined, undefined, undefined]);
});
