import React from 'react';
import { cachedPhoto, PHOTO_PREFIX } from './staffPhoto.js';
import htm from 'htm';
import { STAT_C } from './data.js';

const h = htm.bind(React.createElement);
// A template with several top-level nodes becomes a fragment, so React does not ask for keys on static siblings.
export const html = (...args) => { const r = h(...args); return Array.isArray(r) ? React.createElement(React.Fragment, null, ...r) : r; };
export const first = e => e.name.split(' ')[0];
export const Switch = ({ on, set, label }) => html`<button type="button" className=${'sw' + (on ? ' on' : '')} role="switch" aria-checked=${on} aria-label=${label} onClick=${() => set(!on)}><i></i></button>`;

export function downloadCSV(name, rows) {
  const esc = v => {
    let text = String(v == null ? '' : v);
    if (typeof v === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const blob = new Blob([rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Icons ---------- */
// Local Lucide sprite shared by both app areas and standalone controls.
export const Icon = ({ n, s = 18 }) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><use href=${'/directory-icons-v1.svg#' + n}/></svg>`;

/* ---------- Portraits (illustrated placeholders until real photos are uploaded) ---------- */
const SKIN = ['#F2CDAA','#E4B38C','#C98E62','#A9703F','#8B5A36','#6C422A'];
const HAIR = ['#17110D','#2A1C13','#3D2A1A','#5A3F28','#1C1C20','#7B7B82'];
const BGS = [['#2E3858','#141A2E'],['#4D2C1B','#1F120B'],['#2D3E3E','#121B1C'],['#3D2E49','#1A1222'],['#43392B','#1C1810'],['#303E2D','#131A12'],['#402C35','#1B1115'],['#2C3242','#12151C']];
const TOPS = ['#0E3594','#2B3140','#E8E4DC','#FF9F0A','#1E5E52','#3C2F4D','#47506A','#7A2E3A'];
let portraitId = 0;
function StoredPortrait({ e }) {
  const [loaded, setLoaded] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    import('./auth.js').then(({ supabase }) => cachedPhoto(supabase, e.photo))
      .then(url => { if (active) setLoaded({ ref: e.photo, url }); }).catch(() => {});
    return () => { active = false; };
  }, [e.photo]);
  return html`<${Portrait} e=${{ ...e, photo: loaded?.ref === e.photo ? loaded.url : '' }}/>`;
}
export function Portrait({ e }) {
  if (e.photo?.startsWith(PHOTO_PREFIX)) return html`<${StoredPortrait} e=${e}/>`;
  if (e.photo) return html`<img src=${e.photo} alt=${'Photo of ' + e.name} style=${{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}/>`;
  const n = e.n, skin = SKIN[(n*5)%6], hc = HAIR[(n*7 + (n>20?1:0))%6], b = (n*3)%8, top = TOPS[(n*5+2)%8];
  const style = (e.g === 'f' ? ['long','bun','bob','long','curly'] : ['short','curly','crop','short','short'])[(n*3)%5];
  const beard = e.g === 'm' && n % 3 === 0, glasses = n % 4 === 1;
  const back = style === 'long' ? html`<path d="M30 56C28 28 72 28 70 56L73 102C60 106 40 106 27 102Z" fill=${hc}/>`
    : style === 'bob' ? html`<path d="M30 56C28 30 72 30 70 56L71 82C60 86 40 86 29 82Z" fill=${hc}/>`
    : style === 'bun' ? html`<circle cx="50" cy="29" r="8" fill=${hc}/>`
    : style === 'curly' ? html`<g fill=${hc}><circle cx="36" cy="42" r="10"/><circle cx="50" cy="35" r="11"/><circle cx="64" cy="42" r="10"/><circle cx="32" cy="54" r="8"/><circle cx="68" cy="54" r="8"/></g>` : null;
  const front = style === 'short' ? html`<path d="M32 55C30 30 70 30 68 55C63 46 56 43 50 43C44 43 37 46 32 55Z" fill=${hc}/>`
    : style === 'crop' ? html`<path d="M33 52C34 36 66 36 67 52C62 44 38 44 33 52Z" fill=${hc} opacity=".92"/>`
    : style === 'curly' ? html`<g fill=${hc}><circle cx="40" cy="41" r="8"/><circle cx="52" cy="37" r="9"/><circle cx="62" cy="42" r="8"/></g>`
    : html`<path d="M32 56C31 33 69 33 68 56C62 44 54 41 50 41C46 41 38 44 32 56Z" fill=${hc}/>`;
  const gid = 'pg' + (++portraitId);
  return html`<svg className=${'pbg' + b} viewBox="0 0 100 125" preserveAspectRatio="xMidYMid slice" role="img" aria-label=${'Portrait of ' + e.name}>
    <defs><linearGradient id=${gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style=${{ stopColor: 'var(--pa)' }}/><stop offset="1" style=${{ stopColor: 'var(--pb)' }}/></linearGradient></defs>
    <rect width="100" height="125" fill=${'url(#' + gid + ')'}/>
    <circle cx="50" cy="48" r="52" fill="#fff" opacity=".04"/>
    ${back}
    <path d="M8 125C8 100 26 90 50 90C74 90 92 100 92 125Z" fill=${top}/>
    <path d="M43 72H57V93Q50 99 43 93Z" fill=${skin}/>
    <path d="M43 72H57V93Q50 99 43 93Z" fill="#000" opacity=".12"/>
    <ellipse cx="33.5" cy="60" rx="2.6" ry="4" fill=${skin}/><ellipse cx="66.5" cy="60" rx="2.6" ry="4" fill=${skin}/>
    <ellipse cx="50" cy="58" rx="17" ry="21" fill=${skin}/>
    ${beard && html`<path d="M33 62C34 84 66 84 67 62C62 72 38 72 33 62Z" fill=${hc} opacity=".92"/>`}
    <circle cx="43" cy="59" r="1.7" fill="#1A1517"/><circle cx="57" cy="59" r="1.7" fill="#1A1517"/>
    <path d="M45 69Q50 72.5 55 69" stroke="#1A1517" strokeWidth="1.3" fill="none" opacity=".55" strokeLinecap="round"/>
    ${front}
    ${glasses && html`<g fill="none" stroke="#0b0b0b" strokeWidth="1.2" opacity=".85"><circle cx="43" cy="59" r="6"/><circle cx="57" cy="59" r="6"/><path d="M49 59h2"/></g>`}
  </svg>`;
}
export const Photo = ({ e }) => html`<div className="ph"><${Portrait} e=${e}/></div>`;
export const Av = ({ e, s = 40 }) => html`<span className="av" style=${{ width: s, height: s }}><${Portrait} e=${e}/></span>`;
export const Status = ({ s, ov }) => html`<span className=${'pill' + (ov ? ' ov' : '')} style=${{ '--c': STAT_C[s] }}><i></i>${s}</span>`;


const TONES = { blue: '#0A84FF', purple: '#BF5AF2', orange: '#FF9F0A', amber: '#FF375F', green: '#30D158', red: '#FF453A' };
export function Tile({ icon, label, value, sub, tone = 'blue', onClick, hot, expanded, controls }) {
  const inner = html`<span className="tile-i" style=${{ '--c': TONES[tone] }}><${Icon} n=${icon} s=${20}/></span>
    <span className="tile-v"><b>${value}</b><span className="tile-l">${label}</span><small>${sub}</small></span>`;
  return onClick ? html`<button className=${'tile' + (hot ? ' hot' : '')} onClick=${onClick} aria-expanded=${expanded} aria-controls=${controls}>${inner}</button>` : html`<div className=${'tile' + (hot ? ' hot' : '')}>${inner}</div>`;
}

/* A page title with a small tinted icon */
const HI_C = { blue: '#0A84FF', purple: '#BF5AF2', green: '#30D158', orange: '#FF9F0A', pink: '#FF375F', red: '#FF453A' };
export const HI = ({ n, tone = 'blue' }) => html`<span className="h-i" style=${{ '--c': HI_C[tone] }}><${Icon} n=${n} s=${20}/></span>`;
/* A select with a leading icon, for compact filter rows */
export const Sel = ({ icon, id, value, onChange, label, children }) => html`<label className="sel-i" htmlFor=${id}><${Icon} n=${icon} s=${16}/><select id=${id} value=${value} onChange=${onChange} aria-label=${label} title=${label}>${children}</select></label>`;

// The logo has white lettering for dark and dark lettering for light. CSS shows the one that fits the theme.
export const Logo = ({ w = 150, h = 45 }) => html`<span className="logo"><img className="brand-logo dk" src="/maayasthra-logo.svg" alt="Maayasthra" width=${w} height=${h}/><img className="brand-logo lt" src="/maayasthra-logo-dark.svg" alt="" aria-hidden="true" width=${w} height=${h}/></span>`;
