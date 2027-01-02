import type {
  FilterModelItem,
  GridAdvancedFilterCondition,
  GridAdvancedFilterGroup,
  GridAdvancedFilterModel
} from '@/components/zan-grid/grid';

export interface ZanTableFilterStrategyState {
  filterModel: FilterModelItem[];
  advancedFilterModel: GridAdvancedFilterModel;
}

export interface ZanTableFilterStrategyItem {
  id: string;
  name: string;
  state: ZanTableFilterStrategyState;
  createdAt: string;
  updatedAt: string;
}

export interface ZanTableFilterStrategyProvider {
  list(input: { tableKey: string }): Promise<ZanTableFilterStrategyItem[]> | ZanTableFilterStrategyItem[];
  save(input: { tableKey: string; strategy: ZanTableFilterStrategyItem }): Promise<ZanTableFilterStrategyItem> | ZanTableFilterStrategyItem;
  remove(input: { tableKey: string; id: string }): Promise<void> | void;
}

interface IndexedDbStrategyRecord extends Omit<ZanTableFilterStrategyItem, 'id'> {
  id: [string, string] | string;
  tableKey: string;
  model?: GridAdvancedFilterModel | null;
}

const DB_NAME = 'admin-zan-table';
const DB_VERSION = 1;
const STORE_NAME = 'filterStrategies';
const TABLE_KEY_INDEX = 'tableKey';

const ADVANCED_OPERATOR_LABELS: Record<string, string> = {
  contains: '包含',
  equals: '=',
  startsWith: '开头是',
  endsWith: '结尾是',
  gt: '>',
  lt: '<',
  between: '区间',
  in: '属于',
  blank: '为空',
  notBlank: '非空'
};

const cloneValue = <T>(value: T): T => {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
};

const cloneFilterModel = (filterModel: FilterModelItem[] | null | undefined): FilterModelItem[] => {
  if (!Array.isArray(filterModel)) {
    return [];
  }

  return filterModel.map(item => ({
    field: String(item?.field || ''),
    type: item?.type === 'number' || item?.type === 'date' || item?.type === 'set' ? item.type : 'text',
    value: cloneValue(item?.value)
  }));
};

const cloneAdvancedFilterModel = (model: GridAdvancedFilterModel): GridAdvancedFilterModel => {
  return model ? JSON.parse(JSON.stringify(model)) : null;
};

export const cloneFilterStrategyState = (
  state: Partial<ZanTableFilterStrategyState> | null | undefined
): ZanTableFilterStrategyState => {
  return {
    filterModel: cloneFilterModel(state?.filterModel),
    advancedFilterModel: cloneAdvancedFilterModel(state?.advancedFilterModel || null)
  };
};

const isFilterGroup = (node: GridAdvancedFilterCondition | GridAdvancedFilterGroup): node is GridAdvancedFilterGroup => {
  return Array.isArray((node as GridAdvancedFilterGroup).conditions);
};

const formatValue = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map(item => formatValue(item)).join(', ');
  }
  if (value === null || value === undefined || value === '') {
    return '';
  }
  return String(value);
};

const stringifyAdvancedNode = (node: GridAdvancedFilterCondition | GridAdvancedFilterGroup): string => {
  if (isFilterGroup(node)) {
    const children = node.conditions
      .map(item => stringifyAdvancedNode(item))
      .filter(Boolean);
    if (children.length === 0) {
      return '';
    }
    if (children.length === 1) {
      return children[0];
    }
    return `(${children.join(` ${String(node.relation || 'and').toUpperCase()} `)})`;
  }

  const field = String(node.field || '');
  const operator = String(node.operator || 'contains');
  if (operator === 'blank' || operator === 'notBlank') {
    return `${field} ${ADVANCED_OPERATOR_LABELS[operator] || operator}`;
  }
  if (operator === 'between') {
    return `${field} ${ADVANCED_OPERATOR_LABELS[operator] || operator} ${formatValue(node.value)} ~ ${formatValue(node.valueTo)}`;
  }
  return `${field} ${ADVANCED_OPERATOR_LABELS[operator] || operator} ${formatValue(node.value)}`.trim();
};

const summarizeAdvancedFilterModel = (model: GridAdvancedFilterModel): string[] => {
  if (!model || !Array.isArray(model.conditions) || model.conditions.length === 0) {
    return [];
  }

  const summary = stringifyAdvancedNode(model);
  return summary ? [summary] : [];
};

const summarizeTextFilterValue = (field: string, value: unknown): string => {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (record && Array.isArray(record.conditions)) {
    const relation = String(record.relation || 'and').toUpperCase();
    const conditionText = record.conditions
      .map(rawItem => {
        const item = rawItem && typeof rawItem === 'object' ? (rawItem as Record<string, unknown>) : {};
        const modeLabel = item.mode === 'exact' ? '=' : '包含';
        return `${field} ${modeLabel} ${formatValue(item.value)}`;
      })
      .filter(Boolean)
      .join(` ${relation} `);
    return conditionText ? `(${conditionText})` : '';
  }
  return `${field} 包含 ${formatValue(value)}`.trim();
};

const summarizeNumberOrDateFilterValue = (field: string, value: unknown): string => {
  if (!value || typeof value !== 'object') {
    return `${field} = ${formatValue(value)}`.trim();
  }
  const record = value as Record<string, unknown>;
  const operator = String(record.operator || 'eq');
  if (operator === 'between') {
    return `${field} 区间 ${formatValue(record.from)} ~ ${formatValue(record.to)}`;
  }
  if (operator === 'gt') {
    return `${field} > ${formatValue(record.value)}`;
  }
  if (operator === 'lt') {
    return `${field} < ${formatValue(record.value)}`;
  }
  return `${field} = ${formatValue(record.value)}`;
};

