import { useState, useEffect, useCallback, useMemo } from 'react';
import { distributionsAPI } from '../api';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { exportToCSV } from '../utils/csvExporter';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { COLLEGE_NAME } from '../config/logo';
import { Icon } from '../components/ui';
import DistributionDetail from '../components/DistributionDetail';
import BarList from '../components/BarList';
import { useIsPhone } from '../hooks/useIsPhone';

const PALETTE = ['#f97316','#3b82f6','#22c55e','#a855f7','#ec4899','#f59e0b','#06b6d4','#84cc16','#ef4444','#10b981'];

const fmtQty = (n) => {
  if (!n && n !== 0) return '0';
  if (n >= 1e7) return `${(n/1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `${(n/1e5).toFixed(1)}L`;
  if (n >= 1e3) return `${(n/1e3).toFixed(1)}K`;
  return `${Number(n).toLocaleString('en-IN')}`;
};

export default function DistributionsPage() {
  const { user } = useAuth();
  const [distributions, setDistributions] = useState([]);
  const isPhone = useIsPhone();
  const [openDist, setOpenDist] = useState(null); // the distribution whose details are showing
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Custom Return Modal State
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnQty, setReturnQty] = useState('');
  const [returnError, setReturnError] = useState('');

  const debouncedSearch = useDebounce(search, 400);

  const fetchDists = useCallback(async () => {
    setLoading(true);
    try {
      const res = await distributionsAPI.getAll({ 
        search: debouncedSearch,
        startDate,
        endDate
      });
      setDistributions(res.data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [debouncedSearch, startDate, endDate]);

  useEffect(() => { fetchDists(); }, [fetchDists]);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this distribution record?')) return;
    try {
      await distributionsAPI.delete(id);
      fetchDists();
    } catch (err) { alert('Delete failed'); }
  };

  const handleReturn = (id, maxQty, itemName) => {
    setReturnTarget({ id, maxQty, itemName });
    setReturnQty('');
    setReturnError('');
    setShowReturnModal(true);
  };

  const submitReturn = async (e) => {
    e.preventDefault();
    setReturnError('');
    const qty = Number(returnQty);
    if (isNaN(qty) || qty <= 0 || qty > returnTarget.maxQty) {
      setReturnError(`Invalid quantity. Must be between 1 and ${returnTarget.maxQty}`);
      return;
    }
    try {
      await distributionsAPI.returnItem(returnTarget.id, qty);
      setShowReturnModal(false);
      fetchDists();
    } catch (err) {
      setReturnError(err.response?.data?.message || 'Return failed');
    }
  };

  // Summary stats
  const totalDistributed = distributions.reduce((s, d) => s + d.quantityDistributed, 0);
  const departments = [...new Set(distributions.map(d => d.distributedToDepartment))];

  const deptData = useMemo(() => {
    const summary = {};
    distributions.forEach(d => {
      const dept = d.distributedToDepartment || 'Other';
      summary[dept] = (summary[dept] || 0) + (d.quantityDistributed || 0);
    });
    return Object.entries(summary)
      .map(([name, qty]) => ({ name, quantity: qty }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10);
  }, [distributions]);

  const exportPDF = () => {
    const doc = new jsPDF('landscape');
    
    doc.setFontSize(18);
    doc.text(`${COLLEGE_NAME} - Distributions Report`, 14, 22);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Generated on: ${new Date().toLocaleString('en-IN')}`, 14, 28);

    let filterText = `Total Records: ${distributions.length}`;
    if (startDate || endDate) {
      filterText += ` | Date Range: ${startDate || 'Any'} to ${endDate || 'Any'}`;
    }
    if (search) {
      filterText += ` | Search Term: "${search}"`;
    }
    doc.text(filterText, 14, 34);

    const tableColumn = ["Item Name", "Category", "Qty", "UOM", "Distributed To", "Authorised By", "Date", "Remarks"];
    const tableRows = [];

    distributions.forEach(d => {
      tableRows.push([
        d.item?.itemName || '—',
        d.item?.segment || d.item?.category || '—',
        d.quantityDistributed,
        d.uom || d.item?.uom || '—',
        d.distributedToDepartment || '—',
        d.authorisedBy || '—',
        new Date(d.dateOfDistribution).toLocaleDateString('en-IN'),
        d.remarks || '—'
      ]);
    });

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 40,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [59, 130, 246], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 245, 245] }
    });

    doc.save('distributions_report.pdf');
  };

  const exportCSV = () => {
    const headersMap = {
      'item.itemName': 'Item Name',
      'item.segment': 'Category',
      quantityDistributed: 'Quantity Distributed',
      uom: 'Unit of Measure',
      distributedToDepartment: 'Distributed To Department',
      authorisedBy: 'Authorized By',
      dateOfDistribution: 'Date of Distribution',
      'distributedBy.name': 'Distributed By Staff',
      remarks: 'Remarks'
    };
    const formattedData = distributions.map(d => ({
      ...d,
      dateOfDistribution: d.dateOfDistribution ? new Date(d.dateOfDistribution).toLocaleDateString('en-IN') : '—'
    }));
    exportToCSV(formattedData, 'distributions_export.csv', headersMap);
  };

  return (
    <div className="page">
      {openDist && (
        <DistributionDetail dist={openDist} onClose={() => setOpenDist(null)} onOpen={setOpenDist}
          others={distributions.filter(o => o._id !== openDist._id && o.item?._id && o.item._id === openDist.item?._id)} />
      )}
      <div className="page-header">
        <div>
          <h1 className="page-title"><Icon name="truck" size={24} style={{ verticalAlign: '-3px', marginRight: 10, color: 'var(--accent)' }} />Distributions</h1>
          <p className="page-subtitle">Complete history of all distributed items</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-secondary" onClick={exportPDF}><Icon name="file" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Export PDF</button>
          <button className="btn btn-secondary" onClick={exportCSV}><Icon name="chart" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Export CSV</button>
        </div>
      </div>

      {/* Quick stats */}
      <div className="stats-grid" style={{ marginBottom: 24 }}>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(249,115,22,0.12)' }}><Icon name="clipboard" size={22} /></div>
          <div>
            <div className="stat-value">{distributions.length}</div>
            <div className="stat-label">Total Records</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(59,130,246,0.12)' }}><Icon name="box" size={22} /></div>
          <div>
            <div className="stat-value">{totalDistributed.toLocaleString()}</div>
            <div className="stat-label">Units Distributed</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(34,197,94,0.12)' }}><Icon name="building" size={22} /></div>
          <div>
            <div className="stat-value">{departments.length}</div>
            <div className="stat-label">Departments Served</div>
          </div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="card" style={{ padding: '14px 18px', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 200, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 13, color: 'var(--text2)', fontWeight: 600 }}><Icon name="search" size={16} /></span>
            <input 
              className="form-control" 
              placeholder="Search by item name, department, or receiver…" 
              value={search} 
              onChange={e => setSearch(e.target.value)} 
              style={{ flex: 1 }}
            />
          </div>
          {/* From / To side by side, same size */}
          <div className="date-range">
            <label><span>From</span><input type="date" className="form-control" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
            <label><span>To</span><input type="date" className="form-control" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
          </div>
          {(startDate || endDate || search) && (
            <button 
              className="btn btn-secondary btn-sm" 
              onClick={() => { setSearch(''); setStartDate(''); setEndDate(''); }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Analytics Chart */}
      {!loading && distributions.length > 0 && (
        <div className="card" style={{ marginBottom: 24, padding: '20px 24px' }}>
          <h3 className="heading" style={{ fontSize: 16, marginBottom: 16 }}><Icon name="chart" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Department Distribution Quantities</h3>
          {isPhone ? (
            <BarList label="Units distributed per department" rows={deptData.map((d, i) => ({ label: d.name, value: d.quantity, display: Number(d.quantity || 0).toLocaleString('en-IN'), color: PALETTE[i % PALETTE.length] }))} />
          ) : (
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={deptData} margin={{ top: 10, right: 16, left: 16, bottom: 40 }}>
                <XAxis dataKey="name" stroke="var(--text3)" fontSize={11} tickLine={false} angle={-30} textAnchor="end" interval={0} />
                <YAxis stroke="var(--text3)" fontSize={11} tickLine={false} tickFormatter={fmtQty} width={64} />
                <Tooltip 
                  formatter={(val) => [Number(val).toLocaleString('en-IN'), 'Units Distributed']}
                  contentStyle={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 'var(--radius)', color: 'var(--text)' }}
                  labelStyle={{ fontWeight: 'bold', color: 'var(--text)' }}
                />
                <Bar dataKey="quantity" fill="var(--accent)" radius={[4, 4, 0, 0]}>
                  {deptData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={PALETTE[index % PALETTE.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </div>
      )}

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          {loading ? (
            <div className="loading-center"><div className="spinner" /></div>
          ) : distributions.length === 0 ? (
            <div className="empty-state">
              <div className="icon"><Icon name="truck" size={36} /></div>
              <h3>No distributions yet</h3>
              <p>Go to Inventory and distribute items to departments</p>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th className="sticky-col-single">Item Name</th>
                  <th>Category</th>
                  <th>Qty</th>
                  <th>UOM</th>
                  <th>Distributed To</th>
                  <th>Authorised By</th>
                  <th>Date</th>
                  <th>Distributed By</th>
                  <th>Remarks</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {distributions.map(d => (
                  <tr key={d._id}>
                    <td className="sticky-col-single" style={{ fontWeight: 600 }}>
                      <button type="button" className="item-link" onClick={() => setOpenDist(d)} title="Who took it, when, and who allowed it">{d.item?.itemName || '—'}</button>
                    </td>
                    <td>{(d.item?.segment || d.item?.category) ? <span className="badge badge-default">{d.item?.segment || d.item?.category}</span> : '—'}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{d.quantityDistributed}</td>
                    <td>{d.uom || d.item?.uom || '—'}</td>
                    <td>{d.distributedToDepartment}</td>
                    <td>{d.authorisedBy}</td>
                    <td>{new Date(d.dateOfDistribution).toLocaleDateString('en-IN')}</td>
                    <td>{d.distributedBy?.name || '—'}</td>
                    <td style={{ color: 'var(--text2)', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.remarks || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {(user?.role === 'admin' || user?.role === 'staff') && (
                          <button className="btn btn-primary btn-sm" onClick={() => handleReturn(d._id, d.quantityDistributed, d.item?.itemName)}><Icon name="undo" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Return</button>
                        )}
                        {user?.role === 'admin' && (
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(d._id)}><Icon name="trash" size={16} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {/* ── CUSTOM RETURN TO STOCK MODAL ── */}
      {showReturnModal && returnTarget && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowReturnModal(false)}>
          <div className="modal" style={{ maxWidth: 440, animation: 'fadeIn 0.3s ease' }}>
            <div className="modal-header">
              <h3 className="modal-title"><Icon name="refresh" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Return Items to Stock</h3>
              <button className="modal-close" onClick={() => setShowReturnModal(false)}><Icon name="x" size={16} /></button>
            </div>
            
            {returnError && <div className="alert alert-error" style={{ marginBottom: 14 }}><Icon name="alert" size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />{returnError}</div>}
            
            <form onSubmit={submitReturn}>
              <div style={{ marginBottom: 16, padding: '12px 14px', borderRadius: '8px', background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 13, color: 'var(--text2)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Item Name:</span>
                  <span style={{ fontWeight: 600, color: 'var(--text)' }}>{returnTarget.itemName || '—'}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text2)', display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                  <span>Distributed Qty:</span>
                  <span style={{ fontWeight: 700, color: 'var(--accent)' }}>{returnTarget.maxQty}</span>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, marginBottom: 8 }}>Quantity to Return (Max: {returnTarget.maxQty})</label>
                <input 
                  type="number" 
                  className="form-control" 
                  min="1" 
                  max={returnTarget.maxQty} 
                  placeholder="Enter number of units"
                  value={returnQty}
                  onChange={e => setReturnQty(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
                <button type="button" className="btn btn-secondary" style={{ cursor: 'pointer' }} onClick={() => setShowReturnModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ cursor: 'pointer' }}>Return Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
