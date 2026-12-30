/* Dash IPPV 2027: leads e vendas por cidade. Dados vêm do Apps Script, com login Google @4blue.com.br. */
const CFG = window.IPPV_CONFIG;
let SESSAO = '';
try { SESSAO = sessionStorage.getItem('ippv_sessao') || ''; } catch (e) {}

async function postar(corpo) {
  const r = await fetch(CFG.API_URL, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(corpo)});
  return r.json();
}
function telaLogin(msg) {
  document.body.classList.add('sem-login');
  document.getElementById('gate').hidden = false;
  document.getElementById('gateErr').textContent = msg || '';
  const iniciar = () => {
    google.accounts.id.initialize({client_id: CFG.GOOGLE_CLIENT_ID, hd: CFG.DOMINIO, callback: entrarGoogle, ux_mode: 'popup'});
    google.accounts.id.renderButton(document.getElementById('botao-google'), {theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR'});
  };
  if (window.google && google.accounts) return iniciar();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = iniciar;
  s.onerror = () => { document.getElementById('gateErr').textContent = 'O botão do Google não carregou. Confira a internet ou um bloqueador do navegador.'; };
  document.head.appendChild(s);
}
async function entrarGoogle(resp) {
  const erro = document.getElementById('gateErr');
  erro.textContent = 'Entrando…';
  try {
    const r = await postar({action: 'login', credential: resp.credential});
    if (!r.ok) { erro.textContent = r.erro; return; }
    SESSAO = r.token;
    try { sessionStorage.setItem('ippv_sessao', SESSAO); } catch (e) {}
    erro.textContent = '';
    iniciarPainel();
  } catch (e) { erro.textContent = 'Não consegui falar com o servidor. Tente de novo.'; }
}
function sairGoogle(msg) {
  SESSAO = '';
  try { sessionStorage.removeItem('ippv_sessao'); } catch (e) {}
  location.reload();
}

'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const BRL = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
const NUM = new Intl.NumberFormat('pt-BR', {maximumFractionDigits:0});
const PCT = new Intl.NumberFormat('pt-BR', {style:'percent', minimumFractionDigits:2, maximumFractionDigits:2});
const fBRL = v => v == null ? '—' : BRL.format(v);
const fNUM = v => v == null ? '—' : NUM.format(v);
const fPCT = v => v == null ? '—' : PCT.format(v);
const div = (a, b) => b > 0 ? a / b : null;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

const S = {
  rows: [], filtered: [], level: 'campaign', drill: {camp:'', campName:'', adset:'', adsetName:''},
  token: '', user: '', targets: {}, config: null, diagnostics: null,
  statuses: {ads:{}, adsets:{}, campaigns:{}}, statusState: 'idle',
  sort: {key:'leads', dir:'desc'}, view: [], chart: null, busy: false, pending: null, links: {}, base: [], view2: [], autoSince: '', autoUntil: ''
};
try { S.token = sessionStorage.getItem('vita_token') || ''; } catch (e) {}

/* Chama o Apps Script por POST text/plain. A sessão vai no corpo, nunca na URL. */
async function rpc(name, ...args) {
  const r = await postar({action: 'rpc', fn: name, token: SESSAO, args});
  if (r.sair) { sairGoogle(r.erro); throw new Error(r.erro); }
  if (!r.ok) throw new Error(r.erro || 'Erro no servidor.');
  return r.dados;
}
function notice(msgs, error) {
  const b = $('notice'); b.classList.toggle('error', !!error); b.hidden = !msgs.length;
  b.innerHTML = msgs.length ? '<ul>' + msgs.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '';
}

/* ================= carga ================= */
async function load(silent) {
  if (S.busy) return;
  S.busy = true; $('refreshBtn').disabled = true; $('refreshBtn').textContent = 'Atualizando...';
  if (!silent) $('loading').hidden = false;
  try {
    const d = await rpc('getDashboardData');
    S.allRows = d.rows || []; S.allBase = d.base || []; cityApply(); S.links = d.links || {}; S.targets = d.targets || {}; S.config = d.config; S.diagnostics = d.diagnostics;
    $('title').textContent = d.config.title; $('sideTitle').textContent = d.config.title; document.title = d.config.title;
    $('updated').innerHTML = 'Planilhas lidas<br>' + esc(d.updatedAt) + (d.metaSyncedAt ? '<br>Meta: ' + esc(new Date(d.metaSyncedAt).toLocaleString('pt-BR')) : '');
    resetStatusFresh(); setupFilters(); applyFilters();
    notice(buildWarnings(d));
  } catch (e) {
    notice([e.message], true);
  } finally {
    S.busy = false; $('refreshBtn').disabled = false; $('refreshBtn').textContent = '↻ Atualizar dados'; $('loading').hidden = true;
  }
}
function buildWarnings(d) {
  const w = [], x = d.diagnostics;
  if (x.metaSemPagina) w.push(NUM.format(x.metaSemPagina) + ' registros Meta estão sem página (coluna Página).');
  if (x.metaSemId) w.push(NUM.format(x.metaSemId) + ' registros Meta sem Ad ID — não terão prévia/controles.');
  if (x.match.semMatch) w.push(NUM.format(x.match.semMatch) + ' leads sem correspondência no Meta (aparecem sem investimento).');
  return w;
}
/* ================= cidade ================= */
const CIDADES = [['SP','São Paulo'],['RJ','Rio de Janeiro'],['CWB','Curitiba'],['OUTROS','Outros DDDs']];
let CITY = '';
function cityOf(name) { const m = String(name || '').toUpperCase().match(/_(SP|RJ|CWB)(?![A-Z])[^_]*$/); return m ? m[1] : 'OUTROS'; }
function cityApply() {
  S.rows = (S.allRows || []).filter(r => !CITY || cityOf(r.c) === CITY);
  S.base = (S.allBase || []).filter(r => !CITY || r.cid === CITY);
}
function vCityApply() {
  VS.rows = (VS.allRows || []).filter(r => !CITY || r.cid === CITY);
  VS.orig = (VS.allOrig || []).filter(r => !CITY || r.cid === CITY);
}
function setCity(c) {
  CITY = c;
  document.querySelectorAll('.city-switch button').forEach(b => b.classList.toggle('active', b.dataset.city === c));
  if (S.allRows) { $('campSearch').value = ''; cityApply(); S.filtered = S.rows.filter(inFilters); fillCascade(); applyFilters(); }
  if (VS.allRows) { VS.drill = vEmptyDrill(); vCityApply(); renderSales(); }
}
function renderCity() {
  const de = $('since').value, ate = $('until').value;
  const rows = (S.allRows || []).filter(r => (!de || r.d >= de) && (!ate || r.d <= ate));
  const linha = (k, nome, rs) => {
    const t = sum(rs), m = metrics(t), ddd = rs.reduce((a, r) => a + (/^\(pelo DDD/.test(r.a) ? r.l : 0), 0);
    return '<tr data-city="' + k + '"' + (CITY === k && k ? ' class="sel"' : '') + '><td>' + esc(nome) + '</td><td>' + fBRL(t.s) + '</td><td>' + fNUM(t.v) + '</td><td>' + fNUM(t.l) + '</td><td>' + fNUM(ddd) + '</td><td>' + fBRL(m.cpl) + '</td><td>' + fNUM(t.m) + '</td><td>' + fBRL(m.mqlCost) + '</td><td>' + fPCT(m.conv) + '</td></tr>';
  };
  $('cityBody').innerHTML = CIDADES.map(([k, n]) => linha(k, n, rows.filter(r => cityOf(r.c) === k))).join('') + linha('', 'Total', rows);
}

function setupFilters() {
  const days = S.rows.map(r => r.d).sort();
  const min = days[0] || S.config.dateStart, max = days[days.length - 1] || S.config.today;
  $('since').min = $('until').min = min; $('since').max = $('until').max = max;
  // Se o usuário não alterou a data, ela acompanha os dados novos (antes a data final ficava presa no dia da 1ª carga e escondia leads mais recentes).
  if (!$('since').value || $('since').value === S.autoSince) $('since').value = min;
  if (!$('until').value || $('until').value === S.autoUntil) $('until').value = max;
  S.autoSince = min; S.autoUntil = max;
  const camps = [...new Set(S.rows.map(r => r.c).filter(Boolean))].sort();
  $('campList').innerHTML = camps.map(c => '<option value="' + esc(c) + '"></option>').join('');
  const pages = [...new Set(S.rows.map(r => r.p || ''))].sort();
  const cur = $('pageFilter').value;
  $('pageFilter').innerHTML = '<option value="">Todas</option>' + pages.map(p => '<option value="' + esc(p) + '">' + esc(p || 'Sem página') + '</option>').join('');
  $('pageFilter').value = pages.indexOf(cur) > -1 ? cur : '';
  fillCascade();
}
function baseCampaignRows() {
  const q = norm($('campSearch').value);
  return q ? S.rows.filter(r => norm(r.c).indexOf(q) > -1) : S.rows;
}
function fillCascade(keepAdset) {
  const base = baseCampaignRows();
  const sets = [...new Set(base.map(r => r.a).filter(Boolean))].sort();
  const curSet = keepAdset ? $('adsetFilter').value : '';
  $('adsetFilter').innerHTML = '<option value="">Todos</option>' + sets.map(a => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('');
  $('adsetFilter').value = sets.indexOf(curSet) > -1 ? curSet : '';
  const sel = $('adsetFilter').value;
  const ads = [...new Set(base.filter(r => !sel || r.a === sel).map(r => r.n).filter(Boolean))].sort();
  const curAd = $('adFilter').value;
  $('adFilter').innerHTML = '<option value="">Todos</option>' + ads.map(a => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('');
  $('adFilter').value = ads.indexOf(curAd) > -1 ? curAd : '';
}
function inFilters(r) {
  const since = $('since').value, until = $('until').value;
  if (since && r.d < since) return false;
  if (until && r.d > until) return false;
  const q = norm($('campSearch').value);
  if (q && norm(r.c).indexOf(q) < 0) return false;
  const a = $('adsetFilter').value; if (a && r.a !== a) return false;
  const n = $('adFilter').value; if (n && r.n !== n) return false;
  const p = $('pageFilter').value; if (p && (r.p || '') !== p) return false;
  return true;
}
function applyFilters() { S.filtered = S.rows.filter(inFilters); renderAll(); }

/* ================= métricas ================= */
function sum(rows) {
  const t = {s:0, im:0, k:0, v:0, l:0, m:0, t:0, u:0};
  rows.forEach(r => { t.s += r.s; t.im += r.im; t.k += r.k; t.v += r.v; t.l += r.l; t.m += r.m; t.t += r.t; t.u += r.u; });
  return t;
}
function metrics(t) {
  return {
    cpl: div(t.s, t.l), cpm: t.im > 0 ? t.s / t.im * 1000 : null, ctr: div(t.k, t.im),
    connect: div(t.v, t.k), conv: div(t.l, t.v), mqlRate: div(t.m, t.l), mqlCost: div(t.s, t.m), track: div(t.t, t.l + t.u)
  };
}
/* Leads de base (Linketree, Instagram, ManyChat, e-mail, Vitalício): somados por data; só os filtros de data valem para eles. */
function sumBase(de, ate) {
  const t = {l:0, m:0};
  (S.base || []).forEach(r => { if ((!de || r.d >= de) && (!ate || r.d <= ate)) { t.l += r.l; t.m += r.m; } });
  return t;
}
function prevRange() {
  const a = $('since').value, b = $('until').value; if (!a || !b) return null;
  const A = new Date(a + 'T12:00:00Z'), B = new Date(b + 'T12:00:00Z');
  const n = Math.round((B - A) / 86400000) + 1;
  const e = new Date(A.getTime() - 86400000), s = new Date(e.getTime() - (n - 1) * 86400000);
  return {s: s.toISOString().slice(0, 10), e: e.toISOString().slice(0, 10)};
}

/* ================= render geral ================= */
function renderAll() { renderCity(); renderHidden(); renderGoals(); renderKpis(); renderChart(); renderFunnel(); renderTable(); renderDecision(); renderDiag(); }

/* Aviso quando algum filtro (data, campanha, público, anúncio, página) esconde leads: evita "sumirem" leads sem explicação. */
function renderHidden() {
  const el = $('hiddenLeads');
  const all = sum(S.rows).l, shown = sum(S.filtered).l, hid = all - shown;
  if (hid <= 0) { el.hidden = true; el.textContent = ''; return; }
  const byDay = {};
  S.rows.forEach(r => { if (r.l > 0 && !inFilters(r)) byDay[r.d] = (byDay[r.d] || 0) + r.l; });
  const dias = Object.keys(byDay).sort().map(d => d.split('-').reverse().slice(0, 2).join('/') + ': ' + byDay[d]).join(' · ');
  el.hidden = false;
  el.innerHTML = '<strong>' + NUM.format(hid) + ' leads</strong> estão fora dos filtros atuais (' + NUM.format(shown) + ' de ' + NUM.format(all) + ' exibidos)' +
    (dias ? ' — por dia: ' + esc(dias) : '') + '. <a href="#" id="clearHidden" style="color:inherit;text-decoration:underline">Limpar filtros</a>';
  $('clearHidden').onclick = e => { e.preventDefault(); $('resetBtn').click(); };
}

/* Metas da campanha inteira (ignora os filtros). Meta de leads = leads de anúncio + leads de base. */
function renderGoals() {
  const M = (S.config && S.config.metas) || {}, el = $('goals');
  const t = sum(S.rows), m = metrics(t), b = sumBase('', '');
  let h = '';
  if (M.cpl > 0) {
    const cpl = m.cpl, ok = cpl != null && cpl <= M.cpl, cls = cpl == null ? '' : ok ? 'ok' : 'over';
    const scale = Math.max(cpl || 0, M.cpl) * 1.15;
    const fill = cpl == null ? 0 : cpl / scale * 100, mark = M.cpl / scale * 100;
    const dif = cpl == null ? '—' : (cpl >= M.cpl ? '+' : '−') + Math.abs(cpl / M.cpl * 100 - 100).toFixed(1).replace('.', ',') + '%';
    const tip = cpl == null ? 'Ainda sem leads de anúncio.' : 'CPL atual ' + fBRL(cpl) + ' · meta ' + fBRL(M.cpl) + ' · ' + (ok ? fBRL(M.cpl - cpl) + ' abaixo da meta' : fBRL(cpl - M.cpl) + ' acima da meta') + '. Investimento ÷ leads de anúncio, campanha inteira (ignora os filtros).';
    h += '<div class="tgoal" title="' + esc(tip) + '"><div class="tg-row"><span class="tg-label">Meta CPL</span><b>' + fBRL(cpl) + '</b><span class="tg-of">/ ' + fBRL(M.cpl) + '</span><span class="tg-st ' + cls + '">' + dif + '</span></div>' +
      '<div class="tg-bar"><i class="' + cls + '" style="width:' + Math.min(100, fill).toFixed(1) + '%"></i><u style="left:' + mark.toFixed(1) + '%"></u></div></div>';
  }
  if (M.leads > 0) {
    const total = t.l + b.l, pct = total / M.leads, ok = pct >= 1;
    const tip = 'Anúncios ' + fNUM(t.l) + ' + base ' + fNUM(b.l) + ' = ' + fNUM(total) + ' de ' + fNUM(M.leads) + ' leads · ' + (ok ? fNUM(total - M.leads) + ' acima da meta' : 'faltam ' + fNUM(M.leads - total)) + '. Campanha inteira (ignora os filtros).';
    h += '<div class="tgoal" title="' + esc(tip) + '"><div class="tg-row"><span class="tg-label">Meta leads</span><b>' + fNUM(total) + '</b><span class="tg-of">/ ' + fNUM(M.leads) + '</span><span class="tg-st ' + (ok ? 'ok' : '') + '">' + fPCT(pct) + '</span></div>' +
      '<div class="tg-bar"><i class="' + (ok ? 'ok' : '') + '" style="width:' + Math.min(100, pct * 100).toFixed(1) + '%"></i></div></div>';
  }
  el.hidden = !h; el.innerHTML = h;
}

function renderKpis() {
  const t = sum(S.filtered), m = metrics(t);
  $('trackBadge').querySelector('b').textContent = fPCT(m.track);
  const pr = prevRange(), pv = pr ? sum(S.rows.filter(r => r.d >= pr.s && r.d <= pr.e)) : null, pm = pv ? metrics(pv) : null;
  const tb = sumBase($('since').value, $('until').value), pb = pr ? sumBase(pr.s, pr.e) : null;
  const items = [
    ['Investimento', fBRL(t.s), 'Meta Ads', 'accent', t.s, pv && pv.s, true],
    ['Leads', fNUM(t.l), 'E-mails únicos inscritos', '', t.l, pv && pv.l, false],
    ['MQL', fNUM(t.m), 'Leads qualificados por cargo e faturamento', '', t.m, pv && pv.m, false],
    ['CPL', fBRL(m.cpl), 'Investimento ÷ leads', 'accent', m.cpl, pm && pm.cpl, true],
    ['Custo por MQL', fBRL(m.mqlCost), 'Investimento ÷ MQL', '', m.mqlCost, pm && pm.mqlCost, true],
    ['Taxa de MQL', fPCT(m.mqlRate), 'MQL ÷ leads', '', m.mqlRate, pm && pm.mqlRate, false],
    ['CPM', fBRL(m.cpm), 'Investimento ÷ impressões × 1.000', '', m.cpm, pm && pm.cpm, true],
    ['CTR do link', fPCT(m.ctr), 'Cliques no link ÷ impressões', '', m.ctr, pm && pm.ctr, false],
    ['Lead de base', fNUM(tb.l), fNUM(tb.m) + (tb.m === 1 ? ' MQL' : ' MQLs'), '', tb.l, pb && pb.l, false, 'Inscritos que não vieram de anúncio (Linketree, Instagram, ManyChat, e-mail, Vitalício). Respeita só as datas do filtro, não campanha, público, anúncio ou página.'],
    ['Conversão da página', fPCT(m.conv), 'Leads ÷ visualizações da página', '', m.conv, pm && pm.conv, false]
  ];
  $('kpis').innerHTML = items.map(([label, value, foot, cls, cur, prev, inv, tip]) => {
    let d = '<span class="kpi-delta">Sem comparativo</span>';
    if (cur != null && prev) {
      const v = (cur - prev) / Math.abs(prev), good = inv ? v < 0 : v > 0;
      d = '<span class="kpi-delta ' + (Math.abs(v) < .005 ? '' : good ? 'good' : 'bad') + '">' + (v > 0 ? '↑ ' : v < 0 ? '↓ ' : '• ') + Math.abs(v * 100).toFixed(1).replace('.', ',') + '% vs período anterior</span>';
    }
    return '<div class="kpi"' + (tip ? ' title="' + esc(tip) + '"' : '') + '><div class="kpi-label">' + esc(label) + '</div><div class="kpi-value ' + cls + '">' + esc(value) + '</div><div class="kpi-footer">' + esc(foot) + '</div>' + d + '</div>';
  }).join('');
}

function renderChart() {
  const map = {};
  S.filtered.forEach(r => { const x = map[r.d] || (map[r.d] = {s:0, l:0, m:0}); x.s += r.s; x.l += r.l; x.m += r.m; });
  const days = Object.keys(map).sort();
  if (S.chart) { S.chart.destroy(); S.chart = null; }
  if (!window.Chart) { $('chartFallback').hidden = false; return; }
  $('chartFallback').hidden = true;
  const tick = {color: '#72757e', font: {size: 10}};
  try {
    S.chart = new Chart($('chart'), {
      data: {
        labels: days.map(d => d.slice(8, 10) + '/' + d.slice(5, 7)),
        datasets: [
          {type:'line', label:'Investimento', data: days.map(d => map[d].s), borderColor:'#5f6672', tension:.35, borderWidth:2, pointRadius:2.5, yAxisID:'money'},
          {type:'line', label:'CPL', data: days.map(d => map[d].l > 0 ? map[d].s / map[d].l : 0), borderColor:'#ffb020', tension:.35, borderWidth:2, pointRadius:2.5, yAxisID:'money'},
          {type:'bar', label:'Leads', data: days.map(d => map[d].l), backgroundColor:'rgba(8,127,245,.22)', borderColor:'#087ff5', borderWidth:1, borderRadius:6, yAxisID:'count'},
          {type:'bar', label:'MQL', data: days.map(d => map[d].m), backgroundColor:'rgba(32,200,117,.28)', borderColor:'#20c875', borderWidth:1, borderRadius:6, yAxisID:'count'}
        ]
      },
      options: {
        responsive:true, maintainAspectRatio:false, animation:false, interaction:{mode:'index', intersect:false},
        plugins: {
          legend: {labels: {color:'#a6a8b1', usePointStyle:true, boxWidth:10, font:{size:11}}},
          tooltip: {backgroundColor:'#18191f', titleColor:'#fff', bodyColor:'#c8cad0', borderColor:'#343740', borderWidth:1, callbacks: {
            title: it => it.length ? days[it[0].dataIndex] : '',
            label: c => c.dataset.label + ': ' + (c.dataset.yAxisID === 'money' ? fBRL(c.raw) : fNUM(c.raw))
          }}
        },
        scales: {
          x: {ticks: tick, grid: {display:false}},
          money: {position:'left', beginAtZero:true, ticks: Object.assign({callback: v => 'R$ ' + NUM.format(v)}, tick), grid: {color:'rgba(255,255,255,.055)'}},
          count: {position:'right', beginAtZero:true, ticks: Object.assign({precision:0}, tick), grid: {drawOnChartArea:false}}
        }
      }
    });
  } catch (e) { $('chartFallback').hidden = false; }
}

function renderFunnel() {
  const t = sum(S.filtered);
  const st = [['Impressões', t.im, 'Topo do funil'], ['Cliques no link', t.k, 'CTR'], ['Visualização de página', t.v, 'Connect Rate'], ['Leads', t.l, 'Conversão da página'], ['MQL', t.m, 'Taxa de MQL']];
  const widths = [100, 90, 80, 70, 60];
  $('funnelBox').innerHTML = st.map((s, i) => {
    let h = '<div class="stage" style="width:' + widths[i] + '%"><div><b>' + esc(s[0]) + '</b><small>' + esc(s[2]) + '</small></div><div class="v">' + fNUM(s[1]) + '</div></div>';
    if (i < st.length - 1) h += '<div class="conn"><span>↓</span><i>' + fPCT(div(st[i + 1][1], s[1]) || 0) + '</i></div>';
    return h;
  }).join('');
}

/* ================= detalhamento ================= */
/* Agrupamento pelo ID do Meta (campanhas, públicos e anúncios com o mesmo nome mas IDs diferentes ficam em linhas separadas).
   Só quando não há ID (lead sem correspondência) usa o nome, dentro da campanha/público de origem. */
const kCamp = r => r.ci ? 'id:' + r.ci : 'n:' + norm(r.c);
const kSet = r => r.ai ? 'id:' + r.ai : kCamp(r) + '|n:' + norm(r.a);
const kAd = r => r.ni ? 'id:' + r.ni : kSet(r) + '|n:' + norm(r.n);
function groupRows(level) {
  const map = {};
  S.filtered.forEach(r => {
    if (level === 'adset' || level === 'ad') {
      if (S.drill.camp && kCamp(r) !== S.drill.camp) return;
    }
    if (level === 'ad' && S.drill.adset && kSet(r) !== S.drill.adset) return;
    let key, name;
    if (level === 'campaign') { key = kCamp(r); name = r.c; }
    else if (level === 'adset') { key = kSet(r); name = r.a; }
    else if (level === 'ad') { key = kAd(r); name = r.n; }
    else { key = r.p || ''; name = r.p || 'Sem página'; }
    if (!name) return;
    const x = map[key] || (map[key] = {key, name, id:'', campKey:'', campName:'', adsetKey:'', adsetName:'', t:{s:0, im:0, k:0, v:0, l:0, m:0, t:0, u:0}});
    const id = level === 'campaign' ? r.ci : level === 'adset' ? r.ai : level === 'ad' ? r.ni : '';
    if (id && !x.id) x.id = id;
    x.campKey = kCamp(r); x.campName = r.c;
    x.adsetKey = kSet(r); x.adsetName = r.a;
    ['s', 'im', 'k', 'v', 'l', 'm', 't', 'u'].forEach(f => x.t[f] += r[f]);
  });
  return Object.values(map);
}

function scoreOf(t, m) {
  const g = S.targets || {}, W = {cpl:30, mql:25, ctr:15, conv:15, conn:10, vol:5};
  const neutral = w => w * .5;
  const hi = (v, tg, w) => tg > 0 ? w * Math.max(0, Math.min(1, (v || 0) / tg)) : neutral(w);
  const lo = (v, tg, w) => tg > 0 ? (v > 0 ? w * Math.max(0, Math.min(1, tg / v)) : 0) : neutral(w);
  let s = (t.l > 0 ? lo(m.cpl, g.cpl, W.cpl) : 0) + hi(m.mqlRate, g.mqlRate, W.mql) + hi(m.ctr, g.ctr, W.ctr) + hi(m.conv, g.pageConversion, W.conv) + hi(m.connect, g.connectRate, W.conn) + (g.minSpend > 0 ? W.vol * Math.min(1, t.s / g.minSpend) : neutral(W.vol));
  if (g.minSpend > 0 && t.s < g.minSpend) s = Math.min(s, 59);
  if (g.minSpend > 0 && t.s >= g.minSpend && t.l === 0) s = Math.min(s, 39);
  return Math.round(Math.max(0, Math.min(100, s)));
}
function worstKpis(t, m) {
  const g = S.targets || {};
  if (g.minSpend > 0 && t.s < g.minSpend) return [];
  const out = [];
  // menor é melhor
  if (g.cpl > 0) {
    if (t.s > 0 && t.l === 0) out.push({k:'CPL', dev:9.99, txt:'sem leads', det:'CPL: sem leads com ' + fBRL(t.s) + ' investidos (meta ' + fBRL(g.cpl) + ')'});
    else if (m.cpl != null && m.cpl > g.cpl) { const d = m.cpl / g.cpl - 1; out.push({k:'CPL', dev:d, txt:'+' + Math.round(d * 100) + '%', det:'CPL ' + fBRL(m.cpl) + ' · meta ' + fBRL(g.cpl) + ' (+' + Math.round(d * 100) + '%)'}); }
  }
  // maior é melhor
  [['Taxa MQL', m.mqlRate, g.mqlRate], ['CTR', m.ctr, g.ctr], ['Conv. página', m.conv, g.pageConversion], ['Connect Rate', m.connect, g.connectRate]].forEach(([k, v, meta]) => {
    if (!(meta > 0)) return;
    const val = v || 0;
    if (val < meta) { const d = 1 - val / meta; out.push({k, dev:d, txt:'−' + Math.round(d * 100) + '%', det:k + ' ' + fPCT(val) + ' · meta ' + fPCT(meta) + ' (−' + Math.round(d * 100) + '%)'}); }
  });
  return out.sort((a, b) => b.dev - a.dev);
}
function gargaloCell(e) {
  const w = e.worst || [];
  if (!w.length || (e.rec.cls !== 'pause' && e.rec.cls !== 'reduce')) return '<td class="gar-empty">—</td>';
  const tip = esc('Fora da meta, do pior para o menos pior:\n' + w.map(x => '• ' + x.det).join('\n'));
  return '<td title="' + tip + '" style="cursor:help"><span class="gar"><i></i>' + esc(w[0].k) + ' ' + esc(w[0].txt) + '</span>' + (w.length > 1 ? '<small class="gar-more">+' + (w.length - 1) + '</small>' : '') + '</td>';
}
function kcell(e, k, texto) {
  const w = e.worst || [], i = w.findIndex(x => x.k === k);
  if (i < 0) return '<td>' + texto + '</td>';
  const pior = i === 0;
  return '<td class="miss' + (pior ? ' worst' : '') + '" title="' + esc((pior ? 'Pior KPI em relação à meta · ' : 'Fora da meta · ') + w[i].det) + '">' + texto + '</td>';
}
function worstHtml(w) {
  if (!w.length) return '';
  const tip = esc('Fora da meta (do pior para o menos pior):\n' + w.map(x => '• ' + x.det).join('\n'));
  return '<div class="kpi-worst" title="' + tip + '"><span class="wchip">' + esc(w[0].k) + ' ' + esc(w[0].txt) + '</span>' + (w.length > 1 ? '<span class="wchip more">+' + (w.length - 1) + '</span>' : '') + '</div>';
}
function recOf(t, m, score) {
  const g = S.targets || {};
  if (g.minSpend > 0 && t.s < g.minSpend) return {label:'Aguardar dados', cls:''};
  if (g.minSpend > 0 && t.s >= g.minSpend && t.l === 0) return {label:'Pausar / revisar', cls:'pause'};
  const bad = [g.cpl > 0 && m.cpl > g.cpl * 1.2, g.mqlRate > 0 && (m.mqlRate || 0) < g.mqlRate * .8, g.ctr > 0 && (m.ctr || 0) < g.ctr * .8, g.pageConversion > 0 && (m.conv || 0) < g.pageConversion * .8, g.connectRate > 0 && (m.connect || 0) < g.connectRate * .8].filter(Boolean).length;
  if (score >= 80 && t.l >= 5) return {label:'Escalar', cls:'scale'};
  if (score < 40 || bad >= 3) return {label:'Pausar / revisar', cls:'pause'};
  if (score < 60 || bad >= 2) return {label:'Reduzir / revisar', cls:'reduce'};
  return {label:'Manter', cls:''};
}

function statusInfo(level, id) {
  const map = level === 'campaign' ? S.statuses.campaigns : level === 'adset' ? S.statuses.adsets : S.statuses.ads;
  return id ? map[id] : null;
}
function statusView(level, id) {
  const i = statusInfo(level, id);
  if (!i) return S.statusState === 'loading' || S.statusState === 'idle' ? {k:'unknown', label:'Carregando...', cls:'b-unk'} : {k:'unknown', label:id ? 'Indisponível' : 'Sem ID', cls:'b-unk'};
  if (i.status === 'PAUSED') return {k:'paused', label:'Desativado', cls:'b-off'};
  if (i.status === 'ACTIVE' && i.effective === 'ACTIVE') return {k:'active', label:'Ativo', cls:'b-on'};
  if (i.status === 'ACTIVE') return {k:'limited', label:'Não entregando', cls:'b-warn'};
  return {k:'unknown', label:i.status === 'UNKNOWN' ? 'Desconhecido' : i.status, cls:'b-unk'};
}
function budgetView(level, id) {
  const i = statusInfo(level, id);
  if (!i) return {label: S.statusState === 'ready' ? '—' : 'Carregando...', editable:false};
  if (i.dailyBudget > 0) return {label: fBRL(i.dailyBudget / 100) + ' / dia', type:'DAILY', value:i.dailyBudget / 100, editable: i.accountOk};
  if (i.lifetimeBudget > 0) return {label: fBRL(i.lifetimeBudget / 100) + ' total', note:'Vitalício', type:'LIFETIME', value:i.lifetimeBudget / 100, editable: i.accountOk};
  return {label: level === 'campaign' ? 'Nos conjuntos' : 'Na campanha', note: level === 'campaign' ? 'ABO' : 'CBO', editable:false};
}

const COLS = {
  campaign: {label:'Campanha', status:true, budget:true},
  adset: {label:'Público / Conjunto', status:true, budget:true},
  ad: {label:'Anúncio', status:true, budget:false},
  page: {label:'Página', status:false, budget:false}
};

function sortVal(e, key, total, level) {
  const m = e.m;
  return ({name: norm(e.name), status: statusView(level || S.level, e.id).label, spend: e.t.s, leads: e.t.l, cpl: m.cpl == null ? Infinity : m.cpl, mql: e.t.m,
    mqlCost: m.mqlCost == null ? Infinity : m.mqlCost, mqlRate: m.mqlRate || 0, cpm: m.cpm || 0, ctr: m.ctr || 0, connect: m.connect || 0, conv: m.conv || 0, track: m.track || 0,
    share: total > 0 ? e.t.s / total : 0, score: e.score, rec: e.rec.label})[key];
}

function renderTable() {
  const cfg = COLS[S.level];
  $('statusWrap').style.display = cfg.status ? 'flex' : 'none';
  loadStatuses();
  try {
    renderCrumb();
    renderLevelTable(S.level, 'thead', 'tbody', 'view');
  } catch (err) {
    // Mostra o erro real na tela (em vez de a tabela ficar vazia) para facilitar o diagnóstico.
    $('tbody').innerHTML = '<tr><td colspan="20" class="empty">Erro ao montar a tabela: ' + esc(err && err.message ? err.message : err) + '</td></tr>';
    if (window.console) console.error(err);
  }
}

function renderLevelTable(level, theadId, tbodyId, viewKey) {
  const cfg = COLS[level], hasStatus = cfg.status, hasBudget = cfg.budget;

  let list = groupRows(level);
  const total = list.reduce((a, e) => a + e.t.s, 0);
  list.forEach(e => { e.m = metrics(e.t); e.score = scoreOf(e.t, e.m); e.rec = recOf(e.t, e.m, e.score); e.worst = worstKpis(e.t, e.m); });

  const q = norm($('tableSearch').value), sf = $('statusFilter').value;
  list = list.filter(e => {
    if (q && norm(e.name + ' ' + e.campName + ' ' + e.adsetName).indexOf(q) < 0) return false;
    if (hasStatus && sf !== 'all' && statusView(level, e.id).k !== sf) return false;
    return true;
  });
  list.sort((a, b) => {
    const va = sortVal(a, S.sort.key, total, level), vb = sortVal(b, S.sort.key, total, level);
    const c = typeof va === 'string' ? va.localeCompare(vb, 'pt-BR') : va - vb;
    return S.sort.dir === 'asc' ? c : -c;
  });
  S[viewKey] = list;

  const arrow = k => S.sort.key === k ? '<span class="arrow">' + (S.sort.dir === 'asc' ? '▲' : '▼') + '</span>' : '';
  const th = (k, l) => '<th class="sortable" data-sort="' + k + '">' + esc(l) + arrow(k) + '</th>';
  $(theadId).innerHTML =
    (hasStatus ? '<th>Ativar / Desativar</th>' : '') + th('name', cfg.label) + (level === 'ad' ? '<th>Prévia</th>' : '') + (hasStatus ? th('status', 'Status') : '') + (hasBudget ? '<th>Orçamento</th>' : '') +
    th('score', 'Score') + th('rec', 'Ação recomendada') + th('spend', 'Investimento') + th('leads', 'Leads') + th('cpl', 'CPL') + th('mql', 'MQL') + th('mqlCost', 'Custo MQL') + th('mqlRate', 'Taxa MQL') +
    th('cpm', 'CPM') + th('ctr', 'CTR') + th('connect', 'Connect Rate') + th('conv', 'Conv. página') + th('track', '% rastreados') + th('share', '% do investimento') + '<th>Pior KPI</th>';

  const colCount = $(theadId).children.length;
  if (!list.length) { $(tbodyId).innerHTML = '<tr><td colspan="' + colCount + '" class="empty">Nenhum resultado para os filtros selecionados.</td></tr>'; return; }

  const T = sum(list.map(e => e.t)); // total das linhas exibidas
  const Tt = {s:0, im:0, k:0, v:0, l:0, m:0, t:0, u:0}; list.forEach(e => ['s', 'im', 'k', 'v', 'l', 'm', 't', 'u'].forEach(f => Tt[f] += e.t[f]));
  const Tm = metrics(Tt);
  const pad = (hasStatus ? 1 : 0);
  let html = '<tr class="total">' + (hasStatus ? '<td>—</td>' : '') + '<td>Total (' + NUM.format(list.length) + (list.length === 1 ? ' item' : ' itens') + ')</td>' + (level === 'ad' ? '<td>—</td>' : '') +
    (hasStatus ? '<td>—</td>' : '') + (hasBudget ? '<td>—</td>' : '') + '<td>—</td><td>—</td>' +
    '<td>' + fBRL(Tt.s) + '</td><td>' + fNUM(Tt.l) + '</td><td>' + fBRL(Tm.cpl) + '</td><td>' + fNUM(Tt.m) + '</td><td>' + fBRL(Tm.mqlCost) + '</td><td>' + fPCT(Tm.mqlRate) + '</td>' +
    '<td>' + fBRL(Tm.cpm) + '</td><td>' + fPCT(Tm.ctr) + '</td><td>' + fPCT(Tm.connect) + '</td><td>' + fPCT(Tm.conv) + '</td><td>' + fPCT(Tm.track) + '</td><td>100,00%</td><td>—</td></tr>';

  html += list.map((e, i) => {
    let nameCell;
    if (level === 'campaign') nameCell = '<button type="button" class="link" data-drill="campaign" data-i="' + i + '"><span>' + esc(e.name) + '</span><span class="ar">›</span></button>';
    else if (level === 'adset') nameCell = '<button type="button" class="link" data-drill="adset" data-i="' + i + '"><span>' + esc(e.name) + '</span><span class="ar">›</span></button>';
    else nameCell = esc(e.name);

    let statusTd = '', toggleTd = '', budgetTd = '';
    if (hasStatus) {
      const sv = statusView(level, e.id), info = statusInfo(level, e.id);
      statusTd = '<td><span class="badge ' + sv.cls + '">' + esc(sv.label) + '</span></td>';
      const can = !!(e.id && info && info.accountOk && (info.status === 'ACTIVE' || info.status === 'PAUSED'));
      const on = info && info.status === 'ACTIVE';
      toggleTd = '<td><div class="toggle-wrap"><button type="button" class="toggle ' + (on ? 'on' : '') + '" data-act="status" data-i="' + i + '" ' + (can ? '' : 'disabled ') +
        'aria-label="' + (on ? 'Desativar' : 'Ativar') + ' ' + esc(cfg.label.toLowerCase()) + '" title="' + (can ? (on ? 'Desativar' : 'Ativar') : (e.id ? 'Status indisponível' : 'Sem ID Meta')) + '"></button><span class="toggle-label">' + (on ? 'Ligado' : info && info.status === 'PAUSED' ? 'Desligado' : '—') + '</span></div></td>';
    }
    if (hasBudget) {
      const b = budgetView(level, e.id);
      budgetTd = '<td><div class="budget"><b>' + esc(b.label) + '</b>' + (b.note ? '<small>' + esc(b.note) + '</small>' : '') +
        (b.editable ? '<button type="button" class="edit" data-act="budget" data-i="' + i + '" title="Alterar orçamento">✎</button>' : '') + '</div></td>';
    }
    const sc = e.score >= 70 ? 'good' : e.score >= 45 ? 'mid' : 'bad';
    const prev = level === 'ad' ? '<td>' + (e.id ? '<button type="button" class="preview-btn" data-act="preview" data-i="' + i + '">Ver prévia ↗</button>' : '<span title="Sem Ad ID na aba Meta. Rode preencherIdsMeta no Apps Script.">Sem Ad ID</span>') + '</td>' : '';
    return '<tr>' + toggleTd + '<td class="name-cell" data-tip="' + esc(e.name) + '" data-tip2="' + esc(level === 'page' ? '' : level === 'campaign' ? 'Clique para abrir os conjuntos' : level === 'adset' ? 'Clique para abrir os anúncios · Campanha: ' + e.campName : 'Campanha: ' + e.campName + ' · Conjunto: ' + e.adsetName) + '">' + nameCell + '</td>' + prev + statusTd + budgetTd +
      '<td><span class="score ' + sc + '">' + e.score + '</span></td><td><span class="act ' + e.rec.cls + '">' + esc(e.rec.label) + '</span></td>' +
      '<td>' + fBRL(e.t.s) + '</td><td>' + fNUM(e.t.l) + '</td>' + '<td>' + fBRL(e.m.cpl) + '</td>' + '<td>' + fNUM(e.t.m) + '</td><td>' + fBRL(e.m.mqlCost) + '</td>' + '<td>' + fPCT(e.m.mqlRate) + '</td>' + '' +
      '<td>' + fBRL(e.m.cpm) + '</td>' + '<td>' + fPCT(e.m.ctr) + '</td>' + '' + '<td>' + fPCT(e.m.connect) + '</td>' + '' + '<td>' + fPCT(e.m.conv) + '</td>' + '<td>' + fPCT(e.m.track) + '</td><td>' + fPCT(total > 0 ? e.t.s / total : 0) + '</td>' + gargaloCell(e) + '</tr>';
  }).join('');
  $(tbodyId).innerHTML = html;
}

function renderCrumb() {
  const el = $('crumb');
  const ativo = (S.level === 'adset' || S.level === 'ad') && (S.drill.campName || S.drill.adsetName);
  if (!ativo) { el.hidden = true; el.innerHTML = ''; return; }
  const chip = (rot, nome, acao) => '<span class="sel-chip"><span>' + rot + ': <b>' + esc(nome) + '</b></span><button type="button" data-crumb="' + acao + '" aria-label="Remover filtro de ' + rot.toLowerCase() + '" title="Remover">✕</button></span>';
  let c = '<span class="sel-label">Mostrando apenas:</span>';
  if (S.drill.campName) c += chip('Campanha', S.drill.campName, 'clearcamp');
  if (S.drill.adsetName && S.level === 'ad') c += chip('Conjunto', S.drill.adsetName, 'clearadset');
  el.innerHTML = c; el.hidden = false;
}
function setLevel(level, keepDrill) {
  S.level = level;
  if (!keepDrill) S.drill = {camp:'', campName:'', adset:'', adsetName:''};
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.level === level));
  $('tableSearch').value = '';
  $('detailSub').textContent = level === 'page' ? 'Compare as páginas no período selecionado' : 'Compare a performance por ' + COLS[level].label.toLowerCase();
  renderTable();
}

/* ================= decisão ================= */
function renderDecision() {
  const t = sum(S.filtered), m = metrics(t), g = S.targets || {};
  const pr = prevRange(), pv = pr ? sum(S.rows.filter(r => r.d >= pr.s && r.d <= pr.e)) : null, pm = pv ? metrics(pv) : null;
  const stages = [['Impressão → Clique', m.ctr], ['Clique → Visualização da página', m.connect], ['Visualização → Lead', m.conv], ['Lead → MQL', m.mqlRate]].filter(s => s[1] != null);
  const gargalo = stages.length ? stages.slice().sort((a, b) => a[1] - b[1])[0] : null;
  $('summary').innerHTML = 'No período foram <strong>' + fNUM(t.l) + ' leads</strong> (' + fNUM(t.m) + ' MQL) com <strong>' + fBRL(t.s) + '</strong> investidos; CPL de <strong>' + fBRL(m.cpl) + '</strong>' +
    (m.mqlCost != null ? ' e custo por MQL de <strong>' + fBRL(m.mqlCost) + '</strong>' : '') + '. ' +
    (gargalo ? 'A etapa mais fraca do funil é <strong>' + esc(gargalo[0]) + '</strong> (' + fPCT(gargalo[1]) + ').' : '');

  const camps = groupRows('campaign').map(e => ({e, m: metrics(e.t)}));
  const best = camps.filter(x => x.e.t.l > 0 && x.e.t.s > 0 && x.m.cpl != null).sort((a, b) => a.m.cpl - b.m.cpl)[0];
  const worst = camps.filter(x => x.e.t.s > 0 && x.m.cpl != null).sort((a, b) => b.m.cpl - a.m.cpl)[0];
  const pill = (txt, cls) => '<span class="pill ' + cls + '">' + txt + '</span>';
  $('pills').innerHTML = [
    best ? pill('Melhor CPL: ' + esc(best.e.name) + ' · ' + fBRL(best.m.cpl), 'good') : '',
    worst && worst !== best ? pill('Maior CPL: ' + esc(worst.e.name) + ' · ' + fBRL(worst.m.cpl), 'bad') : '',
    pill('CTR: ' + fPCT(m.ctr) + (g.ctr ? ' · meta ' + fPCT(g.ctr) : ''), g.ctr ? ((m.ctr || 0) < g.ctr ? 'bad' : 'good') : ''),
    pill('Taxa MQL: ' + fPCT(m.mqlRate) + (g.mqlRate ? ' · meta ' + fPCT(g.mqlRate) : ''), g.mqlRate ? ((m.mqlRate || 0) < g.mqlRate ? 'bad' : 'good') : '')
  ].join('');

  const al = [];
  const sp = camps.map(x => x.e.t.s).filter(v => v > 0).sort((a, b) => a - b), med = sp.length ? sp[Math.floor(sp.length / 2)] : 0;
  camps.forEach(x => { if (x.e.t.l === 0 && x.e.t.s >= med && med > 0) al.push({c:'critical', t: esc(x.e.name) + ' gastou ' + fBRL(x.e.t.s) + ' sem lead.'}); });
  if (pm && pm.cpl && m.cpl && (m.cpl - pm.cpl) / pm.cpl > .15) al.push({c:'critical', t:'CPL subiu ' + (((m.cpl - pm.cpl) / pm.cpl) * 100).toFixed(1).replace('.', ',') + '% versus o período anterior.'});
  if (pm && pm.ctr && m.ctr && (m.ctr - pm.ctr) / pm.ctr < -.15) al.push({c:'critical', t:'CTR caiu ' + (Math.abs((m.ctr - pm.ctr) / pm.ctr) * 100).toFixed(1).replace('.', ',') + '% versus o período anterior.'});
  if (g.cpl && m.cpl && m.cpl > g.cpl) al.push({c:'critical', t:'CPL atual (' + fBRL(m.cpl) + ') acima da meta (' + fBRL(g.cpl) + ').'});
  if (g.mqlRate && (m.mqlRate || 0) < g.mqlRate) al.push({c:'critical', t:'Taxa de MQL (' + fPCT(m.mqlRate) + ') abaixo da meta (' + fPCT(g.mqlRate) + ').'});
  if (g.pageConversion && (m.conv || 0) < g.pageConversion) al.push({c:'critical', t:'Conversão da página (' + fPCT(m.conv) + ') abaixo da meta (' + fPCT(g.pageConversion) + ').'});
  if (best) al.push({c:'good', t:'Oportunidade: ' + esc(best.e.name) + ' tem o menor CPL do período.'});
  if (!al.length) al.push({c:'good', t:'Nenhum alerta crítico com os dados do período.'});
  $('alerts').innerHTML = al.slice(0, 6).map(a => '<div class="alert ' + a.c + '"><i></i><span>' + a.t + '</span></div>').join('');
}

function renderDiag() {
  const d = S.diagnostics; if (!d) return;
  const L = d.leads, M = d.match;
  const li = [
    'Fonte de MQL: ' + d.mqlRegra + '.',
    'Meta: ' + NUM.format(d.metaRows) + ' registros (sem página: ' + NUM.format(d.metaSemPagina) + '; sem Ad ID: ' + NUM.format(d.metaSemId) + ').',
    'Leads de base: ' + NUM.format(d.baseLeads || 0) + ' (' + NUM.format(d.baseMql || 0) + ' MQL) · origens contadas: ' + (d.baseOrigens || '—') + ' · ' + NUM.format(d.baseDuplicados || 0) + ' repetidos removidos.',
    'Inscritos: ' + NUM.format(L.linhas) + ' linhas lidas · ' + NUM.format(d.leadsUnicos) + ' leads contados (' + NUM.format(d.pessoasUnicas || 0) + ' pessoas únicas) · ' + NUM.format(L.duplicados) + ' repetidos removidos.',
    'Contagem de leads: ' + (d.dedupModo === 'email' ? 'cada e-mail conta 1x no total (fica na 1ª campanha em que se inscreveu).' : 'cada e-mail conta 1x por campanha (quem se inscreve em outra campanha também aparece nela).'),
    'Ignorados: ' + NUM.format(L.semEmail) + ' sem e-mail válido, ' + NUM.format(L.semData) + ' sem data, ' + NUM.format(L.antesDoInicio) + ' antes do início, ' + NUM.format(L.foraDaCampanha) + ' de outras campanhas · ' + NUM.format(L.semCampanha || 0) + ' sem campanha informada (contam como não rastreados).',
    'Cruzamento Meta x inscrito: ' + NUM.format(M.anuncio) + ' por anúncio · ' + NUM.format(M.conjunto) + ' por conjunto · ' + NUM.format(M.campanha) + ' por campanha · ' + NUM.format(M.semMatch) + ' sem correspondência.',
    d.semGasto ? ('Estrutura da campanha (Meta): ' + (d.semGasto.erro ? (d.semGasto.erro === 'desligado' ? 'desligada.' : 'não carregada — ' + d.semGasto.erro) : NUM.format(d.semGasto.adsets) + ' públicos e ' + NUM.format(d.semGasto.ads) + ' anúncios sem gasto incluídos na tabela.')) : '',
    'Cruzamento exige ID único ou nome idêntico (ignorando maiúsculas/acentos). Anúncios com nome repetido em IDs diferentes caem para o nível acima.'
  ];
  $('diag').innerHTML = li.filter(Boolean).map(x => '<li>' + esc(x) + '</li>').join('');
}

/* ================= status Meta ================= */
/* Status/orçamento: busca só o que está na tela (nível atual + campanha/público selecionados) e guarda o último valor no navegador
   para aparecer na hora enquanto a Meta responde. */
const STATUS_LS = 'vita_status_cache_v1';
try { const c = JSON.parse(localStorage.getItem(STATUS_LS) || 'null'); if (c && c.s && Date.now() - c.t < 86400000) S.statuses = c.s; } catch (e) {}
S.fresh = {ads:{}, adsets:{}, campaigns:{}};
function saveStatusCache() { try { localStorage.setItem(STATUS_LS, JSON.stringify({t: Date.now(), s: S.statuses})); } catch (e) {} }
function resetStatusFresh() { S.fresh = {ads:{}, adsets:{}, campaigns:{}}; if (S.statusState !== 'loading') S.statusState = 'idle'; }
async function loadStatuses() {
  if (S.statusState === 'loading' || S.statusState === 'error') return;
  const ids = {ads:[], adsets:[], campaigns:[]};
  const add = (k, v) => { if (/^\d+$/.test(v || '') && !S.fresh[k][v] && ids[k].indexOf(v) < 0) ids[k].push(v); };
  const lvl = S.level;
  (S.filtered.length ? S.filtered : S.rows).forEach(r => {
    if (lvl === 'campaign') { add('campaigns', r.ci); return; }
    if (lvl !== 'adset' && lvl !== 'ad') return;
    if (S.drill.camp && kCamp(r) !== S.drill.camp) return;
    if (lvl === 'ad' && S.drill.adset && kSet(r) !== S.drill.adset) return;
    if (lvl === 'adset') add('adsets', r.ai); else add('ads', r.ni);
  });
  if (!ids.ads.length && !ids.adsets.length && !ids.campaigns.length) { if (S.statusState === 'idle') S.statusState = 'ready'; return; }
  S.statusState = 'loading';
  try {
    const r = await rpc('getEntityStatuses', ids);
    ['ads', 'adsets', 'campaigns'].forEach(k => { Object.assign(S.statuses[k], r[k] || {}); ids[k].forEach(id => { S.fresh[k][id] = true; }); });
    S.statusState = 'ready';
    saveStatusCache();
  } catch (e) { S.statusState = 'error'; notice([e.message], true); }
  renderTable();
}

/* ================= ações protegidas ================= */
function requireAuth(fn) { if (S.token && S.user) fn(); else openLogin(fn); }
let afterLogin = null;
function openLogin(fn) { afterLogin = typeof fn === 'function' ? fn : null; $('loginErr').textContent = ''; $('loginModal').hidden = false; refreshAuthUi(); setTimeout(() => $('email').focus(), 30); }
function closeLogin() { $('loginModal').hidden = true; $('password').value = ''; afterLogin = null; }
function refreshAuthUi() {
  const on = !!(S.token && S.user);
  $('authBtn').textContent = on ? 'Acesso liberado' : 'Entrar'; $('authBtn').classList.toggle('ok', on);
  $('importBtn').hidden = !on;
  const si = $('sessionInfo'); si.hidden = !on;
  si.innerHTML = on ? 'Sessão ativa · <button type="button" id="logoutBtn" style="border:0;background:transparent;color:#5eb0ff;padding:0">Sair</button>' : '';
  if (on) { $('logoutBtn').onclick = logout; loadHistory(); }
}
async function login(e) {
  e.preventDefault(); const b = $('loginSubmit'); b.disabled = true; b.textContent = 'Entrando...'; $('loginErr').textContent = '';
  try {
    const r = await rpc('loginDashboard', $('email').value, $('password').value);
    S.token = r.token; S.user = r.email;
    try { sessionStorage.setItem('vita_token', S.token); } catch (x) {}
    $('password').value = ''; const fn = afterLogin; afterLogin = null; $('loginModal').hidden = true; refreshAuthUi();
    if (fn) fn();
  } catch (err) { $('loginErr').textContent = err.message; }
  finally { b.disabled = false; b.textContent = 'Entrar'; $('password').value = ''; }
}
async function logout() {
  const t = S.token; S.token = ''; S.user = '';
  try { sessionStorage.removeItem('vita_token'); } catch (x) {}
  closeLogin(); refreshAuthUi();
  $('historyBody').innerHTML = '<tr><td colspan="6" class="empty">Entre no acesso administrativo para carregar o histórico.</td></tr>';
  if (t) try { await rpc('logoutDashboard', t); } catch (x) {}
}
async function checkSession() {
  if (!S.token) { refreshAuthUi(); return; }
  try { const r = await rpc('getDashboardAuthSession', S.token); if (r.authenticated) S.user = r.email; else { S.token = ''; try { sessionStorage.removeItem('vita_token'); } catch (x) {} } }
  catch (e) { S.token = ''; }
  refreshAuthUi();
}
async function loadHistory() {
  const body = $('historyBody'); if (!S.token) return;
  body.innerHTML = '<tr><td colspan="6" class="empty">Carregando histórico...</td></tr>';
  try {
    const rows = await rpc('getAuditLog', S.token);
    body.innerHTML = rows.length ? rows.map(r => '<tr><td>' + esc(r.timestamp) + '</td><td>' + esc(r.user) + '</td><td>' + esc(r.entity) + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.before) + '</td><td>' + esc(r.after) + '</td></tr>').join('') : '<tr><td colspan="6" class="empty">Nenhuma alteração registrada ainda.</td></tr>';
  } catch (e) { body.innerHTML = '<tr><td colspan="6" class="empty">' + esc(e.message) + '</td></tr>'; }
}

const TYPE = {campaign:'campaign', adset:'adset', ad:'ad'};
const TYPE_LABEL = {campaign:'campanha', adset:'conjunto/público', ad:'anúncio'};
function afterWrite() { S.statusState = 'idle'; resetStatusFresh(); renderTable(); loadHistory(); }

function toggleStatus(e, level) {
  level = level || S.level;
  const info = statusInfo(level, e.id); if (!info) return;
  const next = info.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
  if (!confirm('Deseja realmente ' + (next === 'PAUSED' ? 'desativar' : 'ativar') + ' esta ' + TYPE_LABEL[level] + '?\n\n' + e.name)) return;
  rpc('setEntityStatus', TYPE[level], e.id, next, S.token).then(afterWrite).catch(err => { notice([err.message], true); renderTable(); });
}
function editBudget(e, level) {
  level = level || S.level;
  const b = budgetView(level, e.id); if (!b.editable) return;
  const txt = prompt('Novo orçamento ' + (b.type === 'DAILY' ? 'diário' : 'vitalício') + ' em R$ para:\n' + e.name, b.value.toLocaleString('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2}));
  if (txt === null) return;
  let t = txt.trim().replace(/R\$|\s/g, ''); if (t.indexOf(',') > -1) t = t.replace(/\./g, '').replace(',', '.');
  const v = Number(t);
  if (!isFinite(v) || v < 1) { alert('Informe um valor de pelo menos R$ 1,00.'); return; }
  if (!confirm('Confirmar novo orçamento ' + (b.type === 'DAILY' ? 'diário' : 'vitalício') + ' de ' + fBRL(v) + '?')) return;
  rpc('setEntityBudget', TYPE[level], e.id, v, b.type, S.token).then(afterWrite).catch(err => { notice([err.message], true); renderTable(); });
}

/* ================= prévia ================= */
function igOk(u) { return /^https:\/\/([a-z0-9-]+\.)*(instagram|facebook)\.com\//i.test(u || ''); }
function openPreview(e) {
  const direto = S.links[e.id];
  if (igOk(direto)) { window.open(direto, '_blank', 'noopener'); return; }
  // Sem link salvo: abre a aba já no clique (evita bloqueio de pop-up) e redireciona quando a Meta responder.
  const w = window.open('', '_blank');
  if (w) { try { w.document.write('<p style="font-family:sans-serif;padding:24px">Abrindo prévia do anúncio…</p>'); } catch (x) {} }
  rpc('getAdPreview', e.id, 'INSTAGRAM_STANDARD').then(p => {
    const u = igOk(p.permalink) ? p.permalink : igOk(p.src) ? p.src : '';
    if (u && w) { w.location.href = u; }
    else { if (w) w.close(); notice(['Não foi possível abrir a prévia deste anúncio.' + (p.error ? ' ' + p.error : '')], true); }
  }).catch(err => { if (w) w.close(); notice(['Prévia: ' + err.message], true); });
}

/* ================= metas ================= */
function openGoals() {
  requireAuth(() => {
    const t = S.targets || {}, p = v => v ? Number((v * 100).toFixed(4)) : '';
    $('gCpl').value = t.cpl || ''; $('gMql').value = p(t.mqlRate); $('gCtr').value = p(t.ctr); $('gConv').value = p(t.pageConversion); $('gConn').value = p(t.connectRate); $('gMin').value = t.minSpend || '';
    $('goalErr').textContent = ''; $('goalModal').hidden = false;
  });
}
async function saveGoals() {
  const n = id => Number($(id).value || 0), b = $('goalSave');
  const payload = {cpl:n('gCpl'), mqlRate:n('gMql') / 100, ctr:n('gCtr') / 100, pageConversion:n('gConv') / 100, connectRate:n('gConn') / 100, minSpend:n('gMin')};
  b.disabled = true; b.textContent = 'Salvando...';
  try { S.targets = await rpc('saveTargets', payload, S.token); $('goalModal').hidden = true; renderTable(); renderDecision(); }
  catch (e) { $('goalErr').textContent = e.message; }
  finally { b.disabled = false; b.textContent = 'Salvar metas'; }
}

/* ================= importação Meta ================= */
async function importMeta() {
  const box = $('importStatus'), btn = $('importBtn'); box.hidden = false; box.textContent = 'Importando últimos 7 dias do Meta Ads. Aguarde...'; btn.disabled = true;
  try {
    const r = await rpc('syncMetaAdsSheet', S.token);
    box.textContent = 'Meta importado: ' + r.period.since + ' a ' + r.period.until + ' · ' + NUM.format(r.importedRows) + ' registros.' + (r.hasMore ? ' Houve limite de tempo; clique novamente.' : '');
    await load(true);
  } catch (e) { box.textContent = 'Falha na importação: ' + e.message; }
  finally { btn.disabled = false; }
}

/* ================= eventos ================= */
function setSidebar(colapsada) {
  document.body.classList.toggle('side-collapsed', colapsada);
  const b = $('sideToggle');
  b.textContent = colapsada ? '»' : '«';
  b.setAttribute('aria-expanded', String(!colapsada));
  b.setAttribute('aria-label', colapsada ? 'Expandir menu' : 'Recolher menu');
  b.title = colapsada ? 'Expandir menu' : 'Recolher menu';
  try { localStorage.setItem('vita_side_collapsed', colapsada ? '1' : '0'); } catch (e) {}
  setTimeout(() => { if (S.chart) S.chart.resize(); }, 250);
}
function bind() {
  $('sideToggle').onclick = () => setSidebar(!document.body.classList.contains('side-collapsed'));
  try { if (localStorage.getItem('vita_side_collapsed') === '1') setSidebar(true); } catch (e) {}
  ['since', 'until', 'pageFilter'].forEach(id => $(id).addEventListener('change', () => { if (id === 'pageFilter') fillCascade(true); applyFilters(); }));
  $('campSearch').addEventListener('input', () => { S.drill = {camp:'', campName:'', adset:'', adsetName:''}; fillCascade(false); applyFilters(); });
  $('adsetFilter').addEventListener('change', () => { $('adFilter').value = ''; fillCascade(true); applyFilters(); });
  $('adFilter').addEventListener('change', applyFilters);
  /* Tooltip com o nome completo, depois de 0,6 s com o mouse parado sobre o nome */
  (function () {
    const tip = document.createElement('div'); tip.id = 'nameTip'; document.body.appendChild(tip);
    let timer = null, cur = null;
    const hide = () => { clearTimeout(timer); timer = null; cur = null; tip.classList.remove('on'); };
    document.addEventListener('mouseover', ev => {
      const td = ev.target.closest && ev.target.closest('td.name-cell[data-tip]');
      if (td === cur) return;
      hide();
      if (!td) return;
      cur = td;
      timer = setTimeout(() => {
        tip.innerHTML = esc(td.dataset.tip) + (td.dataset.tip2 ? '<small>' + esc(td.dataset.tip2) + '</small>' : '');
        const r = td.getBoundingClientRect();
        tip.style.left = Math.max(8, Math.min(r.left, innerWidth - 540)) + 'px';
        tip.style.top = (r.bottom + 6) + 'px';
        tip.classList.add('on');
      }, 600);
    });
    document.addEventListener('mouseleave', hide);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('click', hide, true);
  })();
  $('resetBtn').onclick = () => {
    ['campSearch', 'tableSearch'].forEach(id => $(id).value = ''); $('pageFilter').value = ''; $('statusFilter').value = 'all';
    const days = S.rows.map(r => r.d).sort(); $('since').value = days[0] || ''; $('until').value = days[days.length - 1] || '';
    fillCascade(false); setLevel('campaign'); applyFilters();
  };
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
    const l = b.dataset.level;
    if (l === 'campaign' || l === 'page') setLevel(l, false);
    else { if (l === 'adset') { S.drill.adset = ''; S.drill.adsetName = ''; } setLevel(l, true); }
  });
  $('tableSearch').addEventListener('input', renderTable); $('statusFilter').addEventListener('change', renderTable);
  ['thead'].forEach(id => $(id).addEventListener('click', ev => {
    const th = ev.target.closest('th[data-sort]'); if (!th) return;
    const k = th.dataset.sort; S.sort = S.sort.key === k ? {key:k, dir:S.sort.dir === 'asc' ? 'desc' : 'asc'} : {key:k, dir:(k === 'name' || k === 'status') ? 'asc' : 'desc'};
    renderTable();
  }));
  $('crumb').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-crumb]'); if (!b) return;
    if (b.dataset.crumb === 'clearcamp') S.drill = {camp:'', campName:'', adset:'', adsetName:''};
    else { S.drill.adset = ''; S.drill.adsetName = ''; }
    renderTable();
  });
  [['tbody', 'view', null]].forEach(([id, viewKey, fixo]) => $(id).addEventListener('click', ev => {
    const el = ev.target.closest('[data-i]'); if (!el) return;
    const e = (S[viewKey] || [])[Number(el.dataset.i)]; if (!e) return;
    const level = fixo || S.level;
    if (el.dataset.drill === 'campaign') { S.drill = {camp:e.campKey, campName:e.campName, adset:'', adsetName:''}; setLevel('adset', true); return; }
    if (el.dataset.drill === 'adset') { S.drill = {camp:e.campKey, campName:e.campName, adset:e.adsetKey, adsetName:e.adsetName}; setLevel('ad', true); return; }
    const act = el.dataset.act;
    if (act === 'preview') openPreview(e);
    else if (act === 'status') requireAuth(() => toggleStatus(e, level));
    else if (act === 'budget') requireAuth(() => editBudget(e, level));
  }));
  $('authBtn').onclick = () => openLogin();
  $('loginForm').addEventListener('submit', login); $('loginCancel').onclick = closeLogin;
  $('loginModal').addEventListener('click', e => { if (e.target === $('loginModal')) closeLogin(); });
  $('goalsBtn').onclick = openGoals; $('goalCancel').onclick = () => $('goalModal').hidden = true; $('goalSave').onclick = saveGoals;
  $('goalModal').addEventListener('click', e => { if (e.target === $('goalModal')) $('goalModal').hidden = true; });
  $('importBtn').onclick = () => requireAuth(importMeta);
  document.querySelectorAll('.nav button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.nav button').forEach(x => x.classList.remove('active')); b.classList.add('active');
    const el = $(b.dataset.target); if (el) el.scrollIntoView({behavior:'smooth', block:'start'});
    if (b.dataset.target === 'history' && S.token) loadHistory();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('goalModal').hidden) $('goalModal').hidden = true; else if (!$('loginModal').hidden) closeLogin();
  });
}

