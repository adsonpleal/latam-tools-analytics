export const VIZ = ["number", "line", "bar", "table"] as const;
export type Viz = (typeof VIZ)[number];

export type Panel = {
  title: string;
  description?: string;
  viz: Viz;
  sql: string;
  /** How many of the grid's 12 columns it takes. */
  width?: number;
  /** Shown after the value on `number` panels: "%", "s". */
  unit?: string;
};

export type Dashboard = {
  id: string;
  title: string;
  description: string;
  position: number;
  panels: Panel[];
  version: number;
  updatedAt: number;
};

export type QueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  /** True when the row limit cut the answer short. */
  truncated: boolean;
  rowsRead: number;
  ms: number;
};
