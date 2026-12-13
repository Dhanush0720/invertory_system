import React, { Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import PageErrorBoundary, { lazyWithReload as lazy } from './components/PageErrorBoundary';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LangProvider } from './i18n';
import { ToastProvider } from './components/ui';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage'; // Keep login eager — users hit this first

// Lazy-load all authenticated pages: keeps the first load small
const TodayPage        = lazy(() => import('./pages/TodayPage'));
const Dashboard        = lazy(() => import('./pages/Dashboard'));
const InventoryPage    = lazy(() => import('./pages/InventoryPage'));
const DistributionsPage = lazy(() => import('./pages/DistributionsPage'));
const UsersPage        = lazy(() => import('./pages/UsersPage'));
const MasterDataPage   = lazy(() => import('./pages/MasterDataPage'));
const AuditLogsPage    = lazy(() => import('./pages/AuditLogsPage'));
const MessPage         = lazy(() => import('./pages/MessPage'));
const StaffPage        = lazy(() => import('./pages/StaffPage'));
const OrdersPage       = lazy(() => import('./pages/OrdersPage'));
const InboxPage        = lazy(() => import('./pages/InboxPage'));
const QuickEntryPage   = lazy(() => import('./pages/QuickEntryPage'));
const OrderRequestPage = lazy(() => import('./pages/OrderRequestPage'));
const StockCountPage   = lazy(() => import('./pages/StockCountPage'));
const AlertsPage       = lazy(() => import('./pages/AlertsPage'));

function PageLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 300, flexDirection: 'column', gap: 16 }}>
      <div style={{ width: 36, height: 36, border: '3px solid var(--border)', borderTopColor: 'var(--accent)', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
      <p style={{ color: 'var(--text2)', fontSize: 13 }}>Loading…</p>
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  );
}

const PrivateRoute = ({ children, adminOnly }) => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" />;
  return children;
};

function SafePage({ children }) {
  const { pathname } = useLocation();
  return <PageErrorBoundary resetKey={pathname}><Suspense fallback={<PageLoader />}>{children}</Suspense></PageErrorBoundary>;
}
const page = (Component, props = {}) => <SafePage><Component {...props} /></SafePage>;
const adminPage = (Component) => <PrivateRoute adminOnly>{page(Component)}</PrivateRoute>;

function App() {
  return (
    <LangProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/reset-password/:token" element={<Navigate to="/login" replace />} />
              <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
                <Route index element={page(TodayPage)} />
                <Route path="dashboard" element={page(Dashboard)} />
                <Route path="staff" element={page(StaffPage)} />
                <Route path="orders" element={page(OrdersPage)} />
                <Route path="inbox" element={page(InboxPage)} />
                <Route path="quick-entry" element={page(QuickEntryPage)} />
                <Route path="order-request" element={page(OrderRequestPage)} />
                <Route path="stock-count" element={page(StockCountPage)} />
                <Route path="inventory" element={page(InventoryPage)} />
                <Route path="distributions" element={page(DistributionsPage)} />
                <Route path="alerts" element={page(AlertsPage)} />
                <Route path="mess" element={page(MessPage)} />
                <Route path="users" element={adminPage(UsersPage)} />
                <Route path="master" element={adminPage(MasterDataPage)} />
                <Route path="audit-logs" element={adminPage(AuditLogsPage)} />
              </Route>
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </LangProvider>
  );
}

export default App;
