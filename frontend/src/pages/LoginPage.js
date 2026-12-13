import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authAPI } from '../api';
import { COLLEGE_NAME, COLLEGE_SUB, LOGO_PATH } from '../config/logo';
import { useLang } from '../i18n';
import { Icon } from '../components/ui';
import InstallButton from '../components/InstallButton';
import { useCanInstall } from '../utils/install';

/*
  Sign in · sliding panel.
  A glass card with a picture panel that slides across it. Side A = sign in (or request access),
  side B = forgot password with a WhatsApp code. On phones the picture becomes a top band and a
  two-option switch flips the form sideways.
*/

// Same rule the server enforces (backend utils/validation isStrongPassword), checked here so people see it before sending.
const isStrongPassword = (p) => typeof p === 'string' && p.length >= 10 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);

const TEXT = {
  en: {
    hello: 'Hello there', helloSub: "Forgot your password? We'll send a 6-digit code to your WhatsApp.",
    welcome: 'Welcome back', welcomeSub: 'Remembered it? Go back and sign in with your password.',
    resetPill: 'Reset password', signinPill: 'Sign in',
    signIn: 'Sign in', signInLead: 'Stock, mess and staff in one place.', signingIn: 'Signing in…',
    email: 'Email', password: 'Password', forgot: 'Forgot?', show: 'Show', hide: 'Hide',
    demo: 'Try the demo', newHere: 'New here?', requestAccess: 'Request access',
    request: 'Request access', requestLead: 'An admin approves new accounts.', name: 'Full name',
    confirm: 'Confirm password', sendRequest: 'Send request', sending: 'Sending…', haveAccount: 'Already have an account?',
    reset: 'Reset password', resetLead: 'We will send a 6-digit code to the WhatsApp number on your account.',
    who: 'Email or WhatsApp number', sendCode: 'Send code on WhatsApp', sendingCode: 'Sending code…',
    noWa: 'No WhatsApp number on your account? Send the request anyway: your admin is told and can set a new password for you.',
    code: '6-digit code', codeLead: 'Enter the code we sent on WhatsApp.', newPw: 'New password', pwRule: 'At least 10 characters with upper case, lower case, a number and a symbol.',
    setPw: 'Set new password', changing: 'Changing…', again: 'Send code again', againIn: (n) => `Send again in ${n}s`, change: 'Use a different number or email',
    mismatch: 'Passwords do not match', tabSignIn: 'Sign in', tabForgot: 'Forgot password', bandSub: 'Sign in to run the day', bandSubB: "We'll get you in with a WhatsApp code"
  },
  te: {
    hello: 'నమస్కారం', helloSub: 'పాస్‌వర్డ్ మర్చిపోయారా? మీ వాట్సాప్‌కు 6 అంకెల కోడ్ పంపుతాం.',
    welcome: 'మళ్ళీ స్వాగతం', welcomeSub: 'గుర్తొచ్చిందా? పాస్‌వర్డ్‌తో లాగిన్ అవ్వండి.',
    resetPill: 'పాస్‌వర్డ్ మార్చండి', signinPill: 'లాగిన్',
    signIn: 'లాగిన్', signInLead: 'స్టాక్, మెస్, సిబ్బంది అన్నీ ఒకే చోట.', signingIn: 'లాగిన్ అవుతోంది…',
    email: 'ఇమెయిల్', password: 'పాస్‌వర్డ్', forgot: 'మర్చిపోయారా?', show: 'చూపించు', hide: 'దాచు',
    demo: 'డెమో చూడండి', newHere: 'కొత్తవారా?', requestAccess: 'అనుమతి అడగండి',
    request: 'అనుమతి అడగండి', requestLead: 'కొత్త ఖాతాలను అడ్మిన్ ఆమోదిస్తారు.', name: 'పూర్తి పేరు',
    confirm: 'పాస్‌వర్డ్ మళ్ళీ', sendRequest: 'అభ్యర్థన పంపండి', sending: 'పంపుతోంది…', haveAccount: 'ఇప్పటికే ఖాతా ఉందా?',
    reset: 'పాస్‌వర్డ్ మార్చండి', resetLead: 'మీ ఖాతాలోని వాట్సాప్ నంబర్‌కు 6 అంకెల కోడ్ పంపుతాం.',
    who: 'ఇమెయిల్ లేదా వాట్సాప్ నంబర్', sendCode: 'వాట్సాప్‌లో కోడ్ పంపండి', sendingCode: 'కోడ్ పంపుతోంది…',
    noWa: 'మీ ఖాతాలో వాట్సాప్ నంబర్ లేదా? అయినా పంపండి: అడ్మిన్‌కు తెలుస్తుంది, వారు కొత్త పాస్‌వర్డ్ పెడతారు.',
    code: '6 అంకెల కోడ్', codeLead: 'వాట్సాప్‌లో వచ్చిన కోడ్ ఇవ్వండి.', newPw: 'కొత్త పాస్‌వర్డ్', pwRule: 'కనీసం 10 అక్షరాలు: పెద్ద, చిన్న అక్షరం, అంకె, గుర్తు.',
    setPw: 'కొత్త పాస్‌వర్డ్ పెట్టండి', changing: 'మారుస్తోంది…', again: 'కోడ్ మళ్ళీ పంపండి', againIn: (n) => `${n} సె. తర్వాత మళ్ళీ`, change: 'వేరే నంబర్ / ఇమెయిల్',
    mismatch: 'పాస్‌వర్డ్‌లు సరిపోలలేదు', tabSignIn: 'లాగిన్', tabForgot: 'పాస్‌వర్డ్ మర్చిపోయాను', bandSub: 'లాగిన్ అయి రోజు మొదలుపెట్టండి', bandSubB: 'వాట్సాప్ కోడ్‌తో లోపలికి రండి'
  }
};

