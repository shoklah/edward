import { createElement } from 'react';
import type { Decorator } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

/** A story in a box of a set width (`frame`), for a list whose fold follows its own container or a graph its panel's. */
export const width =
  (px: number): Decorator =>
  (Story) =>
    createElement('div', { 'data-testid': 'frame', style: { width: px } }, createElement(Story));

/** The opened row under a row, found from its toggle. */
export const openedRow = (toggle: HTMLElement) => toggle.closest('tr')!.nextElementSibling as HTMLElement;

/** The visible elements of one tag in an opened row, as text: both its narrow and its wide facts are in the page. */
const visible = (row: HTMLElement, tag: string) =>
  [...row.querySelectorAll<HTMLElement>(tag)].filter((el) => el.checkVisibility()).map((el) => el.textContent);
/** An opened row's visible terms. */
export const visibleTerms = (row: HTMLElement) => visible(row, 'dt');
/** An opened row's visible values. */
export const visibleValues = (row: HTMLElement) => visible(row, 'dd');
/** An opened row's visible value (`dd`) for a term. */
export const visibleFact = (row: HTMLElement, term: string) =>
  [...row.querySelectorAll<HTMLElement>('dt')].find((el) => el.checkVisibility() && el.textContent === term)!
    .nextElementSibling as HTMLElement;
/** Opens every closed row, then gives each row's visible value for the fact `term`, null where it is left out. */
export async function fact(
  canvasElement: HTMLElement,
  userEvent: { click: (el: Element) => Promise<void> },
  term: string,
): Promise<(string | null)[]> {
  for (const toggle of canvasElement.querySelectorAll('tbody button[aria-expanded="false"]')) await userEvent.click(toggle);
  return [...canvasElement.querySelectorAll<HTMLElement>('tbody tr')]
    .filter((tr) => tr.querySelector('dl'))
    .map((tr) => (visibleTerms(tr).includes(term) ? visibleFact(tr, term).textContent : null));
}

/** Each term of the definition lists in `root` and its value, in order. */
export function pairs(root: Element): [string, string][] {
  return [...root.querySelectorAll('dt')].map((dt) => [dt.textContent!, dt.nextElementSibling!.textContent!]);
}

/** The text of each cell (`td`) of a table row. */
export function cells(row: HTMLElement): string[] {
  return within(row)
    .queryAllByRole('cell')
    .map((cell) => cell.textContent ?? '');
}

/** No cell, header cells included, of `el` joins several values with " · ": one value per cell. */
export async function expectNoJoined(el: Element): Promise<void> {
  const texts = [...el.querySelectorAll('td, th')].map((cell) => cell.textContent ?? '');
  await expect(texts.filter((text) => text.includes(' · '))).toEqual([]);
}

/** Every group header (a header cell spanning columns) is scoped to its column group. */
export async function expectColgroups(el: HTMLElement): Promise<void> {
  const groups = [...el.querySelectorAll('thead th[colspan]')];
  await expect(groups.length).toBeGreaterThan(0);
  for (const th of groups) await expect(th).toHaveAttribute('scope', 'colgroup');
}
