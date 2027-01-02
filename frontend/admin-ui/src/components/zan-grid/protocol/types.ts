export interface SimpleGridColumn {
  title: string;
  key: string;
  width?: number;
  minWidth?: number;
  pinned?: 'left' | 'right';
  sortable?: boolean;
  filterable?: boolean;
  type?: 'text' | 'number' | 'date';
  formatter?: (value: unknown, row: Record<string, unknown>) => string;
  color?: string | ((value: unknown, row: Record<string, unknown>) => string | undefined);
}