/* ==========================================================================
 * VENDAS — bloco independente. Não altera nenhuma variável, função ou filtro
 * da parte de leads. Dados vêm de getSalesData (chamada própria), datas próprias.
 * ========================================================================== */
const VS = {
  rows: [], orig: [], diag: null, cfg: null, err: '', links: {}, syncedAt: '', busy: false,
  level: 'campaign', drill: {camp:'', campName:'', adset:'', adsetName:''}, sort: {key:'receita', dir:'desc'},
  view: [], chart: null, state: 'idle', fresh: {ads:{}, adsets:{}, campaigns:{}}, autoSince: '', autoUntil: ''
};
/* Origens pelo SCK: vêm do servidor (config.origens); a lista abaixo só vale se o servidor não mandar. "outros" fica sempre por último. */
const V_CORES = ['#087ff5', '#20c875', '#ffb020', '#b07cff', '#ff7f8b', '#2dd4bf', '#f472b6', '#a3e635'];
const V_ORIG_PADRAO = [['ads', 'Anúncios'], ['base', 'Base'], ['branding', 'Branding'], ['comercial', 'Comercial']];
function vOrig() {
  const lista = VS.cfg && VS.cfg.origens && VS.cfg.origens.length ? VS.cfg.origens.map(o => [o.k, o.label]) : V_ORIG_PADRAO;
  return lista.map(([k, l], i) => [k, l, V_CORES[i % V_CORES.length]]).concat([['outros', 'Sem SCK / outros', '#72757e']]);
}
const V_COLS = {campaign: {label:'Campanha', budget:true}, adset: {label:'Público / Conjunto', budget:true}, ad: {label:'Anúncio', budget:false}};
const fX = v => v == null ? '—' : v.toFixed(2).replace('.', ',') + 'x';
const vEmptyDrill = () => ({camp:'', campName:'', adset:'', adsetName:''});
const vIn = (r, de, ate) => (!de || r.d >= de) && (!ate || r.d <= ate);
const vRange = () => ({de: $('vSince').value, ate: $('vUntil').value});

