import React, { lazy } from 'react';
import { Icon } from './ui';

// After a new deploy, a phone that still has the old app open asks for page files that no longer exist
// (ChunkLoadError) and the screen went blank. Reload once to pick up the new version; the flag stops a reload loop.
const RELOAD_FLAG = 'chunkReloadAt';
const isChunkError = (e) => /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|importing a module script failed/i.test(`${e?.name} ${e?.message}`);

export function lazyWithReload(importer) {
  return lazy(() => importer().then((m) => { sessionStorage.removeItem(RELOAD_FLAG); return m; }).catch((e) => {
    const last = Number(sessionStorage.getItem(RELOAD_FLAG) || 0);
    if (isChunkError(e) && navigator.onLine !== false && Date.now() - last > 30000) {
      sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
      window.location.reload();
      return new Promise(() => {}); // keep showing the loader until the reload happens
    }
    throw e;
  }));
}

// Anything that still fails shows a card with a big reload button instead of a black screen.
export default class PageErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Page crashed:', error, info?.componentStack); }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); } // navigating away clears it

  render() {
    if (!this.state.error) return this.props.children;
    const offline = navigator.onLine === false || isChunkError(this.state.error);
    return (
      <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div className="card" style={{ maxWidth: 380, width: '100%', textAlign: 'center', padding: 28, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          <div aria-hidden style={{ color: 'var(--text3)' }}><Icon name={offline ? 'wifi' : 'alert'} size={40} /></div>
          <h2 style={{ margin: 0, fontSize: 18 }}>{offline ? 'Could not load this page' : 'Something went wrong'}</h2>
          <p style={{ margin: 0, color: 'var(--text2)', fontSize: 14, lineHeight: 1.5 }}>
            {offline ? 'Check the internet connection and try again.' : 'Please reload. If it keeps happening, tell the admin.'}<br />
            <span lang="te">{offline ? 'ఇంటర్నెట్ చూసి మళ్ళీ ప్రయత్నించండి.' : 'దయచేసి మళ్ళీ లోడ్ చేయండి.'}</span>
          </p>
          <button className="ui-btn ui-btn-lg ui-btn-primary" style={{ width: '100%', minHeight: 52, fontSize: 16 }} onClick={() => window.location.reload()}>
            ↻ Reload · మళ్ళీ లోడ్
          </button>
        </div>
      </div>
    );
  }
}
