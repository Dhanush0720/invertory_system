import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { COLLEGE_NAME, COLLEGE_SUB, LOGO_PATH } from '../config/logo';
import { useState, useEffect, useMemo, Fragment } from 'react';
import CommandPalette from './CommandPalette';
import { Icon, useToast } from './ui';
import { useLang } from '../i18n';
import { opsAPI, alertsAPI } from '../api';
import { isInventoryAlert } from '../utils/alerts';
import { startQueueSync } from '../utils/offlineQueue';
import InstallButton from './InstallButton';
import { useOnline } from '../hooks/useOnline';

const OPS = ['admin', 'staff', 'mess', 'viewer'];
// area: which side of the Inventory | Mess switch a screen belongs to; 'both' = shown on either side (admin).
const NAV = [
  { group: 'nav.group.operations', items: [
    { to: '/', key: 'nav.today', icon: 'today', end: true, roles: OPS, area: 'mess' },
    { to: '/staff', key: 'nav.staff', icon: 'users', roles: OPS, area: 'mess' },
    { to: '/orders', key: 'nav.orders', icon: 'cart', roles: OPS, area: 'mess' },
    { to: '/inbox', key: 'nav.inbox', icon: 'inbox', badge: 'inbox', roles: OPS, area: 'mess' },
    { to: '/quick-entry', key: 'nav.quick', icon: 'mic', roles: ['admin', 'staff', 'mess', 'mess_staff'], area: 'mess' },
    { to: '/order-request', key: 'nav.orderRequest', icon: 'truck', roles: ['admin', 'mess', 'mess_staff'], area: 'mess' }
  ] },
  { group: 'nav.group.stock', items: [
    { to: '/mess', key: 'nav.mess', icon: 'utensils', roles: ['admin', 'staff', 'viewer', 'mess'], area: 'mess' },
    { to: '/stock-count', key: 'nav.count', icon: 'clipboard', roles: ['admin', 'mess', 'mess_staff'], area: 'mess' },
    { to: '/inventory', key: 'nav.inventory', icon: 'box', roles: ['admin', 'staff', 'viewer'], area: 'inventory' },
    { to: '/distributions', key: 'nav.distributions', icon: 'truck', roles: ['admin', 'staff', 'viewer'], area: 'inventory' },
    { to: '/dashboard', key: 'nav.analytics', icon: 'chart', roles: ['admin', 'staff', 'viewer'], area: 'inventory' },
    { to: '/alerts', key: 'nav.alerts', icon: 'bell', badge: 'alerts', roles: ['admin', 'staff', 'viewer'], area: 'inventory' }
  ] },
  { group: 'nav.group.admin', items: [
    { to: '/users', key: 'nav.users', icon: 'shield', roles: ['admin'], area: 'both' },
    { to: '/master', key: 'nav.master', icon: 'settings', roles: ['admin'], area: 'both' },
    { to: '/audit-logs', key: 'nav.audit', icon: 'clipboard', roles: ['admin'], hideInDemo: true, area: 'both' }
  ] }
];
const BOTTOM = { mess_staff: ['/quick-entry', '/order-request', '/stock-count'], default: ['/', '/staff', '/orders', '/quick-entry', '/inbox'] };
const AREA_OF = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.to, i.area])));
const INVENTORY_PATHS = ['/inventory', '/distributions', '/dashboard', '/alerts'];
// Shared (admin) screens return null: they keep whichever side the person was on.
const sideOf = (path) => (AREA_OF[path] === 'inventory' || AREA_OF[path] === 'mess' ? AREA_OF[path] : null);
const SIDE_HOME = { inventory: '/inventory', mess: '/mess' };

