import React from 'react';

// Bar chart for phones: each row is a full name, its value, and a full-width bar.
// Axis charts lose half a phone's width to slanted or cut-off labels; this never truncates and is easy to tap.
// rows: [{ label, value, display, color, onClick }]
export default function BarList({ rows, label }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.value) || 0));
  return (
    <ul className="bar-list" aria-label={label}>
      {rows.map((r, i) => {
        const inner = (
          <>
            <span className="bar-list-top"><span>{r.label}</span><b>{r.display}</b></span>
            <span className="bar-list-track"><span style={{ width: r.value > 0 ? `${Math.max(2, (r.value / max) * 100)}%` : 0, background: r.color || 'var(--accent)' }} /></span>
          </>
        );
        return <li key={`${r.label}-${i}`}>{r.onClick ? <button type="button" onClick={r.onClick}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
  );
}
