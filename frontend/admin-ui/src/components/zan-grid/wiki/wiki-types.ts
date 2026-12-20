export interface WikiSpace {
  id: number;
  name: string;
  description: string;
  icon: string;
  departmentId: number;
  sortOrder: number;
  status: number;
  count: number;
}

export interface WikiDocSummary {
  id: number;
  spaceId: number;
  title: string;
  summary: string;
  tags: string;
  rev: number;
  views: number;
  status: number;
  updatedBy: string;
  updatedAt: string;
}

export interface WikiDocDetail extends WikiDocSummary {
  spaceName: string;
  body: string;
  bodyHtml: string;
  tagList: string[];
  minutes: number;
}

export interface WikiDocFormState {
  id: number;
  spaceId: number;
  title: string;
  tags: string;
  body: string;
  note: string;
  status: number;
}

export interface WikiSpaceModalState {
  visible: boolean;
  id: number;
  name: string;
  description: string;
  icon: string;
  departmentId: number;
  sortOrder: number;
  status: number;
}
