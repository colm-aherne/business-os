"use client";

import { useEffect, useRef, useState } from "react";

/*
 * A small daily trend chart (dataviz method): one y-axis starting at zero, recessive grid, 2px lines or columns with
 * 4px rounded tops anchored to the baseline and a 2px gap between columns, a legend (with totals) for 2+ series,
 * a crosshair tooltip on hover, and the same numbers as a table.
 * Colours come from the validated --viz-* tokens, assigned in fixed order.
 */

export type Series = { key: string; label: string; color: string; values: number[] };

const H = 168;
const PAD = { top: 12, right: 12, bottom: 22, left: 30 };

const dayLabel = (d: string) => new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const longDay = (d: string) =>
  new Intl.DateTimeFormat("en-IE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** A round top for the y-axis: 1, 2, 5 × 10ⁿ. */
function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p) as number;
}

export function TrendChart({ days, series, kind, label }: { days: string[]; series: Series[]; kind: "lines" | "columns"; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = days.length;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const innerW = Math.max(0, w - PAD.left - PAD.right);
  const innerH = H - PAD.top - PAD.bottom;
  const step = n > 0 ? innerW / n : 0;
  const x = (i: number) => PAD.left + step * (i + 0.5);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const xTicks = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : [0];
  const total = series.map((s) => s.values.reduce((a, b) => a + b, 0));

  return (
    <figure className="m-0">
      {series.length > 1 && (
        <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s, i) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />
              {s.label} <span className="text-foreground tabular-nums">{total[i]}</span>
            </span>
          ))}
        </figcaption>
      )}
      <div
        ref={box}
        className="relative"
        onPointerMove={(e) => {
          if (!n || step <= 0) return;
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
          setHover(px < 0 || px > innerW ? null : Math.min(n - 1, Math.max(0, Math.floor(px / step))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label={label} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray={t === 0 ? undefined : "2 3"} />
                <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle"} className="fill-muted-foreground text-[10px]">
                {dayLabel(days[i])}
              </text>
            ))}

            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--muted-foreground)" strokeOpacity={0.5} />}

            {kind === "columns"
              ? series.slice(0, 1).map((s) =>
                  s.values.map((v, i) => {
                    if (v <= 0) return null;
                    const bw = Math.max(1, step - 2);
                    const top = y(v);
                    const h = PAD.top + innerH - top;
                    const r = Math.min(4, bw / 2, h);
                    const x0 = x(i) - bw / 2;
                    const base = PAD.top + innerH;
                    return (
                      <path
                        key={i}
                        d={`M${x0},${base} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${base} Z`}
                        fill={s.color}
                        opacity={hover === null || hover === i ? 1 : 0.55}
                      />
                    );
                  }),
                )
              : series.map((s) => (
                  <g key={s.key}>
                    <path
                      d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ")}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {hover !== null && <circle cx={x(hover)} cy={y(s.values[hover])} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} />}
                  </g>
                ))}

          </svg>
        )}
        {hover !== null && w > 0 && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: Math.min(Math.max(x(hover) - 70, 0), w - 140), width: 140 }}
          >
            <p className="mb-1 font-medium">{longDay(days[hover])}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center justify-between gap-2 text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-full" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
                <span className="text-foreground tabular-nums">{s.values[hover]}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">View as table</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Day</th>
                {series.map((s) => (
                  <th key={s.key} className="py-1 text-right font-normal">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d, i) => (
                <tr key={d} className="border-t">
                  <td className="py-1">{longDay(d)}</td>
                  {series.map((s) => (
                    <td key={s.key} className="py-1 text-right">
                      {s.values[i]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
