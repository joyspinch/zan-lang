export interface SimpleGridColumn {
  title: string;
  key: string;
  width?: number;
  minWidth?: number;
  pinned?: 'left' | 'right';
  sortable?: boolean;
  filterable?: boolean;
  type?: 'text' | 'number' | 'date';
  formatter?: (value: any, row: any) => string;
  color?: string | ((value: any, row: any) => string | undefined);
}