function vNotice(msgs, error) {
  const b = $('vNotice'); b.classList.toggle('error', !!error); b.hidden = !msgs.length;
  b.innerHTML = msgs.length ? '<ul>' + msgs.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '';
}
async function loadSales() {
  if (VS.busy) return;
  VS.busy = true;
  try {
    const d = await rpc('getSalesData');
    VS.err = d && d.erro ? d.erro : '';
    VS.allRows = d.rows || []; VS.allOrig = d.origens || []; vCityApply(); VS.arena = d.arena || null; VS.diag = d.diag || null; VS.cfg = d.config || null;
    VS.links = d.links || {}; VS.syncedAt = d.metaSyncedAt || '';
    VS.fresh = {ads:{}, adsets:{}, campaigns:{}}; if (VS.state !== 'loading') VS.state = 'idle';
    vSetupDates(); renderSales();
  } catch (e) {
    VS.err = e.message; renderSales();
  } finally { VS.busy = false; $('loading').hidden = true; }
}
function vSetupDates() {
  const days = VS.rows.map(r => r.d).concat(VS.orig.map(r => r.d)).filter(Boolean).sort();
  if (!days.length) return;
  const min = days[0], max = days[days.length - 1];
  $('vSince').min = $('vUntil').min = min; $('vSince').max = $('vUntil').max = max;
  if (!$('vSince').value || $('vSince').value === VS.autoSince) $('vSince').value = min;
  if (!$('vUntil').value || $('vUntil').value === VS.autoUntil) $('vUntil').value = max;
  VS.autoSince = min; VS.autoUntil = max;
}
function vPrevRange() {
  const a = $('vSince').value, b = $('vUntil').value; if (!a || !b) return null;
  const A = new Date(a + 'T12:00:00Z'), B = new Date(b + 'T12:00:00Z');
  const n = Math.round((B - A) / 86400000) + 1;
  const e = new Date(A.getTime() - 86400000), s = new Date(e.getTime() - (n - 1) * 86400000);
  return {s: s.toISOString().slice(0, 10), e: e.toISOString().slice(0, 10)};
}
function vSum(rows) {
  const t = {s:0, im:0, k:0, v:0, ic:0, vn:0, vr:0, rn:0, rr:0, un:0, ur:0};
  rows.forEach(r => { for (const f in t) t[f] += r[f] || 0; });
  return t;
}
function vSumOrig(de, ate) {
  const o = {}; V_ORIG_PADRAO.concat(vOrig()).forEach(([k]) => { o[k] = {n:0, r:0, rn:0, rr:0, bk:0, bg:0, rb:0}; });
  VS.orig.forEach(x => { if (!vIn(x, de, ate)) return; const y = o[x.o] || o.outros; for (const f of ['n', 'r', 'rn', 'rr', 'bk', 'bg', 'rb']) y[f] += x[f] || 0; });
  return o;
}
function vTot(o) {
  const t = {n:0, r:0, rn:0, rr:0, bk:0, bg:0, rb:0};
  vOrig().forEach(([k]) => { for (const f in t) t[f] += o[k][f] || 0; });
  return t;
}
function vMetrics(t) {
  return {roas: div(t.vr, t.s), cpa: div(t.s, t.vn), ticket: div(t.vr, t.vn), cpm: t.im > 0 ? t.s / t.im * 1000 : null, ctr: div(t.k, t.im), connect: div(t.v, t.k), conv: div(t.vn, t.v),
    pageCk: div(t.ic, t.v), ckVenda: div(t.vn, t.ic), custoCk: div(t.s, t.ic)};
}
function vKpiCards(items) {
  return items.map(([label, value, foot, cls, cur, prev, inv, tip]) => {
    let d = '<span class="kpi-delta">Sem comparativo</span>';
    if (cur != null && prev) {
      const v = (cur - prev) / Math.abs(prev), good = inv ? v < 0 : v > 0;
      d = '<span class="kpi-delta ' + (Math.abs(v) < .005 ? '' : good ? 'good' : 'bad') + '">' + (v > 0 ? '↑ ' : v < 0 ? '↓ ' : '• ') + Math.abs(v * 100).toFixed(1).replace('.', ',') + '% vs período anterior</span>';
    }
    return '<div class="kpi"' + (tip ? ' title="' + esc(tip) + '"' : '') + '><div class="kpi-label">' + esc(label) + '</div><div class="kpi-value ' + cls + '">' + esc(value) + '</div><div class="kpi-footer">' + esc(foot) + '</div>' + d + '</div>';
  }).join('');
}

function renderSales() { vRenderTop(); vRenderTable(); vRenderDiag(); }

function vRenderTop() {
  const msgs = [], dg = VS.diag;
  if (VS.err) msgs.push('Vendas: ' + VS.err);
  if (dg && dg.filaErros) msgs.push(NUM.format(dg.filaErros) + ' eventos da Hotmart com erro na aba HOTMART_FILA (veja a coluna Erro).');
  if (dg && dg.filaPendentes > 30) msgs.push(NUM.format(dg.filaPendentes) + ' eventos da Hotmart ainda na fila: confira se o gatilho processarFilaHotmart está ativo.');
  vNotice(msgs, !!VS.err);
  if (VS.cfg) $('vSub').textContent = 'Produto Hotmart: ' + VS.cfg.produto + ' · campanha Meta: ' + VS.cfg.filtro + (VS.syncedAt ? ' · Meta vendas atualizado em ' + new Date(VS.syncedAt).toLocaleString('pt-BR') : '') + '. Filtro de data próprio; não altera os números de leads.';

  const {de, ate} = vRange(), pr = vPrevRange();
  const t = vSum(VS.rows.filter(r => vIn(r, de, ate))), o = vSumOrig(de, ate), T = vTot(o);
  const pt = pr ? vSum(VS.rows.filter(r => vIn(r, pr.s, pr.e))) : null, po = pr ? vSumOrig(pr.s, pr.e) : null, PT = po ? vTot(po) : null;
  const roas = div(o.ads.r, t.s), proas = pt && po ? div(po.ads.r, pt.s) : null;
  const cpa = div(t.s, o.ads.n), pcpa = pt && po ? div(pt.s, po.ads.n) : null;
  const sck = (VS.cfg && VS.cfg.sck) || {};
  $('vKpis').innerHTML = vKpiCards([
    ['Faturamento', fBRL(T.r), 'Ingressos + order bumps (' + fBRL(T.rb) + ' de bumps)' + (o.outros.n ? ' · inclui ' + fNUM(o.outros.n) + ' sem SCK reconhecido' : ''), 'money', T.r, PT && PT.r, false, 'Soma do valor da compra (Hotmart) das transações aprovadas ou completas, incluindo os order bumps (Kit e Gravação). Reembolso e chargeback ficam fora.'],
    ['Vendas', fNUM(T.n), 'Aprovadas ou completas', '', T.n, PT && PT.n, false],
    ['Ticket médio', fBRL(div(T.r, T.n)), 'Faturamento (com bumps) ÷ vendas', '', div(T.r, T.n), PT && div(PT.r, PT.n), false],
    ['Investimento', fBRL(t.s), 'Campanha de vendas no Meta', 'accent', t.s, pt && pt.s, true],
    ['ROAS', fX(roas), 'Faturamento de anúncios ÷ investimento', 'accent', roas, proas, false, 'Só as vendas com SCK de anúncio entram no ROAS. Base e branding não usam a verba do Meta.'],
    ['CPA', fBRL(cpa), 'Investimento ÷ vendas de anúncio', '', cpa, pcpa, true],
    ['Vendas anúncios', fNUM(o.ads.n), fBRL(o.ads.r) + (t.un ? ' · ' + fNUM(t.un) + ' sem rastreio' : ''), '', o.ads.n, po && po.ads.n, false, 'SCK: ' + (sck.ads || '—')],
    ['Vendas base', fNUM(o.base.n), fBRL(o.base.r), '', o.base.n, po && po.base.n, false, 'SCK: ' + (sck.base || '—')],
    ['Conversão order bump', fPCT(div(T.bk + T.bg, T.n)), 'Kit ' + fNUM(T.bk) + ' (' + fPCT(div(T.bk, T.n)) + ') · Gravação ' + fNUM(T.bg) + ' (' + fPCT(div(T.bg, T.n)) + ')', '', div(T.bk + T.bg, T.n), PT && div(PT.bk + PT.bg, PT.n), false, 'Order bumps aprovados ÷ vendas do ingresso. Kit de Ferramentas: produto 3833897. Gravação Vitalícia: produto 6828411. Faturamento de bumps: ' + fBRL(T.rb) + '.'],
    ['Reembolsos', fNUM(T.rn), fBRL(T.rr) + ' · reembolso e chargeback', '', T.rn, PT && PT.rn, true]
  ]);
  vRenderOrigens(o, T);
  vRenderFunnel(t, o, roas);
  vRenderChart(de, ate);
}