export default function Layout() {
  const { user, logout, can } = useAuth();
  const { t, lang, setLang } = useLang();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // The redesign is light-first: everyone starts on light once (key 'theme2'), then their own choice sticks.
  const [theme, setTheme] = useState(localStorage.getItem('theme2') || 'light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(localStorage.getItem('sidebarCollapsed') === 'true');
  const online = useOnline();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [alertCount, setAlertCount] = useState(0);
  const [lastSide, setLastSide] = useState(localStorage.getItem('area') || 'mess');
  const [askReady, setAskReady] = useState(false);
  const isDemoActive = localStorage.getItem('isDemo') === 'true';
  const role = user?.role;

  const groups = useMemo(() => NAV
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role) && !(isDemoActive && i.hideInDemo)) }))
    .filter((g) => g.items.length), [role, isDemoActive]);
  const allowed = useMemo(() => groups.flatMap((g) => g.items.map((i) => i.to)), [groups]);

  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmdOpen((p) => !p); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => { document.body.className = theme; localStorage.setItem('theme2', theme); }, [theme]);
  useEffect(() => {
    const h = () => setTheme((v) => (v === 'dark' ? 'light' : 'dark'));
    window.addEventListener('nirvahana:toggle-theme', h);
    return () => window.removeEventListener('nirvahana:toggle-theme', h);
  }, []);
  // A page with the chat assistant on it announces itself; phones then show its button in the top bar.
  useEffect(() => {
    const h = (e) => setAskReady(Boolean(e.detail));
    window.addEventListener('nirvahana:ask-ready', h);
    return () => window.removeEventListener('nirvahana:ask-ready', h);
  }, []);
  useEffect(() => { localStorage.setItem('sidebarCollapsed', sidebarCollapsed); }, [sidebarCollapsed]);
  // Opened from the home screen without internet: go back to the screen used last, not to a Today page that cannot load.
  const [resume] = useState(() => (navigator.onLine === false && location.pathname === '/' ? localStorage.getItem('lastScreen') : null));
  useEffect(() => { if (resume && resume !== '/' && allowed.includes(resume)) navigate(resume, { replace: true }); }, []); // once, at start
  useEffect(() => {
    if (location.pathname !== '/' || navigator.onLine !== false) localStorage.setItem('lastScreen', location.pathname);
    setMobileMenuOpen(false);
    const s = sideOf(location.pathname);
    if (s) { localStorage.setItem(`lastPath.${s}`, location.pathname); localStorage.setItem('area', s); setLastSide(s); }
  }, [location.pathname]);

  // Keep every role inside the screens it is allowed to see
  useEffect(() => {
    if (user && !allowed.includes(location.pathname)) navigate(role === 'mess_staff' ? '/quick-entry' : '/', { replace: true });
  }, [user, role, allowed, location.pathname, navigate]);

  // Kitchen entries saved on this phone while offline are sent from any screen once the internet is back.
  const toast = useToast();
  useEffect(() => (user?.id ? startQueueSync(user.id, () => toast(t('kept.sent'))) : undefined), [user?.id, toast, t]);

  // Unread inbox badge
  useEffect(() => {
    if (isDemoActive || !OPS.includes(role)) return undefined;
    let alive = true;
    const poll = () => opsAPI.inbox().then((r) => alive && setUnread(r.data.length)).catch(() => {});
    poll();
    const id = setInterval(poll, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [role, isDemoActive, location.pathname]);

  // Count of open inventory alerts for the Alerts link
  const seesAlerts = ['admin', 'staff', 'viewer'].includes(role);
  useEffect(() => {
    if (!seesAlerts) return undefined;
    let alive = true;
    const load = () => alertsAPI.getActive().then((r) => alive && setAlertCount(r.data.filter(isInventoryAlert).length)).catch(() => {});
    load();
    window.addEventListener('nirvahana:alerts-changed', load);
    return () => { alive = false; window.removeEventListener('nirvahana:alerts-changed', load); };
  }, [seesAlerts, location.pathname]);
  const badgeOf = (i) => (i.badge === 'inbox' ? unread : i.badge === 'alerts' ? alertCount : 0);

  const isMobile = window.innerWidth <= 768;
  const collapsed = sidebarCollapsed && !isMobile;
  const handleLogout = () => { logout(); navigate('/login'); };
  const handleResetDemo = () => {
    if (window.confirm('Reset all demo data in localStorage back to default values?')) {
      ['items', 'distributions', 'alerts', 'audit', 'vendors', 'departments', 'particulars', 'mess_items', 'mess_logs', 'mess_menu', 'orders'].forEach((k) => localStorage.removeItem(`demo_${k}`));
      window.location.reload();
    }
  };
  const initials = user?.name?.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
  const roleColors = { admin: 'var(--accent)', staff: 'var(--info)', viewer: 'var(--purple)', mess: 'var(--accent)', mess_staff: '#ec4899' };
  // Roles that can see both worlds get the switch; it remembers the last screen on each side.
  const canSwitch = allowed.includes('/inventory') && allowed.includes('/mess');
  const side = sideOf(location.pathname) || lastSide;
  const switchTo = (to) => {
    if (to === side) return;
    const last = localStorage.getItem(`lastPath.${to}`);
    navigate(last && allowed.includes(last) && sideOf(last) === to ? last : SIDE_HOME[to]);
  };
  const bottomPaths = (canSwitch && side === 'inventory' ? INVENTORY_PATHS : (BOTTOM[role] || BOTTOM.default)).filter((p) => allowed.includes(p));
  const flat = groups.flatMap((g) => g.items);
  // Phone bar on the Inventory side gets a round + in the middle that opens Add Item directly.
  const showAddFab = canSwitch && side === 'inventory' && allowed.includes('/inventory') && can('add');
  // With the switch, the sidebar only lists the chosen side (plus shared admin screens).
  const shownGroups = canSwitch
    ? groups.map((g) => ({ ...g, items: g.items.filter((i) => i.area === side || i.area === 'both') })).filter((g) => g.items.length)
    : groups;

  return (
    <div className={`app-layout ${collapsed ? 'collapsed' : ''}`}>
      {mobileMenuOpen && <div className="sidebar-overlay" onClick={() => setMobileMenuOpen(false)} />}
      <aside className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-logo">
          <div className="sidebar-brand" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <img src={LOGO_PATH} alt="" />
            {!collapsed && <div style={{ flex: 1, minWidth: 0 }}><b>{COLLEGE_NAME}</b><small>{COLLEGE_SUB}</small></div>}
            {!collapsed && <button className="icon-btn collapse-toggle-btn desktop-only" onClick={() => setSidebarCollapsed(true)} title="Collapse sidebar" aria-label="Collapse sidebar"><Icon name="chevL" size={16} /></button>}
          </div>
          {collapsed && <button className="icon-btn collapse-toggle-btn" onClick={() => setSidebarCollapsed(false)} title="Expand sidebar" aria-label="Expand sidebar" style={{ margin: '8px auto 0' }}><Icon name="chevR" size={16} /></button>}
          {canSwitch && !collapsed && <AreaSwitch side={side} onPick={switchTo} t={t} />}
        </div>

        <nav className="nav-section" aria-label="Main">
          {shownGroups.map((g) => (
            <div key={g.group}>
              <div className="nav-label">{t(g.group)}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={collapsed ? t(i.key) : undefined}>
                  <span className="icon"><Icon name={i.icon} size={18} /></span>
                  <span>{t(i.key)}</span>
                  {i.badge && badgeOf(i) > 0 && <span className="nav-badge">{badgeOf(i) > 99 ? '99+' : badgeOf(i)}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {isDemoActive && !collapsed && <button className="ui-btn ui-btn-sm" style={{ width: '100%', marginBottom: 8 }} onClick={handleResetDemo}>Reset demo data</button>}
          {!collapsed && <InstallButton className="ui-btn ui-btn-primary" style={{ width: '100%', marginBottom: 8 }} />}
          <div className="sidebar-tools" style={{ gap: 8, marginBottom: 10, justifyContent: 'space-between', alignItems: 'center' }}>
            <button className="lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Switch language">{t('lang.switch')}</button>
            <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme" title="Toggle theme"><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} /></button>
          </div>
          <div className="user-card">
            <div className="user-avatar" style={{ background: `color-mix(in srgb, ${roleColors[role] || 'var(--text3)'} 18%, transparent)`, color: roleColors[role] || 'var(--text3)' }}>{initials}</div>
            {!collapsed && <div className="user-info"><div style={{ fontSize: 13, fontWeight: 600 }}>{user?.name}</div><div style={{ fontSize: 11, color: roleColors[role], textTransform: 'capitalize' }}>{role?.replace('_', ' ')}</div></div>}
            <button className="icon-btn" onClick={handleLogout} title="Sign out" aria-label="Sign out"><Icon name="logout" size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          {/* phone */}
          <button className="icon-btn mobile-only" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Icon name="menu" size={20} /></button>
          <div className="mobile-only" style={{ flex: 1, justifyContent: 'center', minWidth: 0 }}>
            {canSwitch ? <AreaSwitch side={side} onPick={switchTo} t={t} /> : (
              <strong style={{ fontFamily: 'var(--font-heading)', fontSize: 16, color: 'var(--text)' }}>{t(flat.find((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to)))?.key || 'nav.today')}</strong>
            )}
          </div>
          {askReady
            ? <button className="icon-btn mobile-only" onClick={() => window.dispatchEvent(new Event('nirvahana:ask'))} aria-label="Ask Nirvahana" title="Ask Nirvahana"><Icon name="sparkle" size={20} /></button>
            : <button className="lang-btn mobile-only" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Switch language">{t('lang.switch')}</button>}

          {/* desktop */}
          <button type="button" className="topbar-search desktop-only" onClick={() => setCmdOpen(true)} aria-label="Search (Ctrl K)">
            <Icon name="search" size={17} /><span>Search items, staff, orders…</span><kbd>Ctrl K</kbd>
          </button>
          <div className="topbar-spacer desktop-only" />
          <button className="lang-btn desktop-only" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Switch language" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="languages" size={16} />{t('lang.switch')}</button>
          <button className="icon-btn desktop-only" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme" title="Toggle theme"><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} /></button>
          {(() => { // the bell opens this side's notifications: Alerts for inventory, Inbox for the mess
            const to = side === 'inventory' && allowed.includes('/alerts') ? '/alerts' : allowed.includes('/inbox') ? '/inbox' : null;
            if (!to) return null;
            const n = to === '/alerts' ? alertCount : unread; const label = to === '/alerts' ? 'Alerts' : 'Inbox';
            return (
              <button className="icon-btn desktop-only" onClick={() => navigate(to)} aria-label={n ? `${label}, ${n} new` : label} title={label}>
                <Icon name="bell" size={18} />{n > 0 && <span className="dot" />}
              </button>
            );
          })()}
        </header>
        {isDemoActive && <div className="ui-banner warn" style={{ margin: '12px 16px 0' }}><Icon name="alert" size={16} /><div>Demo mode: data is stored in this browser only. Sign in to use the live system.</div></div>}
        {!online && <div className="ui-banner warn" role="status" style={{ margin: '12px 16px 0' }}><Icon name="wifi" size={18} /><div>{t(role === 'mess_staff' || ['/quick-entry', '/order-request'].includes(location.pathname) ? 'net.offKitchen' : 'net.off')}</div></div>}
        <Outlet />
      </main>

      {bottomPaths.length > 0 && (
        <nav className="bottom-nav" aria-label="Quick navigation">
          {bottomPaths.map((p, idx) => { const i = flat.find((x) => x.to === p); return (
            <Fragment key={p}>
            {showAddFab && idx === Math.floor(bottomPaths.length / 2) && (
              <button type="button" className="bottom-nav-add" onClick={() => navigate('/inventory?action=add')} aria-label="Add new item" title="Add new item">
                <Icon name="plus" size={26} />
              </button>
            )}
            <NavLink to={p} end={i.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {({ isActive }) => (<>
                <Icon name={i.icon} size={26} filled={isActive} />
                <span className="sr-label">{t(i.key)}</span>
                {i.badge && badgeOf(i) > 0 && <span className="nav-badge" aria-hidden="true">{badgeOf(i) > 99 ? '99+' : badgeOf(i)}</span>}
              </>)}
            </NavLink>
            </Fragment>
          ); })}
        </nav>
      )}
      <CommandPalette isOpen={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}

// Inventory | Mess switch: in the sidebar on desktop, in the top bar on phones.
function AreaSwitch({ side, onPick, t }) {
  return (
    <div className="side-switch" role="tablist" aria-label="Switch area">
      {['inventory', 'mess'].map((k) => (
        <button key={k} type="button" role="tab" aria-selected={side === k} className={side === k ? 'on' : ''} onClick={() => onPick(k)}>
          <Icon name={k === 'inventory' ? 'box' : 'utensils'} size={15} />{t(`nav.${k}`)}
        </button>
      ))}
    </div>
  );
}
