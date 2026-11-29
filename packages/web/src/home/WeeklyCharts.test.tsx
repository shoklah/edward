import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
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

  it('scales the whole chart with the root font, so its 12px text follows it, and still points at the bar under the mouse', async () => {
    // The theme's font token, which a unit test has no stylesheet for.
    document.documentElement.style.setProperty('--font-sans', 'sans-serif');
    document.documentElement.style.fontSize = '20px';
    const host = document.body.appendChild(document.createElement('div'));
    host.style.width = '500px';
    const root = createRoot(host);
    const weeks = ['2026-11-02', '2026-11-09'];
    await act(async () => root.render(createElement(Chart, { title: 'Warnings', option: singleBars(weeks, 'Warnings', [2, 5]), height: 200 })));
    const chart = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[role="img"]')!;
      expect(found.querySelectorAll('text').length).toBeGreaterThan(0);
      return found;
    });
    // ECharts draws at the root's 16px-equivalent size, and the zoom makes it 1.25 times as large on screen.
    const drawn = chart.querySelector('svg')!;
    expect(chart.getBoundingClientRect().height).toBeCloseTo(250);
    expect(Number(drawn.getAttribute('width')) * 1.25).toBeCloseTo(chart.getBoundingClientRect().width, 0);
    // The last bar, hovered on screen, opens the tooltip for its own week.
    const bars = [...drawn.querySelectorAll('path')].filter((p) => p.getAttribute('fill') && p.getBoundingClientRect().height > 20);
    await userEvent.hover(bars.at(-1)!);
    await vi.waitFor(() => expect(chart.textContent).toContain('Nov 9'));
    act(() => root.unmount());
  });
});
