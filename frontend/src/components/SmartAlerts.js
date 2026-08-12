import React, { useState, useEffect } from 'react';
import { alertsAPI, distributionsAPI } from '../api';

function StockBar({ purchased, distributed, remaining }) {
  const pct = purchased > 0 ? Math.max(0, (remaining / purchased) * 100) : 0;
  let color = '#22c55e'; // Green
  if (remaining <= 0) color = '#ef4444'; // Red
  else if (remaining <= 5) color = '#eab308'; // Orange/Yellow

  return (
    <div style={{ width: '100%', height: 6, background: 'var(--border)', borderRadius: 3, overflow: 'hidden', marginTop: 4 }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 3, transition: 'width 0.3s' }} />
    </div>
  );
}

const SmartAlerts = () => {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedItemDetails, setSelectedItemDetails] = useState(null);
  const [itemDistributions, setItemDistributions] = useState([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [selectedAlert, setSelectedAlert] = useState(null);

  const handleShowDetails = async (item, alertObj) => {
    setSelectedItemDetails(item);
    setSelectedAlert(alertObj || null);
    setShowDetailsModal(true);
    setLoadingDetails(true);
    try {
      const res = await distributionsAPI.getAll({ itemId: item._id });
      setItemDistributions(res.data || []);
    } catch (err) {
      console.error("Failed to load item distributions", err);
      setItemDistributions([]);
    } finally {
      setLoadingDetails(false);
    }
  };

  useEffect(() => {
    fetchAlerts();
  }, []);

  const fetchAlerts = async () => {
    try {
      const { data } = await alertsAPI.getActive();
      setAlerts(data);
    } catch (err) {
      console.error("Failed to load Nirvahana alerts:", err);
    } finally {
      setLoading(false);
    }
  };

  // Function to let the AI take action
  const handleActionClick = async (alertItem) => {
    try {
      await alertsAPI.resolve(alertItem._id);

      // Instead of drafting an email to the vendor, show/drop a notification to the admin
      alert(`📢 Restock alert notification dropped to Admin successfully.`);

      // Remove the resolved alert from the UI immediately
      setAlerts(prev => prev.filter(a => a._id !== alertItem._id));
    } catch (err) {
      console.error("Failed to resolve alert", err);
      alert("System error tracking AI action. Please check connection.");
    }
  };

  // --- Styles ---
  const styles = {
    container: { width: '100%', marginBottom: '24px' },
    headerBox: { backgroundColor: 'var(--surface2)', padding: '14px 18px', borderRadius: '10px', marginBottom: '16px', border: '1px dashed var(--border)' },
    headerTitle: { margin: '0 0 6px 0', fontSize: '1.0rem', display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text)', fontWeight: 700 },
    summaryText: { margin: 0, color: 'var(--text2)', fontSize: '0.82rem', lineHeight: '1.4' },
    card: { backgroundColor: 'var(--surface)', borderRadius: '10px', padding: '14px 18px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '8px', boxShadow: 'var(--shadow)', border: '1px solid var(--border)' },
    cardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 'bold' },
    badge: (severity) => ({
      padding: '3px 8px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 'bold',
      backgroundColor: severity === 'High' ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.12)',
      color: severity === 'High' ? '#ef4444' : '#f59e0b'
    }),
    message: { margin: 0, fontSize: '0.88rem', color: 'var(--text2)', lineHeight: '1.4' },
    actionBox: { backgroundColor: 'var(--surface2)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' },
    recommendation: { fontSize: '0.8rem', color: 'var(--text2)', margin: 0, maxWidth: '65%' },
    button: { backgroundColor: 'var(--accent)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.8rem', transition: 'background 0.2s' }
  };

  if (loading) {
    return (
      <div style={{ ...styles.headerBox, opacity: 0.7 }}>
         <h3 style={styles.headerTitle}>🔗 Connecting to Nirvahana Core...</h3>
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div style={{ ...styles.headerBox, borderLeftColor: '#10b981' }}>
        <h3 style={styles.headerTitle}>🤖 Agent Status: Idle</h3>
        <p style={styles.summaryText}>All inventory systems are nominal. No anomalies detected.</p>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Top Summary Bar */}
      <div style={styles.headerBox}>
        <h3 style={styles.headerTitle}>🧠 Nirvahana Daily Briefing</h3>
        <p style={styles.summaryText}>I have analyzed your live inventory data and found {alerts.length} critical insights requiring your attention.</p>
      </div>

      {/* Alert Cards */}
      {alerts.map((alert) => (
        <div key={alert._id} style={{ ...styles.card, borderLeft: `5px solid ${alert.severity === 'High' ? '#ef4444' : '#f59e0b'}` }}>
          
          <div style={styles.cardHeader}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {alert.issue_type === 'Anomaly Detection' ? '🕵️‍♂️' : '📦'} {alert.issue_type}
            </span>
            <span style={styles.badge(alert.severity)}>{alert.severity} Priority</span>
          </div>

          <p style={styles.message}>{alert.message}</p>

          {/* Action Area */}
          <div style={styles.actionBox}>
            <p style={styles.recommendation}><strong>Agent Suggests:</strong> {alert.recommended_action}</p>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {alert.item && (
                <button 
                  style={{ ...styles.button, backgroundColor: 'var(--surface2)', color: 'var(--text)', border: '1px solid var(--border)', fontSize: '0.8rem', padding: '6px 12px' }}
                  onClick={() => handleShowDetails(alert.item, alert)}
                >
                  🔍 View Details
                </button>
              )}
              <button 
                style={{ ...styles.button, fontSize: '0.8rem', padding: '6px 12px' }}
                onClick={() => handleActionClick(alert)}
                onMouseOver={(e) => e.target.style.backgroundColor = '#2563eb'}
                onMouseOut={(e) => e.target.style.backgroundColor = '#3b82f6'}
              >
                Approve Action
              </button>
            </div>
          </div>
        </div>
      ))}

      {/* Item Details View Modal */}
      {showDetailsModal && selectedItemDetails && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowDetailsModal(false)} style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', zIndex: 1100, padding: 20
        }}>
          <div className="modal" style={{ maxWidth: 650, maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface)', padding: 20, borderRadius: 12, width: '100%', color: 'var(--text)' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
              <h3 className="modal-title" style={{ margin: 0 }}>📋 Item Detailed View</h3>
              <button className="modal-close" onClick={() => setShowDetailsModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text)', fontSize: 18, cursor: 'pointer' }}>✕</button>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 15 }}>
              
              {/* Header Info */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontFamily: 'var(--font-heading)' }}>{selectedItemDetails.itemName}</h2>
                  <p style={{ color: 'var(--text2)', fontSize: 12, marginTop: 4 }}>Bill No: {selectedItemDetails.billNo || '—'} | Date: {selectedItemDetails.dateOfPurchase ? new Date(selectedItemDetails.dateOfPurchase).toLocaleDateString('en-IN') : '—'}</p>
                </div>
                <span className="badge badge-default" style={{ fontSize: 10, padding: '4px 10px', textTransform: 'uppercase', background: 'var(--border)', borderRadius: 4 }}>{selectedItemDetails.segment || 'OTHER'}</span>
              </div>

              {/* 🕵️‍♂️ Nirvahana AI Diagnostic Report */}
              {selectedAlert && (
                <div style={{
                  padding: 16,
                  background: 'linear-gradient(135deg, rgba(94, 106, 210, 0.08), rgba(0,0,0,0.15))',
                  border: '1px solid rgba(94, 106, 210, 0.25)',
                  borderRadius: 10,
                  boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                  position: 'relative'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ fontSize: 18 }}>🕵️‍♂️</span>
                    <h4 style={{ margin: 0, fontSize: 14, color: 'var(--accent-hover)', fontFamily: 'Syne, sans-serif' }}>
                      Nirvahana AI Diagnostic Report
                    </h4>
                    <span className="badge badge-default" style={{ marginLeft: 'auto', fontSize: 9, background: selectedAlert.severity === 'High' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)', color: selectedAlert.severity === 'High' ? '#ef4444' : '#f59e0b', border: 'none' }}>
                      {selectedAlert.severity} Priority
                    </span>
                  </div>

                  <p style={{ fontSize: 13, color: 'var(--text)', margin: '0 0 12px 0', lineHeight: 1.5 }}>
                    {selectedAlert.message}
                  </p>

                  {/* Dynamic Discrepancy Breakdown */}
                  {selectedAlert.issue_type === 'Anomaly Detection' && (
                    <div style={{ background: 'rgba(0,0,0,0.25)', borderRadius: 8, padding: 12, marginBottom: 12, border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px', marginBottom: 8 }}>
                        Discrepancy Calculation
                      </div>
                      
                      {(() => {
                        const subtotal = selectedItemDetails.subtotal || 0;
                        const tax = selectedItemDetails.tax || 0;
                        const discount = selectedItemDetails.discount || 0;
                        
                        const taxableAmount = Math.max(0, subtotal - discount);
                        const actualTaxPct = taxableAmount > 0 ? ((tax / taxableAmount) * 100).toFixed(1) : '0';

                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: 'var(--text2)' }}>Taxable Subtotal:</span>
                              <strong style={{ color: 'var(--text)' }}>₹{taxableAmount.toLocaleString('en-IN')}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span style={{ color: 'var(--text2)' }}>Tax Amount Entered:</span>
                              <strong style={{ color: '#ef4444' }}>₹{tax.toLocaleString('en-IN')} ({actualTaxPct}%)</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border)', paddingTop: 6 }}>
                              <span style={{ color: 'var(--text2)' }}>Standard GST Bracket:</span>
                              <strong style={{ color: 'var(--success)' }}>≤ 18.0%</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#ef4444', marginTop: 2 }}>
                              <span>Excess Variance:</span>
                              <span>+{parseFloat(actualTaxPct) > 18 ? (parseFloat(actualTaxPct) - 18).toFixed(1) : '0.0'}%</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {selectedAlert.issue_type === 'Stockout Risk' && (
                    <div style={{ background: 'rgba(0,0,0,0.25)', borderRadius: 8, padding: 12, marginBottom: 12, border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px', marginBottom: 8 }}>
                        Stock Status Summary
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text2)' }}>Remaining Stock:</span>
                          <strong style={{ color: '#ef4444' }}>{selectedItemDetails.quantityRemaining || 0} unit(s)</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text2)' }}>Alert Threshold Limit:</span>
                          <strong style={{ color: 'var(--text3)' }}>≤ 5 units</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border)', paddingTop: 6 }}>
                          <span style={{ color: 'var(--text2)' }}>Reorder Quantity Recommendation:</span>
                          <strong style={{ color: 'var(--accent-hover)' }}>50 units</strong>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* AI Recommendation Action Details */}
                  <div style={{ padding: 10, background: 'rgba(94, 106, 210, 0.1)', borderRadius: 6, fontSize: 12, borderLeft: '3px solid var(--accent)' }}>
                    <span style={{ fontWeight: 700, color: 'var(--accent-hover)', display: 'block', marginBottom: 3 }}>💡 Suggested Action Steps:</span>
                    <span style={{ color: 'var(--text2)', lineHeight: 1.4 }}>{selectedAlert.recommended_action}</span>
                  </div>
                </div>
              )}
              
              {/* Stock health & remaining quantity */}
              <div style={{ padding: '16px 20px', background: 'var(--surface2)', borderRadius: 12, border: '1px solid var(--border)' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: 13, fontFamily: 'var(--font-heading)' }}>📦 Stock Status</h4>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontSize: 12, color: 'var(--text2)' }}>
                  <span>Purchased Quantity: <strong>{selectedItemDetails.quantityPurchased} {selectedItemDetails.uom}</strong></span>
                  <span>Remaining in Stock: <strong>{selectedItemDetails.quantityRemaining ?? selectedItemDetails.quantityPurchased} {selectedItemDetails.uom}</strong></span>
                </div>
                <StockBar 
                  purchased={selectedItemDetails.quantityPurchased || 0}
                  remaining={selectedItemDetails.quantityRemaining ?? selectedItemDetails.quantityPurchased ?? 0}
                  distributed={selectedItemDetails.quantityDistributed || 0}
                />
              </div>

              {/* Price rates and subtotals */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
                <div style={{ padding: 14, background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: 11, color: 'var(--text2)', textTransform: 'uppercase', fontWeight: 700 }}>💰 Purchase Cost</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Unit Cost:</span>
                      <strong>₹{selectedItemDetails.unitPrice?.toLocaleString('en-IN') || '0.00'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border)', paddingTop: 6 }}>
                      <span>Subtotal:</span>
                      <strong>₹{selectedItemDetails.subtotal?.toLocaleString('en-IN') || (selectedItemDetails.quantityPurchased * selectedItemDetails.unitPrice).toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                </div>
                
                <div style={{ padding: 14, background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                  <h4 style={{ margin: '0 0 10px 0', fontSize: 11, color: 'var(--text2)', textTransform: 'uppercase', fontWeight: 700 }}>🏷️ Tax & Discounts</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Discount (Flat):</span>
                      <strong style={{ color: '#ef4444' }}>- ₹{selectedItemDetails.discount?.toLocaleString('en-IN') || '0.00'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border)', paddingTop: 6 }}>
                      <span>Tax (GST):</span>
                      <strong>₹{selectedItemDetails.tax?.toLocaleString('en-IN') || '0.00'}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Final Cost banner */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', background: 'rgba(249,115,22,0.06)', border: '1px solid rgba(249,115,22,0.18)', borderRadius: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Total Final Cost (All Units):</span>
                <span style={{ fontSize: 18, fontWeight: 800, color: '#f97316' }}>₹{selectedItemDetails.totalCost?.toLocaleString('en-IN') || '0.00'}</span>
              </div>

              {/* General Metadata */}
              <div style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: 13 }}>
                <div>🏬 Shop Name: <strong>{selectedItemDetails.shopName || '—'}</strong></div>
                <div>🏷️ Asset Type: <strong>{selectedItemDetails.assetType || 'Consumable'}</strong></div>
                <div style={{ gridColumn: 'span 2', borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 4 }}>📝 Particulars: <strong>{selectedItemDetails.particulars || '—'}</strong></div>
              </div>

              {/* Distributions Logs */}
              <div>
                <h4 style={{ margin: '0 0 10px 0', fontSize: 13, fontFamily: 'var(--font-heading)' }}>🚚 Distribution Log</h4>
                {loadingDetails ? (
                  <p style={{ fontSize: 12, color: 'var(--text2)', textAlign: 'center', padding: '10px 0' }}>Loading distribution logs...</p>
                ) : itemDistributions.length === 0 ? (
                  <p style={{ fontSize: 12, color: 'var(--text2)', fontStyle: 'italic', textAlign: 'center', padding: '10px 0' }}>No distributions recorded for this item yet.</p>
                ) : (
                  <div style={{ maxHeight: 150, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead style={{ background: 'var(--surface2)', position: 'sticky', top: 0, zIndex: 1 }}>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                          <th style={{ padding: 8 }}>Date</th>
                          <th style={{ padding: 8 }}>Qty</th>
                          <th style={{ padding: 8 }}>Department</th>
                          <th style={{ padding: 8 }}>Handover Person</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itemDistributions.map(dist => (
                          <tr key={dist._id} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td style={{ padding: 8 }}>{new Date(dist.dateOfDistribution).toLocaleDateString('en-IN')}</td>
                            <td style={{ padding: 8, fontWeight: 700 }}>{dist.quantityDistributed} {dist.uom || 'Nos'}</td>
                            <td style={{ padding: 8 }}>{dist.distributedToDepartment}</td>
                            <td style={{ padding: 8 }}>{dist.distributedTo || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
              <button className="btn btn-secondary" onClick={() => setShowDetailsModal(false)} style={{ background: 'var(--accent-subtle)', color: 'var(--accent)', border: 'none', padding: '8px 16px', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold' }}>Close View</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartAlerts;