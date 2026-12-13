import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parseSnapshot, calibrate, median, launchPropensity, propensitySignals, buildRadar, boardIssue, dataScript, farmPlan, valueComponents } from '../lib/model.ts';

const protocol = (slug, overrides = {}) => ({ slug, name: `Protocol ${slug}`, category: 'Lending', chains: ['Chain A'], tvl_usd: 8_000_000, change_7d: 12, mcap_usd: null, listed_at: '2025-01-01', gecko_id: null, symbol: null, ...overrides });
const fixture = () => ({ as_of: '2026-01-01', source: 'Synthetic test fixture', floor_usd: 50_000_000, protocols: [
  protocol('watch-large', { tvl_usd: 400_000_000 }),
  protocol('watch-version', { name: 'Watched V2', tvl_usd: 100_000_000 }),
  protocol('early-a'), protocol('early-b', { tvl_usd: 12_000_000, change_7d: null, listed_at: null }),
  protocol('version-v', { name: 'Some Name V2.1' }), protocol('version-low', { name: 'Some Name v3' }), protocol('version-decimal', { name: 'Some Name 2.0' }),
  protocol('cex', { category: 'CEX' }), protocol('at-floor', { tvl_usd: 50_000_000 }),
  protocol('token-id', { gecko_id: 'known-token' }), protocol('token-symbol', { symbol: 'TOK' }), protocol('token-zero', { mcap_usd: 0 }),
  ...Array.from({ length: 4 }, (_, i) => protocol(`live-${i}`, { tvl_usd: 10_000_000, mcap_usd: 10_000_000 * (i + 1), gecko_id: `live-${i}`, symbol: 'LIVE' })),
], watchlist: ['watch-large', 'watch-version'] });

test('watchlist coverage, exact early eligibility, contiguous ranks, sorted diverse values and complete plans', () => {
  const snapshot=fixture(), { board }=buildRadar(snapshot);
  assert.deepEqual(new Set(board.rows.map(r=>r.slug)),new Set(['watch-large','watch-version','early-a','early-b']));
  assert.equal(boardIssue(board,snapshot),null);
  assert.deepEqual(board.rows.map(r=>r.rank),[1,2,3,4]);
  assert.ok(new Set(board.rows.map(r=>r.implied_value_usd)).size>1);
  board.rows.forEach((r,i)=>{
    assert.ok(Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd>0);
    if(i) assert.ok(board.rows[i-1].implied_value_usd>=r.implied_value_usd);
    assert.equal(r.token_status,'pre-token');assert.equal(r.farm_steps.length,6);
    for(const s of r.farm_steps) { assert.ok(s.length>=20 && s.length<=600);assert.match(s,/Cost:.*Time:.*\.$/); }
    assert.deepEqual(Object.keys(r).sort(),['rank','slug','name','category','chains','tvl_usd','change_7d','mcap_usd','listed_at','gecko_id','symbol','token_status','age_days','implied_value_usd','model','farm_steps'].sort());
  });
});

test('early cap selects top 160 TVL before union; watchlist survives independently',()=>{
  const s=fixture();s.protocols=Array.from({length:180},(_,i)=>protocol(`candidate-${i}`,{tvl_usd:(i+1)*100_000}));s.watchlist=['candidate-0'];
  const {board,data}=buildRadar(s);assert.equal(board.rows.length,161);assert.equal(data.early_size,160);
  const slugs=new Set(board.rows.map(r=>r.slug));assert.ok(slugs.has('candidate-0'));assert.ok(slugs.has('candidate-179'));assert.ok(slugs.has('candidate-20'));assert.ok(!slugs.has('candidate-19'));
});

test('category log-median shrinks toward global with n/(n+8), ratios are clamped, small samples fall back',()=>{
  const live=(slug,category,ratio)=>protocol(slug,{category,tvl_usd:10_000_000,mcap_usd:Math.round(ratio*10_000_000),symbol:'L'});
  const s=fixture();s.watchlist=[];
  s.protocols=[...Array.from({length:40},(_,i)=>live('low'+i,'Low',.1)),...Array.from({length:20},(_,i)=>live('high'+i,'High',4)),live('s1','Small',100),live('s2','Small',100),live('c','CEX',100),protocol('pre',{category:'High'})];
  const c=calibrate(s), high=c.categories.find(c=>c.name==='High'), small=c.categories.find(c=>c.name==='Small');
  assert.ok(Math.abs(c.global_multiple-.1)<1e-12);
  const expected=Math.exp(20/28*Math.log(4)+8/28*Math.log(.1));
  assert.ok(Math.abs(high.multiple-expected)<1e-12);assert.ok(high.multiple>.1 && high.multiple<4);
  assert.equal(high.n_live,20);assert.equal(high.tokenization,20/21);assert.equal(small.multiple,c.global_multiple);
  const extreme=calibrate({...s,protocols:[live('huge','X',1000),live('tiny','Y',.0001)]});
  assert.ok(Math.abs(extreme.global_multiple-Math.sqrt(8*.02))<1e-12);
  assert.equal(median([1,9,3,7]),5);
});

