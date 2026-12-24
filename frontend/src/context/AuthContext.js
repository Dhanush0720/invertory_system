import { createContext, useContext, useState, useEffect } from 'react';
import { authAPI } from '../api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const u = localStorage.getItem('user');
    return u ? JSON.parse(u) : null;
  });
  const [loading, setLoading] = useState(false);

  // The saved role is only a copy and can be edited in the browser, so ask the server who this really is.
  // No answer (offline) keeps the copy: kitchen staff must be able to open the app without internet.
  useEffect(() => {
    if (!localStorage.getItem('token') || localStorage.getItem('isDemo') === 'true') return;
    authAPI.me().then(({ data: { user: u } }) => {
      const fresh = { id: u._id, name: u.name, email: u.email, role: u.role };
      localStorage.setItem('user', JSON.stringify(fresh));
      setUser(fresh);
    }).catch(() => {});
  }, []);

  const login = async (email, password) => {
    const res = await authAPI.login({ email, password });
    const { token, user } = res.data;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    setUser(user);
    return user;
  };

  const loginDemo = () => {
    localStorage.setItem('isDemo', 'true');
    const demoUser = {
      id: 'demo-user-id',
      name: 'Guest Explorer',
      email: 'guest@demo.com',
      role: 'admin',
    };
    localStorage.setItem('token', 'mock-demo-token');
    localStorage.setItem('user', JSON.stringify(demoUser));
    setUser(demoUser);
    return demoUser;
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('isDemo');
    setUser(null);
  };

  const can = (action) => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (user.role === 'staff') return ['view', 'add', 'distribute'].includes(action);
    if (user.role === 'mess') return ['view', 'add', 'edit', 'delete', 'manage_menu'].includes(action);
    if (user.role === 'mess_staff') return ['view', 'add', 'edit'].includes(action);
    if (user.role === 'viewer') return action === 'view';
    return false;
  };

  return (
    <AuthContext.Provider value={{ user, login, loginDemo, logout, can, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
