import { useState, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { itemsAPI } from '../api';
import { CATEGORIES } from '../api/constants';
import { Icon } from './ui';

// ── Column mapping: maps common Excel header names → our field names
const FIELD_MAP = {
  // Segment
  'segment':                   'segment',
  'categories':                'segment',
  'category':                  'segment',

  // Item name
  'item name':                 'itemName',
  'itemname':                  'itemName',
  'item':                      'itemName',
  'name':                      'itemName',
  'name of item':              'itemName',
  'name of the item':          'itemName',
  'particular':                'itemName',

  // Date of purchase
  'date of purchase':          'dateOfPurchase',
  'purchase date':             'dateOfPurchase',
  'date':                      'dateOfPurchase',
  'purchased date':            'dateOfPurchase',

  // Company
  'purchased-item company':    'company',
  'company':                   'company',
  'brand':                     'company',
  'make':                      'company',

  // Bill no
  'bill/ invoice no':          'billNo',
  'bill/invoice no':           'billNo',
  'bill no/invoice no':        'billNo',
  'bill no':                   'billNo',
  'invoice no':                'billNo',
  'invoice':                   'billNo',

  // UOM purchase
  'uom (unit of material)':    'uom',
  'uom':                       'uom',
  'unit of measure':           'uom',
  'unit':                      'uom',

  // QTY purchased
  'qty':                       'quantityPurchased',
  'quantity':                  'quantityPurchased',
  'qty purchased':             'quantityPurchased',
  'quantity purchased':        'quantityPurchased',
  'purchased quantity':        'quantityPurchased',
  'no of items':               'quantityPurchased',
  'count':                     'quantityPurchased',

  // Unit price
  'unit price':                'unitPrice',
  'price':                     'unitPrice',
  'unit price (₹)':            'unitPrice',
  'rate':                      'unitPrice',
  'amount':                    'unitPrice',

  // Cost calculations
  'cost of all units':         'subtotal',
  'cost of all units (₹)':     'subtotal',
  'subtotal':                  'subtotal',
  'discount':                  'discount',
  'tax':                       'tax',
  'gst':                       'tax',
  'total cost':                'totalCost',
  'total':                     'totalCost',

  // Shop name
  'purchased from(shop name)': 'shopName',
  'purchased from (shop)':     'shopName',
  'shop name':                 'shopName',
  'vendor':                    'shopName',

  // Particulars
  'particulers':               'particulars',
  'particulars':               'particulars',

  // Distribution
  'distribution auhorised by': 'authorisedBy',
  'distribution authorised by':'authorisedBy',
  'authorised by':             'authorisedBy',

  // Dist UOM — skip (duplicate col name)

  // Dist QTY
  'qty distributed':           'quantityDistributed',
  'quantity distributed':      'quantityDistributed',
  'qty_1':                     'quantityDistributed',

  // Dist date
  'date of distribution':      'dateOfDistribution',

  // Dept
  'distributed to department': 'distributedToDepartment',
  'distributed to dept':       'distributedToDepartment',

  // Person
  'name of the person to which goods handover': 'distributedTo',
  'handover person':           'distributedTo',
  'distributed to':            'distributedTo',
};

const REQUIRED_FIELDS = ['itemName'];
const ALL_FIELDS = [
  { key: 'category',               label: 'Category' },
  { key: 'itemName',               label: 'Item Name *' },
  { key: 'dateOfPurchase',         label: 'Date of Purchase' },
  { key: 'company',                label: 'Company' },
  { key: 'billNo',                 label: 'Bill No' },
  { key: 'uom',                    label: 'UOM' },
  { key: 'quantityPurchased',      label: 'Qty Purchased' },
  { key: 'unitPrice',              label: 'Unit Price' },
  { key: 'subtotal',               label: 'Subtotal' },
  { key: 'discount',               label: 'Discount' },
  { key: 'tax',                    label: 'Tax (₹)' },
  { key: 'totalCost',              label: 'Total Cost' },
  { key: 'shopName',               label: 'Shop Name' },
  { key: 'particulars',            label: 'Particulars' },
  { key: 'quantityDistributed',    label: 'Qty Distributed' },
  { key: 'dateOfDistribution',     label: 'Date of Distribution' },
  { key: 'distributedToDepartment',label: 'Distributed To Dept' },
  { key: 'distributedTo',          label: 'Handover Person' },
  { key: 'authorisedBy',           label: 'Authorised By' },
];

function mapHeaders(rawHeaders) {
  const mapping = {}; // rawHeader → fieldKey
  rawHeaders.forEach(h => {
    const norm = (h || '').toString().toLowerCase().trim();
    if (FIELD_MAP[norm]) mapping[h] = FIELD_MAP[norm];
  });
  return mapping;
}

function parseRows(sheetData, headerMapping) {
  return sheetData.map(rawRow => {
    const mapped = {};
    Object.entries(rawRow).forEach(([rawHeader, value]) => {
      const field = headerMapping[rawHeader];
      if (field) mapped[field] = value;
    });
    return mapped;
  }).filter(row => Object.keys(row).length > 0);
}

function validateRow(row, idx) {
  const errors = [];
  
  // Clean or default data for robustness
  if (row.quantityPurchased === undefined || row.quantityPurchased === null || row.quantityPurchased.toString().trim() === '') {
    row.quantityPurchased = 0;
  }

  REQUIRED_FIELDS.forEach(f => {
    if (!row[f] || row[f].toString().trim() === '') {
      const label = ALL_FIELDS.find(af => af.key === f)?.label || f;
      errors.push(`${label.replace(' *', '')} is required`);
    }
  });
  
  if (row.quantityPurchased !== 0 && isNaN(parseFloat(row.quantityPurchased))) {
    errors.push('Quantity must be a number');
  }
  if (row.unitPrice && isNaN(parseFloat(row.unitPrice))) {
    errors.push('Unit price must be a number');
  }
  return errors;
}

// ── Sub-components
function StepBadge({ n, active, done }) {
  return (
    <div style={{
      width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 12, fontWeight: 700, fontFamily: 'Syne, sans-serif',
      background: done ? '#22c55e' : active ? 'var(--accent)' : 'var(--surface2)',
      color: done || active ? 'white' : 'var(--text2)',
      border: done || active ? 'none' : '1px solid var(--border)',
    }}>{done ? <Icon name="check" size={14} /> : n}</div>
  );
}

export default function ExcelImportModal({ onClose, onImported }) {
  const [step, setStep]           = useState(1); // 1=upload 2=map 3=preview 4=result
  const [file, setFile]           = useState(null);
  const [sheets, setSheets]       = useState([]);
  const [selectedSheet, setSheet] = useState('');
  const [rawHeaders, setRawHeaders]   = useState([]);
  const [headerMapping, setMapping]   = useState({});
  const [rows, setRows]           = useState([]);
  const [validRows, setValidRows] = useState([]);
  const [invalidRows, setInvalidRows] = useState([]);
  const [importing, setImporting] = useState(false);
  const [result, setResult]       = useState(null);
  const [dragOver, setDragOver]   = useState(false);
  const fileRef = useRef();

  const [selectedPreviewRow, setSelectedPreviewRow] = useState(null);
  const [previewTab, setPreviewTab] = useState('all'); // 'all', 'invalid', 'valid'

  // Drawer form states:
  const [tempItemName, setTempItemName] = useState('');
  const [tempCategory, setTempCategory] = useState('');
  const [tempQty, setTempQty] = useState('');
  const [tempUnitPrice, setTempUnitPrice] = useState('');
  const [tempDiscount, setTempDiscount] = useState('');
  const [tempTax, setTempTax] = useState('');
  const [tempCompany, setTempCompany] = useState('');
  const [tempBillNo, setTempBillNo] = useState('');
  const [tempShopName, setTempShopName] = useState('');
  const [tempParticulars, setTempParticulars] = useState('');
  const [tempQtyDist, setTempQtyDist] = useState('');
  const [tempDistDept, setTempDistDept] = useState('');

  const selectRowForEdit = (row) => {
    setSelectedPreviewRow(row);
    setTempItemName(row.itemName || '');
    setTempCategory(row.category || 'OTHER');
    setTempQty(row.quantityPurchased !== undefined ? row.quantityPurchased.toString() : '');
    setTempUnitPrice(row.unitPrice !== undefined ? row.unitPrice.toString() : '');
    setTempDiscount(row.discount !== undefined ? row.discount.toString() : '');
    setTempTax(row.tax !== undefined ? row.tax.toString() : '');
    setTempCompany(row.company || '');
    setTempBillNo(row.billNo || '');
    setTempShopName(row.shopName || '');
    setTempParticulars(row.particulars || '');
    setTempQtyDist(row.quantityDistributed !== undefined ? row.quantityDistributed.toString() : '');
    setTempDistDept(row.distributedToDepartment || '');
  };

  const handleSaveRow = () => {
    if (!selectedPreviewRow) return;

    const updatedRow = {
      ...selectedPreviewRow,
      itemName: tempItemName.trim(),
      category: tempCategory,
      quantityPurchased: tempQty === '' ? 0 : parseFloat(tempQty),
      unitPrice: tempUnitPrice === '' ? 0 : parseFloat(tempUnitPrice),
      discount: tempDiscount === '' ? 0 : parseFloat(tempDiscount),
      tax: tempTax === '' ? 0 : parseFloat(tempTax),
      company: tempCompany.trim() || undefined,
      billNo: tempBillNo.trim() || undefined,
      shopName: tempShopName.trim() || undefined,
      particulars: tempParticulars.trim() || undefined,
      quantityDistributed: tempQtyDist === '' ? 0 : parseFloat(tempQtyDist),
      distributedToDepartment: tempDistDept.trim() || undefined,
    };

    // Re-calculate subtotal and total cost locally:
    updatedRow.subtotal = parseFloat((updatedRow.quantityPurchased * updatedRow.unitPrice).toFixed(2)) || 0;
    updatedRow.totalCost = parseFloat((Math.max(0, updatedRow.subtotal - updatedRow.discount) + updatedRow.tax).toFixed(2)) || 0;

    // Re-run validation:
    const errs = validateRow(updatedRow);
    if (errs.length) {
      updatedRow._errors = errs;
      setInvalidRows(prev => {
        const existing = prev.find(r => r._row === updatedRow._row);
        if (existing) return prev.map(r => r._row === updatedRow._row ? updatedRow : r);
        return [...prev, updatedRow].sort((a,b) => a._row - b._row);
      });
      setValidRows(prev => prev.filter(r => r._row !== updatedRow._row));
      setSelectedPreviewRow(updatedRow);
    } else {
      delete updatedRow._errors;
      setValidRows(prev => {
        const existing = prev.find(r => r._row === updatedRow._row);
        if (existing) return prev.map(r => r._row === updatedRow._row ? updatedRow : r);
        return [...prev, updatedRow].sort((a,b) => a._row - b._row);
      });
      setInvalidRows(prev => prev.filter(r => r._row !== updatedRow._row));
      setSelectedPreviewRow(updatedRow);
    }
  };

  // ── Step 1: parse workbook
  const handleFile = useCallback((f) => {
    if (!f) return;
    setFile(f);
    const reader = new FileReader();
    reader.onload = (e) => {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      setSheets(wb.SheetNames);
      setSheet(wb.SheetNames[0]);
      loadSheet(wb, wb.SheetNames[0]);
    };
    reader.readAsArrayBuffer(f);
  }, []);

  const loadSheet = (wb, sheetName) => {
    const ws       = wb.Sheets[sheetName];
    const json     = XLSX.utils.sheet_to_json(ws, { defval: '' });
    if (!json.length) { setRawHeaders([]); setRows([]); return; }
    const headers  = Object.keys(json[0]);
    const mapping  = mapHeaders(headers);
    setRawHeaders(headers);
    setMapping(mapping);
    setRows(json);
    setStep(2);
  };

  const onSheetChange = (name) => {
    setSheet(name);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      loadSheet(wb, name);
    };
    reader.readAsArrayBuffer(file);
  };

  // ── Step 2 → 3: apply mapping & validate
  const goPreview = () => {
    const mappedFields = Object.values(headerMapping);
    const missing = REQUIRED_FIELDS.filter(rf => !mappedFields.includes(rf));
    if (missing.length > 0) {
      const missingLabels = missing.map(m => ALL_FIELDS.find(af => af.key === m)?.label).join(', ');
      alert(`Please map the following required fields before proceeding:\n\n${missingLabels}`);
      return;
    }

    const parsed = parseRows(rows, headerMapping);
    const valid = [], invalid = [];
    parsed.forEach((row, i) => {
      const errs = validateRow(row, i);
      if (errs.length) invalid.push({ ...row, _row: i + 2, _errors: errs });
      else              valid.push({ ...row, _row: i + 2 });
    });
    setValidRows(valid);
    setInvalidRows(invalid);
    setStep(3);
  };

  // ── Step 3 → 4: import
  const handleImport = async () => {
    setImporting(true);
    try {
      const res = await itemsAPI.bulkImport(validRows);
      setResult(res.data);
      setStep(4);
      onImported && onImported();
    } catch (err) {
      setResult({ error: err.response?.data?.message || 'Import failed' });
      setStep(4);
    } finally {
      setImporting(false);
    }
  };

  const STEPS = ['Upload File', 'Map Columns', 'Preview', 'Results'];

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 800, maxHeight: '92vh' }}>

        {/* Header */}
        <div className="modal-header">
          <h3 className="modal-title"><Icon name="upload" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Import from Excel</h3>
          <button className="modal-close" onClick={onClose}><Icon name="x" size={16} /></button>
        </div>

        {/* Step indicator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 28 }}>
          {STEPS.map((label, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', flex: i < STEPS.length - 1 ? 1 : 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <StepBadge n={i + 1} active={step === i + 1} done={step > i + 1} />
                <span style={{ fontSize: 13, fontWeight: step === i + 1 ? 600 : 400, color: step === i + 1 ? 'var(--text)' : 'var(--text2)', whiteSpace: 'nowrap' }}>{label}</span>
              </div>
              {i < STEPS.length - 1 && (
                <div style={{ flex: 1, height: 1, background: step > i + 1 ? '#22c55e' : 'var(--border)', margin: '0 12px' }} />
              )}
            </div>
          ))}
        </div>

        {/* ── STEP 1: Upload ── */}
        {step === 1 && (
          <div>
            <div
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={e => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]); }}
              onClick={() => fileRef.current.click()}
              style={{
                border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border)'}`,
                borderRadius: 12, padding: '48px 24px', textAlign: 'center',
                cursor: 'pointer', transition: 'all 0.2s',
                background: dragOver ? 'rgba(249,115,22,0.05)' : 'var(--surface2)',
              }}
            >
              <div style={{ fontSize: 48, marginBottom: 16 }}><Icon name="chart" size={40} /></div>
              <h3 style={{ fontFamily: 'Syne,sans-serif', marginBottom: 8 }}>Drop your Excel file here</h3>
              <p style={{ color: 'var(--text2)', fontSize: 14, marginBottom: 16 }}>or click to browse — supports .xlsx, .xls, .csv</p>
              <span className="btn btn-secondary">Choose File</span>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }}
                onChange={e => handleFile(e.target.files[0])} />
            </div>

            {/* Format guide */}
            <div style={{ marginTop: 20, padding: 16, background: 'var(--surface2)', borderRadius: 8 }}>
              <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text)' }}><Icon name="clipboard" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Expected Column Names (flexible — we'll auto-detect):</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
                {['Categories', 'Item Name', 'Date of Purchase', 'Company', 'Bill No/Invoice No', 'UOM', 'QTY', 'Unit Price', 'Purchased From(Shop Name)', 'PARTICULERS', 'QTY (distributed)', 'Date of Distribution', 'Distributed to Department', 'Distribution Authorised by'].map(c => (
                  <span key={c} style={{ fontSize: 12, color: 'var(--text2)', background: 'var(--border)', padding: '2px 8px', borderRadius: 4 }}>{c}</span>
                ))}
              </div>
              <p style={{ fontSize: 12, color: 'var(--text2)', marginTop: 10 }}><Icon name="lightbulb" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Your Excel file will be auto-detected correctly.</p>
            </div>
          </div>
        )}

        {/* ── STEP 2: Column Mapping ── */}
        {step === 2 && (
          <div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 14, color: 'var(--text2)' }}>
                  Found <strong style={{ color: 'var(--text)' }}>{rows.length} rows</strong> in <strong style={{ color: 'var(--text)' }}>{file?.name}</strong>
                </p>
                <p style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>Review or adjust column mappings below. Unmapped columns will be ignored.</p>
              </div>
              {sheets.length > 1 && (
                <div>
                  <label className="form-label">Sheet</label>
                  <select className="form-control" style={{ width: 160 }} value={selectedSheet} onChange={e => onSheetChange(e.target.value)}>
                    {sheets.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div style={{ overflowX: 'auto', marginBottom: 20 }}>
              <table>
                <thead>
                  <tr>
                    <th>Your Excel Column</th>
                    <th>Maps To Field</th>
                    <th>Sample Value</th>
                  </tr>
                </thead>
                <tbody>
                  {rawHeaders.map(h => (
                    <tr key={h}>
                      <td style={{ fontWeight: 600, maxWidth: 200 }}>{h}</td>
                      <td>
                        <select
                          className="form-control"
                          style={{ width: '100%', fontSize: 13 }}
                          value={headerMapping[h] || ''}
                          onChange={e => setMapping(prev => ({ ...prev, [h]: e.target.value || undefined }))}
                        >
                          <option value="">— Ignore this column —</option>
                          {ALL_FIELDS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </select>
                      </td>
                      <td style={{ color: 'var(--text2)', fontSize: 13, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rows[0]?.[h]?.toString() || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setStep(1)}>← Back</button>
              <button className="btn btn-primary" onClick={goPreview}>Preview Data →</button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Preview ── */}
        {step === 3 && (
          <div>
            {/* Tab switch and stats */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', background: 'var(--surface2)', borderRadius: 10, padding: 3, gap: 3 }}>
                <button
                  onClick={() => setPreviewTab('all')}
                  style={{
                    padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                    background: previewTab === 'all' ? 'var(--accent)' : 'transparent',
                    color: previewTab === 'all' ? 'white' : 'var(--text2)',
                    border: 'none', cursor: 'pointer', transition: 'all 0.15s'
                  }}
                ><Icon name="clipboard" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />All Rows ({validRows.length + invalidRows.length})</button>
                <button
                  onClick={() => setPreviewTab('invalid')}
                  style={{
                    padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                    background: previewTab === 'invalid' ? '#ef4444' : 'transparent',
                    color: previewTab === 'invalid' ? 'white' : 'var(--text2)',
                    border: 'none', cursor: 'pointer', transition: 'all 0.15s'
                  }}
                ><Icon name="alert" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Needs Review ({invalidRows.length})</button>
                <button
                  onClick={() => setPreviewTab('valid')}
                  style={{
                    padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                    background: previewTab === 'valid' ? '#22c55e' : 'transparent',
                    color: previewTab === 'valid' ? 'white' : 'var(--text2)',
                    border: 'none', cursor: 'pointer', transition: 'all 0.15s'
                  }}
                ><Icon name="check" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Ready ({validRows.length})</button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                Click on any row to open the editor drawer and correct values.
              </div>
            </div>

            {/* Main Dual Pane Container */}
            <div style={{ display: 'flex', gap: 20, alignItems: 'stretch', marginBottom: 20 }}>
              
              {/* Left Pane: Scrollable List/Table */}
              <div style={{ flex: selectedPreviewRow ? '1 1 50%' : '1 1 100%', minWidth: 0, display: 'flex', flexDirection: 'column', transition: 'all 0.3s ease' }}>
                <div style={{ overflowX: 'auto', maxHeight: 350, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface)' }}>
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 60 }}>Status</th>
                        <th style={{ width: 50 }}>Row</th>
                        <th>Item Name</th>
                        <th>Category</th>
                        <th>Qty</th>
                        <th>Total Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        let displayedRows = [];
                        if (previewTab === 'all') {
                          displayedRows = [...invalidRows, ...validRows].sort((a, b) => a._row - b._row);
                        } else if (previewTab === 'invalid') {
                          displayedRows = invalidRows;
                        } else {
                          displayedRows = validRows;
                        }

                        if (displayedRows.length === 0) {
                          return (
                            <tr>
                              <td colSpan="6" style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text3)' }}>
                                No items found in this filter.
                              </td>
                            </tr>
                          );
                        }

                        return displayedRows.map(r => {
                          const isInvalid = !!r._errors;
                          const isSelected = selectedPreviewRow?._row === r._row;
                          return (
                            <tr
                              key={r._row}
                              onClick={() => selectRowForEdit(r)}
                              style={{
                                cursor: 'pointer',
                                background: isSelected ? 'var(--accent-glow)' : 'transparent',
                                transition: 'all 0.15s'
                              }}
                            >
                              <td>
                                <span className={`badge ${isInvalid ? 'badge-error' : 'badge-success'}`} style={{ fontSize: 9, padding: '2px 6px' }}>
                                  {isInvalid ? 'Invalid' : 'Valid'}
                                </span>
                              </td>
                              <td style={{ color: 'var(--text3)' }}>{r._row}</td>
                              <td style={{ fontWeight: 600, color: isSelected ? 'var(--accent-hover)' : 'var(--text)' }}>
                                {r.itemName || <span style={{ color: 'red', fontStyle: 'italic' }}>[Missing Name]</span>}
                              </td>
                              <td><span className="badge badge-default" style={{ fontSize: 10 }}>{r.category || 'OTHER'}</span></td>
                              <td>{r.quantityPurchased ?? 0}</td>
                              <td style={{ fontWeight: 700, color: '#f97316' }}>
                                ₹{(r.totalCost || 0).toLocaleString('en-IN')}
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right Pane: Live Edit Drawer */}
              {selectedPreviewRow && (
                <div style={{ flex: '1 1 50%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: 18, display: 'flex', flexDirection: 'column', gap: 14, animation: 'slideIn 0.25s ease', minWidth: 320 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                    <h4 style={{ margin: 0, fontSize: 14 }}><Icon name="edit" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Edit Row {selectedPreviewRow._row}</h4>
                    <button onClick={() => setSelectedPreviewRow(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 14 }}><Icon name="x" size={16} /></button>
                  </div>

                  {/* Errors Summary if invalid */}
                  {selectedPreviewRow._errors && (
                    <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 8, color: '#ef4444', fontSize: 12 }}>
                      <strong><Icon name="alert" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Errors to fix:</strong>
                      <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                        {selectedPreviewRow._errors.map((e, idx) => <li key={idx}>{e}</li>)}
                      </ul>
                    </div>
                  )}
                  
                  {/* Success notification if row is valid */}
                  {!selectedPreviewRow._errors && (
                    <div style={{ padding: '10px 14px', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.2)', borderRadius: 8, color: '#22c55e', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span><Icon name="check" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Row is valid and ready to import!</span>
                    </div>
                  )}

                  {/* Form Scroll Container */}
                  <div style={{ overflowY: 'auto', maxHeight: 250, display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11 }}>Item Name *</label>
                      <input className="form-control" style={{ borderColor: tempItemName.trim() ? '' : '#ef4444' }} value={tempItemName} onChange={e => setTempItemName(e.target.value)} />
                    </div>
                    
                    <div style={{ display: 'flex', gap: 10 }}>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Category</label>
                        <select className="form-control" value={tempCategory} onChange={e => setTempCategory(e.target.value)}>
                          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Qty Purchased</label>
                        <input type="number" className="form-control" value={tempQty} onChange={e => setTempQty(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 10 }}>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Unit Price (₹)</label>
                        <input type="number" className="form-control" value={tempUnitPrice} onChange={e => setTempUnitPrice(e.target.value)} />
                      </div>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Discount (₹)</label>
                        <input type="number" className="form-control" value={tempDiscount} onChange={e => setTempDiscount(e.target.value)} />
                      </div>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Tax (₹)</label>
                        <input type="number" className="form-control" value={tempTax} onChange={e => setTempTax(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 10 }}>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Company</label>
                        <input className="form-control" value={tempCompany} onChange={e => setTempCompany(e.target.value)} />
                      </div>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Bill No</label>
                        <input className="form-control" value={tempBillNo} onChange={e => setTempBillNo(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 10 }}>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Qty Distributed</label>
                        <input type="number" className="form-control" value={tempQtyDist} onChange={e => setTempQtyDist(e.target.value)} />
                      </div>
                      <div className="form-group" style={{ flex: 1 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>Dist. Department</label>
                        <input className="form-control" value={tempDistDept} onChange={e => setTempDistDept(e.target.value)} />
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11 }}>Shop Name</label>
                      <input className="form-control" value={tempShopName} onChange={e => setTempShopName(e.target.value)} />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 11 }}>Particulars</label>
                      <textarea className="form-control" rows="2" style={{ resize: 'none' }} value={tempParticulars} onChange={e => setTempParticulars(e.target.value)} />
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div style={{ display: 'flex', gap: 10, marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setSelectedPreviewRow(null)}>Cancel</button>
                    <button className="btn btn-primary" style={{ flex: 2 }} onClick={handleSaveRow}><Icon name="save" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Save & Revalidate</button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 16 }}>
              <button className="btn btn-secondary" onClick={() => setStep(2)}>← Back</button>
              {validRows.length > 0 && (
                <button className="btn btn-primary" onClick={handleImport} disabled={importing}>
                  {importing ? 'Importing...' : `Import ${validRows.length} Items`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── STEP 4: Results ── */}
        {step === 4 && result && (
          <div style={{ textAlign: 'center' }}>
            {result.error ? (
              <>
                <div style={{ fontSize: 56, marginBottom: 16 }}><Icon name="x" size={47} /></div>
                <h3 style={{ fontFamily: 'Syne,sans-serif', marginBottom: 8, color: 'var(--danger)' }}>Import Failed</h3>
                <p style={{ color: 'var(--text2)', marginBottom: 24 }}>{result.error}</p>
              </>
            ) : (
              <>
                <div style={{ fontSize: 56, marginBottom: 16 }}><Icon name="check" size={47} /></div>
                <h3 style={{ fontFamily: 'Syne,sans-serif', marginBottom: 20 }}>Import Complete!</h3>
                <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginBottom: 24, flexWrap: 'wrap' }}>
                  <div style={{ padding: '16px 28px', background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: 10 }}>
                    <div style={{ fontSize: 32, fontWeight: 800, color: '#22c55e', fontFamily: 'Syne,sans-serif' }}>{result.imported}</div>
                    <div style={{ fontSize: 13, color: 'var(--text2)' }}>Items Imported</div>
                  </div>
                  {result.failed > 0 && (
                    <div style={{ padding: '16px 28px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 10 }}>
                      <div style={{ fontSize: 32, fontWeight: 800, color: '#ef4444', fontFamily: 'Syne,sans-serif' }}>{result.failed}</div>
                      <div style={{ fontSize: 13, color: 'var(--text2)' }}>Failed</div>
                    </div>
                  )}
                </div>

                {result.errors?.length > 0 && (
                  <div style={{ textAlign: 'left', padding: 14, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 8, marginBottom: 20 }}>
                    <p style={{ fontSize: 13, fontWeight: 600, color: '#ef4444', marginBottom: 8 }}>Failed rows:</p>
                    {result.errors.map((e, i) => (
                      <div key={i} style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 3 }}>
                        Row {e.row}: <strong>{e.itemName}</strong> — {e.reason}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <button className="btn btn-primary" style={{ minWidth: 140 }} onClick={onClose}>Close</button>
          </div>
        )}
      </div>
    </div>
  );
}