export default function LoginPage() {
  const { lang, setLang, t: tr } = useLang();
  const T = TEXT[lang] || TEXT.en;
  const [side, setSide] = useState('signin');         // 'signin' | 'forgot' → which way the panel sits
  const [signinMode, setSigninMode] = useState('login'); // side A: 'login' | 'register'

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Password reset (WhatsApp code): step 1 = who are you, step 2 = code + new password
  const [forgotLogin, setForgotLogin] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resendIn, setResendIn] = useState(0);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const { login, loginDemo } = useAuth();
  const canInstall = useCanInstall();
  const navigate = useNavigate();

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const clearMsgs = () => { setError(''); setNotice(''); };
  const goForgot = () => { clearMsgs(); if (!forgotLogin && email) setForgotLogin(email); setSide('forgot'); };
  const goSignIn = () => { clearMsgs(); setSide('signin'); setSigninMode('login'); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    clearMsgs();
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    clearMsgs();
    if (!isStrongPassword(regPassword)) { setError(T.pwRule); return; }
    if (regPassword !== regConfirmPassword) { setError(T.mismatch); return; }
    setLoading(true);
    try {
      const res = await authAPI.register({ name: regName, email: regEmail, password: regPassword });
      setNotice(res.data.message || 'Request sent. An admin will approve your account.');
      setSigninMode('login');
      setRegName(''); setRegEmail(''); setRegPassword(''); setRegConfirmPassword('');
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const sendResetCode = async (e) => {
    e?.preventDefault();
    clearMsgs();
    setLoading(true);
    try {
      const res = await authAPI.forgotPassword(forgotLogin.trim());
      setNotice(res.data.message);
      setCodeSent(true);
      setResendIn(60);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send the code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    clearMsgs();
    if (!isStrongPassword(newPassword)) { setError(T.pwRule); return; }
    if (newPassword !== confirmNewPassword) { setError(T.mismatch); return; }
    setLoading(true);
    try {
      const res = await authAPI.resetPassword(forgotLogin.trim(), resetCode, newPassword);
      if (forgotLogin.includes('@')) setEmail(forgotLogin.trim());
      setResetCode(''); setNewPassword(''); setConfirmNewPassword(''); setCodeSent(false);
      setSide('signin'); setSigninMode('login');
      setNotice(res.data.message || 'Password changed. You can sign in now.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not change the password.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = () => { loginDemo(); navigate('/'); };

  const brandName = COLLEGE_NAME || 'Nirvahana';
  const flip = side === 'forgot';
  const msg = (forSide) => side === forSide && (
    <>
      {error && <div className="auth-msg bad" role="alert"><Icon name="alert" size={16} />{error}</div>}
      {notice && <div className="auth-msg ok" role="status"><Icon name="check" size={16} />{notice}</div>}
    </>
  );
  const Brand = () => (
    <div className="auth-brand"><img src={LOGO_PATH} alt="" /><div><b>{brandName}</b><small>{COLLEGE_SUB}</small></div></div>
  );

  return (
    <div className="auth-page" lang={lang === 'te' ? 'te' : 'en'}>
      <div className="auth-lang"><button type="button" className="lang-btn" onClick={() => setLang(lang === 'en' ? 'te' : 'en')} aria-label="Switch language">{tr('lang.switch')}</button></div>

      <div className={`auth ${flip ? 'flip' : ''}`}>
        <div className="auth-scene" aria-hidden="true"><DuskScene /></div>

        {/* phone band title */}
        <div className="auth-mobile-title">
          <h2>{flip ? T.welcome : T.hello}</h2>
          <p>{flip ? T.bandSubB : T.bandSub}</p>
        </div>

        {/* desktop panel faces */}
        <div className="auth-hero a" aria-hidden={flip}>
          <h2>{T.hello}</h2>
          <p>{T.helloSub}</p>
          {lang === 'en' && <p className="te" lang="te">{TEXT.te.helloSub}</p>}
          <button type="button" className="auth-pill" onClick={goForgot} tabIndex={flip ? -1 : 0}><Icon name="chat" size={16} />{T.resetPill}</button>
        </div>
        <div className="auth-hero b" aria-hidden={!flip}>
          <h2>{T.welcome}</h2>
          <p>{T.welcomeSub}</p>
          {lang === 'en' && <p className="te" lang="te">{TEXT.te.welcomeSub}</p>}
          <button type="button" className="auth-pill" onClick={goSignIn} tabIndex={flip ? 0 : -1}><Icon name="arrowL" size={16} />{T.signinPill}</button>
        </div>

        <div className="auth-sheet">
          <div className="auth-mobile-switch" role="tablist" aria-label="Sign in or reset password">
            <button type="button" role="tab" aria-selected={!flip} className={!flip ? 'on' : ''} onClick={goSignIn}>{T.tabSignIn}</button>
            <button type="button" role="tab" aria-selected={flip} className={flip ? 'on' : ''} onClick={goForgot}>{T.tabForgot}</button>
          </div>

          <div className="auth-track">
            {/* ── Side A: sign in / request access ── */}
            <section className="auth-face a" aria-hidden={flip}>
              <Brand />
              {signinMode === 'login' ? (
                <>
                  <h1>{T.signIn}</h1>
                  <p className="lead">{T.signInLead}</p>
                  {msg('signin')}
                  <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
                    <div className="auth-field">
                      <label htmlFor="si-email">{T.email}</label>
                      <div className="auth-box"><Icon name="mail" size={18} />
                        <input id="si-email" type="email" autoComplete="username" placeholder="you@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} required />
                      </div>
                    </div>
                    <div className="auth-field">
                      <label htmlFor="si-pw">{T.password}<button type="button" className="auth-link" onClick={goForgot}>{T.forgot}</button></label>
                      <div className="auth-box"><Icon name="lock" size={18} />
                        <input id="si-pw" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ paddingRight: 76 }} />
                        <button type="button" className="end" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw}>{showPw ? T.hide : T.show}</button>
                      </div>
                    </div>
                    <button type="submit" className="auth-go" disabled={loading}>{loading ? T.signingIn : <>{T.signIn}<Icon name="arrowR" size={18} /></>}</button>
                  </form>
                  {/* Where the app can be installed, that is the big button and the demo becomes a link below */}
                  {canInstall
                    ? <InstallButton className="auth-alt auth-install" size={22} />
                    : <><div className="auth-or">or</div><button type="button" className="auth-alt" onClick={handleDemoLogin}><Icon name="sparkle" size={18} />{T.demo}</button></>}
                  <div className="auth-foot">{T.newHere}<button type="button" className="auth-link" onClick={() => { clearMsgs(); setSigninMode('register'); }}>{T.requestAccess}</button>{canInstall && <><span aria-hidden>·</span><button type="button" className="auth-link" onClick={handleDemoLogin}>{T.demo}</button></>}</div>
                </>
              ) : (
                <>
                  <h1>{T.request}</h1>
                  <p className="lead">{T.requestLead}</p>
                  {msg('signin')}
                  <form onSubmit={handleRegister} style={{ display: 'grid', gap: 12 }}>
                    <div className="auth-field"><label htmlFor="rg-name">{T.name}</label>
                      <div className="auth-box"><Icon name="user" size={18} /><input id="rg-name" type="text" autoComplete="name" value={regName} onChange={(e) => setRegName(e.target.value)} required /></div></div>
                    <div className="auth-field"><label htmlFor="rg-email">{T.email}</label>
                      <div className="auth-box"><Icon name="mail" size={18} /><input id="rg-email" type="email" autoComplete="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required /></div></div>
                    <div className="auth-field"><label htmlFor="rg-pw">{T.password}</label>
                      <div className="auth-box"><Icon name="lock" size={18} /><input id="rg-pw" type="password" autoComplete="new-password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required minLength={10} /></div></div>
                    <div className="auth-field"><label htmlFor="rg-pw2">{T.confirm}</label>
                      <div className="auth-box"><Icon name="lock" size={18} /><input id="rg-pw2" type="password" autoComplete="new-password" value={regConfirmPassword} onChange={(e) => setRegConfirmPassword(e.target.value)} required /></div></div>
                    <button type="submit" className="auth-go" disabled={loading}>{loading ? T.sending : T.sendRequest}</button>
                  </form>
                  <div className="auth-foot">{T.haveAccount}<button type="button" className="auth-link" onClick={() => { clearMsgs(); setSigninMode('login'); }}>{T.signIn}</button></div>
                </>
              )}
            </section>

            {/* ── Side B: forgot password (WhatsApp code) ── */}
            <section className="auth-face b" aria-hidden={!flip}>
              {!codeSent && <Brand />}
              <h1>{T.reset}</h1>
              {!codeSent ? (
                <>
                  <p className="lead">{T.resetLead}</p>
                  {msg('forgot')}
                  <form onSubmit={sendResetCode} style={{ display: 'grid', gap: 14 }}>
                    <div className="auth-field"><label htmlFor="fp-who">{T.who}</label>
                      <div className="auth-box"><Icon name="chat" size={18} />
                        <input id="fp-who" type="text" autoComplete="username" placeholder="you@college.edu / 98xxxxxxxx" value={forgotLogin} onChange={(e) => setForgotLogin(e.target.value)} required />
                      </div></div>
                    <button type="submit" className="auth-go wa" disabled={loading || !forgotLogin.trim()}>{loading ? T.sendingCode : <><Icon name="chat" size={18} />{T.sendCode}</>}</button>
                  </form>
                  <p className="auth-hint">{T.noWa}</p>
                </>
              ) : (
                <>
                  <p className="lead">{T.codeLead}</p>
                  {msg('forgot')}
                  <form onSubmit={handleResetPassword} style={{ display: 'grid', gap: 12 }}>
                    <div className="auth-field">
                      <label htmlFor="fp-code">{T.code}
                        <button type="button" className="auth-link" onClick={sendResetCode} disabled={resendIn > 0 || loading}>{resendIn > 0 ? T.againIn(resendIn) : T.again}</button>
                      </label>
                      <div className="auth-box auth-code">
                        <input id="fp-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="••••••"
                          value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required autoFocus />
                      </div>
                    </div>
                    <div className="auth-field"><label htmlFor="fp-pw">{T.newPw}</label>
                      <div className="auth-box"><Icon name="lock" size={18} /><input id="fp-pw" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={10} /></div>
                      <span className="auth-hint">{T.pwRule}</span></div>
                    <div className="auth-field"><label htmlFor="fp-pw2">{T.confirm}</label>
                      <div className="auth-box"><Icon name="lock" size={18} /><input id="fp-pw2" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} required /></div></div>
                    <button type="submit" className="auth-go wa" disabled={loading || resetCode.length !== 6}>{loading ? T.changing : <><Icon name="check" size={18} />{T.setPw}</>}</button>
                  </form>
                  <button type="button" className="auth-link muted" onClick={() => { clearMsgs(); setCodeSent(false); }}>{T.change}</button>
                </>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

// Original illustration: misty mountain ridges at dusk in the logo's orange (no photo to download).
function DuskScene() {
  return (
    <svg viewBox="0 0 440 600" preserveAspectRatio="xMidYMid slice" role="presentation">
      <defs>
        <linearGradient id="dusk-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0F172A" /><stop offset=".38" stopColor="#3B2A3A" /><stop offset=".58" stopColor="#B4532A" /><stop offset=".7" stopColor="#F0A26B" /><stop offset="1" stopColor="#F6D3B5" />
        </linearGradient>
        <radialGradient id="dusk-sun" cx=".62" cy=".6" r=".45"><stop offset="0" stopColor="#FFE2B8" stopOpacity=".95" /><stop offset=".35" stopColor="#F59E0B" stopOpacity=".35" /><stop offset="1" stopColor="#F59E0B" stopOpacity="0" /></radialGradient>
        <linearGradient id="dusk-mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#FDE8D7" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <filter id="dusk-soft"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <rect width="440" height="600" fill="url(#dusk-sky)" />
      <rect width="440" height="600" fill="url(#dusk-sun)" />
      <path d="M0 350 L40 320 70 332 110 290 150 316 190 278 230 310 270 282 320 320 360 296 400 320 440 304 V600 H0Z" fill="#8E5A52" opacity=".55" />
      <rect y="320" width="440" height="60" fill="url(#dusk-mist)" filter="url(#dusk-soft)" />
      <path d="M0 392 L50 350 90 370 140 320 180 356 220 332 260 364 300 338 350 372 400 342 440 362 V600 H0Z" fill="#5E3E44" opacity=".8" />
      <rect y="370" width="440" height="56" fill="url(#dusk-mist)" filter="url(#dusk-soft)" opacity=".8" />
      <path d="M0 440 L60 390 100 412 150 372 200 416 250 386 300 424 350 392 400 418 440 400 V600 H0Z" fill="#3A2C36" />
      <rect y="420" width="440" height="50" fill="url(#dusk-mist)" filter="url(#dusk-soft)" opacity=".6" />
      <path d="M0 490 L70 448 120 472 180 434 240 478 300 450 360 482 440 454 V600 H0Z" fill="#241D28" />
      <path d="M0 550 L90 516 160 536 240 508 320 540 380 522 440 536 V600 H0Z" fill="#15121A" />
      <g fill="#FFF7ED" opacity=".7"><circle cx="60" cy="60" r="1" /><circle cx="130" cy="38" r=".8" /><circle cx="210" cy="84" r="1.1" /><circle cx="300" cy="44" r=".7" /><circle cx="380" cy="92" r="1" /><circle cx="350" cy="20" r=".8" /><circle cx="30" cy="130" r=".7" /></g>
    </svg>
  );
}
