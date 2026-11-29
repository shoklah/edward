import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { weekLabel } from '../lib/format.ts';
import { Chart, barsOption, singleBars } from './WeeklyCharts.tsx';

type Label = { show: boolean; formatter: (params: { dataIndex: number }) => string };
type Series = { label?: Label; labelLayout?: { hideOverlap: boolean } };

describe('barsOption totals', () => {
  const option = barsOption(
    ['2026-10-26', '2026-11-02', '2026-11-09'],
    [
      { name: 'a', data: [0, 1.5, null] },
      { name: 'b', data: [0, 2, null] },
    ],
    { stack: 's', cost: true, totals: true },
  );
  const top = option.series[1] as Series;

  it("writes each week's total above its bar on the top series", () => {
    expect(top.label?.formatter({ dataIndex: 1 })).toBe('$3.50');
  });

  it('writes no total over a week with no bar', () => {
    expect(top.label?.formatter({ dataIndex: 0 })).toBe('');
    expect(top.label?.formatter({ dataIndex: 2 })).toBe('');
  });

  it('hides totals that would overlap', () => {
    expect(top.labelLayout).toEqual({ hideOverlap: true });
  });
});

describe('Chart at a raised root font size', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('font-size');
    document.documentElement.style.removeProperty('--font-sans');
    document.body.replaceChildren();
  });

  it('scales the whole chart with the root font, so its 12px text follows it, and the tooltip names the bar under the mouse', async () => {
    // The theme's font token, which a unit test has no stylesheet for.
    document.documentElement.style.setProperty('--font-sans', 'sans-serif');
    document.documentElement.style.fontSize = '20px';
    const host = document.body.appendChild(document.createElement('div'));
    host.style.width = '500px';
    const root = createRoot(host);
    const weeks = ['2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09'];
    const counts = [11, 12, 13, 14, 15, 16, 17, 18];
    await act(async () => root.render(createElement(Chart, { title: 'Warnings', option: singleBars(weeks, 'Warnings', counts), height: 200 })));
    const chart = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[role="img"]')!;
      expect(found.querySelectorAll('text').length).toBeGreaterThan(0);
      return found;
    });
    // ECharts draws at the root's 16px-equivalent size: the chart is 1.25 times as large on screen as it draws itself.
    const drawn = chart.querySelector('svg')!;
    expect(host.firstElementChild!.getBoundingClientRect().height).toBeGreaterThanOrEqual(250);
    expect(Number(drawn.getAttribute('width')) * 1.25).toBeCloseTo(drawn.getBoundingClientRect().width, 0);
    // Each bar, hovered on screen, opens the tooltip for its own week and count, the last one included.
    const bars = [...drawn.querySelectorAll('path')]
      .filter((p) => p.getAttribute('fill') && p.getBoundingClientRect().height > 20)
      .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x);
    expect(bars).toHaveLength(weeks.length);
    for (const i of [2, 7]) {
      await userEvent.hover(bars[i]);
      await vi.waitFor(() => {
        const tip = [...chart.querySelectorAll<HTMLElement>('div')].find((d) => d.style.zIndex === '9999999');
        expect(tip?.style.display).not.toBe('none');
        expect(tip?.textContent).toContain(`${weekLabel(weeks[i])}Warnings${counts[i]}`);
      });
    }
    act(() => root.unmount());
  });

  it('fills its panel without overflowing at a root font size under 16px', async () => {
    document.documentElement.style.setProperty('--font-sans', 'sans-serif');
    document.documentElement.style.fontSize = '12px';
    const host = document.body.appendChild(document.createElement('div'));
    host.style.cssText = 'width: 400px; overflow: auto';
    const root = createRoot(host);
    await act(async () => root.render(createElement(Chart, { title: 'Warnings', option: singleBars(['2026-11-09'], 'Warnings', [3]), height: 200 })));
    await vi.waitFor(() => expect(host.querySelectorAll('[role="img"] text').length).toBeGreaterThan(0));
    const svg = host.querySelector('[role="img"] svg')!.getBoundingClientRect();
    expect(host.scrollWidth).toBe(host.clientWidth);
    expect(svg.right).toBeCloseTo(host.getBoundingClientRect().right, 0);
    act(() => root.unmount());
  });
});