const summarizeFilterModel = (filterModel: FilterModelItem[]): string[] => {
  return filterModel
    .map((item) => {
      const field = String(item.field || '');
      if (!field) {
        return '';
      }
      if (item.type === 'set') {
        return `${field} 属于 ${formatValue(item.value)}`.trim();
      }
      if (item.type === 'number' || item.type === 'date') {
        return summarizeNumberOrDateFilterValue(field, item.value);
      }
      return summarizeTextFilterValue(field, item.value);
    })
    .filter(Boolean);
};

export const hasFilterStrategyState = (
  state: Partial<ZanTableFilterStrategyState> | null | undefined
): boolean => {
  const normalized = cloneFilterStrategyState(state);
  return normalized.filterModel.length > 0
    || (!!normalized.advancedFilterModel && Array.isArray(normalized.advancedFilterModel.conditions) && normalized.advancedFilterModel.conditions.length > 0);
};

export const summarizeFilterStrategyState = (
  state: Partial<ZanTableFilterStrategyState> | null | undefined
): string => {
  const normalized = cloneFilterStrategyState(state);
  const parts = [
    ...summarizeFilterModel(normalized.filterModel),
    ...summarizeAdvancedFilterModel(normalized.advancedFilterModel)
  ];

  return parts.length > 0 ? parts.join(' ; ') : '未配置筛选条件';
};

const normalizeStrategyItem = (item: Partial<ZanTableFilterStrategyItem> & { model?: GridAdvancedFilterModel | null }): ZanTableFilterStrategyItem => {
  const normalizedState = cloneFilterStrategyState(item.state || {
    filterModel: [],
    advancedFilterModel: item.model || null
  });

  return {
    id: String(item.id || ''),
    name: String(item.name || '').trim(),
    state: normalizedState,
    createdAt: String(item.createdAt || new Date().toISOString()),
    updatedAt: String(item.updatedAt || new Date().toISOString())
  };
};

const resolveIndexedDb = (): IDBFactory | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.indexedDB || null;
};

const openStrategyDatabase = (): Promise<IDBDatabase> => {
  const indexedDb = resolveIndexedDb();
  if (!indexedDb) {
    return Promise.reject(new Error('当前环境不支持 IndexedDB'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDb.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.objectStoreNames.contains(STORE_NAME)
        ? request.transaction?.objectStore(STORE_NAME)
        : database.createObjectStore(STORE_NAME, { keyPath: 'id' });

      if (store && !store.indexNames.contains(TABLE_KEY_INDEX)) {
        store.createIndex(TABLE_KEY_INDEX, TABLE_KEY_INDEX, { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('打开 IndexedDB 失败'));
  });
};

const withStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T> | T): Promise<T> => {
  const database = await openStrategyDatabase();

  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let settled = false;
    let resultValue: T | undefined;

    const closeDatabase = () => {
      database.close();
    };

    transaction.oncomplete = () => {
      closeDatabase();
      if (!settled) {
        settled = true;
        resolve(resultValue as T);
      }
    };
    transaction.onerror = () => {
      closeDatabase();
      if (!settled) {
        settled = true;
        reject(transaction.error || new Error('IndexedDB 事务失败'));
      }
    };
    transaction.onabort = () => {
      closeDatabase();
      if (!settled) {
        settled = true;
        reject(transaction.error || new Error('IndexedDB 事务已中止'));
      }
    };

    Promise.resolve(run(store))
      .then((result) => {
        resultValue = result;
      })
      .catch((error) => {
        closeDatabase();
        if (!settled) {
          settled = true;
          reject(error);
        }
      });
  });
};

export const createIndexedDbFilterStrategyProvider = (): ZanTableFilterStrategyProvider => ({
  async list(input) {
    return withStore('readonly', async (store) => {
      const index = store.index(TABLE_KEY_INDEX);
      const items = await new Promise<ZanTableFilterStrategyItem[]>((resolve, reject) => {
        const request = index.getAll(input.tableKey);
        request.onsuccess = () => {
          const rows = Array.isArray(request.result) ? request.result as IndexedDbStrategyRecord[] : [];
          resolve(rows
            .map(({ id, tableKey: _tableKey, ...item }) => normalizeStrategyItem({
              ...item, id: Array.isArray(id) ? id[1] : id
            }))
            .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt))));
        };
        request.onerror = () => reject(request.error || new Error('读取过滤策略失败'));
      });
      return items;
    });
  },
  async save(input) {
    const strategy = normalizeStrategyItem(input.strategy);
    if (!strategy.id || !strategy.name) {
      throw new Error('过滤策略缺少必要字段');
    }

    const record: IndexedDbStrategyRecord = {
      ...strategy,
      // Use a compound IDB key so updates and deletes are scoped just like reads.
      id: [input.tableKey, strategy.id],
      tableKey: input.tableKey
    };

    return withStore('readwrite', async (store) => {
      await new Promise<void>((resolve, reject) => {
        const request = store.put(record);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error || new Error('保存过滤策略失败'));
      });
      return strategy;
    });
  },
  async remove(input) {
    return withStore('readwrite', async (store) => {
      await new Promise<void>((resolve, reject) => {
        const request = store.delete([input.tableKey, input.id]);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error || new Error('删除过滤策略失败'));
      });
    });
  }
});

export const defaultFilterStrategyProvider = createIndexedDbFilterStrategyProvider();