/* Funil da campanha de vendas: Meta (impressões, cliques, visualizações) até as vendas com SCK de anúncio. Segue as datas de Vendas. */
function vRenderFunnel(t, o, roas) {
  const st = [['Impressões', t.im, 'Topo do funil'], ['Cliques no link', t.k, 'CTR'], ['Visualização de página', t.v, 'Connect Rate'],
    ['Checkout iniciado', t.ic, 'Aproveitamento: página → checkout'], ['Vendas (anúncios)', o.ads.n, 'Aproveitamento: checkout → venda']];
  const widths = [100, 90, 80, 70, 60];
  $('vFunnel').innerHTML = st.map((s, i) => {
    let h = '<div class="stage" style="width:' + widths[i] + '%"><div><b>' + esc(s[0]) + '</b><small>' + esc(s[2]) + '</small></div><div class="v">' + fNUM(s[1]) + '</div></div>';
    if (i < st.length - 1) h += '<div class="conn"><span>↓</span><i>' + fPCT(div(st[i + 1][1], s[1]) || 0) + '</i></div>';
    return h;
  }).join('');
  $('vFunnelFoot').innerHTML = 'Faturamento de anúncios <b>' + esc(fBRL(o.ads.r)) + '</b> · ROAS <b>' + esc(fX(roas)) + '</b> · CPA <b>' + esc(fBRL(div(t.s, o.ads.n))) + '</b> · Custo por checkout <b>' + esc(fBRL(div(t.s, t.ic))) + '</b>' +
    '<br>Página → venda (direto): <b>' + esc(fPCT(div(o.ads.n, t.v))) + '</b>' + (t.ic ? '' : '<br><span style="color:var(--yellow)">Sem checkouts no período: confira se o pixel dispara InitiateCheckout no checkout da Hotmart.</span>');
}

/* Tabela de vendas por origem (SCK) no período filtrado. */
function vRenderOrigens(o, T) {
  const sckDe = {}; ((VS.cfg && VS.cfg.origens) || []).forEach(x => { sckDe[x.k] = x.sck; });
  const linhas = vOrig().map(([k, l, c]) => {
    const x = o[k] || {n:0, r:0, rn:0, rr:0};
    return '<tr><td><span class="gar"><i style="background:' + c + '"></i>' + esc(l) + '</span></td><td>' + esc(k === 'outros' ? 'qualquer outro ou vazio' : (sckDe[k] || '—')) + '</td>' +
      '<td>' + fNUM(x.n) + '</td><td>' + fBRL(x.r) + '</td><td>' + fPCT(div(x.r, T.r)) + '</td><td>' + fBRL(div(x.r, x.n)) + '</td><td>' + fNUM(x.rn) + (x.rr ? ' · ' + fBRL(x.rr) : '') + '</td></tr>';
  }).join('');
  if ($('vOrigBody')) $('vOrigBody').innerHTML = linhas + '<tr class="total"><td>Total</td><td>—</td><td>' + fNUM(T.n) + '</td><td>' + fBRL(T.r) + '</td><td>' + (T.r ? '100,00%' : '—') + '</td><td>' + fBRL(div(T.r, T.n)) + '</td><td>' + fNUM(T.rn) + '</td></tr>';
  vRenderScks(T);
}

/* Tabela de vendas por SCK individual no período filtrado (SCKs cadastrados aparecem mesmo zerados). */
function vRenderScks(T) {
  const {de, ate} = vRange();
  const m = {};
  const pega = s => m[s] || (m[s] = {s: s, n:0, r:0, rn:0, rr:0, bk:0, bg:0});
  ((VS.cfg && VS.cfg.origens) || []).forEach(x => String(x.sck || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean).forEach(pega));
  VS.orig.forEach(x => { if (!vIn(x, de, ate)) return; const y = pega(x.s || ''); y.n += x.n; y.r += x.r; y.rn += x.rn; y.rr += x.rr; y.bk += x.bk || 0; y.bg += x.bg || 0; });
  // Arena: página do teste ligada ao SCK pela letra (LP A -> ..._lpa).
  const A = VS.arena && !VS.arena.erro ? VS.arena : null, porSck = {}, sckDaVar = {};
  if (A) {
    const ag = {};
    A.dias.forEach(x => { if (!vIn(x, de, ate)) return; const y = ag[x.v] || (ag[x.v] = {u:0, ck:0}); y.u += x.u; y.ck += x.ck; });
    A.variantes.forEach(v => {
      const L = String(v.nome || v.id).trim().slice(-1).toLowerCase();
      const sck = Object.keys(m).find(k => k.endsWith('_lp' + L));
      if (!sck) return;
      sckDaVar[v.id] = sck; porSck[sck] = Object.assign({nome: v.nome}, ag[v.id] || {u:0, ck:0});
    });
  }
  // Só SCKs com página no teste da Arena ou com venda/reembolso no período (SCK cadastrado sem página e sem venda some).
  const lista = Object.values(m).filter(x => x.n || x.rn || porSck[x.s])
    .sort((a, b) => a.s.localeCompare(b.s));
  const tot = {u:0, ck:0};
  const html = lista.map(x => {
    const a = porSck[x.s];
    if (a) { tot.u += a.u; tot.ck += a.ck; }
    const vis = a ? fNUM(a.u) : '—', ck = a ? fNUM(a.ck) : '—';
    return '<tr><td>' + esc(x.s || '(sem SCK)') + '</td><td>' + esc(a ? a.nome : '—') + '</td><td>' + vis + '</td><td>' + ck + '</td><td>' + (a ? fPCT(div(a.ck, a.u)) : '—') + '</td>' +
      '<td>' + fNUM(x.n) + '</td><td>' + (a ? fPCT(div(x.n, a.u)) : '—') + '</td><td>' + (a ? fPCT(div(x.n, a.ck)) : '—') + '</td>' +
      '<td>' + fNUM(x.bk) + '</td><td>' + fNUM(x.bg) + '</td><td>' + fPCT(div(x.bk + x.bg, x.n)) + '</td>' +
      '<td>' + fBRL(x.r) + '</td><td>' + fPCT(div(x.r, T.r)) + '</td><td>' + fBRL(div(x.r, x.n)) + '</td><td>' + fNUM(x.rn) + (x.rr ? ' · ' + fBRL(x.rr) : '') + '</td></tr>';
  }).join('');
  $('vSckBody').innerHTML = html + '<tr class="total"><td>Total</td><td>—</td><td>' + (A ? fNUM(tot.u) : '—') + '</td><td>' + (A ? fNUM(tot.ck) : '—') + '</td><td>' + (A ? fPCT(div(tot.ck, tot.u)) : '—') + '</td>' +
    '<td>' + fNUM(T.n) + '</td><td>' + (A ? fPCT(div(T.n, tot.u)) : '—') + '</td><td>' + (A ? fPCT(div(T.n, tot.ck)) : '—') + '</td>' +
    '<td>' + fNUM(T.bk) + '</td><td>' + fNUM(T.bg) + '</td><td>' + fPCT(div(T.bk + T.bg, T.n)) + '</td>' +
    '<td>' + fBRL(T.r) + '</td><td>' + (T.r ? '100,00%' : '—') + '</td><td>' + fBRL(div(T.r, T.n)) + '</td><td>' + fNUM(T.rn) + '</td></tr>';
  $('vArenaNote').textContent = !VS.arena ? '' : VS.arena.erro ? 'Arena indisponível: ' + VS.arena.erro :
    'Arena (' + A.nome + '): visitantes sorteados com a página carregada, por dia de entrada; idas ao checkout em até ' + A.janelaDias + ' dias da entrada. Vendas, order bumps e faturamento (ingresso + bumps) vêm da Hotmart pelo SCK (inclui quem não passou pelo sorteio). Último visitante ' +
    (A.ultimoVisitante ? new Date(A.ultimoVisitante).toLocaleString('pt-BR') : '—') + '; leitura ' + new Date(A.lidoEm).toLocaleString('pt-BR') + ' (atualiza a cada 5 min).';
}

function vRenderChart(de, ate) {
  // Por dia: vendas de anúncios (barra), investimento e CPA (linhas). CPA = investimento ÷ vendas de anúncios, como no card.
  const map = {}, get = d => map[d] || (map[d] = {s:0, ads:0});
  VS.orig.forEach(x => { if (!vIn(x, de, ate) || !x.n || x.o !== 'ads') return; get(x.d).ads += x.n; });
  VS.rows.forEach(r => { if (vIn(r, de, ate) && r.s) get(r.d).s += r.s; });
  const days = Object.keys(map).sort();
  if (VS.chart) { VS.chart.destroy(); VS.chart = null; }
  if (!window.Chart || !days.length) return;
  const tick = {color: '#72757e', font: {size: 10}};
  const cpa = days.map(d => map[d].ads ? Math.round(map[d].s / map[d].ads * 100) / 100 : null);
  const bars = [{type:'bar', label:'Vendas', data: days.map(d => map[d].ads), backgroundColor:'#3b82f666', borderColor:'#3b82f6', borderWidth:1, borderRadius:4, yAxisID:'qtd', order:3}];
  try {
    VS.chart = new Chart($('vChart'), {
      data: {
        labels: days.map(d => d.slice(8, 10) + '/' + d.slice(5, 7)),
        datasets: bars.concat([
          {type:'line', label:'Investimento', data: days.map(d => Math.round(map[d].s * 100) / 100), borderColor:'#c8cad0', backgroundColor:'#c8cad0', tension:.35, borderWidth:2, pointRadius:2.5, yAxisID:'money', order:1},
          {type:'line', label:'CPA', data: cpa, borderColor:'#f5a524', backgroundColor:'#f5a524', tension:.35, borderWidth:2, borderDash:[5, 4], pointRadius:3, spanGaps:true, yAxisID:'money', order:0}
        ])
      },
      options: {
        responsive:true, maintainAspectRatio:false, animation:false, interaction:{mode:'index', intersect:false},
        plugins: {
          legend: {labels: {color:'#a6a8b1', usePointStyle:true, boxWidth:10, font:{size:11}}},
          tooltip: {backgroundColor:'#18191f', titleColor:'#fff', bodyColor:'#c8cad0', borderColor:'#343740', borderWidth:1, callbacks: {
            title: it => it.length ? days[it[0].dataIndex] : '',
            label: c => c.dataset.yAxisID === 'qtd' ? c.dataset.label + ': ' + fNUM(c.raw) : c.dataset.label + ': ' + (c.raw == null ? '— (sem venda de anúncio)' : fBRL(c.raw))
          }}
        },
        scales: {
          x: {ticks: tick, grid: {display:false}},
          money: {position:'left', beginAtZero:true, ticks: Object.assign({callback: v => 'R$ ' + NUM.format(v)}, tick), grid: {color:'rgba(255,255,255,.055)'}},
          qtd: {position:'right', beginAtZero:true, ticks: Object.assign({precision:0}, tick), grid: {display:false}, title: {display:true, text:'Vendas', color:'#72757e', font:{size:10}}}
        }
      }
    });
  } catch (e) { if (window.console) console.error(e); }
}

/* Status/orçamento da tabela de vendas: lê o mesmo cache de status do navegador, mas com estado próprio. */
function vStatusView(level, id) {
  const i = statusInfo(level, id);
  if (!i) return VS.state === 'loading' || VS.state === 'idle' ? {k:'unknown', label:'Carregando...', cls:'b-unk'} : {k:'unknown', label:id ? 'Indisponível' : 'Sem ID', cls:'b-unk'};
  if (i.status === 'PAUSED') return {k:'paused', label:'Desativado', cls:'b-off'};
  if (i.status === 'ACTIVE' && i.effective === 'ACTIVE') return {k:'active', label:'Ativo', cls:'b-on'};
  if (i.status === 'ACTIVE') return {k:'limited', label:'Não entregando', cls:'b-warn'};
  return {k:'unknown', label:i.status === 'UNKNOWN' ? 'Desconhecido' : i.status, cls:'b-unk'};
}
function vBudgetView(level, id) {
  const i = statusInfo(level, id);
  if (!i) return {label: VS.state === 'ready' ? '—' : 'Carregando...', editable:false};
  if (i.dailyBudget > 0) return {label: fBRL(i.dailyBudget / 100) + ' / dia', type:'DAILY', value:i.dailyBudget / 100, editable: i.accountOk};
  if (i.lifetimeBudget > 0) return {label: fBRL(i.lifetimeBudget / 100) + ' total', note:'Vitalício', type:'LIFETIME', value:i.lifetimeBudget / 100, editable: i.accountOk};
  return {label: level === 'campaign' ? 'Nos conjuntos' : 'Na campanha', note: level === 'campaign' ? 'ABO' : 'CBO', editable:false};
}
async function vLoadStatuses() {
  if (VS.state === 'loading' || VS.state === 'error') return;
  const ids = {ads:[], adsets:[], campaigns:[]}, lvl = VS.level, {de, ate} = vRange();
  const add = (k, v) => { if (/^\d+$/.test(v || '') && !VS.fresh[k][v] && ids[k].indexOf(v) < 0) ids[k].push(v); };
  VS.rows.forEach(r => {
    if (!vIn(r, de, ate)) return;
    if (lvl === 'campaign') { add('campaigns', r.ci); return; }
    if (VS.drill.camp && kCamp(r) !== VS.drill.camp) return;
    if (lvl === 'ad' && VS.drill.adset && kSet(r) !== VS.drill.adset) return;
    if (lvl === 'adset') add('adsets', r.ai); else add('ads', r.ni);
  });
  if (!ids.ads.length && !ids.adsets.length && !ids.campaigns.length) { if (VS.state === 'idle') VS.state = 'ready'; return; }
  VS.state = 'loading';
  try {
    const r = await rpc('getEntityStatuses', ids);
    ['ads', 'adsets', 'campaigns'].forEach(k => { Object.assign(S.statuses[k], r[k] || {}); ids[k].forEach(id => { VS.fresh[k][id] = true; }); });
    VS.state = 'ready';
    saveStatusCache();
  } catch (e) { VS.state = 'error'; vNotice([e.message], true); }
  vRenderTable();
}

function vGroup(level) {
  const {de, ate} = vRange(), map = {};
  VS.rows.forEach(r => {
    if (!vIn(r, de, ate)) return;
    if (level !== 'campaign' && VS.drill.camp && kCamp(r) !== VS.drill.camp) return;
    if (level === 'ad' && VS.drill.adset && kSet(r) !== VS.drill.adset) return;
    let key, name;
    if (level === 'campaign') { key = kCamp(r); name = r.c; }
    else if (level === 'adset') { key = kSet(r); name = r.a; }
    else { key = kAd(r); name = r.n; }
    if (!name) return;
    const x = map[key] || (map[key] = {key, name, id:'', campKey:'', campName:'', adsetKey:'', adsetName:'', t:{s:0, im:0, k:0, v:0, ic:0, vn:0, vr:0, rn:0, rr:0}});
    const id = level === 'campaign' ? r.ci : level === 'adset' ? r.ai : r.ni;
    if (id && !x.id) x.id = id;
    x.campKey = kCamp(r); x.campName = r.c; x.adsetKey = kSet(r); x.adsetName = r.a;
    for (const f in x.t) x.t[f] += r[f] || 0;
  });
  return Object.values(map);
}
function vSortVal(e, key, total) {
  const m = e.m;
  return ({name: norm(e.name), status: vStatusView(VS.level, e.id).label, spend: e.t.s, vendas: e.t.vn, receita: e.t.vr,
    roas: m.roas == null ? -1 : m.roas, cpa: m.cpa == null ? Infinity : m.cpa, ticket: m.ticket || 0, reemb: e.t.rn,
    cpm: m.cpm || 0, ctr: m.ctr || 0, connect: m.connect || 0, conv: m.conv || 0, share: total > 0 ? e.t.s / total : 0,
    ck: e.t.ic, pageCk: m.pageCk || 0, ckVenda: m.ckVenda || 0, custoCk: m.custoCk == null ? Infinity : m.custoCk})[key];
}

function vRenderTable() {
  const level = VS.level, cfg = V_COLS[level];
  vLoadStatuses();
  try {
    const cr = $('vCrumb'), ativo = level !== 'campaign' && (VS.drill.campName || VS.drill.adsetName);
    if (!ativo) { cr.hidden = true; cr.innerHTML = ''; }
    else {
      const chip = (rot, nome, acao) => '<span class="sel-chip"><span>' + rot + ': <b>' + esc(nome) + '</b></span><button type="button" data-vcrumb="' + acao + '" aria-label="Remover filtro de ' + rot.toLowerCase() + '" title="Remover">✕</button></span>';
      cr.innerHTML = '<span class="sel-label">Mostrando apenas:</span>' + (VS.drill.campName ? chip('Campanha', VS.drill.campName, 'clearcamp') : '') + (VS.drill.adsetName && level === 'ad' ? chip('Conjunto', VS.drill.adsetName, 'clearadset') : '');
      cr.hidden = false;
    }

    let list = vGroup(level);
    const total = list.reduce((a, e) => a + e.t.s, 0);
    list.forEach(e => { e.m = vMetrics(e.t); });
    const q = norm($('vSearch').value), sf = $('vStatus').value;
    list = list.filter(e => {
      if (q && norm(e.name + ' ' + e.campName + ' ' + e.adsetName).indexOf(q) < 0) return false;
      if (sf !== 'all' && vStatusView(level, e.id).k !== sf) return false;
      return true;
    });
    list.sort((a, b) => {
      const va = vSortVal(a, VS.sort.key, total), vb = vSortVal(b, VS.sort.key, total);
      const c = typeof va === 'string' ? va.localeCompare(vb, 'pt-BR') : va - vb;
      return VS.sort.dir === 'asc' ? c : -c;
    });
    VS.view = list;

    const arrow = k => VS.sort.key === k ? '<span class="arrow">' + (VS.sort.dir === 'asc' ? '▲' : '▼') + '</span>' : '';
    const th = (k, l) => '<th class="sortable" data-vsort="' + k + '">' + esc(l) + arrow(k) + '</th>';
    $('vthead').innerHTML = '<th>Ativar / Desativar</th>' + th('name', cfg.label) + (level === 'ad' ? '<th>Prévia</th>' : '') + th('status', 'Status') + (cfg.budget ? '<th>Orçamento</th>' : '') +
      th('spend', 'Investimento') + th('vendas', 'Vendas') + th('receita', 'Faturamento') + th('roas', 'ROAS') + th('cpa', 'CPA') + th('ticket', 'Ticket médio') + th('reemb', 'Reembolsos') +
      th('cpm', 'CPM') + th('ctr', 'CTR') + th('connect', 'Connect Rate') + th('ck', 'Checkouts') + th('custoCk', 'Custo por checkout') + th('pageCk', 'Página → checkout') + th('ckVenda', 'Checkout → venda') + th('conv', 'Página → venda') + th('share', '% do investimento');

    const colCount = $('vthead').children.length;
    if (!list.length) {
      $('vtbody').innerHTML = '<tr><td colspan="' + colCount + '" class="empty">' + (VS.rows.length ? 'Nenhum resultado para os filtros selecionados.' : 'Ainda sem dados da campanha de vendas. Rode cargaHistoricaMetaVendas no Apps Script e aguarde as vendas pelo webhook.') + '</td></tr>';
    } else {
      const T = {s:0, im:0, k:0, v:0, ic:0, vn:0, vr:0, rn:0, rr:0};
      list.forEach(e => { for (const f in T) T[f] += e.t[f]; });
      const Tm = vMetrics(T);
      const roasCls = v => v == null ? '' : v >= 1 ? 'roas-good' : 'roas-bad';
      let html = '<tr class="total"><td>—</td><td>Total (' + NUM.format(list.length) + (list.length === 1 ? ' item' : ' itens') + ')</td>' + (level === 'ad' ? '<td>—</td>' : '') + '<td>—</td>' + (cfg.budget ? '<td>—</td>' : '') +
        '<td>' + fBRL(T.s) + '</td><td>' + fNUM(T.vn) + '</td><td>' + fBRL(T.vr) + '</td><td>' + fX(Tm.roas) + '</td><td>' + fBRL(Tm.cpa) + '</td><td>' + fBRL(Tm.ticket) + '</td><td>' + fNUM(T.rn) + '</td>' +
        '<td>' + fBRL(Tm.cpm) + '</td><td>' + fPCT(Tm.ctr) + '</td><td>' + fPCT(Tm.connect) + '</td><td>' + fNUM(T.ic) + '</td><td>' + fBRL(Tm.custoCk) + '</td><td>' + fPCT(Tm.pageCk) + '</td><td>' + fPCT(Tm.ckVenda) + '</td><td>' + fPCT(Tm.conv) + '</td><td>100,00%</td></tr>';
      html += list.map((e, i) => {
        const nameCell = level === 'ad' ? esc(e.name) : '<button type="button" class="link" data-vdrill="' + level + '" data-vi="' + i + '"><span>' + esc(e.name) + '</span><span class="ar">›</span></button>';
        const sv = vStatusView(level, e.id), info = statusInfo(level, e.id);
        const can = !!(e.id && info && info.accountOk && (info.status === 'ACTIVE' || info.status === 'PAUSED'));
        const on = info && info.status === 'ACTIVE';
        const toggleTd = '<td><div class="toggle-wrap"><button type="button" class="toggle ' + (on ? 'on' : '') + '" data-vact="status" data-vi="' + i + '" ' + (can ? '' : 'disabled ') +
          'aria-label="' + (on ? 'Desativar' : 'Ativar') + ' ' + esc(cfg.label.toLowerCase()) + '" title="' + (can ? (on ? 'Desativar' : 'Ativar') : (e.id ? 'Status indisponível' : 'Sem ID Meta')) + '"></button><span class="toggle-label">' + (on ? 'Ligado' : info && info.status === 'PAUSED' ? 'Desligado' : '—') + '</span></div></td>';
        const statusTd = '<td><span class="badge ' + sv.cls + '">' + esc(sv.label) + '</span></td>';
        let budgetTd = '';
        if (cfg.budget) {
          const b = vBudgetView(level, e.id);
          budgetTd = '<td><div class="budget"><b>' + esc(b.label) + '</b>' + (b.note ? '<small>' + esc(b.note) + '</small>' : '') +
            (b.editable ? '<button type="button" class="edit" data-vact="budget" data-vi="' + i + '" title="Alterar orçamento">✎</button>' : '') + '</div></td>';
        }
        const prev = level === 'ad' ? '<td>' + (e.id ? '<button type="button" class="preview-btn" data-vact="preview" data-vi="' + i + '">Ver prévia ↗</button>' : '<span>Sem Ad ID</span>') + '</td>' : '';
        const tip2 = level === 'campaign' ? 'Clique para abrir os conjuntos' : level === 'adset' ? 'Clique para abrir os anúncios · Campanha: ' + e.campName : 'Campanha: ' + e.campName + ' · Conjunto: ' + e.adsetName;
        return '<tr>' + toggleTd + '<td class="name-cell" data-tip="' + esc(e.name) + '" data-tip2="' + esc(tip2) + '">' + nameCell + '</td>' + prev + statusTd + budgetTd +
          '<td>' + fBRL(e.t.s) + '</td><td>' + fNUM(e.t.vn) + '</td><td>' + fBRL(e.t.vr) + '</td><td class="' + roasCls(e.m.roas) + '">' + fX(e.m.roas) + '</td><td>' + fBRL(e.m.cpa) + '</td><td>' + fBRL(e.m.ticket) + '</td><td>' + fNUM(e.t.rn) + '</td>' +
          '<td>' + fBRL(e.m.cpm) + '</td><td>' + fPCT(e.m.ctr) + '</td><td>' + fPCT(e.m.connect) + '</td><td>' + fNUM(e.t.ic) + '</td><td>' + fBRL(e.m.custoCk) + '</td><td>' + fPCT(e.m.pageCk) + '</td><td>' + fPCT(e.m.ckVenda) + '</td><td>' + fPCT(e.m.conv) + '</td><td>' + fPCT(total > 0 ? e.t.s / total : 0) + '</td></tr>';
      }).join('');
      $('vtbody').innerHTML = html;
    }

    const {de, ate} = vRange(), un = vSum(VS.rows.filter(r => vIn(r, de, ate)));
    $('vNote').textContent = un.un ? fNUM(un.un) + ' vendas de anúncio (' + fBRL(un.ur) + ') sem rastreio até a campanha: chegaram com o SCK de anúncio, mas sem adid/UTM que bata com o Meta. Elas entram no ROAS geral, mas não nesta tabela.' : '';
  } catch (err) {
    $('vtbody').innerHTML = '<tr><td colspan="20" class="empty">Erro ao montar a tabela de vendas: ' + esc(err && err.message ? err.message : err) + '</td></tr>';
    if (window.console) console.error(err);
  }
}
function vSetLevel(level) {
  VS.level = level;
  document.querySelectorAll('.vtab').forEach(b => b.classList.toggle('active', b.dataset.vlevel === level));
  $('vSearch').value = '';
  vRenderTable();
}

function vRenderDiag() {
  const V = VS.diag, li = [];
  if (VS.err) li.push('Erro ao ler vendas: ' + VS.err);
  if (V) {
    const P = V.porOrigem || {}, M = V.match || {};
    li.push('Vendas Hotmart: ' + NUM.format(V.linhas) + ' transações na aba · ' + NUM.format(V.aprovadas) + ' aprovadas · ' + NUM.format(V.reembolsadas) + ' reembolso/chargeback · ' + NUM.format(V.pendentes) + ' com outro status (não contam)' +
      (V.statusVistos && V.statusVistos.length ? ' · status vistos: ' + V.statusVistos.join(', ') : '') + '.');
    li.push('Fora do produto configurado: ' + NUM.format(V.foraDoProduto) + (V.produtosIgnorados && V.produtosIgnorados.length ? ' (' + V.produtosIgnorados.join(', ') + ')' : '') + ' · sem data: ' + NUM.format(V.semData) + ' · antes do início: ' + NUM.format(V.antesDoInicio) + '.');
    li.push('Vendas por SCK: ' + vOrig().filter(([k]) => k !== 'outros').map(([k, l]) => l.toLowerCase() + ' ' + NUM.format(P[k] || 0)).join(' · ') + ' · sem SCK reconhecido ' + NUM.format(P.outros || 0) +
      (V.sckOutros && V.sckOutros.length ? ' (' + V.sckOutros.join(', ') + ')' : '') + '.');
    li.push('Cruzamento venda x Meta: ' + NUM.format(M.anuncio || 0) + ' por anúncio · ' + NUM.format(M.conjunto || 0) + ' por conjunto · ' + NUM.format(M.campanha || 0) + ' por campanha · ' + NUM.format(M.semMatch || 0) + ' sem rastreio.');
    li.push('Meta vendas: ' + NUM.format(V.metaRows || 0) + ' registros (sem Ad ID: ' + NUM.format(V.metaSemId || 0) + ') · checkouts iniciados (pixel): ' + NUM.format(V.metaCheckouts || 0) + ' · fila Hotmart: ' + NUM.format(V.filaPendentes || 0) + ' pendentes, ' + NUM.format(V.filaErros || 0) + ' com erro.');
  }
  $('vDiag').innerHTML = li.length ? li.map(x => '<li>' + esc(x) + '</li>').join('') : '<li>Aguardando dados.</li>';
}

function vAfterWrite() { VS.state = 'idle'; VS.fresh = {ads:{}, adsets:{}, campaigns:{}}; vRenderTable(); loadHistory(); }
function vToggleStatus(e, level) {
  const info = statusInfo(level, e.id); if (!info) return;
  const next = info.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
  if (!confirm('Deseja realmente ' + (next === 'PAUSED' ? 'desativar' : 'ativar') + ' esta ' + TYPE_LABEL[level] + '?\n\n' + e.name)) return;
  rpc('setEntityStatus', TYPE[level], e.id, next, S.token).then(vAfterWrite).catch(err => { vNotice([err.message], true); vRenderTable(); });
}
function vEditBudget(e, level) {
  const b = vBudgetView(level, e.id); if (!b.editable) return;
  const txt = prompt('Novo orçamento ' + (b.type === 'DAILY' ? 'diário' : 'vitalício') + ' em R$ para:\n' + e.name, b.value.toLocaleString('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2}));
  if (txt === null) return;
  let t = txt.trim().replace(/R\$|\s/g, ''); if (t.indexOf(',') > -1) t = t.replace(/\./g, '').replace(',', '.');
  const v = Number(t);
  if (!isFinite(v) || v < 1) { alert('Informe um valor de pelo menos R$ 1,00.'); return; }
  if (!confirm('Confirmar novo orçamento ' + (b.type === 'DAILY' ? 'diário' : 'vitalício') + ' de ' + fBRL(v) + '?')) return;
  rpc('setEntityBudget', TYPE[level], e.id, v, b.type, S.token).then(vAfterWrite).catch(err => { vNotice([err.message], true); vRenderTable(); });
}
function vOpenPreview(e) {
  if (igOk(VS.links[e.id])) { window.open(VS.links[e.id], '_blank', 'noopener'); return; }
  openPreview(e);
}
async function vImport() {
  const btn = $('vImportBtn'); btn.disabled = true; vNotice(['Importando últimos 7 dias da campanha de vendas no Meta. Aguarde...']);
  try {
    const r = await rpc('syncMetaVendasSheet', S.token);
    try { await rpc('syncCentral', S.token); } catch (x) { vNotice(['Meta importado, mas a Central não atualizou: ' + x.message], true); }
    vNotice(['Meta vendas importado: ' + r.period.since + ' a ' + r.period.until + ' · ' + NUM.format(r.importedRows) + ' registros.' + (r.hasMore ? ' Houve limite de tempo; clique novamente.' : '')]);
    await loadSales();
  } catch (e) { vNotice(['Falha na importação de vendas: ' + e.message], true); }
  finally { btn.disabled = false; }
}

/* Troca de visualização Leads x Vendas (só esconde/mostra seções; o histórico aparece nas duas). */
function setView(view, scroll) {
  const vendas = view === 'sales';
  document.body.classList.toggle('view-sales', vendas);
  document.querySelectorAll('.view-switch button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  const navs = document.querySelectorAll('.nav button');
  if (vendas) navs.forEach(b => b.classList.toggle('active', b.dataset.target === 'sales'));
  else if (!document.querySelector('.nav button.active:not([data-target="sales"])')) navs.forEach(b => b.classList.toggle('active', b.dataset.target === 'top'));
  try { localStorage.setItem('vita_view', view); } catch (e) {}
  if (vendas) { renderSales(); if (scroll) window.scrollTo({top:0}); }
  else if (S.chart) S.chart.resize();
}

function bindSales() {
  document.querySelectorAll('.view-switch button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view, true)));
  // Menu lateral: "Vendas" abre a visualização de vendas; os outros itens voltam para leads (depois da rolagem original).
  document.querySelectorAll('.nav button').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.target;
    if (t === 'sales') setView('sales', true);
    else if (t !== 'history' && document.body.classList.contains('view-sales')) {
      setView('leads');
      const el = $(t); if (el) el.scrollIntoView({behavior:'smooth', block:'start'});
    }
  }));
  try { if (localStorage.getItem('vita_view') === 'sales') setView('sales'); } catch (e) {}
  $('refreshBtn').addEventListener('click', () => { load(); loadSales(); });
  ['vSince', 'vUntil'].forEach(id => $(id).addEventListener('change', renderSales));
  $('vResetBtn').onclick = () => {
    $('vSearch').value = ''; $('vStatus').value = 'all'; VS.drill = vEmptyDrill();
    const days = VS.rows.map(r => r.d).concat(VS.orig.map(r => r.d)).filter(Boolean).sort();
    $('vSince').value = days[0] || ''; $('vUntil').value = days[days.length - 1] || '';
    vSetLevel('campaign'); renderSales();
  };
  document.querySelectorAll('.vtab').forEach(b => b.onclick = () => {
    const l = b.dataset.vlevel;
    if (l === 'campaign') VS.drill = vEmptyDrill();
    else if (l === 'adset') { VS.drill.adset = ''; VS.drill.adsetName = ''; }
    vSetLevel(l);
  });
  $('vSearch').addEventListener('input', vRenderTable); $('vStatus').addEventListener('change', vRenderTable);
  $('vthead').addEventListener('click', ev => {
    const th = ev.target.closest('th[data-vsort]'); if (!th) return;
    const k = th.dataset.vsort;
    VS.sort = VS.sort.key === k ? {key:k, dir:VS.sort.dir === 'asc' ? 'desc' : 'asc'} : {key:k, dir:(k === 'name' || k === 'status') ? 'asc' : 'desc'};
    vRenderTable();
  });
  $('vCrumb').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-vcrumb]'); if (!b) return;
    if (b.dataset.vcrumb === 'clearcamp') VS.drill = vEmptyDrill();
    else { VS.drill.adset = ''; VS.drill.adsetName = ''; }
    vRenderTable();
  });
  $('vtbody').addEventListener('click', ev => {
    const el = ev.target.closest('[data-vi]'); if (!el) return;
    const e = VS.view[Number(el.dataset.vi)]; if (!e) return;
    const level = VS.level;
    if (el.dataset.vdrill === 'campaign') { VS.drill = {camp:e.campKey, campName:e.campName, adset:'', adsetName:''}; vSetLevel('adset'); return; }
    if (el.dataset.vdrill === 'adset') { VS.drill = {camp:e.campKey, campName:e.campName, adset:e.adsetKey, adsetName:e.adsetName}; vSetLevel('ad'); return; }
    const act = el.dataset.vact;
    if (act === 'preview') vOpenPreview(e);
    else if (act === 'status') requireAuth(() => vToggleStatus(e, level));
    else if (act === 'budget') requireAuth(() => vEditBudget(e, level));
  });
  $('vImportBtn').onclick = () => requireAuth(vImport);
}

bind();
bindSales();
document.querySelectorAll('.city-switch button').forEach(b => b.addEventListener('click', () => setCity(b.dataset.city)));
$('cityBody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-city]'); if (tr) setCity(tr.dataset.city); });
function iniciarPainel() {
  $('gate').hidden = true;
  document.body.classList.remove('sem-login');
  checkSession();
  load();
  loadSales();
}
if (SESSAO) iniciarPainel(); else telaLogin();
