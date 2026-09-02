import { useState, useEffect, useMemo } from 'react';
import { dashboardAPI, itemsAPI, agentsAPI, messAPI } from '../api';
import { CATEGORIES } from '../api/constants';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  LineChart, Line, CartesianGrid, PieChart, Pie, Cell, Legend
} from 'recharts';

// 1. IMPORT ADDED HERE
import SmartAlerts from '../components/SmartAlerts'; 
import AskNirvahana from '../components/AskJarvis';
// jsPDF is dynamically imported on-demand for performance (saves ~400KB from initial bundle)

const PALETTE = ['#f97316','#3b82f6','#22c55e','#a855f7','#ec4899','#f59e0b','#06b6d4','#84cc16','#ef4444','#10b981'];

const fmt = (n) => {
  if (n >= 1e7) return `₹${(n/1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `₹${(n/1e5).toFixed(1)}L`;
  if (n >= 1e3) return `₹${(n/1e3).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
};

const fmtQty = (n) => {
  if (!n && n !== 0) return '0';
  if (n >= 1e7) return `${(n/1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `${(n/1e5).toFixed(1)}L`;
  if (n >= 1e3) return `${(n/1e3).toFixed(1)}K`;
  return `${Number(n).toLocaleString('en-IN')}`;
};

const fmtFull = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

const QUICK_FILTERS = [
  { label: '🔴 Out of Stock', key: 'outofstock' },
  { label: '🟡 Low Stock',    key: 'lowstock'   },
  { label: '🟢 In Stock',     key: 'instock'    },
  { label: '💰 High Value',   key: 'highvalue'  },
];

function CurrencyTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 14px', fontSize: 13 }}>
      <p style={{ fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>{label}</p>
      {payload.map((p, i) => {
        const isCurrency = p.name.toLowerCase().includes('amount') || p.name.toLowerCase().includes('cost') || p.name.toLowerCase().includes('value');
        return (
          <p key={i} style={{ color: p.fill || p.stroke || 'var(--accent)', marginBottom: 2 }}>
            {p.name}: <strong>{isCurrency ? fmtFull(p.value) : Number(p.value).toLocaleString('en-IN')}</strong>
          </p>
        );
      })}
    </div>
  );
}

function StatCard({ icon, label, value, sub, color = 'var(--accent)', onClick, active }) {
  return (
    <div
      className="card"
      onClick={onClick}
      style={{
        cursor: onClick ? 'pointer' : 'default',
        borderColor: active ? color : 'var(--border)',
        transition: 'all 0.2s',
        position: 'relative', overflow: 'hidden'
      }}
    >
      <div style={{ position: 'absolute', top: 0, left: 0, width: 3, height: '100%', background: color, borderRadius: '8px 0 0 8px' }} />
      <div style={{ paddingLeft: 8 }}>
        <div style={{ fontSize: 24, marginBottom: 6 }}>{icon}</div>
        <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'Syne, sans-serif', color }}>{value}</div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{label}</div>
        {sub && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 4 }}>{sub}</div>}
      </div>
    </div>
  );
}

function StockBar({ purchased, distributed, remaining }) {
  const pct = purchased > 0 ? Math.max(0, (remaining / purchased) * 100) : 0;
  const color = pct === 0 ? '#ef4444' : pct <= 20 ? '#f59e0b' : '#22c55e';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden', minWidth: 60 }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 3, transition: 'width 0.4s' }} />
      </div>
      <span style={{ fontSize: 11, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{remaining}/{purchased}</span>
    </div>
  );
}

export default function Dashboard() {
  const [stats, setStats]       = useState(null);
  const [allItems, setAllItems] = useState([]);
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading]   = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [messItems, setMessItems] = useState([]);
  const [messMenu, setMessMenu]   = useState([]);

  // inventory filter state
  const [search,           setSearch]           = useState('');
  const [catFilter,        setCatFilter]        = useState('');
  const [quickFilter,      setQuickFilter]      = useState('');
  const [sortBy,           setSortBy]           = useState('name');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedDepartment, setSelectedDepartment] = useState(null);

  useEffect(() => {
    // 1. Fetch critical stats first and set loading = false instantly
    dashboardAPI.getStats()
      .then(res => {
        setStats(res.data);
        setLoading(false);
      })
      .catch(err => {
        console.error("Failed to load dashboard stats", err);
        setLoading(false);
      });

    // 2. Fetch other resources incrementally (non-blocking)
    itemsAPI.getAll({ limit: 200 })
      .then(res => {
        const itemData = res.data;
        setAllItems(Array.isArray(itemData) ? itemData : (itemData.items || []));
      })
      .catch(console.error);

    agentsAPI.getForecast()
      .then(res => {
        setForecast(res.data?.forecast);
      })
      .catch(err => {
        console.error("Failed to load forecast", err);
        setForecast("Forecast currently unavailable.");
      });

    messAPI.getItems()
      .then(res => {
        setMessItems(Array.isArray(res.data) ? res.data : []);
      })
      .catch(console.error);

    messAPI.getMenu()
      .then(res => {
        setMessMenu(Array.isArray(res.data) ? res.data : []);
      })
      .catch(console.error);
  }, []);

  const [segmentSearch, setSegmentSearch] = useState('');
  const [segmentSort, setSegmentSort] = useState('spend'); // 'spend', 'items', 'name'
  const [showAllSegments, setShowAllSegments] = useState(false);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedCategory(null);
        setSelectedDepartment(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredItems = useMemo(() => {
    let list = [...allItems];
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(i => {
        const itemDateStr = i.dateOfPurchase ? new Date(i.dateOfPurchase).toLocaleDateString('en-IN') : '';
        const fields = [
          i.itemName,
          i.segment,
          i.company,
          i.shopName,
          i.particulars,
          i.billNo,
          itemDateStr
        ];
        return fields.some(f => f?.toLowerCase().includes(s));
      });
    }
    if (catFilter)  list = list.filter(i => i.segment === catFilter);
    if (quickFilter === 'outofstock') list = list.filter(i => (i.quantityRemaining ?? 0) <= 0);
    if (quickFilter === 'lowstock')   list = list.filter(i => (i.quantityRemaining ?? 0) > 0 && (i.quantityRemaining ?? 0) <= 5);
    if (quickFilter === 'instock')    list = list.filter(i => (i.quantityRemaining ?? 0) > 5);
    if (quickFilter === 'highvalue')  list = list.filter(i => (i.totalCost ?? 0) >= 10000);
    if (sortBy === 'remaining')  list.sort((a, b) => (a.quantityRemaining ?? 0) - (b.quantityRemaining ?? 0));
    else if (sortBy === 'purchased') list.sort((a, b) => (b.quantityPurchased ?? 0) - (a.quantityPurchased ?? 0));
    else if (sortBy === 'cost')  list.sort((a, b) => (b.totalCost ?? 0) - (a.totalCost ?? 0));
    else list.sort((a, b) => a.itemName.localeCompare(b.itemName));
    return list;
  }, [allItems, search, catFilter, quickFilter, sortBy]);

  const hasFilters = search || catFilter || quickFilter;
  const clearFilters = () => { setSearch(''); setCatFilter(''); setQuickFilter(''); setSortBy('name'); };

  const exportDepartmentReport = async (deptData) => {
    // Dynamic import for performance — loads jsPDF only when needed
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc = new jsPDF();

    const fmtPDF = (n) => `Rs. ${Number(n).toLocaleString('en-IN')}`;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(`Department Audit Report: ${deptData.department}`, 14, 20);
    
    doc.setFontSize(12);
    doc.setFont("helvetica", "normal");
    doc.text(`Generated on: ${new Date().toLocaleDateString('en-IN')}`, 14, 30);
    doc.text(`Total Units Consumed: ${deptData.quantityDistributed.toLocaleString()}`, 14, 38);
    if (deptData.budget > 0) {
      doc.text(`Consumed Value: ${fmtPDF(deptData.estimatedValue)} out of ${fmtPDF(deptData.budget)} budget`, 14, 46);
    } else {
      doc.text(`Estimated Consumed Value: ${fmtPDF(deptData.estimatedValue)}`, 14, 46);
    }
    
    const tableData = (deptData.topItems || []).map((it, i) => [
      i + 1,
      it.name,
      it.qty.toLocaleString(),
      fmtPDF(it.cost)
    ]);

    autoTable(doc, {
      startY: 55,
      head: [['#', 'Item Name', 'Units Used', 'Est. Cost (Rs.)']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [249, 115, 22] }
    });

    doc.save(`${deptData.department}_Audit_Report.pdf`);
  };

  // Mess Snapshot computed values
  const messLowStock = messItems.filter(i => i.quantity <= i.threshold && i.quantity > 0).length;
  const messOutOfStock = messItems.filter(i => i.quantity <= 0).length;
  const messStockValue = messItems.reduce((a, i) => a + (i.quantity * i.costPerUnit), 0);
  const todayDay = new Date().toLocaleDateString('en-US', { weekday: 'long' });
  const todayMenu = messMenu.find(m => m.dayOfWeek === todayDay);

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 300, flexDirection: 'column', gap: 16 }}>
      <div style={{ width: 40, height: 40, border: '3px solid var(--border)', borderTopColor: 'var(--accent)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <p style={{ color: 'var(--text2)' }}>Loading dashboard…</p>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  if (!stats) return <div className="empty-state"><div>Failed to load dashboard</div></div>;

  // Chart data
  const segCostData = (stats.categoryBreakdown || [])
    .filter(c => c.totalCost > 0)
    .slice(0, 12)
    .map(c => ({ category: c.category.length > 14 ? c.category.slice(0, 13) + '…' : c.category, fullName: c.category, totalCost: c.totalCost, purchased: c.purchased, itemCount: c.itemCount }));

  const itemCostData = (stats.topItemsByCost || []).slice(0, 15).map(i => ({
    name: i.itemName.length > 20 ? i.itemName.slice(0, 19) + '…' : i.itemName,
    fullName: i.itemName, segment: i.segment, totalCost: i.totalCost, qty: i.qty
  }));

  const monthlyData = (stats.monthlyTrend || []).map(m => ({
    month: m.month.replace(/^(\d{4})-(\d{2})$/, (_, y, mo) => {
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return `${months[parseInt(mo) - 1]} ${y.slice(2)}`;
    }),
    totalCost: m.totalCost,
    count: m.count
  }));

  const pieData = segCostData.slice(0, 8).map((c, i) => ({ name: c.fullName, value: c.totalCost, fill: PALETTE[i % PALETTE.length] }));

  // Filtered & Sorted Segments for "ALL SEGMENTS — PURCHASE AMOUNT SUMMARY"
  const totalPurchaseValue = stats.totalValue || 1;
  const processedSegments = (stats.categoryBreakdown || [])
    .filter(c => c.totalCost > 0 && (!segmentSearch || c.category.toLowerCase().includes(segmentSearch.toLowerCase())))
    .sort((a, b) => {
      if (segmentSort === 'spend') return b.totalCost - a.totalCost;
      if (segmentSort === 'items') return b.itemCount - a.itemCount;
      return a.category.localeCompare(b.category);
    });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">📊 Dashboard</h1>
          <p className="page-subtitle">Inventory overview — {stats ? stats.totalItems : 0} items tracked</p>
        </div>
      </div>

      {/* ── INVENTORY SEARCH & FILTER ── */}
      <div className="card" style={{ marginBottom: hasFilters ? 12 : 20, padding: '16px 20px', border: hasFilters ? '1px solid var(--accent)' : '1px solid var(--border)' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 240, position: 'relative' }}>
            <input 
              className="form-control" 
              placeholder="🔍  Search item name, brand, bill no, shop, date…" 
              style={{ width: '100%', paddingRight: search ? 36 : 14 }}
              value={search} 
              onChange={e => setSearch(e.target.value)} 
            />
            {search && (
              <button 
                onClick={() => setSearch('')}
                style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 14 }}
              >
                ✕
              </button>
            )}
          </div>
          <select className="form-control" style={{ width: 190 }} value={catFilter} onChange={e => setCatFilter(e.target.value)}>
            <option value="">📂 All Segments</option>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="form-control" style={{ width: 170 }} value={sortBy} onChange={e => setSortBy(e.target.value)}>
            <option value="name">Sort: Name A–Z</option>
            <option value="remaining">Sort: Lowest Stock</option>
            <option value="purchased">Sort: Most Purchased</option>
            <option value="cost">Sort: Highest Cost</option>
          </select>
          {hasFilters && <button className="btn btn-secondary btn-sm" onClick={clearFilters}>✕ Clear Filters</button>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>Quick:</span>
          {QUICK_FILTERS.map(f => (
            <button key={f.key} onClick={() => setQuickFilter(quickFilter === f.key ? '' : f.key)}
              style={{ padding: '4px 12px', borderRadius: 16, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid',
                background: quickFilter === f.key ? 'var(--accent)' : 'var(--surface2)',
                borderColor: quickFilter === f.key ? 'var(--accent)' : 'var(--border)',
                color: quickFilter === f.key ? 'white' : 'var(--text2)', transition: 'all 0.15s', fontFamily: 'Syne, sans-serif'
              }}>{f.label}</button>
          ))}
          {hasFilters && (
            <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text2)', background: 'var(--surface2)', padding: '3px 10px', borderRadius: 12, border: '1px solid var(--border)' }}>
              Found <strong style={{ color: 'var(--accent)' }}>{filteredItems.length}</strong> matching items
            </span>
          )}
        </div>
      </div>

      {/* ── SEARCH RESULTS DISPLAYED IMMEDIATELY BELOW THE SEARCH BAR ── */}
      {hasFilters && (
        <div className="card" style={{ marginBottom: 24, padding: 0, overflow: 'hidden', borderColor: 'var(--accent)', animation: 'fadeIn 0.25s ease' }}>
          <div style={{ padding: '12px 18px', background: 'var(--surface2)', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>🔍</span>
              <strong style={{ fontSize: 13, color: 'var(--text)' }}>Search & Filter Results</strong>
              <span className="badge badge-default" style={{ fontSize: 11, background: 'var(--accent-glow)', color: 'var(--accent)', borderColor: 'var(--accent)' }}>
                {filteredItems.length} items
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--text3)' }}>Showing matching inventory directly below search</span>
              <button className="btn btn-secondary btn-sm" style={{ padding: '3px 8px', fontSize: 11 }} onClick={clearFilters}>Close Results ✕</button>
            </div>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 420 }}>
            {filteredItems.length === 0 ? (
              <div className="empty-state" style={{ padding: 30 }}><div className="icon">🔍</div><h3>No items match your search</h3><p style={{ fontSize: 12, color: 'var(--text3)' }}>Try changing keywords or clearing the active filters</p></div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th className="sticky-col-1">Segment</th>
                    <th className="sticky-col-2">Item Name</th>
                    <th>Date</th>
                    <th>Company</th>
                    <th>Bill / Invoice</th>
                    <th>QTY</th>
                    <th>Unit Price</th>
                    <th>Total Cost</th>
                    <th>Remaining Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.slice(0, 40).map(item => (
                    <tr key={item._id}>
                      <td className="sticky-col-1"><span className="badge badge-default" style={{ fontSize: 10 }}>{item.segment || 'OTHER'}</span></td>
                      <td className="sticky-col-2" style={{ fontWeight: 600, fontSize: 13 }}>{item.itemName}</td>
                      <td style={{ color: 'var(--text2)', fontSize: 12 }}>
                        {item.dateOfPurchase ? new Date(item.dateOfPurchase).toLocaleDateString('en-IN') : '—'}
                      </td>
                      <td style={{ color: 'var(--text2)', fontSize: 12 }}>{item.company || '—'}</td>
                      <td style={{ color: 'var(--text2)', fontSize: 12 }}>{item.billNo || '—'}</td>
                      <td style={{ fontWeight: 600 }}>{item.quantityPurchased?.toLocaleString() || 0} {item.uom || ''}</td>
                      <td style={{ color: 'var(--text2)', fontSize: 12 }}>
                        {item.unitPrice ? `₹${item.unitPrice.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td style={{ fontWeight: 700, color: '#f97316' }}>
                        {item.totalCost ? `₹${item.totalCost.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td style={{ minWidth: 120 }}>
                        <StockBar purchased={item.quantityPurchased || 0} distributed={item.quantityDistributed || 0} remaining={item.quantityRemaining ?? item.quantityPurchased ?? 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {filteredItems.length > 40 && (
              <div style={{ padding: '10px 16px', color: 'var(--text2)', fontSize: 12, textAlign: 'center', borderTop: '1px solid var(--border)', background: 'var(--surface2)' }}>
                Showing top 40 of {filteredItems.length} matches. Refine keywords for specific items.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── QUICK ACTIONS HUB ── */}
      <div className="card" style={{ marginBottom: 24, padding: '20px 24px' }}>
        <h3 className="heading" style={{ fontSize: 16, marginBottom: 14, fontFamily: 'Syne, sans-serif' }}>⚡ Quick Action Hub</h3>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button 
            className="btn btn-primary" 
            onClick={() => window.location.href = '/inventory?action=add'}
            style={{ padding: '10px 18px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          >
            ➕ Add New Item
          </button>
          <button 
            className="btn btn-secondary" 
            onClick={() => window.location.href = '/inventory'}
            style={{ padding: '10px 18px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', background: 'rgba(94, 106, 210, 0.12)', borderColor: 'var(--accent)', color: 'var(--accent-hover)' }}
          >
            🚚 Distribute Material
          </button>
          <button 
            className="btn btn-secondary" 
            onClick={() => window.location.href = '/users'}
            style={{ padding: '10px 18px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          >
            👥 Manage Users
          </button>
          <button 
            className="btn btn-secondary" 
            onClick={() => window.location.href = '/distributions'}
            style={{ padding: '10px 18px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          >
            📊 View Reports
          </button>
        </div>
      </div>



      {/* Main Grid Content Area (Expanded Full Width) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, width: '100%', boxSizing: 'border-box' }}>

        {/* ── MESS MANAGEMENT SNAPSHOT ── */}
        {messItems.length > 0 && (
          <div className="card" style={{ marginBottom: 4, animation: 'fadeIn 0.4s ease' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'rgba(249,115,22,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🍽️</div>
                <div>
                  <h3 className="heading" style={{ fontSize: 15, margin: 0 }}>Mess Management Snapshot</h3>
                  <p style={{ fontSize: 11, color: 'var(--text3)', margin: '2px 0 0' }}>{messItems.length} items tracked · Stock value: {fmt(messStockValue)}</p>
                </div>
              </div>
              <a href="/mess" style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}>
                View Full Mess Panel →
              </a>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 16 }}>
              <div style={{ padding: '14px 16px', borderRadius: 10, background: messLowStock > 0 ? 'rgba(245,158,11,0.08)' : 'var(--surface2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}>Low Stock</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: messLowStock > 0 ? '#f59e0b' : 'var(--success)', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{messLowStock}</div>
              </div>
              <div style={{ padding: '14px 16px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}>Out of Stock</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: messOutOfStock > 0 ? '#ef4444' : 'var(--success)', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{messOutOfStock}</div>
              </div>
              <div style={{ padding: '14px 16px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.5px' }}>Stock Value</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--accent)', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{fmt(messStockValue)}</div>
              </div>
            </div>
            {todayMenu && (
              <div style={{ padding: '14px 18px', borderRadius: 10, background: 'linear-gradient(135deg, var(--accent-subtle), transparent)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: 8 }}>📅 Today's Menu — {todayDay}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                  {['breakfast', 'lunch', 'snacks', 'dinner'].map(m => (
                    <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <span>{m === 'breakfast' ? '🌅' : m === 'lunch' ? '☀️' : m === 'snacks' ? '🍪' : '🌙'}</span>
                      <span style={{ color: 'var(--text)', fontWeight: 500 }}>{todayMenu.meals?.[m]?.name || <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>Not set</span>}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── PURCHASE AMOUNT SECTION ── */}
        <div className="card" style={{ marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h3 className="heading" style={{ fontSize: 16 }}>💰 Purchase Amount Analysis</h3>
              <p style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }}>Total spend breakdown by category and individual items</p>
            </div>
            {/* Tab switcher */}
            <div style={{ display: 'flex', background: 'var(--surface2)', borderRadius: 10, padding: 3, gap: 3, overflowX: 'auto' }}>
              {[['overview','📊 By Category'],['items','📦 By Item'],['trend','📈 Monthly Trend'],['department','🏢 By Department']].map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => setActiveTab(k)}
                  style={{
                    padding: '6px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                    background: activeTab === k ? 'var(--accent)' : 'transparent',
                    color: activeTab === k ? 'white' : 'var(--text2)',
                    border: 'none', cursor: 'pointer', fontFamily: 'Syne, sans-serif',
                    transition: 'all 0.15s'
                  }}
                >{l}</button>
              ))}
            </div>
          </div>

          {/* Tab: By Category */}
          {activeTab === 'overview' && (
            <div>
              <div className="dashboard-chart-row" style={{ gap: 24, alignItems: 'start' }}>
                {/* Bar chart */}
                <div>
                  <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 12 }}>Purchase amount (₹) per segment — click a bar to drill down</p>
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart data={segCostData} margin={{ top: 4, right: 8, bottom: 60, left: 16 }}
                      onClick={e => e?.activeLabel && setSelectedCategory(e.activePayload?.[0]?.payload?.fullName)}>
                      <XAxis dataKey="category" tick={{ fill: 'var(--text3)', fontSize: 10 }} angle={-40} textAnchor="end" interval={0} />
                      <YAxis tickFormatter={fmt} tick={{ fill: 'var(--text3)', fontSize: 11 }} width={64} />
                      <Tooltip content={<CurrencyTooltip />} cursor={{ fill: 'var(--accent-glow)' }} />
                      <Bar dataKey="totalCost" name="Purchase Amount" radius={[4,4,0,0]} maxBarSize={36} style={{ cursor: 'pointer' }}>
                        {segCostData.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {/* Pie chart */}
                <div>
                  <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 12 }}>Share of total spend</p>
                  <ResponsiveContainer width="100%" height={320}>
                    <PieChart>
                      <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={110} label={({ percent }) => percent > 0.05 ? `${(percent * 100).toFixed(0)}%` : ''} labelLine={false} fontSize={11}
                        onClick={(entry) => setSelectedCategory(entry.name)} style={{ cursor: 'pointer' }}>
                        {pieData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                      </Pie>
                      <Tooltip formatter={(v) => fmtFull(v)} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--text)' }} itemStyle={{ color: 'var(--text)' }} labelStyle={{ color: 'var(--text)' }} />
                      <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* ── MODIFIED ALL SEGMENTS — PURCHASE AMOUNT SUMMARY ── */}
              <div style={{ marginTop: 28, borderTop: '1px solid var(--border)', paddingTop: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.4px', color: 'var(--text)', textTransform: 'uppercase' }}>
                      🏷️ ALL SEGMENTS — PURCHASE AMOUNT SUMMARY
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 8 }}>
                      ({processedSegments.length} categories · Click any card for instant drilldown overlay)
                    </span>
                  </div>
                  
                  {/* Segment search & sort controls */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input 
                      className="form-control" 
                      placeholder="Filter segments…" 
                      style={{ padding: '4px 10px', fontSize: 12, width: 150 }}
                      value={segmentSearch}
                      onChange={e => setSegmentSearch(e.target.value)}
                    />
                    <select 
                      className="form-control" 
                      style={{ padding: '4px 10px', fontSize: 12, width: 140 }}
                      value={segmentSort}
                      onChange={e => setSegmentSort(e.target.value)}
                    >
                      <option value="spend">Sort: Spend ↓</option>
                      <option value="items">Sort: Items count ↓</option>
                      <option value="name">Sort: Name A–Z</option>
                    </select>
                  </div>
                </div>

                {/* Enhanced Segment Cards */}
                {(() => {
                  const INITIAL_SEGMENTS = 8;
                  const visibleSegments = (showAllSegments || segmentSearch) 
                    ? processedSegments 
                    : processedSegments.slice(0, INITIAL_SEGMENTS);

                  return (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
                        {visibleSegments.map((cat, i) => {
                          const color = PALETTE[i % PALETTE.length];
                          const sharePct = ((cat.totalCost / totalPurchaseValue) * 100).toFixed(1);
                          return (
                            <div
                              key={cat.category}
                              onClick={() => setSelectedCategory(cat.category)}
                              style={{
                                padding: '14px 16px', borderRadius: 12, cursor: 'pointer',
                                background: 'var(--surface2)',
                                border: '1px solid var(--border)',
                                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                position: 'relative', overflow: 'hidden'
                              }}
                              onMouseEnter={e => {
                                e.currentTarget.style.transform = 'translateY(-2px)';
                                e.currentTarget.style.borderColor = color;
                                e.currentTarget.style.boxShadow = `0 6px 16px ${color}20`;
                              }}
                              onMouseLeave={e => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.borderColor = 'var(--border)';
                                e.currentTarget.style.boxShadow = 'none';
                              }}
                            >
                              {/* Top indicator & title */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
                                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={cat.category}>
                                    {cat.category}
                                  </span>
                                </div>
                                <span style={{ fontSize: 10, fontWeight: 700, color: color, background: `${color}18`, padding: '2px 6px', borderRadius: 6, marginLeft: 4 }}>
                                  {sharePct}%
                                </span>
                              </div>

                              {/* Amount */}
                              <div style={{ fontSize: 18, fontWeight: 800, color: color, fontFamily: 'Syne, sans-serif', marginBottom: 6 }}>
                                {fmt(cat.totalCost)}
                              </div>

                              {/* Spend proportion bar */}
                              <div style={{ width: '100%', height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden', marginBottom: 8 }}>
                                <div style={{ width: `${Math.min(100, Math.max(3, parseFloat(sharePct)))}%`, height: '100%', background: color, borderRadius: 2 }} />
                              </div>

                              {/* Footer stats */}
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text2)' }}>
                                <span>{cat.itemCount} items</span>
                                <span>qty {Number(cat.purchased).toLocaleString('en-IN')}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Show More / Show Less Toggle Button */}
                      {processedSegments.length > INITIAL_SEGMENTS && !segmentSearch && (
                        <div style={{ textAlign: 'center', marginTop: 18 }}>
                          <button
                            className="btn btn-secondary"
                            onClick={() => setShowAllSegments(prev => !prev)}
                            style={{
                              padding: '8px 22px',
                              borderRadius: 20,
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                              background: 'var(--surface2)',
                              borderColor: 'var(--border)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              transition: 'all 0.2s'
                            }}
                          >
                            {showAllSegments ? (
                              <>Show Less Segments ↑</>
                            ) : (
                              <>
                                Show More ({processedSegments.length - INITIAL_SEGMENTS} more segments) ↓
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Tab: By Item */}
          {activeTab === 'items' && (
            <div>
              <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 16 }}>Top 25 items by purchase amount (₹)</p>
              <div className="grid-2-mobile-stack">
                {/* Horizontal bar chart */}
                <ResponsiveContainer width="100%" height={420}>
                  <BarChart data={itemCostData} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 10 }}>
                    <XAxis type="number" tickFormatter={fmt} tick={{ fill: 'var(--text3)', fontSize: 10 }} />
                    <YAxis type="category" dataKey="name" tick={{ fill: 'var(--text3)', fontSize: 10 }} width={130} />
                    <Tooltip content={<CurrencyTooltip />} cursor={{ fill: 'var(--accent-glow)' }} />
                    <Bar dataKey="totalCost" name="Purchase Amount" radius={[0,4,4,0]} maxBarSize={20}>
                      {itemCostData.map((d, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>

                {/* Table */}
                <div style={{ overflowY: 'auto', maxHeight: 420 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Item Name</th>
                        <th>Segment</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemCostData.map((item, i) => (
                        <tr key={i}>
                          <td style={{ color: 'var(--text2)', fontSize: 12 }}>{i + 1}</td>
                          <td style={{ fontWeight: 600, fontSize: 13, maxWidth: 180 }}>
                            <span title={item.fullName}>{item.fullName.length > 22 ? item.fullName.slice(0, 20) + '…' : item.fullName}</span>
                          </td>
                          <td><span className="badge badge-default" style={{ fontSize: 10 }}>{item.segment}</span></td>
                          <td style={{ fontWeight: 700, color: PALETTE[i % PALETTE.length] }}>{fmtFull(item.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Tab: Monthly Trend */}
          {activeTab === 'trend' && (
            <div>
              <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 16 }}>Monthly purchase spend trend</p>
              {monthlyData.length === 0 ? (
                <div className="empty-state" style={{ padding: 40 }}>No date data available yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={monthlyData} margin={{ top: 4, right: 24, bottom: 4, left: 16 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="month" tick={{ fill: 'var(--text3)', fontSize: 11 }} />
                    <YAxis tickFormatter={fmt} tick={{ fill: 'var(--text3)', fontSize: 11 }} width={64} />
                    <Tooltip content={<CurrencyTooltip />} />
                    <Line type="monotone" dataKey="totalCost" name="Purchase Amount" stroke="var(--accent)" strokeWidth={2.5} dot={{ fill: 'var(--accent)', r: 4 }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          )}

          {/* Tab: By Department */}
          {activeTab === 'department' && (
            <div>
              <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 16 }}>Department distribution (quantity and estimated value)</p>
              {(!stats.departmentBreakdown || stats.departmentBreakdown.length === 0) ? (
                <div className="empty-state" style={{ padding: 40 }}>No distribution data available yet</div>
              ) : (
                <div className="dashboard-chart-row" style={{ gap: 24, alignItems: 'start' }}>
                  {/* Bar chart for department quantities */}
                  <div>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={stats.departmentBreakdown.slice(0, 15)} margin={{ top: 4, right: 8, bottom: 80, left: 16 }}
                        onClick={e => e?.activeLabel && setSelectedDepartment(e.activePayload?.[0]?.payload?.department)}>
                        <XAxis dataKey="department" tick={{ fill: 'var(--text3)', fontSize: 10 }} angle={-40} textAnchor="end" interval={0} />
                        <YAxis tickFormatter={fmtQty} tick={{ fill: 'var(--text3)', fontSize: 11 }} width={64} />
                        <Tooltip content={<CurrencyTooltip />} cursor={{ fill: 'var(--accent-glow)' }} />
                        <Bar dataKey="quantityDistributed" name="Units Distributed" radius={[4,4,0,0]} maxBarSize={36} style={{ cursor: 'pointer' }}>
                          {stats.departmentBreakdown.slice(0, 15).map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  {/* Pie chart for department estimated value */}
                  <div>
                    <p style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 12, textAlign: 'center' }}>Estimated Value Share</p>
                    <ResponsiveContainer width="100%" height={280}>
                      <PieChart>
                        <Pie
                          data={stats.departmentBreakdown.filter(d => d.estimatedValue > 0).slice(0, 8).map((d, i) => ({ name: d.department, value: d.estimatedValue, fill: PALETTE[i % PALETTE.length] }))}
                          dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label={({ percent }) => percent > 0.05 ? `${(percent * 100).toFixed(0)}%` : ''} labelLine={false} fontSize={11}
                          onClick={(entry) => setSelectedDepartment(entry.name)} style={{ cursor: 'pointer' }}
                        >
                          {stats.departmentBreakdown.filter(d => d.estimatedValue > 0).slice(0, 8).map((entry, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v) => fmtFull(v)} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--text)' }} itemStyle={{ color: 'var(--text)' }} labelStyle={{ color: 'var(--text)' }} />
                        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              
              {/* Department cards with selection capability */}
              <div style={{ marginTop: 24, borderTop: '1px solid var(--border)', paddingTop: 20 }}>
                <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 14 }}>ALL DEPARTMENTS — click to see items used</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
                  {(stats.departmentBreakdown || []).map((dept, i) => (
                    <div
                      key={dept.department}
                      onClick={() => setSelectedDepartment(dept.department)}
                      style={{
                        padding: '12px 14px', borderRadius: 10, cursor: 'pointer',
                        background: 'var(--surface2)',
                        border: '1px solid var(--border)',
                        transition: 'all 0.15s'
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = PALETTE[i % PALETTE.length];
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'var(--border)';
                        e.currentTarget.style.transform = 'translateY(0)';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                        <div style={{ width: 8, height: 8, borderRadius: '50%', background: PALETTE[i % PALETTE.length], flexShrink: 0 }} />
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dept.department}</span>
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: PALETTE[i % PALETTE.length], fontFamily: 'Syne,sans-serif' }}>{dept.quantityDistributed.toLocaleString()} units</div>
                      <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>{dept.itemsCount} orders · {fmtFull(dept.estimatedValue)}</div>
                      {dept.budget > 0 && (
                        <div style={{ marginTop: 8 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text2)', marginBottom: 2 }}>
                            <span>Budget used:</span>
                            <span>{((dept.estimatedValue / dept.budget) * 100).toFixed(0)}%</span>
                          </div>
                          <div style={{ height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(100, (dept.estimatedValue / dept.budget) * 100)}%`, height: '100%', background: (dept.estimatedValue > dept.budget) ? '#ef4444' : PALETTE[i % PALETTE.length] }} />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

            </div>
          )}
        </div>





        {/* AI anomalies alerts */}
        <SmartAlerts />

      </div> {/* Close Main Grid Content Area */}

      {/* Floating AI Assistant Chatbot Trigger */}
      <AskNirvahana />

      {stats.outOfStockItems > 0 && (
        <div className="alert alert-error" style={{ marginTop: 20 }}>
          🚨 <strong>{stats.outOfStockItems} item(s) are out of stock.</strong> Please restock soon.
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          MODAL / OVERLAY: CATEGORY DRILLDOWN
          ══════════════════════════════════════════════════════════════════════ */}
      {selectedCategory && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(0, 0, 0, 0.72)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
            animation: 'fadeIn 0.2s ease-out'
          }}
          onClick={() => setSelectedCategory(null)}
        >
          <div 
            style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 16, maxWidth: 960, width: '100%', maxHeight: '90vh',
              display: 'flex', flexDirection: 'column', overflow: 'hidden',
              boxShadow: '0 24px 48px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05)',
              animation: 'scaleUp 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--accent-glow)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>
                  🔍
                </div>
                <div>
                  <h3 className="heading" style={{ fontSize: 17, margin: 0 }}>
                    Drilldown: <span style={{ color: 'var(--accent)' }}>{selectedCategory}</span>
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text3)', margin: '2px 0 0' }}>
                    Purchases, item breakdown & distribution in this segment
                  </p>
                </div>
              </div>
              <button 
                className="btn btn-secondary btn-sm" 
                onClick={() => setSelectedCategory(null)}
                style={{ borderRadius: '50%', width: 34, height: 34, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}
              >
                ✕
              </button>
            </div>

            {/* Modal Content */}
            <div style={{ padding: 24, overflowY: 'auto', flex: 1 }}>
              {(() => {
                const segItems = allItems.filter(i => i.segment === selectedCategory);
                const itemMap = {};
                let catTotalCost = 0;
                let catTotalPurchased = 0;
                let catTotalDist = 0;

                segItems.forEach(it => {
                  const k = it.itemName;
                  if (!itemMap[k]) itemMap[k] = { itemName: k, totalCost: 0, qty: 0, distributed: 0, unitPrice: it.unitPrice || 0, uom: it.uom };
                  itemMap[k].totalCost += it.totalCost || 0;
                  itemMap[k].qty       += it.quantityPurchased || 0;
                  itemMap[k].distributed += it.quantityDistributed || 0;
                  catTotalCost += it.totalCost || 0;
                  catTotalPurchased += it.quantityPurchased || 0;
                  catTotalDist += it.quantityDistributed || 0;
                });

                const drillData = Object.values(itemMap).sort((a, b) => b.totalCost - a.totalCost);

                return (
                  <div>
                    {/* Summary stat chips */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 20 }}>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Total Spend</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#f97316', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{fmtFull(catTotalCost)}</div>
                      </div>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Unique Items</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#3b82f6', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{drillData.length}</div>
                      </div>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Qty Purchased</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#22c55e', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{catTotalPurchased.toLocaleString()}</div>
                      </div>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Qty Distributed</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#a855f7', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{catTotalDist.toLocaleString()}</div>
                      </div>
                    </div>

                    {drillData.length === 0 ? (
                      <div className="empty-state" style={{ padding: 40 }}>No specific items found for this segment.</div>
                    ) : (
                      <div className="grid-2-mobile-stack" style={{ gap: 20 }}>
                        {/* Top Items Bar Chart */}
                        <div>
                          <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 10 }}>Top items by purchase cost (₹)</p>
                          <ResponsiveContainer width="100%" height={320}>
                            <BarChart data={drillData.slice(0, 10)} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 10 }}>
                              <XAxis type="number" tickFormatter={fmt} tick={{ fill: 'var(--text3)', fontSize: 10 }} />
                              <YAxis type="category" dataKey="itemName"
                                tickFormatter={v => v.length > 16 ? v.slice(0, 15) + '…' : v}
                                tick={{ fill: 'var(--text3)', fontSize: 10 }} width={120} />
                              <Tooltip content={<CurrencyTooltip />} cursor={{ fill: 'var(--accent-glow)' }} />
                              <Bar dataKey="totalCost" name="Purchase Amount" fill="var(--accent)" radius={[0,4,4,0]} maxBarSize={20} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>

                        {/* Items Breakdown Table */}
                        <div style={{ overflowY: 'auto', maxHeight: 320, border: '1px solid var(--border)', borderRadius: 10 }}>
                          <table>
                            <thead>
                              <tr>
                                <th>#</th>
                                <th>Item</th>
                                <th>Purchased</th>
                                <th>Distributed</th>
                                <th>Total Cost</th>
                              </tr>
                            </thead>
                            <tbody>
                              {drillData.map((it, i) => (
                                <tr key={i}>
                                  <td style={{ color: 'var(--text3)', fontSize: 11 }}>{i + 1}</td>
                                  <td style={{ fontWeight: 600, fontSize: 12 }} title={it.itemName}>
                                    {it.itemName.length > 22 ? it.itemName.slice(0, 20) + '…' : it.itemName}
                                  </td>
                                  <td style={{ fontSize: 12 }}>{it.qty.toLocaleString()}</td>
                                  <td style={{ color: '#a855f7', fontSize: 12 }}>{it.distributed.toLocaleString()}</td>
                                  <td style={{ fontWeight: 700, color: '#f97316', fontSize: 12 }}>{fmtFull(it.totalCost)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div style={{ padding: '12px 24px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', background: 'var(--surface2)' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedCategory(null)}>
                Close Drilldown
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          MODAL / OVERLAY: DEPARTMENT DRILLDOWN
          ══════════════════════════════════════════════════════════════════════ */}
      {selectedDepartment && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            background: 'rgba(0, 0, 0, 0.72)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
            zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
            animation: 'fadeIn 0.2s ease-out'
          }}
          onClick={() => setSelectedDepartment(null)}
        >
          <div 
            style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 16, maxWidth: 960, width: '100%', maxHeight: '90vh',
              display: 'flex', flexDirection: 'column', overflow: 'hidden',
              boxShadow: '0 24px 48px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05)',
              animation: 'scaleUp 0.2s ease-out'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(249, 115, 22, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>
                  🏢
                </div>
                <div>
                  <h3 className="heading" style={{ fontSize: 17, margin: 0 }}>
                    Department Usage: <span style={{ color: '#f97316' }}>{selectedDepartment}</span>
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text3)', margin: '2px 0 0' }}>
                    Items consumed and estimated value for this department
                  </p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {stats.departmentBreakdown?.find(d => d.department === selectedDepartment) && (
                  <button 
                    className="btn btn-primary btn-sm" 
                    onClick={() => exportDepartmentReport(stats.departmentBreakdown.find(d => d.department === selectedDepartment))}
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    📄 Download PDF
                  </button>
                )}
                <button 
                  className="btn btn-secondary btn-sm" 
                  onClick={() => setSelectedDepartment(null)}
                  style={{ borderRadius: '50%', width: 34, height: 34, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div style={{ padding: 24, overflowY: 'auto', flex: 1 }}>
              {(() => {
                const deptData = stats.departmentBreakdown?.find(d => d.department === selectedDepartment);
                if (!deptData || !deptData.topItems || deptData.topItems.length === 0) {
                  return <div className="empty-state" style={{ padding: 40 }}>No item usage details available for this department.</div>;
                }
                return (
                  <div>
                    {/* Stat Badges */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 20 }}>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Units Consumed</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{deptData.quantityDistributed.toLocaleString()}</div>
                      </div>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Estimated Value</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#f97316', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{fmtFull(deptData.estimatedValue)}</div>
                      </div>
                      <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 600 }}>Orders Count</div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: '#22c55e', fontFamily: 'Syne, sans-serif', marginTop: 2 }}>{deptData.itemsCount}</div>
                      </div>
                    </div>

                    <div className="grid-2-mobile-stack" style={{ gap: 20 }}>
                      {/* Bar chart */}
                      <div>
                        <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 10 }}>Top items consumed (units)</p>
                        <ResponsiveContainer width="100%" height={320}>
                          <BarChart data={deptData.topItems.slice(0, 12)} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 10 }}>
                            <XAxis type="number" tick={{ fill: 'var(--text3)', fontSize: 10 }} />
                            <YAxis type="category" dataKey="name"
                              tickFormatter={v => v.length > 15 ? v.slice(0, 14) + '…' : v}
                              tick={{ fill: 'var(--text3)', fontSize: 10 }} width={120} />
                            <Tooltip content={<CurrencyTooltip />} cursor={{ fill: 'var(--accent-glow)' }} />
                            <Bar dataKey="qty" name="Units Consumed" fill="#f97316" radius={[0,4,4,0]} maxBarSize={20} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Table */}
                      <div style={{ overflowY: 'auto', maxHeight: 320, border: '1px solid var(--border)', borderRadius: 10 }}>
                        <table>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Item Name</th>
                              <th>Units Used</th>
                              <th>Est. Cost</th>
                            </tr>
                          </thead>
                          <tbody>
                            {deptData.topItems.map((it, i) => (
                              <tr key={i}>
                                <td style={{ color: 'var(--text3)', fontSize: 11 }}>{i + 1}</td>
                                <td style={{ fontWeight: 600, fontSize: 12 }} title={it.name}>
                                  {it.name.length > 22 ? it.name.slice(0, 20) + '…' : it.name}
                                </td>
                                <td style={{ color: '#a855f7', fontWeight: 600, fontSize: 12 }}>{it.qty.toLocaleString()}</td>
                                <td style={{ fontWeight: 700, color: '#f97316', fontSize: 12 }}>{fmtFull(it.cost)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div style={{ padding: '12px 24px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', background: 'var(--surface2)' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedDepartment(null)}>
                Close Drilldown
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}