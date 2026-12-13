'use strict';
(() => {
  const D = window.RADAR;
  if (!D) { document.body.textContent = 'Snapshot data could not be loaded. Run main.ts and open the generated dashboard.'; return; }
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  const money = n => '$' + compact.format(n);
  const full = n => '$' + Math.round(n).toLocaleString('en-US');
  const decimal = n => Number(n).toFixed(2);
  const pct = n => (n * 100).toFixed(0) + '%';
  const change = n => n === null ? '<span class="muted">—</span>' : `<span class="${n >= 0 ? 'positive' : 'negative'}">${n >= 0 ? '+' : ''}${n.toFixed(1)}%</span>`;
  const age = n => n === null ? 'Unknown' : n.toLocaleString('en-US') + 'd';
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const categories = new Map(D.categories.map(c => [c.name, c]));
  const state = { live: false, rows: [], filtered: [], detail: null, weights: { p: .65, g: .5, m: 1 } };
  const shot = new URLSearchParams(location.search).get('shot');
  if (shot) document.body.classList.add('shot');
  $('stamp').textContent = D.as_of;
  $('provenance').textContent = `${D.as_of} · DefiLlama snapshot · Early floor ${money(D.floor_usd)}`;
  $('provenance').title = D.source;
  $('source-full').textContent = D.source;
  for (const category of [...new Set([...D.rows, ...D.live].map(r => r.category))].sort()) $('category').add(new Option(category, category));
  for (const chain of [...new Set([...D.rows, ...D.live].flatMap(r => r.chains))].sort()) $('chain').add(new Option(chain, chain));

  function rerank() {
    const { p, g, m } = state.weights;
    state.rows = D.rows.map(r => ({ ...r, implied_value_usd: Math.max(1, Math.round(r.tvl_usd * r.base_multiple * m * (1 - p + p * r.propensity) * (1 + g * clamp(r.change_7d ?? 0, -60, 120) / 100) * r.maturity_multiplier)) }))
      .sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug, 'en'))
      .map((r, i) => ({ ...r, rank: i + 1 }));
    const values = state.rows.map(r => r.implied_value_usd).sort((a, b) => a - b), mid = Math.floor(values.length / 2);
    const med = values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    const items = [
      ['SIGNALS TRACKED', D.board_size, 'Ranked pre-token protocols', true],
      ['WATCHLIST', D.watchlist_size, 'Complete snapshot coverage'],
      ['EARLY DISCOVERIES', D.early_size, `Additional signals below ${money(D.floor_usd)}`],
      ['MEDIAN IMPLIED', money(med), 'Scenario-adjusted estimate'],
      ['TOP IMPLIED', money(state.rows[0].implied_value_usd), state.rows[0].name, true],
      ['GLOBAL MULTIPLE', decimal(D.global_multiple) + '×', `${D.live_size} eligible live peers`],
    ];
    $('kpis').innerHTML = items.map(([label, value, note, accent]) => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value ${accent ? 'accent' : ''}">${esc(value)}</div><div class="kpi-note">${esc(note)}</div></div>`).join('');
    const custom = p !== .65 || g !== .5 || m !== 1;
    $('model-status').textContent = custom ? 'CUSTOM SCENARIO' : 'BASELINE MODEL';
    $('model-status').style.color = custom ? 'var(--amber)' : '';
    render();
    if (state.detail) renderDetail();
  }
  function filteredRows() {
    const search = $('search').value.trim().toLowerCase(), category = $('category').value, chain = $('chain').value, min = +$('min-tvl').value;
    const watch = $('watch-only').checked, early = $('early-only').checked;
    const rows = (state.live ? D.live : state.rows).filter(r => {
      if (search && ![r.name, r.slug ?? '', r.category, ...r.chains].join(' ').toLowerCase().includes(search)) return false;
      if (category && r.category !== category || chain && !r.chains.includes(chain) || r.tvl_usd < min) return false;
      if (!state.live && (watch && !r.watchlist || early && r.watchlist)) return false;
      return true;
    });
    const key = $('sort').value;
    rows.sort((a, b) => {
      if (state.live) {
        if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
        if (key === 'momentum') return (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity);
        return b.mcap_usd - a.mcap_usd;
      }
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd || a.rank - b.rank;
      if (key === 'momentum') return (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || a.rank - b.rank;
      if (key === 'propensity') return b.propensity - a.propensity || a.rank - b.rank;
      if (key === 'age') return (a.age_days ?? Infinity) - (b.age_days ?? Infinity) || a.rank - b.rank;
      return a.rank - b.rank;
    });
    return rows;
  }
  const chainsHTML = chains => `<div class="chains" title="${esc(chains.join(', '))}">${chains.slice(0, 2).map(c => `<span class="chain-tag">${esc(c)}</span>`).join('')}${chains.length > 2 ? `<span>+${chains.length - 2}</span>` : ''}${!chains.length ? 'Unspecified' : ''}</div>`;
  function render() {
    state.filtered = filteredRows();
    const rows = state.filtered;
    $('result-count').textContent = `${rows.length} / ${state.live ? D.live.length : D.board_size}`;
    $('board-title').textContent = state.live ? 'Live comparables' : 'Signal board';
    $('table-note').textContent = state.live ? 'TOP 24 BY MARKET CAP · SNAPSHOT' : `AS OF ${D.as_of} · USD`;
    $('empty').hidden = rows.length > 0;
    const head = state.live ? ['#', 'Protocol', 'Category', 'Chains', 'TVL', '7d change', 'Market cap', 'Mcap / TVL', 'Category ×', 'vs. category'] : ['#', 'Protocol', 'Category', 'Chains', 'TVL', '7d change', 'Age', 'Propensity', 'Implied value', 'Base ×'];
    document.querySelector('#board-table thead').innerHTML = `<tr>${head.map((s, i) => `<th scope="col"${i >= 4 ? ' class="num"' : ''}>${s}</th>`).join('')}</tr>`;
    document.querySelector('#board-table tbody').innerHTML = rows.map((r, index) => {
      const common = `<td class="rank-cell">${String(state.live ? index + 1 : r.rank).padStart(2, '0')}</td><td><span class="protocol"><span class="avatar" aria-hidden="true">${esc(r.name.slice(0, 1).toUpperCase())}</span><span class="protocol-text">${esc(r.name)}<small class="${r.watchlist ? 'watch-badge' : ''}">${state.live ? 'LIVE TOKEN' : r.watchlist ? '✧ WATCHLIST' : 'EARLY SIGNAL'}</small></span></span></td><td class="category-cell" title="${esc(r.category)}">${esc(r.category)}</td><td>${chainsHTML(r.chains)}</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${change(r.change_7d)}</td>`;
      if (state.live) {
        const mult = categories.get(r.category).multiple;
        return `<tr>${common}<td class="num">${money(r.mcap_usd)}</td><td class="num positive">${decimal(r.ratio)}×</td><td class="num">${decimal(mult)}×</td><td class="num">${decimal(r.ratio / mult)}×</td></tr>`;
      }
      return `<tr data-slug="${esc(r.slug)}" tabindex="0" aria-label="Open ${esc(r.name)} signal detail">${common}<td class="num muted">${age(r.age_days)}</td><td><div class="propensity"><span class="bar-track"><span class="bar-fill" style="width:${pct(r.propensity)}"></span></span>${pct(r.propensity)}</div></td><td class="num implied">${money(r.implied_value_usd)}</td><td class="num muted">${decimal(r.base_multiple * state.weights.m)}×</td></tr>`;
    }).join('');
    const chartRows = state.live ? state.rows.filter(r => (! $('category').value || r.category === $('category').value) && (! $('chain').value || r.chains.includes($('chain').value))) : rows;
    charts(chartRows);
  }
  function svg(label, body, width = 380, height = 155) {
    return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${body}</svg>`;
  }
  function charts(rows) {
    const top = [...rows].sort((a,b) => b.implied_value_usd - a.implied_value_usd).slice(0, 7);
    const max = top[0]?.implied_value_usd || 1;
    $('top-chart').innerHTML = svg('Top seven protocols by implied USD value in the current selection', top.length ? top.map((r, i) => {
      const y = 5 + i * 20;
      return `<text class="label" x="0" y="${y + 9}">${esc(r.name.length > 20 ? r.name.slice(0, 19) + '…' : r.name)}</text><rect x="133" y="${y}" width="${Math.max(1, 172 * r.implied_value_usd / max)}" height="11" rx="2" fill="${r.watchlist ? '#a1f5a5' : '#74a4c9'}" opacity="${1 - i * .065}"/><text x="374" y="${y+9}" text-anchor="end">${money(r.implied_value_usd)}</text>`;
    }).join('') + '<text x="133" y="154" class="tick">MODEL ESTIMATE · USD</text>' : '<text x="12" y="65">No matching pre-token signals</text>');
    const names = new Set(rows.map(r => r.category));
    const cats = D.categories.filter(c => names.has(c.name)).sort((a,b) => b.multiple - a.multiple || a.name.localeCompare(b.name)).slice(0, 6);
    const ceiling = Math.max(1, ...cats.map(c => c.multiple));
    $('category-chart').innerHTML = svg('Category market-cap to TVL multiples with live peer sample sizes', cats.map((c,i) => {
      const y = 6 + i * 22;
      return `<text class="label" x="0" y="${y+9}">${esc(c.name.length > 19 ? c.name.slice(0,18)+'…' : c.name)}</text><rect x="138" y="${y}" height="10" width="${Math.max(1, 150*c.multiple/ceiling)}" rx="2" fill="#efc278" opacity=".8"/><text x="374" y="${y+9}" text-anchor="end">${decimal(c.multiple)}× <tspan fill="#647c90">n=${c.n_live}</tspan></text>`;
    }).join('') + '<text class="tick" x="138" y="154">SHRINKAGE: n / (n + 8)</text>');
    if (!rows.length) { $('scatter-chart').innerHTML = svg('No matching data', '<text x="20" y="70">No matching pre-token signals</text>'); return; }
    const logsX = rows.map(r => Math.log10(Math.max(1,r.tvl_usd))), logsY = rows.map(r => Math.log10(Math.max(1,r.implied_value_usd)));
    const x0 = Math.floor(Math.min(...logsX)), x1 = Math.max(x0+1, Math.ceil(Math.max(...logsX)));
    const y0 = Math.floor(Math.min(...logsY)), y1 = Math.max(y0+1, Math.ceil(Math.max(...logsY)));
    const x = n => 49 + (n-x0)/(x1-x0)*307, y = n => 124 - (n-y0)/(y1-y0)*110;
    let drawing = '';
    for (let n=x0;n<=x1;n++) drawing += `<line x1="${x(n)}" x2="${x(n)}" y1="14" y2="124"/><text class="tick" x="${x(n)}" y="136" text-anchor="middle">${money(10**n)}</text>`;
    for (let n=y0;n<=y1;n++) drawing += `<line x1="49" x2="356" y1="${y(n)}" y2="${y(n)}"/><text class="tick" x="43" y="${y(n)+3}" text-anchor="end">${money(10**n)}</text>`;
    drawing += rows.map((r,i) => `<circle cx="${x(logsX[i])}" cy="${y(logsY[i])}" r="${r.watchlist ? 3.1 : 2.1}" fill="${r.watchlist ? '#a1f5a5' : '#74a4c9'}" opacity="${r.watchlist ? .95 : .48}"><title>${esc(r.name)} · TVL ${money(r.tvl_usd)} · implied ${money(r.implied_value_usd)}</title></circle>`).join('');
    drawing += '<text x="200" y="153" text-anchor="middle" class="tick">TVL (USD, LOG)</text><text x="1" y="8" class="tick">IMPLIED USD</text>';
    $('scatter-chart').innerHTML = svg('Log scale scatter of TVL versus implied value; green points are watchlist protocols', drawing);
  }
  // This is the browser counterpart of lib/model.ts farmPlan, using only row fields.
  function farmPlan(r) {
    const capital = r.tvl_usd < 1e7 ? 50 : r.tvl_usd < 5e7 ? 100 : r.tvl_usd < 2e8 ? 150 : 250;
    const chain = r.chains[0] ?? 'a supported chain verified in the official documentation', c = r.category.toLowerCase();
    let action = 'test the core product with the smallest supported deposit, after reading its withdrawal rules';
    if (/lend|cdp|collateral/.test(c)) action = 'supply a liquid asset to a lending market; avoid borrowing and liquidation exposure';
    else if (/dex|liquidity/.test(c)) action = 'make a small spot swap; add liquidity only if you understand impermanent loss';
    else if (/bridge/.test(c)) action = 'bridge a small amount once, verify receipt and retain enough native gas to return';
    else if (/staking|restaking|btc/.test(c)) action = 'stake the minimum supported amount after checking slashing, custody and withdrawal queues';
    else if (/derivative|option|synthetic|prediction/.test(c)) action = 'explore the documented market with minimal unleveraged exposure; skip if leverage is mandatory';
    else if (/yield|farm|allocator|curator|trading/.test(c)) action = 'make a small vault deposit after reviewing strategy, audits and withdrawal liquidity';
    else if (/rwa|cedefi/.test(c)) action = 'check jurisdiction and eligibility first; deposit only if custody and redemption terms are acceptable';
    const weeks = r.age_days === null ? 4 : r.age_days < 180 ? 8 : r.age_days < 730 ? 6 : 4;
    return [
      'Prepare a fresh dedicated wallet, bookmark verified documentation, test a tiny transfer and cap approvals. Keep your main holdings separate and revoke unused permissions. Cost: network gas only. Time: 15–20 minutes.',
      `For this ${r.category} protocol on ${chain}, ${action}. Treat $${capital} as a maximum test budget, not a required deposit or a reward guarantee. Cost: up to $${capital} principal at risk plus fees. Time: 20–30 minutes.`,
      `Return weekly on ${chain} only when there is a genuine product need. Prefer one useful action over repetitive volume; check fees before signing and never manufacture trades. Cost: variable gas; skip if uneconomic. Time: 10 minutes per week.`,
      `Review the position over ${weeks} weeks (${r.age_days === null ? 'listing age unknown' : `${r.age_days} days since listing`}). Read lockups before depositing; holding time earns no guaranteed eligibility. Cost: capital opportunity cost and market risk. Time: ${weeks} weeks, with weekly checks.`,
      'Check announcements through official links you independently verified. Never share seed phrases, pay an unlock fee or sign a blind claim. Use one honest identity and respect anti-sybil rules. Cost: $0 to verify; only verified claim gas if applicable. Time: 10 minutes.',
      'Log dates, transaction hashes, deposits, fees and approvals. Set an affordable loss limit; exit if fees outweigh utility, liquidity deteriorates or the thesis fails. No token launch or allocation is promised. Cost: exit gas and possible losses. Time: 5 minutes after each action.',
    ];
  }
  function openDetail(slug) {
    state.detail = slug;
    renderDetail();
    if (!$('detail').open) $('detail').showModal();
    $('detail').scrollTop = 0;
  }
  function detailSequence() { return state.filtered.some(r => r.slug === state.detail) ? state.filtered : state.rows; }
  function renderDetail() {
    const r = state.rows.find(row => row.slug === state.detail);
    if (!r) return;
    const c = categories.get(r.category), seq = detailSequence(), index = seq.findIndex(row => row.slug === r.slug);
    const { p, g, m } = state.weights, factor = 1 - p + p * r.propensity, growth = 1 + g * clamp(r.change_7d ?? 0, -60, 120) / 100;
    $('detail-rank').textContent = '/ ' + String(r.rank).padStart(3, '0');
    const factors = [ ['TVL', money(r.tvl_usd), full(r.tvl_usd)], ['BASE MULTIPLE', (r.base_multiple*m).toFixed(4)+'×', `${c.n_live} live category peers`], ['PROPENSITY FACTOR', factor.toFixed(4)+'×', `Floor ${decimal(1 - p)} + ${decimal(p)} × P (${pct(r.propensity)})`], ['7D GROWTH', growth.toFixed(4)+'×', `${decimal(clamp(r.change_7d ?? 0,-60,120))}% clamped Δ`], ['MATURITY', r.maturity_multiplier.toFixed(4)+'×', r.age_days === null ? 'Unknown age → 365d' : `${age(r.age_days)} since listing`] ];
    $('detail-content').innerHTML = `<div class="detail-identity"><div><h2 id="detail-title">${esc(r.name)}</h2><p><span class="${r.watchlist ? 'watch-star' : 'positive'}">${r.watchlist ? '✧ WATCHLIST' : 'EARLY SIGNAL'}</span> &nbsp; / &nbsp; ${esc(r.category)} &nbsp; / &nbsp; ${esc(r.chains.join(', ') || 'Chain unspecified')}</p></div><div class="detail-value">${money(r.implied_value_usd)}<small>IMPLIED VALUE · ${full(r.implied_value_usd)}</small></div></div><div class="formula-strip">${factors.map(([label,value,note]) => `<div class="factor"><span>${label}</span><b>${value}</b><small>${esc(note)}</small></div>`).join('')}</div><div class="calibration-note">${esc(c.name)} calibration: <strong>${c.n_live} live peers</strong> · tokenization <strong>${pct(c.tokenization)}</strong> · shrinkage weight <strong>${c.n_live >= 3 ? pct(c.n_live/(c.n_live+8)) : '0% (global fallback)'}</strong> · global <strong>${D.global_multiple.toFixed(4)}×</strong>. Factors displayed rounded; calculations use full precision.</div><div class="detail-columns"><section><h3 class="farm-title">A practical, risk-aware farm plan</h3><ol class="farm-list">${farmPlan(r).map(step => { const i=step.indexOf('Cost:'); return `<li>${esc(step.slice(0,i))}<span class="cost">${esc(step.slice(i))}</span></li>`; }).join('')}</ol></section><aside><div class="risk-box"><h3>READ THE UNCERTAINTY</h3><p>This is a snapshot estimate, not a token-launch prediction or an allocation guarantee.</p><p>TVL is not revenue. Market cap is not fully diluted value. Peer supply, incentives and double counting can distort comparisons.</p><p>Smart-contract, custody, slashing and liquidity risks can exceed any hypothetical reward. Do not use leverage or funds you cannot afford to lose.</p><p>Listing age is a proxy; unknown dates use a neutral prior. Not financial advice.</p></div><div class="signal-breakdown"><h3>SNAPSHOT CONTEXT</h3><div class="signal-line"><span>Listed</span><b>${esc(r.listed_at ?? 'Unknown')}</b></div><div class="signal-line"><span>7d TVL change</span><b>${r.change_7d === null ? 'Unknown' : decimal(r.change_7d)+'%'}</b></div><div class="signal-line"><span>Chain breadth</span><b>${r.chains.length}</b></div><div class="signal-line"><span>Model</span><b>${esc(D.model_version)}</b></div></div></aside></div>`;
    $('detail-position').textContent = `${index+1} / ${seq.length}`;
    $('prev').disabled = index <= 0; $('next').disabled = index >= seq.length-1;
  }
  function closeDetail() { $('detail').close(); state.detail = null; }
  $('close-detail').addEventListener('click', closeDetail);
  $('detail').addEventListener('cancel', () => { state.detail = null; });
  $('detail').addEventListener('click', event => { if (event.target === $('detail')) { const b=$('detail').getBoundingClientRect(); if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) closeDetail(); } });
  for (const [id, delta] of [['prev',-1],['next',1]]) $(id).addEventListener('click', () => { const seq=detailSequence(), index=seq.findIndex(r => r.slug===state.detail); if(seq[index+delta]) openDetail(seq[index+delta].slug); });
  document.querySelector('#board-table tbody').addEventListener('click', event => { const tr = event.target.closest('[data-slug]'); if(tr) openDetail(tr.dataset.slug); });
  document.querySelector('#board-table tbody').addEventListener('keydown', event => { if(event.key==='Enter' || event.key===' ') { const tr=event.target.closest('[data-slug]'); if(tr) {event.preventDefault();openDetail(tr.dataset.slug);} } });
  for (const id of ['search','category','chain','min-tvl','sort']) $(id).addEventListener(id==='search'?'input':'change', render);
  for (const [id,other] of [['watch-only','early-only'],['early-only','watch-only']]) $(id).addEventListener('change', () => { if($(id).checked) $(other).checked=false; render(); });
  function resetFilters() { for(const id of ['search','category','chain']) $(id).value=''; $('min-tvl').value='0';$('sort').value='rank';$('watch-only').checked=false;$('early-only').checked=false;render(); }
  $('reset').addEventListener('click', resetFilters);
  function setView(live) { state.live=live; $('live-view').classList.toggle('active',live);$('pre-view').classList.toggle('active',!live);$('live-view').setAttribute('aria-pressed',String(live));$('pre-view').setAttribute('aria-pressed',String(!live));for(const id of ['watch-only','early-only']) $(id).disabled=live;render(); }
  $('pre-view').addEventListener('click',()=>setView(false));$('live-view').addEventListener('click',()=>setView(true));
  function weightsChanged() { state.weights={p:+$('prop-weight').value,g:+$('growth-weight').value,m:+$('multiple-scale').value};$('prop-output').textContent=decimal(state.weights.p);$('growth-output').textContent=decimal(state.weights.g);$('scale-output').textContent=decimal(state.weights.m)+'×';rerank(); }
  for(const id of ['prop-weight','growth-weight','multiple-scale']) $(id).addEventListener('input',weightsChanged);
  $('sandbox-reset').addEventListener('click',()=>{$('prop-weight').value='.65';$('growth-weight').value='.5';$('multiple-scale').value='1';weightsChanged();});
  $('export').addEventListener('click',()=>{
    const cols = state.live ? ['name','category','chains','tvl_usd','mcap_usd','change_7d','ratio'] : ['rank','slug','name','category','chains','tvl_usd','change_7d','age_days','propensity','implied_value_usd','base_multiple','watchlist'];
    const cell = value => {let s=Array.isArray(value)?value.join('; '):String(value??'');if(/^[=+\-@\t\r]/.test(s)) s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    const csv=[cols.join(','),...state.filtered.map(r=>cols.map(k=>cell(r[k])).join(','))].join('\r\n');
    const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a');a.href=url;a.download=`launch-radar-${D.as_of}${state.live?'-live':''}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  document.addEventListener('keydown',event=>{if(event.key==='/' && !$('detail').open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {event.preventDefault();$('search').focus();}if(event.key==='Escape' && $('detail').open) closeDetail();});
  rerank();
  if(shot==='filtered') {
    const counts=new Map();for(const r of D.rows) counts.set(r.category,(counts.get(r.category)||0)+1);
    const chosen=[...counts].filter(([,n])=>n>=4 && n<D.rows.length).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
    if(chosen) $('category').value=chosen[0];render();
  }
  if(shot==='detail') openDetail(state.rows[0].slug);
  window.RADAR_READY=true;
})();
