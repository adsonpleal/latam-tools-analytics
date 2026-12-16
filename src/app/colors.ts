/**
 * A project is the same colour in every chart, whatever else is on screen: the colour follows the
 * project and never its rank. The slots are CSS variables, stepped separately for light and dark.
 */
const FIXED: Record<string, number> = { hub: 1, simulador: 2, recap: 3, visuais: 4, calc: 5, issues: 6, dev: 7 };

export const colorOf = (series: string, index: number) => `var(--series-${FIXED[series] ?? (index % 8) + 1})`;
export const projectColor = (project: string) => colorOf(project, 7);
