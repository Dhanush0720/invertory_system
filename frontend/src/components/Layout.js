import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { COLLEGE_NAME, COLLEGE_SUB, LOGO_PATH } from '../config/logo';
import { useState, useEffect, useMemo } from 'react';
import CommandPalette from './CommandPalette';
import { Icon } from './ui';
import { useLang } from '../i18n';
import { opsAPI } from '../api';

const OPS = ['admin', 'staff', 'mess', 'viewer'];
const NAV = [
  { group: 'nav.group.operations', items: [
    { to: '/', key: 'nav.today', icon: 'today', end: true, roles: OPS },
    { to: '/staff', key: 'nav.staff', icon: 'users', roles: OPS },
    { to: '/orders', key: 'nav.orders', icon: 'cart', roles: OPS },
    { to: '/inbox', key: 'nav.inbox', icon: 'inbox', badge: true, roles: OPS },
    { to: '/quick-entry', key: 'nav.quick', icon: 'bolt', roles: ['admin', 'staff', 'mess', 'mess_staff'] }
  ] },
  { group: 'nav.group.stock', items: [
    { to: '/mess', key: 'nav.mess', icon: 'utensils', roles: ['admin', 'staff', 'viewer', 'mess', 'mess_staff'] },
    { to: '/stock-count', key: 'nav.count', icon: 'clipboard', roles: ['admin', 'mess', 'mess_staff'] },
    { to: '/inventory', key: 'nav.inventory', icon: 'box', roles: ['admin', 'staff', 'viewer'] },
    { to: '/distributions', key: 'nav.distributions', icon: 'truck', roles: ['admin', 'staff', 'viewer'] },
    { to: '/dashboard', key: 'nav.analytics', icon: 'chart', roles: ['admin', 'staff', 'viewer'] }
  ] },
  { group: 'nav.group.admin', items: [
    { to: '/users', key: 'nav.users', icon: 'shield', roles: ['admin'] },
    { to: '/master', key: 'nav.master', icon: 'settings', roles: ['admin'] },
    { to: '/audit-logs', key: 'nav.audit', icon: 'clipboard', roles: ['admin'], hideInDemo: true }
  ] }
];
const BOTTOM = { mess_staff: ['/quick-entry', '/mess', '/stock-count'], default: ['/', '/staff', '/orders', '/quick-entry', '/inbox'] };

export default function Layout() {
  const { user, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(localStorage.getItem('sidebarCollapsed') === 'true');
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [unread, setUnread] = useState(0);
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
  useEffect(() => {
    const h = (e) => { e.preventDefault(); setDeferredPrompt(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  useEffect(() => { document.body.className = theme; localStorage.setItem('theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('sidebarCollapsed', sidebarCollapsed); }, [sidebarCollapsed]);
  useEffect(() => { setMobileMenuOpen(false); }, [location.pathname]);

  // Keep every role inside the screens it is allowed to see
  useEffect(() => {
    if (user && !allowed.includes(location.pathname)) navigate(role === 'mess_staff' ? '/quick-entry' : '/', { replace: true });
  }, [user, role, allowed, location.pathname, navigate]);

  // Unread inbox badge
  useEffect(() => {
    if (isDemoActive || !OPS.includes(role)) return undefined;
    let alive = true;
    const poll = () => opsAPI.inbox().then((r) => alive && setUnread(r.data.length)).catch(() => {});
    poll();
    const id = setInterval(poll, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [role, isDemoActive, location.pathname]);

  const isMobile = window.innerWidth <= 768;
  const collapsed = sidebarCollapsed && !isMobile;
  const handleLogout = () => { logout(); navigate('/login'); };
  const handleInstall = async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; setDeferredPrompt(null); };
  const handleResetDemo = () => {
    if (window.confirm('Reset all demo data in localStorage back to default values?')) {
      ['items', 'distributions', 'alerts', 'audit', 'vendors', 'departments', 'particulars', 'mess_items', 'mess_logs', 'mess_menu'].forEach((k) => localStorage.removeItem(`demo_${k}`));
      window.location.reload();
    }
  };
  const initials = user?.name?.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
  const roleColors = { admin: 'var(--accent)', staff: 'var(--info)', viewer: 'var(--purple)', mess: 'var(--accent)', mess_staff: '#ec4899' };
  const bottomPaths = (BOTTOM[role] || BOTTOM.default).filter((p) => allowed.includes(p));
  const flat = groups.flatMap((g) => g.items);

  return (
    <div className={`app-layout ${collapsed ? 'collapsed' : ''}`}>
      {mobileMenuOpen && <div className="sidebar-overlay" onClick={() => setMobileMenuOpen(false)} />}
      <aside className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-logo" style={{ display: 'flex', flexDirection: 'column', alignItems: collapsed ? 'center' : 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 12 }}>
            <img src={LOGO_PATH} alt="Logo" style={{ height: 36, width: 36, borderRadius: 8, objectFit: 'contain' }} />
            {!collapsed && <button className="icon-btn collapse-toggle-btn" onClick={() => setSidebarCollapsed(true)} title="Collapse sidebar" aria-label="Collapse sidebar"><Icon name="chevL" size={16} /></button>}
          </div>
          {collapsed ? (
            <button className="icon-btn collapse-toggle-btn" onClick={() => setSidebarCollapsed(false)} title="Expand sidebar" aria-label="Expand sidebar"><Icon name="chevR" size={16} /></button>
          ) : (<><h2>{COLLEGE_NAME}</h2><p className="sidebar-subtitle">{COLLEGE_SUB}</p></>)}
        </div>

        <nav className="nav-section" aria-label="Main">
          {groups.map((g) => (
            <div key={g.group}>
              <div className="nav-label">{t(g.group)}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={collapsed ? t(i.key) : undefined}>
                  <span className="icon"><Icon name={i.icon} size={18} /></span>
                  <span>{t(i.key)}</span>
                  {i.badge && unread > 0 && <span className="nav-badge">{unread > 99 ? '99+' : unread}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {isDemoActive && !collapsed && <button className="ui-btn ui-btn-sm" style={{ width: '100%', marginBottom: 8 }} onClick={handleResetDemo}>Reset demo data</button>}
          {deferredPrompt && !collapsed && <button className="ui-btn ui-btn-sm ui-btn-primary" style={{ width: '100%', marginBottom: 8 }} onClick={handleInstall}>Install app</button>}
          <div style={{ display: 'flex', gap: 8, marginBottom: 10, justifyContent: collapsed ? 'center' : 'space-between', alignItems: 'center' }}>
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
        <div className="topbar" style={{ alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
          <button className="icon-btn" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Icon name="menu" size={20} /></button>
          <strong style={{ fontFamily: 'var(--font-heading)', fontSize: 14 }}>{t(flat.find((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to)))?.key || 'nav.today')}</strong>
          <button className="lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')}>{t('lang.switch')}</button>
        </div>
        {isDemoActive && <div className="ui-banner warn" style={{ margin: '12px 16px 0' }}><Icon name="alert" size={16} /><div>Demo mode: data is stored in this browser only. Sign in to use the live system.</div></div>}
        <Outlet />
      </main>

      {bottomPaths.length > 0 && (
        <nav className="bottom-nav" aria-label="Quick navigation">
          {bottomPaths.map((p) => { const i = flat.find((x) => x.to === p); return (
            <NavLink key={p} to={p} end={i.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={i.icon} size={21} />{t(i.key)}
              {i.badge && unread > 0 && <span className="nav-badge">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          ); })}
        </nav>
      )}
      <CommandPalette isOpen={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
