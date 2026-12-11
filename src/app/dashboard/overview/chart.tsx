'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { chartCoordinates, metricValue, type ChartSeries } from '@/lib/analytics/dashboard-display';
import styles from './overview.module.css';

const left = 96;
const right = 18;

function usePlot(series: ChartSeries, selected: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const plot = useMemo(() => chartCoordinates(series), [series]);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !plot) return;
    const context = element.getContext('2d');
    if (!context) return;

    function paint() {
      if (!element || !context || !plot) return;
      const { width, height } = element.getBoundingClientRect();
      if (width <= left + right || height < 60) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.floor(width * scale);
      element.height = Math.floor(height * scale);
      context.scale(scale, scale);

      const top = 14, bottom = height - 23;
      const x = (index: number) => left + index / Math.max(1, plot.values.length - 1) * (width - left - right);
      const y = (value: number) => bottom - value * (bottom - top);
      context.font = '12px system-ui, sans-serif';
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      for (const [index, tick] of plot.ticks.entries()) {
        const yy = y(index / (plot.ticks.length - 1));
        context.strokeStyle = '#28384b';
        context.beginPath();
        context.moveTo(left, yy);
        context.lineTo(width - right, yy);
        context.stroke();
        context.fillStyle = '#a4b4c8';
        context.fillText(metricValue(tick, series.unit), left - 12, yy, 86);
      }

      if (plot.baseline > 0 && plot.baseline < 1) {
        context.strokeStyle = '#8498ae';
        context.setLineDash([4, 4]);
        context.beginPath();
        context.moveTo(left, y(plot.baseline));
        context.lineTo(width - right, y(plot.baseline));
        context.stroke();
        context.setLineDash([]);
      }

      context.beginPath();
      plot.values.forEach((value, index) => {
        if (index === 0) context.moveTo(x(index), y(value));
        else context.lineTo(x(index), y(value));
      });
      context.strokeStyle = '#64e6cd';
      context.lineWidth = 2;
      context.lineJoin = 'round';
      context.stroke();
      context.lineTo(x(plot.values.length - 1), bottom);
      context.lineTo(left, bottom);
      context.closePath();
      context.fillStyle = '#64e6cd14';
      context.fill();

      const index = Math.max(0, Math.min(selected, plot.values.length - 1));
      const yy = y(plot.values[index]), xx = x(index);
      context.strokeStyle = '#8095aa';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(xx, top);
      context.lineTo(xx, bottom);
      context.stroke();
      context.beginPath();
      context.arc(xx, yy, 4.5, 0, Math.PI * 2);
      context.fillStyle = '#e6fff7';
      context.fill();
    }

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, [plot, series, selected]);
  return canvas;
}

function datetime(at: string | null) {
  if (!at) return 'Opening baseline';
  if (!at.includes('T')) return at;
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(at)) + ' UTC';
}

function SeriesPlot({ series }: { series: ChartSeries }) {
  const [selected, setSelected] = useState(series.points.length - 1);
  const canvas = usePlot(series, selected);
  const point = series.points[Math.min(selected, series.points.length - 1)];
  if (series.empty || !point) return <p className={styles.chartEmpty}>{series.empty ?? 'No points for this period.'}</p>;
  const first = series.points[0];
  const last = series.points.at(-1)!;
  const detail = datetime(point.at) + ' · ' + metricValue(point.value, series.unit, series.key === 'journal' || series.key === 'trading');
  return (
    <>
      <p className={styles.chartSummary}>
        <span>Start <strong title={first.value}>{metricValue(first.value, series.unit)}</strong></span>
        <span>End <strong title={last.value}>{metricValue(last.value, series.unit)}</strong></span>
        {series.pointCount > series.points.length && <span>Sampled · {series.points.length} of {series.pointCount} points</span>}
      </p>
      <canvas ref={canvas} aria-hidden="true" className={styles.plot}
        onPointerMove={(event) => {
          if (event.pointerType === 'touch') return;
          const box = event.currentTarget.getBoundingClientRect();
          const proportion = (event.clientX - box.left - left) / Math.max(1, box.width - left - right);
          const index = Math.max(0, Math.min(series.points.length - 1, Math.round(proportion * (series.points.length - 1))));
          setSelected(index);
        }} />
      <div className={styles.chartDates} aria-hidden="true"><span>{first.at?.slice(0, 10) ?? 'Baseline'}</span><span>{last.at?.slice(0, 10) ?? 'Baseline'}</span></div>
      <div className={styles.pointPicker}>
        <label htmlFor="performance-point">Explore chart points</label>
        <input id="performance-point" type="range" min={0} max={series.points.length - 1} value={selected}
          aria-valuetext={detail} onChange={(event) => setSelected(event.target.valueAsNumber)} />
        <output htmlFor="performance-point">{detail}</output>
        <details><summary>Exact point value</summary><p>{point.value}</p></details>
      </div>
    </>
  );
}

export function PerformanceChart({ series, periodLabel }: { series: ChartSeries[]; periodLabel: string }) {
  const [mode, setMode] = useState(series[0]?.key);
  const current = series.find((item) => item.key === mode) ?? series[0];
  return (
    <section className={'panel ' + styles.chart} aria-labelledby="performance-title">
      <header className={styles.sectionHeader}>
        <h2 id="performance-title">Performance</h2><p>{periodLabel}</p>
      </header>
      <div className={styles.chartModes} role="group" aria-label="Performance view">
        {series.map((item) => <button key={item.key} type="button" className="secondary"
          aria-pressed={current?.key === item.key} onClick={() => setMode(item.key)}>{item.title}</button>)}
      </div>
      {current ? <>
        <p className={styles.chartNote}>{current.note}</p>
        <SeriesPlot key={current.key} series={current} />
      </> : <p className={styles.chartEmpty}>Performance history is unavailable.</p>}
    </section>
  );
}