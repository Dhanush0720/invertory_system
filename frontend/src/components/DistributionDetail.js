import React from 'react';
import { Link } from 'react-router-dom';
import { Modal, Icon } from './ui';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const stamp = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

// One distribution in full: what went out, who took it, who allowed it, who handed it over and when.
// `others` are the other issues of the same item already loaded on the page.
export default function DistributionDetail({ dist, others = [], onClose, onOpen }) {
  const item = dist.item || {};
  const uom = dist.uom || item.uom || '';
  const rows = [
    ['user', 'Taken by', dist.distributedTo || '—'],
    ['building', 'Department', dist.distributedToDepartment || '—'],
    ['check', 'Permission given by', dist.authorisedBy || '—'],
    ['box', 'Issued from store by', dist.distributedBy?.name || 'Not recorded'],
    ['calendar', 'Date of issue', day(dist.dateOfDistribution)],
    dist.createdAt && ['clock', 'Entered in system', stamp(dist.createdAt)],
  ].filter(Boolean);
  return (
    <Modal title="Distribution details" onClose={onClose} width={560}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="dd-head">
          <div>
            {item._id
              ? <Link className="alert-item-link" style={{ fontSize: 16 }} to={`/inventory?item=${encodeURIComponent(item._id)}`}>{item.itemName || 'Item'}</Link>
              : <b style={{ fontSize: 16 }}>{item.itemName || 'Item'}</b>}
            {(item.segment || item.category) && <div className="dd-sub">{item.segment || item.category}</div>}
          </div>
          <div className="dd-qty">{dist.quantityDistributed}<small> {uom}</small></div>
        </div>

        <dl className="dd-list">
          {rows.map(([icon, label, value]) => (
            <div key={label}><dt><Icon name={icon} size={15} />{label}</dt><dd>{value}</dd></div>
          ))}
          {dist.remarks && <div className="dd-wide"><dt><Icon name="file" size={15} />Purpose / remarks</dt><dd>{dist.remarks}</dd></div>}
        </dl>

        {others.length > 0 && (
          <div>
            <h4 className="mih-h">Other issues of this item</h4>
            {others.map((o) => (
              <button type="button" key={o._id} className="ui-row dd-other" onClick={() => onOpen(o)}>
                <div className="ui-row-main">
                  <div className="ui-row-title"><b>{o.quantityDistributed} {o.uom || uom}</b> to {o.distributedToDepartment}{o.distributedTo ? ` · ${o.distributedTo}` : ''}</div>
                  <div className="ui-row-sub">Allowed by {o.authorisedBy || '—'}</div>
                </div>
                <div className="ui-row-sub" style={{ whiteSpace: 'nowrap' }}>{day(o.dateOfDistribution)}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