test('propensity bounds, unknown age neutral, diminishing positive signals, growth/maturity formula',()=>{
  for(const days of [null,0,365,1000,100000]) for(const momentum of [null,-1e9,-60,0,120,1e9]) {
    const p=protocol('p',{change_7d:momentum,chains:Array.from({length:30},(_,i)=>'Chain '+i)});
    const score=launchPropensity(p,days,.8);assert.ok(Number.isFinite(score) && score>=0 && score<=1);
  }
  const p=protocol('p');assert.equal(propensitySignals(p,null,.5).age,.5);
  assert.ok(launchPropensity(p,365,.8)>launchPropensity(p,3000,.8));
  const value=valueComponents({...p,change_7d:1000},null,2,.5);
  assert.equal(value.growth_pct,120);assert.equal(value.growth_multiplier,1.6);
  assert.ok(Math.abs(value.maturity_multiplier-(.6+.4/3))<1e-12);
  assert.equal(value.implied_value_usd,Math.round(p.tvl_usd*2*.675*1.6*(.6+.4/3)));
  assert.equal(valueComponents({...p,change_7d:-1000},1095,1,1).growth_multiplier,.7);
  assert.equal(valueComponents(p,99999,1,1).maturity_multiplier,1);
});

test('validation rejects malformed snapshots, missing fields, dates, duplicates and unresolved watchlist',()=>{
  const bad=[null,{},'not json', {...fixture(),as_of:'2026-02-30'}, {...fixture(),floor_usd:-1}, {...fixture(),watchlist:['missing']}, {...fixture(),watchlist:['early-a','early-a']}];
  for(const value of bad) assert.throws(()=>parseSnapshot(value));
  for(const change of [{tvl_usd:Infinity},{tvl_usd:-1},{mcap_usd:undefined},{change_7d:NaN},{chains:['x','x']},{listed_at:'yesterday'},{symbol:undefined},{slug:''}]) {
    const s=fixture();s.protocols[0]={...s.protocols[0],...change};assert.throws(()=>parseSnapshot(s));
  }
  const s=fixture();s.protocols.push(s.protocols[0]);assert.throws(()=>parseSnapshot(s));
  assert.equal(parseSnapshot(JSON.stringify(fixture())).as_of,'2026-01-01');
  const sentinel=fixture();sentinel.protocols.push(protocol('sentinel',{mcap_usd:-1}));
  const parsed=parseSnapshot(sentinel);assert.equal(parsed.protocols.at(-1).mcap_usd,-1);
  assert.ok(!buildRadar(parsed).board.rows.some(r=>r.slug==='sentinel'));
});

test('dataScript serializes the required compact shape, full precision calibration, escaped names, top live cap',()=>{
  const s=fixture();s.protocols[0].name='Unusual </script> \u2028 Name';
  const {board,data}=buildRadar(s);const script=dataScript(data);assert.ok(script.startsWith('window.RADAR='));assert.ok(script.endsWith(';\n'));assert.ok(!script.includes('</script>'));
  const context={window:{}};runInNewContext(script,context);const result=JSON.parse(JSON.stringify(context.window.RADAR));
  assert.deepEqual(result,data);assert.equal(data.board_size,board.rows.length);assert.equal(data.watchlist_size,2);assert.equal(data.live_size,4);
  assert.deepEqual(Object.keys(data).sort(),['as_of','source','floor_usd','model_version','watchlist_size','board_size','early_size','live_size','global_multiple','categories','rows','live'].sort());
  assert.equal(data.rows.filter(r=>r.watchlist).length,2);
  for(const r of data.rows) { const original=board.rows.find(b=>b.slug===r.slug); assert.equal(Math.round(r.tvl_usd*r.base_multiple*(.35+.65*r.propensity)*r.growth_multiplier*r.maturity_multiplier),original.implied_value_usd); }
  assert.ok(data.live.every((r,i)=>i===0 || data.live[i-1].mcap_usd>=r.mcap_usd));
  assert.equal(dataScript(buildRadar(s).data),script);
});

test('farm plans vary by capital tier, category, chain and listing age; no unsafe eligibility promises',()=>{
  for(const [tvl,capital] of [[5e6,50],[1e7,100],[5e7,150],[2e8,250]]) {
    const steps=farmPlan(protocol('p',{tvl_usd:tvl,category:'Bridge',chains:['Test Chain']}),100);
    assert.match(steps[1],new RegExp('\\$'+capital));assert.match(steps[1],/bridge a small amount/);assert.match(steps[1],/Test Chain/);assert.match(steps[3],/8 weeks/);
  }
  assert.match(farmPlan(protocol('p'),null)[3],/4 weeks/);
  assert.match(farmPlan(protocol('p'),400)[3],/6 weeks/);
});

test('board gate reports missing watchlist, duplicate ranks, equal values and bad farm steps',()=>{
  const s=fixture(), good=buildRadar(s).board;
  const mutate=fn=>{const copy=structuredClone(good);fn(copy);return boardIssue(copy,s);};
  assert.match(mutate(b=>b.rows.pop()),/selection/);
  assert.match(mutate(b=>b.rows[0].rank=2),/rank/);
  assert.match(mutate(b=>b.rows.forEach(r=>r.implied_value_usd=10)),/equal/);
  assert.match(mutate(b=>b.rows[0].farm_steps=['tiny']),/farm/);
});
