import React, { useState, useEffect, useCallback } from 'react';
import { messAPI, masterAPI, opsAPI } from '../api';
import MessExcelImportModal from '../components/MessExcelImportModal';
import MessItemHistory from '../components/MessItemHistory';
import { useAuth } from '../context/AuthContext';

import { useRef } from 'react';
import { Icon } from '../components/ui';

// ─── Searchable Dropdown Component ─────────────────────────────────────────────
function SearchableSelect({ options, placeholder, value, onChange, labelExtractor, valueExtractor }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedOption = options.find(o => valueExtractor(o) === value);
  const displayValue = selectedOption ? labelExtractor(selectedOption) : '';

  const filteredOptions = options.filter(o =>
    labelExtractor(o).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div ref={wrapperRef} style={{ position: 'relative', width: '100%' }}>
      <div 
        onClick={() => { setIsOpen(!isOpen); setSearch(''); }}
        style={{
          width: '100%',
          padding: '10px 14px',
          background: 'var(--bg2)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          color: displayValue ? 'var(--text)' : 'var(--text-tertiary)',
          fontSize: 13.5,
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          minHeight: '40px',
          fontFamily: 'var(--font-body)',
        }}
      >
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
          {displayValue || placeholder || 'Select...'}
        </span>
        <span style={{ fontSize: 9, color: 'var(--text3)', marginLeft: 8 }}>▼</span>
      </div>

      {isOpen && (
        <div style={{
          position: 'absolute',
          top: '105%',
          left: 0,
          right: 0,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          boxShadow: '0 12px 36px rgba(0,0,0,0.6)',
          zIndex: 1000,
          maxHeight: '280px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}>
          {/* Search Input */}
          <div style={{ padding: '8px', borderBottom: '1px solid var(--border)', background: 'var(--bg2)' }}>
            <input
              type="text"
              placeholder="Search item name..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-xs)',
                color: 'var(--text)',
                fontSize: 12.5,
                outline: 'none',
                fontFamily: 'var(--font-body)',
              }}
              autoFocus
            />
          </div>

          {/* Option Items */}
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {filteredOptions.length === 0 ? (
              <div style={{ padding: '16px', fontSize: 12.5, color: 'var(--text-tertiary)', textAlign: 'center' }}>
                No items found
              </div>
            ) : (
              filteredOptions.map((opt, i) => {
                const optVal = valueExtractor(opt);
                const isSelected = optVal === value;
                return (
                  <div
                    key={i}
                    onClick={() => {
                      onChange(optVal);
                      setIsOpen(false);
                    }}
                    style={{
                      padding: '14px 16px',
                      fontSize: 12.5,
                      color: isSelected ? 'var(--accent-hover)' : 'var(--text2)',
                      background: isSelected ? 'var(--accent-subtle)' : 'transparent',
                      cursor: 'pointer',
                      borderBottom: i < filteredOptions.length - 1 ? '1px solid var(--border)' : 'none',
                      transition: 'background 0.15s',
                      fontFamily: 'var(--font-body)',
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--surface2)'}
                    onMouseLeave={e => e.currentTarget.style.background = isSelected ? 'var(--accent-subtle)' : 'transparent'}
                  >
                    {labelExtractor(opt)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Shared style helpers ─────────────────────────────────────────────────────
const cardStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-lg)',
  padding: 24,
  position: 'relative',
  overflow: 'hidden',
};

const btnPrimary = {
  background: 'var(--accent)',
  color: '#fff',
  border: 'none',
  borderRadius: 'var(--radius-sm)',
  padding: '10px 20px',
  fontWeight: 700,
  fontSize: 13,
  cursor: 'pointer',
  fontFamily: 'var(--font-heading)',
  transition: 'all var(--transition)',
  letterSpacing: '0.3px',
};

const btnSecondary = {
  background: 'var(--accent-subtle)',
  color: 'var(--accent)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-sm)',
  padding: '8px 16px',
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'var(--font-heading)',
  transition: 'all var(--transition)',
};

const btnDanger = {
  background: 'rgba(240,64,64,0.1)',
  color: '#f04040',
  border: '1px solid rgba(240,64,64,0.25)',
  borderRadius: 'var(--radius-sm)',
  padding: '6px 12px',
  fontWeight: 600,
  fontSize: 11,
  cursor: 'pointer',
  fontFamily: 'var(--font-heading)',
};

const inputStyle = {
  background: 'var(--input-bg, var(--bg))',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-sm)',
  padding: '10px 14px',
  color: 'var(--text)',
  fontSize: 13,
  fontFamily: 'var(--font-body)',
  width: '100%',
  boxSizing: 'border-box',
  transition: 'border-color var(--transition)',
  outline: 'none',
};

const selectStyle = { ...inputStyle, cursor: 'pointer' };

const labelStyle = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--text2)',
  marginBottom: 5,
  display: 'block',
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
};

const CATEGORIES = ['GROCERY', 'VEGETABLE', 'DAIRY', 'SPICE', 'FRUIT', 'MEAT', 'OTHER'];
const UOM_OPTIONS = ['Kg', 'Litre', 'Nos', 'Packet', 'Dozen'];
const MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ─── Tab Button Component ─────────────────────────────────────────────────────
function TabButton({ active, label, emoji, onClick }) {
  return (
    <button
      onClick={onClick}
      className="tab-button"
      style={{
        background: active ? 'var(--accent)' : 'var(--accent-subtle)',
        color: active ? '#fff' : 'var(--text2)',
        border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        padding: '10px 20px',
        fontSize: 13,
        fontWeight: active ? 700 : 500,
        cursor: 'pointer',
        fontFamily: 'var(--font-heading)',
        transition: 'all var(--transition)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        whiteSpace: 'nowrap',
      }}
    >
      <Icon name={emoji} size={16} />
      {label}
    </button>
  );
}

// ─── Status Badge ─────────────────────────────────────────────────────────────
function StockBadge({ quantity, threshold }) {
  const isExpiring = false; // placeholder
  let color = 'var(--success)';
  let label = 'In Stock';
  if (quantity <= 0) { color = '#f04040'; label = 'Out of Stock'; }
  else if (quantity <= threshold) { color = 'var(--warning, #f5a623)'; label = 'Low Stock'; }

  return (
    <span style={{
      background: `${color}18`,
      color,
      border: `1px solid ${color}40`,
      padding: '3px 10px',
      borderRadius: 20,
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: '0.5px',
      textTransform: 'uppercase',
    }}>
      {label}
    </span>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. STOCK CATALOG TAB
// ═════════════════════════════════════════════════════════════════════════════
function StockCatalogTab() {
  const { can, user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [stockView, setStockView] = useState('all'); // set by the summary cards: all | low | out | value
  const [historyId, setHistoryId] = useState(null); // item whose month-by-month detail is open
  const tableRef = useRef(null);
  const [form, setForm] = useState({
    name: '',
    nameTelugu: '',
    category: 'GROCERY',
    quantity: '',
    uom: 'Kg',
    threshold: '10',
    costPerUnit: '',
    varianceReason: '',
    aliases: '', unitWeightKg: '', vendor: '', leadTimeDays: '2', thresholdMode: 'auto'
  });
  const [vendors, setVendors] = useState([]);
  const [reorder, setReorder] = useState({});
  useEffect(() => {
    masterAPI.getAll('vendors').then(r => setVendors(r.data)).catch(() => {});
    opsAPI.stockStatus().then(r => setReorder(Object.fromEntries(r.data.map(x => [x._id, x.reorderPoint])))).catch(() => {});
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await messAPI.getItems();
      setItems(res.data);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, []);

  useEffect(() => { loadItems(); }, [loadItems]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        quantity: Number(form.quantity),
        threshold: Number(form.threshold),
        costPerUnit: Number(form.costPerUnit || 0),
        aliases: String(form.aliases || '').split(',').map(x => x.trim()).filter(Boolean),
        unitWeightKg: form.unitWeightKg ? Number(form.unitWeightKg) : undefined,
        vendor: form.vendor || null,
        leadTimeDays: Number(form.leadTimeDays || 2)
      };

      if (editingItem) {
        await messAPI.updateItem(editingItem._id, payload);
      } else {
        await messAPI.createItem(payload);
      }
      setShowForm(false);
      setEditingItem(null);
      setForm({ name: '', nameTelugu: '', category: 'GROCERY', quantity: '', uom: 'Kg', threshold: '10', costPerUnit: '', varianceReason: '', aliases: '', unitWeightKg: '', vendor: '', leadTimeDays: '2', thresholdMode: 'auto' });
      loadItems();
    } catch (e) {
      alert(e.response?.data?.message || 'Error saving item');
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setForm({
      name: item.name,
      nameTelugu: item.nameTelugu || '',
      category: item.category,
      quantity: item.quantity,
      uom: item.uom,
      threshold: item.threshold,
      costPerUnit: item.costPerUnit || '',
      varianceReason: '',
      aliases: (item.aliases || []).join(', '),
      unitWeightKg: item.unitWeightKg || '',
      vendor: item.vendor?._id || item.vendor || '',
      leadTimeDays: item.leadTimeDays ?? 2,
      thresholdMode: item.thresholdMode || 'auto'
    });
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    const reason = window.prompt('To delete this mess item, please enter the reason for deletion (Mandatory):');
    if (reason === null) return;
    if (!reason.trim()) {
      alert('Item deletion cancelled. A valid reason is mandatory.');
      return;
    }
    try {
      await messAPI.deleteItem(id, reason.trim());
      loadItems();
    } catch (e) {
      alert(e.response?.data?.message || 'Failed to delete');
    }
  };

  const filtered = items.filter(i => {
    if (stockView === 'low' && !(i.quantity <= i.threshold && i.quantity > 0)) return false;
    if (stockView === 'out' && i.quantity > 0) return false;
    if (filter !== 'ALL' && i.category !== filter) return false;
    if (search && !(
      i.name.toLowerCase().includes(search.toLowerCase()) || 
      (i.nameTelugu && i.nameTelugu.toLowerCase().includes(search.toLowerCase()))
    )) return false;
    return true;
  });
  if (stockView === 'value') filtered.sort((a, b) => (b.quantity * b.costPerUnit) - (a.quantity * a.costPerUnit));
  // Tapping a summary card filters the table below and scrolls to it; tapping it again shows everything.
  const pickView = (v) => {
    setStockView(stockView === v ? 'all' : v);
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const VIEW_LABEL = { low: 'Low stock items', out: 'Out of stock items', value: 'Sorted by stock value, highest first' };

  const lowStockCount = items.filter(i => i.quantity <= i.threshold && i.quantity > 0).length;
  const outOfStockCount = items.filter(i => i.quantity <= 0).length;
  const totalValue = items.reduce((acc, i) => acc + (i.quantity * i.costPerUnit), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* KPI Row */}
      {user?.role !== 'mess_staff' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          {[
            { view: 'all', label: 'Total Items', value: items.length, emoji: 'box', color: '#C2410C' },
            { view: 'low', label: 'Low Stock', value: lowStockCount, emoji: 'alert', color: '#D97706' },
            { view: 'out', label: 'Out of Stock', value: outOfStockCount, emoji: 'x', color: '#DC2626' },
            { view: 'value', label: 'Stock Value', value: `₹${totalValue.toLocaleString('en-IN')}`, emoji: 'wallet', color: '#16A34A' },
          ].map((kpi) => (
            <button type="button" key={kpi.view} className="kpi-link" aria-pressed={stockView === kpi.view}
              onClick={() => pickView(kpi.view)} title={kpi.view === 'all' ? 'Show all items' : `Show ${kpi.label.toLowerCase()}`}
              style={{
              ...cardStyle, padding: 18, textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit', width: '100%',
              background: `linear-gradient(135deg, ${kpi.color}14, ${kpi.color}06)`,
              border: `1px solid ${kpi.color}${stockView === kpi.view ? 'cc' : '33'}`,
              boxShadow: stockView === kpi.view ? `0 0 0 2px ${kpi.color}33` : undefined,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ color: kpi.color, display: 'inline-flex' }}><Icon name={kpi.emoji} size={22} /></span>
                <div>
                  <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 600 }}>{kpi.label}</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--font-heading)', marginTop: 2 }}>{kpi.value}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {can('add') && (
          <button style={btnPrimary} onClick={() => {
            setShowForm(!showForm);
            setEditingItem(null);
            setForm({ name: '', nameTelugu: '', category: 'GROCERY', quantity: '', uom: 'Kg', threshold: '10', costPerUnit: '', aliases: '', unitWeightKg: '', vendor: '', leadTimeDays: '2', thresholdMode: 'auto' });
          }}>
            {showForm ? 'Cancel' : 'Add Item'}
          </button>
        )}
        <input
          placeholder="Search items..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ ...inputStyle, maxWidth: 240 }}
        />
        <select value={filter} onChange={e => setFilter(e.target.value)} style={{ ...selectStyle, maxWidth: 160 }}>
          <option value="ALL">All Categories</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button style={btnSecondary} onClick={async () => {
            const { default: jsPDF } = await import('jspdf');
            const { default: autoTable } = await import('jspdf-autotable');
            const doc = new jsPDF();
            doc.setFontSize(18); doc.setFont('helvetica', 'bold');
            doc.text('Mess Stock Report', 14, 20);
            doc.setFontSize(10); doc.setFont('helvetica', 'normal');
            doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')} | Items: ${filtered.length}${user?.role !== 'mess_staff' ? ` | Value: ₹${totalValue.toLocaleString('en-IN')}` : ''}`, 14, 28);
            
            const pdfHeaders = [
              'Item', 'Telugu Name', 'Category', 'Qty', 'UOM',
              user?.role !== 'mess_staff' && 'Cost/Unit',
              user?.role !== 'mess_staff' && 'Total Value',
              user?.role !== 'mess_staff' && 'Status'
            ].filter(Boolean);

            const pdfBody = filtered.map(i => [
              i.name,
              i.nameTelugu || '—',
              i.category,
              i.quantity,
              i.uom,
              user?.role !== 'mess_staff' && `₹${i.costPerUnit}`,
              user?.role !== 'mess_staff' && `₹${(i.quantity * i.costPerUnit).toLocaleString('en-IN')}`,
              user?.role !== 'mess_staff' && (i.quantity <= 0 ? 'OUT' : i.quantity <= i.threshold ? 'LOW' : 'OK')
            ].map(row => row.filter(v => v !== false)));

            autoTable(doc, {
              startY: 35,
              head: [pdfHeaders],
              body: pdfBody,
              theme: 'grid', headStyles: { fillColor: [94, 106, 210] },
              styles: { fontSize: 8 }
            });
            doc.save('Mess_Stock_Report.pdf');
          }}><Icon name="file" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />PDF</button>
          <button style={btnSecondary} onClick={async () => {
            const XLSX = await import('xlsx');
            const ws = XLSX.utils.json_to_sheet(filtered.map(i => {
              const row = {
                'Item Name': i.name,
                'Telugu Name': i.nameTelugu || '',
                Category: i.category,
                Quantity: i.quantity,
                UOM: i.uom,
              };
              if (user?.role !== 'mess_staff') {
                row['Cost/Unit'] = i.costPerUnit;
                row['Total Value'] = i.quantity * i.costPerUnit;
                row['Status'] = i.quantity <= 0 ? 'Out of Stock' : i.quantity <= i.threshold ? 'Low Stock' : 'In Stock';
              }
              return row;
            }));
            const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Mess Stock');
            XLSX.writeFile(wb, 'Mess_Stock_Report.xlsx');
          }}><Icon name="file" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Excel</button>
        </div>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <form onSubmit={handleSubmit} style={{ ...cardStyle, padding: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginBottom: 16, fontFamily: 'var(--font-heading)' }}>
            {editingItem ? 'Edit Item' : 'Add New Mess Item'}
          </div>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div><label style={labelStyle}>Item Name</label><input style={inputStyle} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Basmati Rice" /></div>
            <div><label style={labelStyle}>Telugu Name</label><input style={inputStyle} value={form.nameTelugu} onChange={e => setForm({ ...form, nameTelugu: e.target.value })} placeholder="e.g. ఉల్లిపాయ" /></div>
            <div><label style={labelStyle}>Category</label><select style={selectStyle} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
            <div><label style={labelStyle}>Quantity</label><input style={inputStyle} required type="number" min="0" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></div>
            <div><label style={labelStyle}>Unit</label><select style={selectStyle} value={form.uom} onChange={e => setForm({ ...form, uom: e.target.value })}>{UOM_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}</select></div>
            {user?.role !== 'mess_staff' && (
              <div><label style={labelStyle}>Reorder point ({form.thresholdMode === 'auto' ? 'fallback' : 'manual'})</label><input style={inputStyle} type="number" min="0" value={form.threshold} onChange={e => setForm({ ...form, threshold: e.target.value })} /></div>
            )}
            {user?.role !== 'mess_staff' && (
              <div><label style={labelStyle}>Reorder point mode</label>
                <select style={selectStyle} value={form.thresholdMode} onChange={e => setForm({ ...form, thresholdMode: e.target.value })}>
                  <option value="auto">Automatic (daily usage × lead time)</option>
                  <option value="manual">Manual (use the number above)</option>
                </select></div>
            )}
            {user?.role !== 'mess_staff' && form.thresholdMode === 'auto' && (
              <div><label style={labelStyle}>Supplier lead time (days)</label><input style={inputStyle} type="number" min="0" value={form.leadTimeDays} onChange={e => setForm({ ...form, leadTimeDays: e.target.value })} /></div>
            )}
            <div><label style={labelStyle}>Supplier</label>
              <select style={selectStyle} value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })}>
                <option value="">None</option>{vendors.map(v => <option key={v._id} value={v._id}>{v.name}</option>)}
              </select></div>
            <div><label style={labelStyle}>Other names (comma separated)</label><input style={inputStyle} value={form.aliases} onChange={e => setForm({ ...form, aliases: e.target.value })} placeholder="e.g. tomatoes, tamata" /></div>
            {['Pack', 'Bag', 'Nos'].includes(form.uom) && (
              <div><label style={labelStyle}>Kg per {form.uom}</label><input style={inputStyle} type="number" min="0" step="any" value={form.unitWeightKg} onChange={e => setForm({ ...form, unitWeightKg: e.target.value })} placeholder="e.g. 0.5" /></div>
            )}
            <div><label style={labelStyle}>Cost/Unit (₹)</label><input style={inputStyle} type="number" min="0" value={form.costPerUnit} onChange={e => setForm({ ...form, costPerUnit: e.target.value })} /></div>
            {editingItem && Number(form.quantity) !== Number(editingItem.quantity) && (
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ ...labelStyle, color: 'var(--warning, #f5a623)', fontWeight: 'bold' }}><Icon name="alert" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Stock Adjustment Reason *</label>
                <select style={{ ...selectStyle, borderColor: 'var(--warning, #f5a623)' }} value={form.varianceReason || ''} onChange={e => setForm({ ...form, varianceReason: e.target.value })} required>
                  <option value="">-- Select reason for quantity change --</option>
                  <option value="Cycle Count Correction">Cycle Count Correction</option>
                  <option value="Damaged / Broken">Damaged / Broken</option>
                  <option value="Data Entry Correction">Data Entry Correction</option>
                  <option value="Theft / Lost">Theft / Lost</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button type="submit" style={btnPrimary}>{editingItem ? 'Update Item' : 'Add Item'}</button>
            <button type="button" style={btnSecondary} onClick={() => { setShowForm(false); setEditingItem(null); }}>Cancel</button>
          </div>
        </form>
      )}

      {historyId && <MessItemHistory itemId={historyId} onClose={() => setHistoryId(null)} />}

      {stockView !== 'all' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text2)' }}>
          <span>Showing: <b style={{ color: 'var(--text)' }}>{VIEW_LABEL[stockView]}</b></span>
          <button type="button" className="ui-btn ui-btn-sm" onClick={() => setStockView('all')}><Icon name="x" size={14} />Show all</button>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text3)' }}>Loading stock data...</div>
      ) : (
        <div ref={tableRef} style={{ ...cardStyle, padding: 0, overflow: 'auto', scrollMarginTop: 80 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {[
                  'Item Name',
                  'Category',
                  'Qty',
                  'UOM',
                  user?.role !== 'mess_staff' && 'Cost/Unit',
                  user?.role !== 'mess_staff' && 'Total Value',
                  user?.role !== 'mess_staff' && 'Status',
                  ((can('edit') && user?.role !== 'mess_staff') || (can('delete') && user?.role !== 'mess_staff')) ? 'Actions' : ''
                ].filter(Boolean).map((h, i) => (
                  <th key={i} style={{ padding: '14px 16px', textAlign: 'left', fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.8px', background: 'var(--accent-subtle)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(item => (
                <tr key={item._id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.15s' }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--accent-subtle)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text)' }}>
                    <button type="button" className="item-link" onClick={() => setHistoryId(item._id)} title="See bought and used, month by month">{item.name}</button>
                    {item.nameTelugu && <div style={{ fontSize: 11, color: 'var(--text3)', fontWeight: 400, marginTop: 2 }}>{item.nameTelugu}</div>}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ background: 'var(--accent-subtle)', color: 'var(--accent)', padding: '2px 8px', borderRadius: 12, fontSize: 10, fontWeight: 600, border: '1px solid var(--border)' }}>{item.category}</span>
                  </td>
                  <td style={{ padding: '12px 16px', fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--font-heading)' }}>{item.quantity}</td>
                  <td style={{ padding: '12px 16px', color: 'var(--text3)' }}>{item.uom}</td>
                  {user?.role !== 'mess_staff' && <td style={{ padding: '12px 16px', color: 'var(--text2)' }}>₹{item.costPerUnit}</td>}
                  {user?.role !== 'mess_staff' && <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text)' }}>₹{(item.quantity * item.costPerUnit).toLocaleString('en-IN')}</td>}
                  {user?.role !== 'mess_staff' && <td style={{ padding: '12px 16px' }}><StockBadge quantity={item.quantity} threshold={reorder[item._id] ?? item.threshold} /></td>}
                  {((can('edit') && user?.role !== 'mess_staff') || (can('delete') && user?.role !== 'mess_staff')) && (
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {can('edit') && user?.role !== 'mess_staff' && <button style={btnSecondary} onClick={() => handleEdit(item)}><Icon name="edit" size={16} /></button>}
                        {can('delete') && user?.role !== 'mess_staff' && <button style={btnDanger} onClick={() => handleDelete(item._id)}><Icon name="trash" size={16} /></button>}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={11} style={{ textAlign: 'center', padding: 40, color: 'var(--text3)' }}>{stockView === 'low' ? 'Nothing is running low' : stockView === 'out' ? 'Nothing is out of stock' : 'No items found'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}


// ═════════════════════════════════════════════════════════════════════════════
// 3. WEEKLY MENU TAB
// ═════════════════════════════════════════════════════════════════════════════
function WeeklyMenuTab() {
  const { can } = useAuth();
  const [menu, setMenu] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editDay, setEditDay] = useState(null);
  const [editMeals, setEditMeals] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await messAPI.getMenu();
      setMenu(res.data);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleEditDay = (day) => {
    const dayData = menu.find(m => m.dayOfWeek === day);
    setEditDay(day);
    setEditMeals(dayData?.meals ? JSON.parse(JSON.stringify(dayData.meals)) : {
      breakfast: { name: '', ingredients: [] },
      lunch: { name: '', ingredients: [] },
      snacks: { name: '', ingredients: [] },
      dinner: { name: '', ingredients: [] },
    });
  };

  const handleSaveDay = async () => {
    try {
      await messAPI.updateMenuDay(editDay, { meals: editMeals });
      setEditDay(null);
      setEditMeals(null);
      load();
    } catch (e) {
      alert('Error saving menu');
    }
  };

  const mealEmojis = { breakfast: 'sunrise', lunch: 'sun', snacks: 'coffee', dinner: 'moon' }; // icon names

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Edit Panel */}
      {editDay && editMeals && (
        <div style={{ ...cardStyle, borderColor: 'var(--accent)' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 18, fontFamily: 'var(--font-heading)' }}>
            <Icon name="edit" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Editing Menu: <span style={{ color: 'var(--accent)' }}>{editDay}</span>
          </div>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16 }}>
            {['breakfast', 'lunch', 'snacks', 'dinner'].map(mealKey => (
              <div key={mealKey} style={{ background: 'var(--accent-subtle)', borderRadius: 'var(--radius-sm)', padding: 14, border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', marginBottom: 10, textTransform: 'capitalize' }}>
                  <Icon name={mealEmojis[mealKey]} size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />{mealKey}
                </div>
                <input
                  style={{ ...inputStyle, marginBottom: 8 }}
                  placeholder="Dish name..."
                  value={editMeals[mealKey]?.name || ''}
                  onChange={e => {
                    const copy = { ...editMeals };
                    if (!copy[mealKey]) copy[mealKey] = { name: '', ingredients: [] };
                    copy[mealKey].name = e.target.value;
                    setEditMeals(copy);
                  }}
                />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button style={btnPrimary} onClick={handleSaveDay}><Icon name="save" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Save Changes</button>
            <button style={btnSecondary} onClick={() => { setEditDay(null); setEditMeals(null); }}>Cancel</button>
          </div>
        </div>
      )}

      {/* Menu Grid */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text3)' }}>Loading menu...</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          {DAYS.map(day => {
            const dayData = menu.find(m => m.dayOfWeek === day);
            const meals = dayData?.meals || {};
            const isToday = new Date().toLocaleDateString('en-US', { weekday: 'long' }) === day;
            return (
              <div key={day} style={{
                ...cardStyle,
                borderColor: isToday ? 'var(--accent)' : 'var(--border)',
                boxShadow: isToday ? '0 0 20px var(--accent-glow)' : 'none',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--font-heading)' }}>{day}</div>
                    {isToday && <span style={{ fontSize: 9, color: 'var(--accent)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px' }}><Icon name="pin" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />TODAY</span>}
                  </div>
                  {can('manage_menu') && (
                    <button style={{ ...btnSecondary, padding: '5px 10px', fontSize: 11 }} onClick={() => handleEditDay(day)}><Icon name="edit" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Edit</button>
                  )}
                </div>
                {['breakfast', 'lunch', 'snacks', 'dinner'].map(mealKey => (
                  <div key={mealKey} style={{
                    display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 10,
                    padding: '8px 10px', background: 'var(--accent-subtle)', borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                  }}>
                    <span style={{ marginTop: 1, display: 'inline-flex' }}><Icon name={mealEmojis[mealKey]} size={14} /></span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}>{mealKey}</div>
                      <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 600, marginTop: 2 }}>
                        {meals[mealKey]?.name || <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>Not set</span>}
                      </div>
                      {meals[mealKey]?.ingredients?.length > 0 && (
                        <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 3 }}>
                          Needs: {meals[mealKey].ingredients.map(i => i.itemName).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. PURCHASES TAB
// ═════════════════════════════════════════════════════════════════════════════
function PurchasesTab() {
  const { can } = useAuth();
  const [items, setItems] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    item: '',
    purchaseDate: new Date().toISOString().split('T')[0],
    billNo: '',
    company: '',
    uom: 'Kg',
    quantityPurchased: '',
    unitPrice: '',
    shopName: '',
    particulars: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsRes, purchasesRes] = await Promise.all([
        messAPI.getItems(),
        messAPI.getPurchases()
      ]);
      setItems(itemsRes.data);
      setPurchases(purchasesRes.data);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.item) {
      alert('Please select an item');
      return;
    }
    setSubmitting(true);
    try {
      await messAPI.createPurchase({
        ...form,
        quantityPurchased: Number(form.quantityPurchased),
        unitPrice: Number(form.unitPrice),
      });
      setForm({
        item: '',
        purchaseDate: new Date().toISOString().split('T')[0],
        billNo: '',
        company: '',
        uom: 'Kg',
        quantityPurchased: '',
        unitPrice: '',
        shopName: '',
        particulars: '',
      });
      setShowForm(false);
      loadData();
    } catch (e) {
      alert(e.response?.data?.message || 'Error recording purchase');
    }
    setSubmitting(false);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this purchase record? This will revert the item stock.')) return;
    try {
      await messAPI.deletePurchase(id);
      loadData();
    } catch (e) {
      alert(e.response?.data?.message || 'Error deleting purchase');
    }
  };

  const selectedItem = items.find(i => i._id === form.item);

  useEffect(() => {
    if (selectedItem) {
      setForm(f => ({ ...f, uom: selectedItem.uom }));
    }
  }, [form.item, selectedItem]);

  const totalSpent = purchases.reduce((acc, p) => acc + (p.totalCost || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* KPI Card */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
        <div style={{ ...cardStyle, padding: 18, background: 'linear-gradient(135deg, var(--accent)08, transparent)', borderColor: 'var(--accent)30' }}>
          <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Total Purchase Orders</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--text)', fontFamily: 'var(--font-heading)', marginTop: 4 }}>{purchases.length}</div>
        </div>
        <div style={{ ...cardStyle, padding: 18, background: 'linear-gradient(135deg, var(--success)08, transparent)', borderColor: 'var(--success)30' }}>
          <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Total Spent (INR)</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--success)', fontFamily: 'var(--font-heading)', marginTop: 4 }}>₹{totalSpent.toLocaleString('en-IN')}</div>
        </div>
      </div>

      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {can('add') && (
          <button style={btnPrimary} onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Cancel' : 'Add Purchase'}
          </button>
        )}
      </div>

      {/* Form */}
      {showForm && can('add') && (
        <form onSubmit={handleSubmit} style={cardStyle}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 18, fontFamily: 'var(--font-heading)' }}>
            <Icon name="wallet" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Record Vegetable/Grocery Purchase
          </div>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
            <div>
              <label style={labelStyle}>Item from Catalog</label>
              <SearchableSelect
                options={items}
                placeholder="Select item..."
                value={form.item}
                onChange={val => setForm({ ...form, item: val })}
                labelExtractor={i => `${i.name} ${i.nameTelugu ? `(${i.nameTelugu})` : ''}`}
                valueExtractor={i => i._id}
              />
            </div>
            <div>
              <label style={labelStyle}>Purchase Date</label>
              <input style={inputStyle} type="date" required value={form.purchaseDate} onChange={e => setForm({ ...form, purchaseDate: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>Bill No / Invoice</label>
              <input style={inputStyle} placeholder="e.g. INV-2030" value={form.billNo} onChange={e => setForm({ ...form, billNo: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>Company / Brand</label>
              <input style={inputStyle} placeholder="e.g. Local Farms" value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>Qty Purchased</label>
              <input style={inputStyle} required type="number" step="0.01" min="0.01" value={form.quantityPurchased} onChange={e => setForm({ ...form, quantityPurchased: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>Unit Price (₹)</label>
              <input style={inputStyle} required type="number" step="0.01" min="0" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>UOM</label>
              <input style={{ ...inputStyle, background: 'var(--surface2)', opacity: 0.8 }} disabled value={form.uom} />
            </div>
            <div>
              <label style={labelStyle}>Supplier / Shop Name</label>
              <input style={inputStyle} placeholder="e.g. Narasimha Rao Vegetables" value={form.shopName} onChange={e => setForm({ ...form, shopName: e.target.value })} />
            </div>
            <div style={{ gridColumn: 'span 2' }}>
              <label style={labelStyle}>Particulars (Cooking Usage details)</label>
              <input style={inputStyle} placeholder="e.g. For FFC purpose extra dinner" value={form.particulars} onChange={e => setForm({ ...form, particulars: e.target.value })} />
            </div>
          </div>
          <button type="submit" disabled={submitting} style={btnPrimary}>
            {submitting ? 'Saving...' : 'Record Purchase'}
          </button>
        </form>
      )}

      {/* Table */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--text3)' }}>Loading purchases...</div>
      ) : purchases.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--text3)' }}>No purchases recorded yet.</div>
      ) : (
        <div style={{ ...cardStyle, padding: 0, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {['Date', 'Item Name', 'Supplier', 'Bill No', 'Qty', 'Unit Price', 'Total Cost', 'Brand', 'Particulars', can('delete') ? 'Actions' : ''].filter(Boolean).map((h, i) => (
                  <th key={i} style={{ padding: '12px 14px', textAlign: 'left', fontSize: 10, fontWeight: 700, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: '0.8px', background: 'var(--accent-subtle)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {purchases.map(p => (
                <tr key={p._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>{new Date(p.purchaseDate).toLocaleDateString('en-IN')}</td>
                  <td style={{ padding: '12px 14px', fontWeight: 600, color: 'var(--text)' }}>
                    {p.item?.name || '—'}
                    {p.item?.nameTelugu && <span style={{ fontSize: 11, color: 'var(--text3)', display: 'block', fontWeight: 400 }}>{p.item.nameTelugu}</span>}
                  </td>
                  <td style={{ padding: '12px 14px' }}>{p.shopName || '—'}</td>
                  <td style={{ padding: '12px 14px', fontFamily: 'monospace' }}>{p.billNo || '—'}</td>
                  <td style={{ padding: '12px 14px', fontWeight: 700 }}>{p.quantityPurchased} {p.uom}</td>
                  <td style={{ padding: '12px 14px' }}>₹{p.unitPrice}</td>
                  <td style={{ padding: '12px 14px', fontWeight: 600 }}>₹{p.totalCost || (p.quantityPurchased * p.unitPrice)}</td>
                  <td style={{ padding: '12px 14px' }}>{p.company || '—'}</td>
                  <td style={{ padding: '12px 14px', fontSize: 11, color: 'var(--text2)' }}>{p.particulars || '—'}</td>
                  {can('delete') && (
                    <td style={{ padding: '12px 14px' }}>
                      <button style={btnDanger} onClick={() => handleDelete(p._id)}><Icon name="trash" size={16} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}


// ═════════════════════════════════════════════════════════════════════════════
// MAIN MESS PAGE
// ═════════════════════════════════════════════════════════════════════════════
export default function MessPage() {
  const { user, can } = useAuth();
  const [activeTab, setActiveTab] = useState('stock');
  const [showImport, setShowImport] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const triggerRefresh = () => setRefreshTrigger(prev => prev + 1);

  const allTabs = [
    { id: 'stock', label: 'Stock Catalog', emoji: 'box' },
    { id: 'purchases', label: 'Purchases', emoji: 'wallet' },
    { id: 'menu', label: 'Weekly Menu', emoji: 'calendar' },
  ];
  // Usage is logged in Quick Entry, spoilage in Stock Count, and orders come from the Orders page.
  const tabs = user?.role === 'mess_staff' ? allTabs.filter(t => t.id === 'stock') : allTabs;

  return (
    <div className="page" style={{ maxWidth: 1400, margin: '0 auto' }}>
      {/* Header */}
      <div className="mess-header" style={{ marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 30 }}><Icon name="utensils" size={25} /></span>
          <div>
            <h1 style={{
              fontSize: 24,
              fontWeight: 800,
              color: 'var(--text)',
              fontFamily: 'var(--font-heading)',
              margin: 0,
              letterSpacing: '-0.5px',
            }}>
              Hostel Mess Management
            </h1>
            <p style={{ fontSize: 12, color: 'var(--text3)', margin: '4px 0 0', letterSpacing: '0.3px' }}>
              Kitchen stock, purchases and the weekly menu
            </p>
          </div>
        </div>
        {can('delete') && (
          <button type="button" className="ui-btn ui-btn-sm mess-import-btn" onClick={() => setShowImport(true)} title="Import items from an Excel file">
            <Icon name="download" size={15} />Import Excel
          </button>
        )}
      </div>

      {/* Tab Bar */}
      <div className="tab-container" style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        {tabs.map(tab => (
          <TabButton
            key={tab.id}
            active={activeTab === tab.id}
            label={tab.label}
            emoji={tab.emoji}
            onClick={() => setActiveTab(tab.id)}
          />
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'stock' && <StockCatalogTab key={`stock-${refreshTrigger}`} />}
      {activeTab === 'purchases' && user?.role !== 'mess_staff' && <PurchasesTab key={`purchases-${refreshTrigger}`} />}
      {activeTab === 'menu' && user?.role !== 'mess_staff' && <WeeklyMenuTab key={`menu-${refreshTrigger}`} />}

      {/* Import Modal */}
      {showImport && (
        <MessExcelImportModal 
          onClose={() => setShowImport(false)} 
          onImported={triggerRefresh} 
        />
      )}
    </div>
  );
}
