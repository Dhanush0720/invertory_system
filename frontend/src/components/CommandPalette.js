import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { itemsAPI } from '../api';
import { Icon } from './ui';

export default function CommandPalette({ isOpen, onClose }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const navigate = useNavigate();
  const { user } = useAuth();

  // Reset state when opening/closing
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setSearchResults([]);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Global Navigation commands
  const navigationCommands = useMemo(() => {
    const list = [
      { id: 'nav-today', title: 'Today', icon: 'today', category: 'Navigation', shortcut: 'G T', action: () => navigate('/') },
      { id: 'nav-dash', title: 'Analytics Dashboard', icon: 'chart', category: 'Navigation', shortcut: 'G D', action: () => navigate('/dashboard') },
      { id: 'nav-staff', title: 'Staff & Attendance', icon: 'users', category: 'Navigation', action: () => navigate('/staff') },
      { id: 'nav-orders', title: 'Orders', icon: 'cart', category: 'Navigation', action: () => navigate('/orders') },
      { id: 'nav-inbox', title: 'Inbox', icon: 'inbox', category: 'Navigation', action: () => navigate('/inbox') },
      { id: 'nav-quick', title: 'Quick Entry (usage)', icon: 'mic', category: 'Navigation', action: () => navigate('/quick-entry') },
      { id: 'nav-count', title: 'Stock Count', icon: 'clipboard', category: 'Navigation', action: () => navigate('/stock-count') },
      { id: 'nav-inv', title: 'Inventory Register', icon: 'box', category: 'Navigation', shortcut: 'G I', action: () => navigate('/inventory') },
      { id: 'nav-dist', title: 'Distributions & Material Issue', icon: 'truck', category: 'Navigation', shortcut: 'G M', action: () => navigate('/distributions') },
      { id: 'nav-mess', title: 'Mess Management', icon: 'utensils', category: 'Navigation', shortcut: 'G K', action: () => navigate('/mess') },
    ];
    // List only the screens this role can open
    const hidden = { mess: ['nav-dash', 'nav-inv', 'nav-dist'], mess_staff: ['nav-today', 'nav-dash', 'nav-staff', 'nav-orders', 'nav-inbox', 'nav-inv', 'nav-dist', 'nav-mess'], staff: ['nav-count'], viewer: ['nav-quick', 'nav-count'] }[user?.role] || [];
    hidden.forEach((id) => list.splice(list.findIndex((c) => c.id === id), 1));
    if (user?.role === 'admin') {
      list.push(
        { id: 'nav-users', title: 'User Management', icon: 'users', category: 'Navigation', action: () => navigate('/users') },
        { id: 'nav-master', title: 'Master Data (Vendors & Depts)', icon: 'settings', category: 'Navigation', action: () => navigate('/master') },
        { id: 'nav-audit', title: 'System Audit Logs', icon: 'shield', category: 'Navigation', action: () => navigate('/audit-logs') }
      );
    }
    return list;
  }, [user, navigate]);

  // Quick Action commands
  const quickActions = useMemo(() => {
    const list = [];
    if (user?.role === 'admin' || user?.role === 'staff') {
      list.push(
        { id: 'act-add-item', title: 'Add New Inventory Item', icon: 'plus', category: 'Quick Actions', action: () => navigate('/inventory?action=add') },
        { id: 'act-dist-item', title: 'Issue Material to Department', icon: 'truck', category: 'Quick Actions', action: () => navigate('/inventory?action=distribute') }
      );
    }
    list.push(
      { id: 'act-theme', title: 'Toggle Light / Dark Mode', icon: 'moon', category: 'Quick Actions', action: () => {
        window.dispatchEvent(new Event('nirvahana:toggle-theme')); // the shell owns the theme
      }}
    );
    return list;
  }, [user, navigate]);

  // Live item search debouncing
  useEffect(() => {
    if (!query.trim() || query.length < 2 || !['admin', 'staff', 'viewer'].includes(user?.role)) { // only roles with the inventory side
      setSearchResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await itemsAPI.getAll({ search: query.trim(), limit: 8 });
        const items = Array.isArray(res.data) ? res.data : (res.data?.items || []);
        setSearchResults(items.map(item => ({
          id: `item-${item._id}`,
          title: item.itemName,
          subtitle: `${item.segment || 'OTHER'} · Qty: ${item.quantityRemaining ?? item.quantityPurchased ?? 0} · Bill: ${item.billNo || '—'}`,
          icon: 'tag',
          category: 'Matching Items',
          action: () => navigate(`/inventory?search=${encodeURIComponent(item.itemName)}`)
        })));
      } catch (err) {
        console.error('Command palette search error:', err);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [query, navigate, user]);

  // Filter commands by query
  const filteredCommands = useMemo(() => {
    if (!query.trim()) {
      return [...navigationCommands, ...quickActions];
    }
    const q = query.toLowerCase();
    const staticMatches = [...navigationCommands, ...quickActions].filter(
      cmd => cmd.title.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q)
    );
    return [...staticMatches, ...searchResults];
  }, [query, navigationCommands, quickActions, searchResults]);

  // Clamp selection index
  useEffect(() => {
    if (selectedIndex >= filteredCommands.length) {
      setSelectedIndex(Math.max(0, filteredCommands.length - 1));
    }
  }, [filteredCommands.length, selectedIndex]);

  // Keyboard navigation inside palette
  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % Math.max(1, filteredCommands.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filteredCommands.length) % Math.max(1, filteredCommands.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const selected = filteredCommands[selectedIndex];
      if (selected) {
        selected.action();
        onClose();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Scroll active item into view
  useEffect(() => {
    const activeEl = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div className="cmd-palette-backdrop" onClick={onClose}>
      <div className="cmd-palette-modal" onClick={e => e.stopPropagation()}>
        {/* Search input bar */}
        <div className="cmd-palette-input-wrap">
          <span className="cmd-palette-search-icon"><Icon name="search" size={18} /></span>
          <input
            ref={inputRef}
            type="text"
            className="cmd-palette-input"
            placeholder="Type a command or search items, bills, pages… (Esc to exit)"
            value={query}
            onChange={e => { setQuery(e.target.value); setSelectedIndex(0); }}
            onKeyDown={handleKeyDown}
          />
          {searching && <div className="cmd-palette-spinner" />}
          {query && (
            <button className="cmd-palette-clear" onClick={() => setQuery('')} aria-label="Clear search"><Icon name="x" size={14} /></button>
          )}
        </div>

        {/* Results List */}
        <div className="cmd-palette-results" ref={listRef}>
          {filteredCommands.length === 0 ? (
            <div className="cmd-palette-empty">
              <Icon name="search" size={24} />
              <p>No commands or items found for "{query}"</p>
              <span style={{ fontSize: 11, color: 'var(--text3)' }}>Try searching by segment, brand name, or bill number</span>
            </div>
          ) : (
            filteredCommands.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={cmd.id}
                  data-index={idx}
                  className={`cmd-palette-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    cmd.action();
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                >
                  <div className="cmd-palette-item-icon"><Icon name={cmd.icon} size={17} /></div>
                  <div className="cmd-palette-item-content">
                    <div className="cmd-palette-item-title">{cmd.title}</div>
                    {cmd.subtitle && (
                      <div className="cmd-palette-item-sub">{cmd.subtitle}</div>
                    )}
                  </div>
                  <div className="cmd-palette-item-meta">
                    <span className="cmd-palette-category-badge">{cmd.category}</span>
                    {cmd.shortcut && (
                      <kbd className="cmd-palette-kbd">{cmd.shortcut}</kbd>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="cmd-palette-footer">
          <div className="cmd-palette-footer-hint">
            <kbd className="cmd-palette-kbd">↑</kbd> <kbd className="cmd-palette-kbd">↓</kbd> Navigate
          </div>
          <div className="cmd-palette-footer-hint">
            <kbd className="cmd-palette-kbd">↵</kbd> Select
          </div>
          <div className="cmd-palette-footer-hint">
            <kbd className="cmd-palette-kbd">Esc</kbd> Close
          </div>
        </div>
      </div>
    </div>
  );
}
