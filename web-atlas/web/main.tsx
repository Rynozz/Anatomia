import React from 'react';
import {createRoot} from 'react-dom/client';
import Home from '../app/page';
import '../app/globals.css';

async function clearAndReload() {
  try { localStorage.clear(); } catch {}
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch {}
  window.location.reload();
}

function showFatalOverlay(title: string, detail: string) {
  let el = document.getElementById('atlas-fatal-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'atlas-fatal-overlay';
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#120508;color:#ff6b6b;padding:20px;overflow:auto;font-family:monospace;font-size:13px;line-height:1.45;';
    document.body.appendChild(el);
  }
  el.innerHTML = '';
  const h = document.createElement('h2');
  h.textContent = title;
  h.style.cssText = 'margin:0 0 10px;font-size:16px;color:#fff;';
  const pre = document.createElement('pre');
  pre.textContent = detail;
  pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;background:#1e0a0f;padding:12px;border-radius:8px;border:1px solid #ff4d4f;color:#ffd6d6;';
  const btn = document.createElement('button');
  btn.textContent = 'Clear Saved Data & Reload';
  btn.style.cssText = 'margin-top:14px;padding:10px 16px;background:#ef4444;color:#fff;border:none;border-radius:6px;font-weight:700;font-size:14px;';
  btn.onclick = () => { void clearAndReload(); };
  el.appendChild(h); el.appendChild(pre); el.appendChild(btn);
}

window.addEventListener('error', (e) => {
  showFatalOverlay('Window Error', `${e.message}\n${e.filename}:${e.lineno}:${e.colno}\n\n${e.error?.stack || ''}`);
});

window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  showFatalOverlay('Unhandled Rejection', r instanceof Error ? `${r.message}\n\n${r.stack || ''}` : String(r));
});

class ErrorBoundary extends React.Component<{children: React.ReactNode}, {error: Error | null; info: string}> {
  state: {error: Error | null; info: string} = {error: null, info: ''};
  static getDerivedStateFromError(error: Error) { return {error}; }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({info: info.componentStack || ''});
    console.error('Anatomia Crash:', error, info);
  }
  render() {
    if (this.state.error) {
      const err = this.state.error;
      return (
        <div style={{position:'fixed',inset:0,zIndex:2147483647,background:'#120508',color:'#ff6b6b',padding:20,overflow:'auto',fontFamily:'monospace',fontSize:13,lineHeight:1.45}}>
          <h2 style={{margin:'0 0 10px',fontSize:16,color:'#fff'}}>Anatomia Runtime Error</h2>
          <pre style={{whiteSpace:'pre-wrap',wordBreak:'break-word',background:'#1e0a0f',padding:12,borderRadius:8,border:'1px solid #ff4d4f',color:'#ffd6d6'}}>
            {err.name}: {err.message}{'\n\n'}{err.stack}{'\n'}{this.state.info}
          </pre>
          <button
            style={{marginTop:14,padding:'10px 16px',background:'#ef4444',color:'#fff',border:'none',borderRadius:6,fontWeight:700,fontSize:14}}
            onClick={() => { void clearAndReload(); }}
          >
            Clear Saved Data & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Home/>
  </ErrorBoundary>
);
