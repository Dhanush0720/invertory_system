import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './ui';

// A compact dropdown for long lists. Phones show native <select> lists full screen; this one opens a short
// panel under the field with a search box, and closes on outside tap or Escape.
export default function PickerSelect({ value, onChange, options, allLabel = 'All', placeholder = 'Search…', style, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef(null);
  const search = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    document.addEventListener('keydown', esc);
    setTimeout(() => search.current?.focus(), 0);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const shown = useMemo(() => options.filter((o) => o.toLowerCase().includes(q.trim().toLowerCase())), [options, q]);
  const pick = (v) => { onChange(v); setOpen(false); setQ(''); };

  return (
    <div className="picker" ref={box} style={style}>
      <button type="button" className="form-control picker-field" aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel} onClick={() => setOpen(!open)}>
        <span>{value || allLabel}</span><Icon name="chevD" size={16} />
      </button>
      {open && (
        <div className="picker-panel">
          {options.length > 8 && (
            <div className="picker-search"><Icon name="search" size={15} /><input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
          )}
          <ul role="listbox" aria-label={ariaLabel}>
            {!q && <li role="option" aria-selected={!value} className={!value ? 'on' : ''} onClick={() => pick('')}>{allLabel}</li>}
            {shown.map((o) => <li key={o} role="option" aria-selected={value === o} className={value === o ? 'on' : ''} onClick={() => pick(o)}>{o}</li>)}
            {!shown.length && <li className="none">No match</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
