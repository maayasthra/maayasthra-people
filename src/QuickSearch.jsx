import { useState, useEffect, useRef } from 'react';
import { html, Icon, Av } from './ui.jsx';
import { searchPeople } from './data.js';

export function QuickSearch({ tasks, pages, onPick, taskQuery, setTaskQuery, showSearch }) {
  const [peopleQuery, setPeopleQuery] = useState('');
  const [expanded, setExpanded] = useState(false), [index, setIndex] = useState(0);
  const input = useRef(null), list = useRef(null);
  const inTasks = taskQuery !== undefined;
  const query = inTasks ? taskQuery : peopleQuery;
  const change = value => { (inTasks ? setTaskQuery : setPeopleQuery)(value); setIndex(0); };
  const term = query.trim().toLowerCase();
  const groups = [];
  if (expanded && term) {
    groups.push(['People', searchPeople(term).slice(0, 6).map(e => ({ type: 'person', id: e.n, title: e.name, person: e, detail: e.role }))]);
    groups.push(['Tasks', tasks.filter(t => t.title.toLowerCase().includes(term)).slice(0, 6).map(t => ({ type: 'task', id: t.id, title: t.title, icon: 'mytasks' }))]);
    groups.push(['Pages', pages.filter(p => p.title.toLowerCase().includes(term)).slice(0, 6)]);
  }
  const results = groups.flatMap(([, rows]) => rows);
  const active = results[Math.min(index, results.length - 1)];
  const optionId = item => 'qs-' + item.type + '-' + item.id;
  const open = expanded && !!term;
  useEffect(() => {
    const shortcut = ev => {
      if (ev.key !== '/' || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey ||
          document.querySelector('[aria-modal="true"]:not([inert]):not([aria-hidden="true"])') || ev.target.closest?.('input,select,textarea,[contenteditable="true"]')) return;
      ev.preventDefault(); showSearch(true);
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [showSearch]);
  const pick = item => {
    change(''); setExpanded(false); input.current?.blur(); onPick(item);
  };
  const keydown = ev => {
    if (ev.nativeEvent.isComposing) return;
    if (ev.key === 'Escape') { setExpanded(false); input.current.blur(); return; }
    if (ev.key === 'Enter' && open && active) { ev.preventDefault(); pick(active); return; }
    if (!results.length || !['ArrowDown','ArrowUp','Home','End'].includes(ev.key)) return;
    ev.preventDefault();
    let next = results.indexOf(active);
    if (ev.key === 'Home') next = 0;
    if (ev.key === 'End') next = results.length - 1;
    if (ev.key === 'ArrowDown') next = Math.min(next + 1, results.length - 1);
    if (ev.key === 'ArrowUp') next = Math.max(next - 1, 0);
    setIndex(next);
    list.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: 'nearest' });
  };
  return html`<div className="qs"><${Icon} n="search"/>
    <input ref=${input} id="quick-search" className="qs-in" role="combobox" aria-label="Search people, tasks and pages"
      aria-autocomplete="list" aria-expanded=${open} aria-controls=${open ? 'qs-results' : undefined}
      aria-activedescendant=${open && active ? optionId(active) : undefined} placeholder="Search people, tasks, pages"
      value=${query} onChange=${ev => { change(ev.target.value); setExpanded(true); }} onFocus=${() => setExpanded(true)}
      onBlur=${() => setExpanded(false)} onKeyDown=${keydown} autoComplete="off"/><kbd>/</kbd>
    ${open && html`<div className="qs-dd" id="qs-results" role="listbox" aria-label="Search results" ref=${list}>
      ${groups.filter(([,rows]) => rows.length).map(([name, rows]) => html`<div role="group" aria-label=${name} key=${name}>
        <div className="qs-group" aria-hidden="true">${name}</div>
        ${rows.map(item => html`<button type="button" role="option" tabIndex=${-1} id=${optionId(item)} key=${item.id}
          aria-selected=${item === active} className=${'qs-r' + (item === active ? ' hi' : '')}
          onMouseDown=${ev => ev.preventDefault()} onClick=${() => pick(item)} onMouseEnter=${() => setIndex(results.indexOf(item))}>
          ${item.person ? html`<${Av} e=${item.person} s=${28}/>` : html`<${Icon} n=${item.icon}/>`}
          <span><b>${item.title}</b>${item.detail && html`<small>${item.detail}</small>`}</span>
        </button>`)}
      </div>`)}
      ${!results.length && html`<div className="qs-e" role="status">No matches for “${query}”.</div>`}
    </div>`}
  </div>`;
}
