(() => {
  'use strict';

  const VERSION = '1.13.0';
  const LOCK_AFTER_MS = 3 * 60 * 1000;

  /* ================= armazenamento local ================= */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('caixa.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('caixa.' + k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } },
    del(k) { try { localStorage.removeItem('caixa.' + k); } catch (e) { /* ignore */ } }
  };

  const S = {
    cfg: LS.get('cfg', null),
    data: LS.get('data', null),
    queue: LS.get('queue', []),
    lastSync: LS.get('lastSync', null),
    screen: 'inicio',
    statsTab: 'categorias',
    filtro: { q: '', tipo: 'todos' },
    mesSel: null,
    porMes: {},
    abertos: new Set(),
    syncing: false,
    gate: null,
    hiddenAt: null
  };

  const $app = document.getElementById('app');
  const $nav = document.getElementById('nav');
  const $sheet = document.getElementById('sheet-root');
  const $toast = document.getElementById('toast');

  /* ================= utilidades ================= */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const brl = (n) => fmtBRL.format(Number(n) || 0);
  const brlShort = (n) => 'R$ ' + Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const pct = (n) => (Number(n) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%';
  const pad = (n) => String(n).padStart(2, '0');
  const isoOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayIso = () => isoOf(new Date());
  const fromIso = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const monthName = (iso) => MESES[fromIso(iso).getMonth()];
  const monthShort = (iso) => { const d = fromIso(iso); return MES_CURTO[d.getMonth()] + '/' + String(d.getFullYear()).slice(2); };
  const monthStartIso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01';
  const dayLabel = (iso) => {
    const t = todayIso();
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (iso === t) return 'Hoje';
    if (iso === isoOf(y)) return 'Ontem';
    const d = fromIso(iso);
    return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
  };
  const uid = (p) => (p || '') + Array.from(crypto.getRandomValues(new Uint8Array(4))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const parseMoney = (s) => {
    let v = String(s || '').replace(/\s|R\$/g, '');
    if (v.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
    const n = Number(v);
    return isFinite(n) ? Math.round(n * 1000) / 1000 : NaN;
  };
  const firstName = () => (S.cfg && S.cfg.nome ? S.cfg.nome.trim().split(/\s+/)[0] : '');

  /* ================= ícones ================= */
  const svg = (d, size) => `<svg width="${size || 22}" height="${size || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    plus: (s) => svg('<path d="M12 5v14M5 12h14"/>', s),
    qr: (s) => svg('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2"/>', s),
    sync: (s) => svg('<path d="M20 12a8 8 0 0 1-14.3 4.9M4 12A8 8 0 0 1 18.3 7.1"/><path d="M18 3v4.5h-4.5M6 21v-4.5h4.5"/>', s),
    grid: (s) => svg('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>', s),
    list: (s) => svg('<path d="M4 7h16M4 12h16M4 17h10"/>', s),
    chart: (s) => svg('<path d="M6 20V11M12 20V5M18 20v-6"/>', s),
    cart: (s) => svg('<path d="M3 4h2l2.4 11h11L21 7H6.2"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>', s),
    fuel: (s) => svg('<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h14M5 10h10"/><path d="M15 8l3 3v6a1.5 1.5 0 0 0 3 0V9l-2-2"/>', s),
    receipt: (s) => svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>', s),
    bulb: (s) => svg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>', s),
    close: (s) => svg('<path d="M6 6l12 12M18 6L6 18"/>', s),
    check: (s) => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', s),
    search: (s) => svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', s),
    home: (s) => svg('<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', s),
    bolt: (s) => svg('<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', s),
    paw: (s) => svg('<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.5" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M8 17c0-2.5 1.8-4.5 4-4.5s4 2 4 4.5c0 1.5-1.2 2.5-2.6 2.2-.9-.2-1-.4-1.4-.4s-.5.2-1.4.4C9.2 19.5 8 18.5 8 17z"/>', s),
    car: (s) => svg('<path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M4 11h16"/><circle cx="8" cy="13.5" r="0.6"/><circle cx="16" cy="13.5" r="0.6"/>', s),
    book: (s) => svg('<path d="M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h9"/>', s),
    star: (s) => svg('<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>', s),
    heart: (s) => svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>', s),
    card: (s) => svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h4"/>', s),
    tag: (s) => svg('<path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.2"/>', s),
    lock: (s) => svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', s),
    back: (s) => svg('<path d="M15 5l-7 7 7 7"/>', s),
    piggy: (s) => svg('<path d="M19 10.5c.8.3 1.5 1 1.5 2v1.5h-1.6a6.5 6.5 0 0 1-2.4 2.8V19h-2.5v-1.5h-4V19H7.5v-2.4A6 6 0 0 1 5 11.5C5 8.5 8 6 12 6c1.3 0 2.5.2 3.5.7L18 5.5v3z"/><circle cx="15.5" cy="10.5" r="0.7"/><path d="M3.5 10.5c0 1 .7 1.6 1.5 1.6"/>', s)
  };
  const CAT_ICON = {
    'Moradia': 'home', 'Contas da casa': 'bolt', 'Compras da casa': 'cart', 'Alimentação': 'cart', 'Pets': 'paw',
    'Transporte': 'car', 'Estudos': 'book', 'Lazer': 'star', 'Saúde': 'heart', 'Dívidas': 'card', 'Outros': 'tag'
  };
  const catIcon = (c) => (I[CAT_ICON[c]] || I.tag)(20);
  const BAR_COLORS = ['var(--lime)', 'var(--orange)', 'var(--yellow)', '#8FC7BA', '#3B3B38'];

  /* ================= dados derivados (aplica o que ainda não foi enviado) ================= */
  function view() {
    const d = S.data || {};
    const deletes = new Set(S.queue.filter((o) => o.op === 'deleteLancamento').map((o) => o.data.id));
    const pend = [];
    S.queue.forEach((o) => {
      if (o.op === 'addLancamento') pend.push(Object.assign({}, o.data, { id: o.id, minhaParte: o.data.tipo === 'Casa' ? o.data.valor * ((d.config && d.config.minhaParteCasa) || 0.5) : o.data.valor, pending: true }));
      if (o.op === 'addAbastecimento') pend.push({ id: 'AB-' + o.id, data: o.data.data, mes: monthStartIso(fromIso(o.data.data)), descricao: 'Abastecimento posto ' + o.data.posto, categoria: 'Transporte', tipo: 'Pessoal', forma: o.data.forma, valor: o.data.total, minhaParte: o.data.total, pending: true });
      if (o.op === 'addMercado') {
        const v = Math.round((o.data.valor - (o.data.flash || 0)) * 100) / 100;
        if (v > 0.004) pend.push({ id: 'MK-' + o.id, data: o.data.data, mes: o.data.mes || monthStartIso(fromIso(o.data.data)), descricao: 'Mercado ' + o.data.mercado, categoria: o.data.tipo === 'Casa' ? 'Compras da casa' : 'Alimentação', tipo: o.data.tipo, forma: o.data.flash ? o.data.formaResto : o.data.forma, valor: v, minhaParte: o.data.tipo === 'Casa' ? v * 0.5 : v, pending: true });
      }
    });
    const edits = {};
    S.queue.forEach((o) => { if (o.op === 'updateLancamento') edits[o.data.id] = o.data; });
    const parteCasa = (d.config && d.config.minhaParteCasa) || 0.5;
    const aplica = (l) => {
      const e = edits[l.id];
      if (!e) return l;
      return Object.assign({}, l, e, { minhaParte: e.tipo === 'Casa' ? e.valor * parteCasa : e.valor, pagoCom: ehCartao(e.forma) ? grupoFatura(e.forma) : l.pagoCom, pending: true });
    };
    const lancamentos = pend.concat((d.lancamentos || []).filter((l) => !deletes.has(l.id)).map(aplica))
      .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));

    const toggles = {};
    S.queue.forEach((o) => { if (o.op === 'toggleLista') toggles[o.data.id] = o.data.comprado; });
    const lista = (d.lista || []).map((it) => (it.id in toggles ? Object.assign({}, it, { comprado: toggles[it.id] }) : it));
    S.queue.forEach((o) => { if (o.op === 'addListaItem') lista.push({ id: o.id, produto: o.data.produto, quantidade: o.data.quantidade, categoria: o.data.categoria, comprado: o.id in toggles ? toggles[o.id] : false, pending: true }); });

    const cxBase = d.caixinha || { total: 0, movimentos: [] };
    const cxDel = new Set(S.queue.filter((o) => o.op === 'deleteCaixinha').map((o) => o.data.id));
    const cxPend = S.queue.filter((o) => o.op === 'addCaixinha').map((o) => ({ id: o.id, data: o.data.data, mes: monthStartIso(fromIso(o.data.data)), mov: o.data.mov, valor: o.data.valor, obs: o.data.obs, pending: true }));
    const sinal = (m) => (m.mov === 'Resgatar' ? -1 : 1);
    const removidos = cxBase.movimentos.filter((m) => cxDel.has(m.id));
    const caixinha = {
      total: Math.round((cxBase.total + cxPend.reduce((t, m) => t + sinal(m) * m.valor, 0) - removidos.reduce((t, m) => t + sinal(m) * m.valor, 0)) * 100) / 100,
      movimentos: cxPend.concat(cxBase.movimentos.filter((m) => !cxDel.has(m.id))).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0)),
      ajuste: (mes) => cxPend.filter((m) => m.mes === mes && m.mov !== 'Saldo inicial').reduce((t, m) => t + sinal(m) * m.valor, 0) - removidos.filter((m) => m.mes === mes && m.mov !== 'Saldo inicial').reduce((t, m) => t + sinal(m) * m.valor, 0)
    };

    const orc = {};
    (d.orcamento || []).forEach((o) => { orc[o.categoria] = o.limite; });
    S.queue.forEach((o) => { if (o.op === 'setOrcamento') { if (o.data.limite > 0) orc[o.data.categoria] = o.data.limite; else delete orc[o.data.categoria]; } });

    return { d, lancamentos, lista, caixinha, orc };
  }

  /* ================= orçamento por categoria ================= */
  const orcCor = (p) => (p >= 1 ? 'red' : p >= 0.8 ? 'orange' : 'lime');
  function orcLinhas(dm, orc) {
    const gasto = {};
    (dm.categorias || []).forEach((c) => { gasto[c.nome] = c.valor; });
    return Object.keys(orc).map((cat) => ({ cat, limite: orc[cat], gasto: gasto[cat] || 0, p: (gasto[cat] || 0) / orc[cat] }))
      .sort((a, b) => b.p - a.p);
  }
  function orcRow(o) {
    const resto = o.limite - o.gasto;
    return `<button class="row orc-row" data-act="orc-form" data-arg="${esc(o.cat)}"><span class="row-icon">${catIcon(o.cat)}</span><span class="row-main"><span>${esc(o.cat)}</span><small>${brl(o.gasto)} de ${brl(o.limite)}${resto >= 0 ? `, restam ${brl(resto)}` : `, passou ${brl(-resto)}`}</small><span class="orc-bar ${orcCor(o.p)}"><i style="width:${Math.min(100, o.p * 100).toFixed(1)}%"></i></span></span><span class="row-value">${pct(o.p)}</span></button>`;
  }

  /* ================= atalhos de lançamento ================= */
  function atalhos(lancamentos) {
    const g = {};
    lancamentos.filter((l) => !/^(AB|MK)-/.test(l.id) && l.descricao).forEach((l) => {
      const k = [l.descricao.trim().toLowerCase(), l.categoria, l.forma, l.tipo].join('|');
      if (!g[k]) g[k] = { n: 0, ult: l };
      g[k].n++;
      if (l.data > g[k].ult.data) g[k].ult = l;
    });
    return Object.values(g).sort((a, b) => b.n - a.n || (a.ult.data < b.ult.data ? 1 : -1)).slice(0, 6).map((x) => x.ult);
  }

  /* ================= próximos vencimentos ================= */
  function vencimentos(dm, r) {
    const hoje = fromIso(todayIso());
    const base = fromIso(dm.mes);
    const lst = [];
    (dm.itens || []).forEach((it) => {
      if (!it.dia || ehCartao(it.forma) || /^Fatura /.test(it.grupo)) return;
      lst.push({ nome: it.descricao, dia: it.dia, valor: it.minhaParte, quem: it.tipo === 'Casa' && it.pagoPor && it.pagoPor !== 'Eu' ? it.pagoPor : '' });
    });
    faturasDe(r).forEach((f) => { if (f.valor > 0) lst.push({ nome: grupoFatura(f.nome), cartao: f.nome, dia: f.venc, valor: f.valor, quem: '', fatura: true }); });
    const out = [];
    [0, 1].forEach((add) => {
      lst.forEach((v) => {
        if (add && v.fatura) return; // a próxima fatura ainda não tem valor fechado
        const dim = new Date(base.getFullYear(), base.getMonth() + add + 1, 0).getDate();
        const dt = new Date(base.getFullYear(), base.getMonth() + add, Math.min(v.dia, dim));
        const dias = Math.round((dt - hoje) / 86400000);
        if (dias >= 0 && dias <= 35) out.push(Object.assign({}, v, { dias, data: dt }));
      });
    });
    return out.sort((a, b) => a.dias - b.dias).slice(0, 6);
  }
  function vencStrip(lst) {
    if (!lst.length) return '';
    const quando = (n) => (n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `em ${n} dias`);
    return `<div class="section-head"><h2>Próximos vencimentos</h2></div>
    <div class="venc-strip">${lst.map((v) => `<${v.fatura ? `button data-act="fatura" data-arg="${esc(v.cartao)}"` : 'div'} class="venc${v.dias <= 2 ? ' soon' : ''}"><small>${quando(v.dias)}, dia ${v.data.getDate()}</small><span>${esc(v.nome)}</span><strong>${brl(v.valor)}</strong>${v.quem ? `<em>${esc(v.quem)} paga</em>` : ''}</${v.fatura ? 'button' : 'div'}>`).join('')}</div>`;
  }

  /* ================= cartões de crédito (tabela na aba Config) ================= */
  function cartoes() {
    const c = (S.data && S.data.config) || {};
    return c.cartoes && c.cartoes.length ? c.cartoes : [{ nome: 'Nubank', fech: Number(c.fechNubank) || 13, venc: Number(c.vencNubank) || 20 }];
  }
  const cartaoDe = (forma) => cartoes().find((k) => k.nome === forma) || null;
  const ehCartao = (forma) => !!forma && !!cartaoDe(forma);
  const grupoFatura = (nome) => 'Fatura ' + nome;
  const cartaoAtual = () => cartaoDe(S.cartaoSel) || cartoes()[0];
  /** Faturas do mês, uma por cartão (servidor antigo manda só o total). */
  const faturasDe = (r) => (r && r.faturas) || [{ nome: cartoes()[0].nome, valor: (r && r.fatura) || 0, venc: cartoes()[0].venc }];
  /** Mês da fatura em que cai uma compra feita no dia informado, no cartão informado. */
  function mesFatura(dataIso, forma) {
    const k = cartaoDe(forma) || cartaoAtual();
    const dt = fromIso(dataIso || todayIso());
    const prox = dt.getDate() >= k.fech ? 1 : 0;
    return monthStartIso(new Date(dt.getFullYear(), dt.getMonth() + prox, 1));
  }

  /* ================= mês escolhido ================= */
  function mesesLista(d, lancamentos) {
    const set = new Set((d.meses || []).concat(lancamentos.map((l) => l.mes).filter(Boolean)));
    if (d.mes) set.add(d.mes);
    return Array.from(set).sort();
  }
  const mesAtivo = (d) => S.mesSel || d.mes;

  function dadosMes(d) {
    const m = mesAtivo(d);
    if (!m || m === d.mes) {
      let resumo = d.resumo;
      const aj = resumo ? view().caixinha.ajuste(d.mes) : 0;
      if (aj) resumo = Object.assign({}, resumo, { saldo: resumo.saldo - aj, guardadoMes: (resumo.guardadoMes || 0) + Math.max(0, aj), resgatadoMes: (resumo.resgatadoMes || 0) + Math.max(0, -aj) });
      return { mes: d.mes, resumo, categorias: d.categorias || [], separadas: d.separadas || [], itens: d.itens || [], atual: true };
    }
    const c = S.porMes[m];
    return c && c.data ? Object.assign({}, c.data, { atual: false }) : { mes: m, carregando: true, atual: false, categorias: [], separadas: [], itens: [] };
  }

  async function carregarMes(m, force) {
    if (!S.cfg || !m) return;
    const c = S.porMes[m];
    if (c && c.busy) return;
    if (!force && c && c.data && Date.now() - c.ts < 120000) return;
    S.porMes[m] = Object.assign({}, c, { busy: true });
    try {
      const res = await api({ action: 'mes', mes: m });
      S.porMes[m] = { data: res.data, ts: Date.now() };
    } catch (err) {
      if (c && c.data) S.porMes[m] = c; else delete S.porMes[m];
      toast(err.network ? 'Sem conexão para buscar esse mês.' : 'Não foi possível buscar o mês: ' + err.message);
      if (!(c && c.data) && S.mesSel === m) S.mesSel = null;
    }
    render();
    if (document.querySelector('[data-sheet="fatura"]')) telaFatura();
  }

  function escolherMes(m) {
    S.mesSel = S.data && m === S.data.mes ? null : m;
    render();
    if (S.mesSel) carregarMes(m);
  }

  function mesLabel(iso, atualIso) {
    const d = fromIso(iso);
    const nome = MESES[d.getMonth()];
    return d.getFullYear() === fromIso(atualIso || todayIso()).getFullYear() ? nome : nome + ' de ' + d.getFullYear();
  }

  function mesChips(d, lancamentos) {
    const meses = mesesLista(d, lancamentos);
    const at = mesAtivo(d);
    return `<div class="chips scroll mes-chips" role="group" aria-label="Mês">${meses.map((m) => `<button class="chip" data-act="mes" data-arg="${m}" aria-pressed="${m === at}">${monthShort(m)}${m === d.mes ? ' <em>atual</em>' : ''}</button>`).join('')}</div>`;
  }

  const GRUPOS_BASE = ['Casa: contas fixas', 'Casa: gastos do mês', 'Pessoais: contas fixas', 'Pessoais: gastos do mês'];
  const GRUPO_NOME = { 'Casa: contas fixas': ['Contas fixas', 'Casa'], 'Casa: gastos do mês': ['Gastos do mês', 'Casa'], 'Pessoais: contas fixas': ['Contas fixas', 'Pessoais'], 'Pessoais: gastos do mês': ['Gastos do mês', 'Pessoais'] };
  const grupoTitulo = (g) => (GRUPO_NOME[g] ? GRUPO_NOME[g][0] : g);
  const grupoDono = (g) => (GRUPO_NOME[g] ? GRUPO_NOME[g][1] + ', ' : '');
  const grupoIcon = (g) => (/^Casa/.test(g) ? I.home : /^Fatura/.test(g) ? I.card : /dívidas/i.test(g) ? I.card : I.tag)(20);

  /** Tudo o que pesa no mês: fixas, parcelas e dívidas (da planilha) + lançamentos do mês. */
  function itensDoMes(dm, lancamentos) {
    const lanc = lancamentos.filter((l) => l.mes === dm.mes).map((l) => ({
      origem: 'Lançamento', id: l.id, data: l.data, pending: l.pending,
      grupo: ehCartao(l.forma) ? grupoFatura(l.forma) : l.tipo === 'Casa' ? 'Casa: gastos do mês' : 'Pessoais: gastos do mês',
      descricao: l.descricao, categoria: l.categoria || 'Sem categoria', tipo: l.tipo, forma: l.forma,
      valor: Number(l.valor) || 0, minhaParte: Number(l.minhaParte) || Number(l.valor) || 0
    }));
    // valores de conta fixa ainda não enviados para a planilha
    const ajustes = {};
    S.queue.forEach((o) => {
      if ((o.op === 'setFixaMes' || o.op === 'deleteFixaMes') && o.data.mes === dm.mes) ajustes[o.data.descricao.toLowerCase()] = o;
    });
    const fixas = (dm.itens || []).map((it) => {
      const base = Object.assign({}, it, { mes: dm.mes });
      const o = it.origem === 'Fixa' && ajustes[it.descricao.toLowerCase()];
      if (!o) return base;
      const casa = it.tipo === 'Casa';
      const parte = (d) => (casa ? d * ((S.data && S.data.config && S.data.config.minhaParteCasa) || 0.5) : d);
      if (o.op === 'setFixaMes') return Object.assign(base, { valor: o.data.valor, minhaParte: parte(o.data.valor), doMes: true, padrao: it.doMes ? it.padrao : it.valor, pending: true });
      if (it.doMes && it.padrao != null) return Object.assign(base, { valor: it.padrao, minhaParte: parte(it.padrao), doMes: false, padrao: null, pending: true });
      return base;
    });
    return fixas.concat(lanc);
  }

  function itemRow(it) {
    const orig = it.origem === 'Lançamento' ? (it.data ? it.data.slice(8, 10) + '/' + it.data.slice(5, 7) : 'Lançamento') : it.origem === 'Fixa' && it.doMes ? 'Valor de ' + MESES[fromIso(it.mes).getMonth()] : it.origem;
    const sub = [orig, it.categoria, it.forma].filter(Boolean).join(', ');
    const parte = Math.abs(it.minhaParte - it.valor) > 0.009 ? `<small>de ${brl(it.valor)}</small>` : '';
    const inner = `<span class="row-main"><span>${it.pending ? '<i class="pending-dot" aria-label="aguardando envio"></i>' : ''}${esc(it.descricao)}</span><small>${esc(sub)}</small></span><span class="row-value">${brl(it.minhaParte)}${parte}</span>`;
    if (it.origem === 'Lançamento') return `<button class="row" data-act="lanc" data-id="${esc(it.id)}">${inner}</button>`;
    if (it.origem === 'Fixa' && it.mes) return `<button class="row" data-act="fixa" data-id="${esc(it.descricao)}" data-arg="${esc(it.mes)}">${inner}</button>`;
    return `<div class="row">${inner}</div>`;
  }

  function bloco(key, icon, titulo, sub, valor, itens) {
    const open = S.abertos.has(key) ? ' open' : '';
    const corpo = itens.length ? itens.sort((a, b) => b.minhaParte - a.minhaParte).map(itemRow).join('') : '<p class="hint xp-empty">Nenhum item detalhado.</p>';
    return `<details class="xp" data-key="${esc(key)}"${open}><summary class="row"><span class="row-icon">${icon}</span><span class="row-main"><span>${esc(titulo)}</span><small>${sub}</small></span><span class="row-value">${brl(valor)}</span><span class="xp-chev" aria-hidden="true"></span></summary><div class="xp-body">${corpo}</div></details>`;
  }

  function despesasSeparadas(dm, lancamentos, total) {
    const itens = itensDoMes(dm, lancamentos);
    const sep = dm.separadas && dm.separadas.length ? dm.separadas : GRUPOS_BASE.concat(cartoes().map((k) => grupoFatura(k.nome))).map((g) => ({ nome: g, valor: itens.filter((i) => i.grupo === g).reduce((s, i) => s + i.minhaParte, 0) }));
    const html = sep.map((g) => {
      const its = itens.filter((i) => i.grupo === g.nome);
      if (!(g.valor > 0) && !its.length) return '';
      const sub = `${grupoDono(g.nome)}${its.length} ${its.length === 1 ? 'item' : 'itens'}${total ? ', ' + pct(g.valor / total) : ''}`;
      return bloco('g:' + g.nome, grupoIcon(g.nome), grupoTitulo(g.nome), sub, g.valor, its);
    }).join('');
    return html || '<div class="empty">Nenhuma despesa neste mês.</div>';
  }

  /* ================= conversa com a planilha ================= */
  async function api(body) {
    let r;
    try {
      r = await fetch(S.cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({}, body, { key: S.cfg.key })),
        redirect: 'follow'
      });
    } catch (e) {
      const err = new Error('Sem conexão'); err.network = true; throw err;
    }
    const j = await r.json().catch(() => null);
    if (!j) throw new Error('A planilha respondeu de um jeito inesperado');
    if (!j.ok) { const err = new Error(j.error || 'erro'); err.code = j.error; throw err; }
    return j;
  }

  async function sync(manual) {
    if (!S.cfg || S.syncing) return;
    S.syncing = true; paintSyncButton();
    const ops = S.queue.slice();
    try {
      const res = ops.length
        ? await api({ action: 'batch', ops: ops.map((o) => ({ op: o.op, id: o.id, data: o.data })) })
        : await api({ action: 'bootstrap' });
      if (ops.length) {
        const sent = new Set(ops.map((o) => o.id));
        S.queue = S.queue.filter((o) => !sent.has(o.id));
        const failed = (res.results || []).filter((x) => !x.ok);
        if (failed.length) toast(`${failed.length === 1 ? 'Um item não foi salvo' : failed.length + ' itens não foram salvos'}: ${failed[0].error}`);
        else if (ops.some((o) => o.op !== 'toggleLista')) toast(ops.length === 1 ? 'Salvo na planilha' : `${ops.length} itens salvos na planilha`);
      }
      S.data = res.data;
      S.lastSync = Date.now();
      LS.set('data', S.data); LS.set('queue', S.queue); LS.set('lastSync', S.lastSync);
      if (ops.length) Object.keys(S.porMes).forEach((m) => { if (S.porMes[m].data) S.porMes[m].ts = 0; });
      if (S.mesSel) setTimeout(() => carregarMes(S.mesSel), 0);
    } catch (err) {
      if (err.code === 'unauthorized') toast('A chave foi recusada. Abra as configurações e confira.');
      else if (err.code === 'blocked') toast('Acesso pausado por excesso de tentativas. Tente em 15 minutos.');
      else if (err.network) { if (manual) toast('Sem conexão. O que você lançar fica guardado e vai depois.'); }
      else toast('Não foi possível sincronizar: ' + err.message);
    } finally {
      S.syncing = false;
      render();
      const st = document.getElementById('sheet-title');
      if (st && st.textContent === 'Caixinha' && !document.getElementById('f-cx')) telaCaixinha();
      if (document.querySelector('[data-sheet="fatura"]')) telaFatura();
    }
  }

  function enqueue(op, data, id) {
    const item = { op, id: id || uid(), data, ts: Date.now() };
    S.queue.push(item);
    LS.set('queue', S.queue);
    render();
    sync();
    return item;
  }

  /* ================= avisos ================= */
  let toastTimer = null;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $toast.hidden = true; }, 3600);
  }
  function paintSyncButton() {
    document.querySelectorAll('[data-act="sync"]').forEach((b) => b.classList.toggle('spin', S.syncing));
  }

  /* ================= cálculo do período ================= */
  function periodo() {
    const cfg = (S.data && S.data.config) || { diaPagamento: 5, diaVale: 20, valorVale: 0, valorPagamento: 0 };
    const now = new Date();
    const dia = now.getDate();
    const dp = cfg.diaPagamento || 5;
    const dv = cfg.diaVale || 20;
    let atual, proximo, alvo;
    if (dia >= dp && dia < dv) {
      atual = 'pagamento'; proximo = 'vale'; alvo = new Date(now.getFullYear(), now.getMonth(), dv);
    } else {
      atual = 'vale'; proximo = 'pagamento';
      alvo = dia >= dv ? new Date(now.getFullYear(), now.getMonth() + 1, dp) : new Date(now.getFullYear(), now.getMonth(), dp);
    }
    const hoje = new Date(now.getFullYear(), now.getMonth(), dia);
    const dias = Math.round((alvo - hoje) / 86400000);
    return { atual, proximo, dias, alvo, valorProximo: proximo === 'vale' ? cfg.valorVale : cfg.valorPagamento };
  }

  function dica(r) {
    const p = periodo();
    const sobra = p.atual === 'pagamento' ? r.sobraPagamento : r.sobraVale;
    const quando = p.dias === 0 ? 'Hoje cai o ' + p.proximo : p.dias === 1 ? 'Amanhã cai o ' + p.proximo : `Faltam <strong>${p.dias} dias</strong> para o ${p.proximo}`;
    if (sobra < 0) return `${quando}. A sobra do ${p.atual} está negativa em ${brl(-sobra)}: segure tudo que não for essencial até lá.`;
    if (sobra < 200) return `${quando}. Com ${brlShort(sobra)} de sobra, segure o lazer até o dia ${p.alvo.getDate()}.`;
    return `${quando}. Ainda restam ${brlShort(sobra)} de sobra do ${p.atual} neste período.`;
  }

  /* ================= telas ================= */
  function topBar() {
    const nome = firstName();
    const hoje = new Date();
    return `<header class="top">
      <button class="avatar" data-act="settings" aria-label="Configurações">${esc((nome || 'C').charAt(0).toUpperCase())}</button>
      <div class="top-text"><small>${MESES[hoje.getMonth()].replace(/^./, (c) => c.toUpperCase())} de ${hoje.getFullYear()}</small><h1>${nome ? 'Olá, ' + esc(nome) : 'Seu caixa'}</h1></div>
      <button class="icon-btn${S.syncing ? ' spin' : ''}" data-act="sync" aria-label="Sincronizar">${I.sync(20)}</button>
    </header>`;
  }

  function pendingBanner() {
    if (!S.queue.length) return '';
    const n = S.queue.length;
    return `<div class="banner"><span class="pending-dot"></span><span>${n === 1 ? '1 item aguardando envio' : n + ' itens aguardando envio'}</span><button data-act="sync">Enviar agora</button></div>`;
  }

  function loading() {
    return `<div class="empty">Carregando seus números…</div>`;
  }

  function lancRow(l) {
    const sub = [l.categoria || 'Sem categoria', l.forma].filter(Boolean).join(', ');
    const parte = l.tipo === 'Casa' && l.minhaParte && Math.abs(l.minhaParte - l.valor) > 0.009 ? `<small>sua parte ${brl(l.minhaParte)}</small>` : '';
    return `<button class="row" data-act="lanc" data-id="${esc(l.id)}">
      <span class="row-icon">${catIcon(l.categoria)}</span>
      <span class="row-main"><span>${l.pending ? '<i class="pending-dot" aria-label="aguardando envio"></i>' : ''}${esc(l.descricao)}</span><small>${esc(sub)}</small></span>
      <span class="row-value">${brl(l.valor)}${parte}</span>
    </button>`;
  }

  function sobraTile(label, valor) {
    const cls = valor < 0 ? 'red' : valor < 200 ? 'orange' : 'lime';
    const nota = valor < 0 ? 'no vermelho' : valor < 200 ? 'abaixo de R$ 200' : '';
    return `<div class="tile ${cls}"><b>${label}</b><span><strong>${brl(valor)}</strong>${nota ? `<br><em>${nota}</em>` : ''}</span></div>`;
  }

  function telaInicio() {
    const { d, lancamentos, caixinha, orc } = view();
    if (!d.resumo) return topBar() + pendingBanner() + loading();
    const dm = dadosMes(d);
    const chips = mesChips(d, lancamentos);
    if (dm.carregando) return `${topBar()}${pendingBanner()}${chips}<div class="empty">Buscando ${mesLabel(dm.mes, d.mes)} na planilha…</div>`;
    const r = dm.resumo;
    const p = periodo();
    const usado = r.receitas ? Math.min(1, r.despesas / r.receitas) : 0;
    const top = (dm.categorias || []).slice().sort((a, b) => b.valor - a.valor)[0];
    const chip = !dm.atual ? (dm.mes > d.mes ? 'Previsão' : 'Mês fechado') : p.dias === 0 ? `${p.proximo === 'vale' ? 'Vale' : 'Pagamento'} hoje` : `${p.proximo === 'vale' ? 'Vale' : 'Pagamento'} em ${p.dias} dia${p.dias === 1 ? '' : 's'}`;
    const doMes = lancamentos.filter((l) => l.mes === dm.mes);
    const recentes = doMes.slice(0, 5);
    const sep = (dm.separadas || []).filter((g) => g.valor > 0);
    const guardLiq = Math.round(((r.guardadoMes || 0) - (r.resgatadoMes || 0)) * 100) / 100;
    const cxSub = guardLiq > 0 ? `${brl(guardLiq)} guardados em ${monthName(dm.mes)}` : guardLiq < 0 ? `${brl(-guardLiq)} resgatados em ${monthName(dm.mes)}` : `Nada guardado em ${monthName(dm.mes)}`;
    return `${topBar()}${pendingBanner()}${chips}
    <div class="home"><div class="home-main">
    <section class="balance" aria-label="Saldo do mês">
      <div class="balance-head"><span>Saldo de ${mesLabel(dm.mes, d.mes)}</span><span class="pill">${chip}</span></div>
      <span class="balance-value${r.saldo < 0 ? ' neg' : ''}">${brl(r.saldo)}</span>
      <div class="bar${usado > 0.9 ? ' warn' : ''}" role="img" aria-label="${pct(usado)} da renda comprometida"><i style="width:${(usado * 100).toFixed(1)}%"></i></div>
      <div class="balance-foot"><span>Receitas <strong>${brl(r.receitas)}</strong></span><span>Despesas <strong>${brl(r.despesas)}</strong></span>${guardLiq ? `<span>${guardLiq > 0 ? 'Guardado' : 'Resgatado'} <strong>${brl(Math.abs(guardLiq))}</strong></span>` : ''}</div>
    </section>
    ${dm.atual ? `<div class="actions">
      <button class="action main" data-act="novo-lanc"><span>${I.plus(24)}</span>Lançar</button>
      <button class="action" data-act="novo-abast"><span>${I.fuel()}</span>Abastecer</button>
      <button class="action" data-act="novo-mercado"><span>${I.receipt()}</span>Mercado</button>
      <button class="action" data-act="go" data-arg="lista"><span>${I.cart()}</span>Lista</button>
    </div>
    <button class="btn dark block nota-btn" data-act="ler-nota" data-arg="auto">${I.qr(18)} Ler nota fiscal</button>` : ''}
    ${dm.atual ? vencStrip(vencimentos(dm, r)) : ''}
    <div class="tiles">
      ${sobraTile('Sobra do pagamento', r.sobraPagamento)}
      ${sobraTile('Sobra do vale', r.sobraVale)}
      ${(() => { const fs = faturasDe(r); return fs.length === 1
        ? `<button class="tile tile-btn" data-act="fatura" data-arg="${esc(fs[0].nome)}"><b>Fatura ${esc(fs[0].nome)}</b><span><strong>${brl(fs[0].valor)}</strong><br><em>vence dia ${fs[0].venc}, toque para ver</em></span></button>`
        : `<button class="tile tile-btn" data-act="go" data-arg="cartao"><b>Faturas dos cartões</b><span><strong>${brl(r.fatura)}</strong><br><em>${fs.map((f) => `${esc(f.nome)} ${brl(f.valor)}`).join('<br>')}</em></span></button>`; })()}
      <div class="tile yellow"><b>Maior gasto</b><span><strong>${top ? esc(top.nome) : '—'}</strong>${top ? `<br><em>${brl(top.valor)}, ${pct(r.despesas ? top.valor / r.despesas : 0)}</em>` : ''}</span></div>
    </div>
    ${(() => { const ol = orcLinhas(dm, orc); return ol.length ? `<div class="section-head"><h2>Orçamento</h2><button class="link" data-act="go" data-arg="estatisticas">Ver todos</button></div><div class="card">${ol.slice(0, 3).map(orcRow).join('')}</div>` : ''; })()}
    <div class="card cx-card"><button class="row" data-act="caixinha"><span class="row-icon lime">${I.piggy(20)}</span><span class="row-main"><span>Caixinha</span><small>${cxSub}</small></span><span class="row-value">${brl(caixinha.total)}<small>guardado no total</small></span></button></div>
    ${sep.length ? `<div class="section-head"><h2>Despesas separadas</h2><button class="link" data-act="go" data-arg="estatisticas">Detalhar</button></div>
    <div class="card">${sep.map((g) => `<button class="row" data-act="ver-grupo" data-arg="${esc(g.nome)}"><span class="row-icon">${grupoIcon(g.nome)}</span><span class="row-main"><span>${esc(grupoTitulo(g.nome))}</span><small>${grupoDono(g.nome)}${pct(r.despesas ? g.valor / r.despesas : 0)} das despesas</small></span><span class="row-value">${brl(g.valor)}</span></button>`).join('')}</div>` : ''}
    ${dm.atual ? `<div class="tip">${I.bulb()}<p>${dica(r)}</p></div>` : ''}
    ${r.acertoLabel ? `<div class="card"><div class="row"><span class="row-icon">${I.home(20)}</span><span class="row-main"><span>${esc(r.acertoLabel)}</span><small>Acerto da casa em ${mesLabel(dm.mes, d.mes)}</small></span><span class="row-value">${brl(r.acertoValor)}</span></div></div>` : ''}
    </div><aside class="home-side">
    <div class="section-head"><h2>${dm.atual ? 'Últimos lançamentos' : 'Lançamentos de ' + monthName(dm.mes)}</h2><button class="link" data-act="go" data-arg="lancamentos">Ver todos</button></div>
    <div class="card">${recentes.length ? recentes.map(lancRow).join('') : '<div class="empty">Nada lançado neste mês.</div>'}</div>
    </aside></div>`;
  }

  function telaLancamentos() {
    const { d, lancamentos } = view();
    const mes = mesAtivo(d);
    const q = S.filtro.q.trim().toLowerCase();
    const TIPOS = [['todos', 'Tudo'], ['Casa', 'Casa'], ['Pessoal', 'Pessoais'], ['Cartao', 'Cartão']];
    const okTipo = (l) => S.filtro.tipo === 'todos' || (S.filtro.tipo === 'Cartao' ? ehCartao(l.forma) : l.tipo === S.filtro.tipo);
    const lista = lancamentos.filter((l) => (q || !mes || l.mes === mes) && okTipo(l) && (!q || (l.descricao + ' ' + l.categoria + ' ' + (l.obs || '')).toLowerCase().includes(q)));
    const total = lista.reduce((s, l) => s + (Number(l.minhaParte) || Number(l.valor) || 0), 0);
    let html = `<header class="top"><h1 class="page-title">Lançamentos</h1><button class="icon-btn" data-act="novo-lanc" aria-label="Novo lançamento">${I.plus(20)}</button></header>
      <label class="search">${I.search(18)}<span class="sr">Buscar</span><input type="search" id="busca" placeholder="Buscar por descrição ou categoria" value="${esc(S.filtro.q)}"></label>
      ${mesChips(d, lancamentos)}
      <div class="seg" role="group" aria-label="Tipo de despesa">${TIPOS.map(([k, label]) => `<button data-act="filtro-tipo" data-arg="${k}" aria-pressed="${S.filtro.tipo === k}">${label}</button>`).join('')}</div>`;
    if (!lista.length) return html + `<div class="empty">${q ? 'Nenhum lançamento encontrado para essa busca.' : S.filtro.tipo !== 'todos' ? 'Nenhum lançamento desse tipo neste mês.' : 'Nenhum lançamento neste mês.'}<br><button class="btn dark" data-act="novo-lanc">Lançar um gasto</button></div>`;
    html += `<p class="hint">${lista.length} lançamento${lista.length === 1 ? '' : 's'}${q ? ' em todos os meses' : ''}, sua parte somando ${brl(total)}</p>`;
    const totDia = {};
    lista.forEach((l) => { totDia[l.data] = (totDia[l.data] || 0) + (Number(l.minhaParte) || Number(l.valor) || 0); });
    html += `<div class="ltable-wrap"><table class="ltable"><thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Categoria</th><th scope="col">Forma</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Sua parte</th></tr></thead><tbody>${lista.map((l) => `<tr data-act="lanc" data-id="${esc(l.id)}" tabindex="0"><td>${l.data ? l.data.slice(8, 10) + '/' + l.data.slice(5, 7) : ''}</td><td>${l.pending ? '<i class="pending-dot" aria-label="aguardando envio"></i>' : ''}${esc(l.descricao)}</td><td>${esc(l.categoria || 'Sem categoria')}</td><td>${esc(l.forma || '')}</td><td class="num">${brl(l.valor)}</td><td class="num">${brl(l.minhaParte || l.valor)}</td></tr>`).join('')}</tbody></table></div><div class="lgroups">`;
    let dia = null;
    let open = false;
    lista.forEach((l) => {
      if (l.data !== dia) {
        if (open) html += '</div>';
        dia = l.data;
        html += `<div class="day-label"><span>${dayLabel(dia)}</span><span>${brl(totDia[dia])}</span></div><div class="card">`;
        open = true;
      }
      html += lancRow(l);
    });
    if (open) html += '</div>';
    html += '</div>';
    return html;
  }

  function colsChart(meses, key, nowIso) {
    const ult = meses.slice(-6);
    if (!ult.length) return '';
    const max = Math.max.apply(null, ult.map((m) => m[key])) || 1;
    return `<div class="cols" role="img" aria-label="Gasto por mês">${ult.map((m) => `<div class="col${m.mes === nowIso ? ' now' : ''}"><b>${brlShort(m[key])}</b><i style="height:${Math.max(4, (m[key] / max) * 100)}px"></i><small>${monthShort(m.mes)}</small></div>`).join('')}</div>`;
  }

  function telaEstatisticas() {
    const { d } = view();
    let html = `<header class="top"><h1 class="page-title">Estatísticas</h1></header>
      <div hidden>
      </div>`;
    if (!d.resumo) return html + loading();
    if (true) {
      const { lancamentos } = view();
      const dm = dadosMes(d);
      html += mesChips(d, lancamentos);
      if (dm.carregando) return html + `<div class="empty">Buscando ${mesLabel(dm.mes, d.mes)} na planilha…</div>`;
      const r = dm.resumo;
      const nome = mesLabel(dm.mes, d.mes);
      const cats = (dm.categorias || []).filter((c) => c.valor > 0).sort((a, b) => b.valor - a.valor);
      const top = cats.slice(0, 5);
      const max = top.length ? top[0].valor : 1;
      const itens = itensDoMes(dm, lancamentos);
      html += `<div class="duo"><div class="stat dark"><span>Despesas de ${nome}</span><strong>${brl(r.despesas)}</strong></div><div class="stat lime"><span>Renda comprometida</span><strong>${pct(r.rendaComprometida)}</strong></div></div>`;
      html += `<div class="split"><div class="split-col"><div class="section-head"><h2>Despesas separadas</h2></div><p class="hint">Toque num grupo para ver o que entrou nele. Valores da sua parte.</p><div class="card">${despesasSeparadas(dm, lancamentos, r.despesas)}</div></div>`;
      html += `<div class="split-col">${top.length ? `<div class="card pad"><div class="card-title"><h3>Para onde foi</h3><small>As categorias que mais pesaram em ${nome}</small></div>
        <div class="pills">${top.map((c, i) => `<div class="pillbar"><div class="track"><div class="fill" style="height:${Math.max(24, (c.valor / max) * 100)}%;background:${BAR_COLORS[i]};${i === 4 ? 'color:#fff;' : ''}">${pct(r.despesas ? c.valor / r.despesas : 0)}</div></div><small title="${esc(c.nome)}">${esc(c.nome.split(' ')[0])}</small></div>`).join('')}</div></div>` : ''}
        ${(() => { const ol = orcLinhas(dm, view().orc); return `<div class="section-head"><h2>Orçamento do mês</h2><button class="link" data-act="orc-lista">${ol.length ? 'Editar limites' : 'Definir limites'}</button></div>${ol.length ? `<div class="card">${ol.map(orcRow).join('')}</div>` : '<p class="hint">Defina um limite por categoria, por exemplo Lazer R$ 150, e acompanhe quanto já foi usado. A barra fica laranja em 80% e vermelha ao passar.</p>'}`; })()}
        <div class="section-head"><h2>Por categoria</h2></div>
        <div class="card">${cats.length ? cats.map((c) => { const its = itens.filter((i) => i.categoria === c.nome); return bloco('c:' + c.nome, catIcon(c.nome), c.nome, `${pct(r.despesas ? c.valor / r.despesas : 0)} das despesas`, c.valor, its); }).join('') : '<div class="empty">Nenhuma despesa neste mês.</div>'}</div></div></div>`;
      return html;
    }
    return html + telaMercadoStats(d);
  }

  /* ================= estatísticas de mercado ================= */
  const precosData = () => Object.assign({ itens: {}, alias: {}, notas: [], hist: {} }, (S.data && S.data.precos) || {});

  function telaMercadoStats(d) {
    const m = d.mercado || { compras: [], meses: [] };
    const P = precosData();
    const atual = monthStartIso(new Date());
    const ant = monthStartIso(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1));
    const doMes = m.meses.find((x) => x.mes === atual) || { gasto: 0, compras: 0 };
    const doAnt = m.meses.find((x) => x.mes === ant);
    let html = '';
    const dif = doAnt ? doMes.gasto - doAnt.gasto : null;
    html += `<div class="duo"><div class="stat dark"><span>Mercado em ${monthName(atual)}</span><strong>${brl(doMes.gasto)}</strong></div>
      <div class="stat"><span>${dif === null ? 'Compras no mês' : 'Comparado a ' + monthName(ant)}</span><strong>${dif === null ? doMes.compras : (dif > 0 ? '+' : dif < 0 ? '−' : '') + brl(Math.abs(dif))}</strong></div></div>`;
    if (!m.compras.length) return html + `<div class="empty">Nenhuma compra de mercado registrada ainda. Leia a próxima nota pelo QR Code e o histórico aparece aqui.<br><button class="btn dark" data-act="ler-nota" data-arg="mercado">Ler nota fiscal</button></div>`;

    // mês a mês
    const comGasto = m.meses.filter((x) => x.gasto > 0);
    const media = comGasto.length ? comGasto.reduce((t, x) => t + x.gasto, 0) / comGasto.length : 0;
    html += `<div class="card pad"><div class="card-title"><h3>Mês a mês</h3><small>Total das compras de mercado${comGasto.length > 1 ? `, média de ${brl(media)} por mês` : ''}</small></div>${colsChart(m.meses, 'gasto', atual)}</div>`;

    // por seção (itens das notas do mês mais recente com nota)
    const lista = view().lista;
    const catDe = {};
    lista.forEach((it) => { catDe[it.produto] = it.categoria || 'Outros'; });
    const mesSec = P.notas.length ? monthStartIso(fromIso(P.notas[0].data)) : null;
    if (mesSec) {
      const sec = {};
      P.notas.filter((n) => monthStartIso(fromIso(n.data)) === mesSec).forEach((n) => n.itens.forEach((it) => {
        const c = it.i ? catDe[it.i] || 'Outros' : 'Sem ligação à lista';
        sec[c] = (sec[c] || 0) + it.t;
      }));
      const linhas = Object.keys(sec).map((k) => ({ k, v: sec[k] })).sort((a, b) => b.v - a.v);
      const tot = linhas.reduce((t, x) => t + x.v, 0) || 1;
      const max = linhas.length ? linhas[0].v : 1;
      html += `<div class="section-head"><h2>Por seção</h2><small class="hint">notas de ${monthName(mesSec)}</small></div>
        <div class="card pad hbars">${linhas.map((x) => `<div class="hbar"><div class="hbar-top"><span>${esc(x.k)}</span><span>${brl(x.v)} <small>${pct(x.v / tot)}</small></span></div><span class="orc-bar"><i style="width:${(x.v / max * 100).toFixed(1)}%"></i></span></div>`).join('')}</div>`;
    }

    // produtos
    const hk = Object.keys(P.hist);
    const subiram = hk.map((k) => { const h = P.hist[k]; if (h.length < 2) return null; const a = h[h.length - 2].u, b = h[h.length - 1].u; return a > 0 && b > a ? { k, a, b, p: (b - a) / a } : null; })
      .filter(Boolean).sort((x, y) => y.p - x.p).slice(0, 5);
    const mais = hk.map((k) => ({ k, n: P.hist[k].length, u: P.hist[k][P.hist[k].length - 1].u })).sort((a, b) => b.n - a.n).slice(0, 5);
    if (hk.length) {
      html += `<div class="section-head"><h2>Produtos</h2></div>`;
      if (subiram.length) html += `<div class="card"><div class="card-sub">Subiram de preço</div>${subiram.map((x) => `<button class="row" data-act="prod-det" data-id="${esc(x.k)}"><span class="row-main"><span>${esc(x.k)}</span><small>${brl(x.a)} → ${brl(x.b)}</small></span><span class="row-value neg">+${pct(x.p)}</span></button>`).join('')}</div>`;
      html += `<div class="card"><div class="card-sub">Mais comprados</div>${mais.map((x) => `<button class="row" data-act="prod-det" data-id="${esc(x.k)}"><span class="row-main"><span>${esc(x.k)}</span><small>${x.n} ${x.n === 1 ? 'compra' : 'compras'}, último ${brl(x.u)}</small></span><span class="xp-chev" aria-hidden="true"></span></button>`).join('')}</div>`;
      if (!subiram.length) html += `<p class="hint">Quando um produto for comprado de novo, a variação de preço aparece aqui.</p>`;
    }

    // histórico de compras, por mês
    const porNota = {};
    P.notas.forEach((n) => { if (n.chave && n.chave.length >= 8) porNota[n.chave.slice(-8)] = n; });
    const grupos = {};
    m.compras.forEach((c) => { (grupos[c.mes] = grupos[c.mes] || []).push(c); });
    html += `<div class="section-head"><h2>Histórico de compras</h2><button class="link" data-act="ler-nota" data-arg="mercado">Ler nota</button></div>`;
    Object.keys(grupos).sort().reverse().forEach((mes) => {
      const cs = grupos[mes];
      html += `<div class="day-label"><span>${esc(mesLabel(mes, atual))}</span><span>${brl(cs.reduce((t, c) => t + c.valor, 0))}</span></div><div class="card">`;
      html += cs.map((c) => {
        const suf = ((c.obs || '').match(/NFC-e (\w{8})/) || [])[1];
        const n = suf && porNota[suf];
        const sub = `${dayLabel(c.data)}, ${esc(c.tipo)}${n ? `, ${n.itens.length} ${n.itens.length === 1 ? 'item' : 'itens'}` : ''}`;
        const inner = `<span class="row-icon">${n ? I.qr(20) : I.receipt(20)}</span><span class="row-main"><span>${esc(c.mercado)}</span><small>${sub}</small></span><span class="row-value">${brl(c.valor)}</span>`;
        return n ? `<button class="row" data-act="nota-det" data-id="${esc(n.chave)}">${inner}</button>` : `<div class="row">${inner}</div>`;
      }).join('');
      html += '</div>';
    });
    if (m.compras.length >= 30) html += '<p class="hint">Mostrando as 30 compras mais recentes.</p>';
    return html;
  }

  function notaDetalhe(chave) {
    const n = precosData().notas.find((x) => x.chave === chave);
    if (!n) return;
    openSheet(esc(n.mercado), `
      <div class="cx-total"><small>${esc(dayLabel(n.data))}, ${n.itens.length} ${n.itens.length === 1 ? 'item' : 'itens'}</small><strong>${brl(n.total)}</strong><p class="hint">Soma dos itens da nota, antes de descontos.</p></div>
      <div class="card">${n.itens.slice().sort((a, b) => b.t - a.t).map((it) => `<button class="row" data-act="prod-det" data-id="${esc(it.i || it.d)}"><span class="row-main"><span>${esc(it.i || it.d)}</span><small>${it.i ? esc(it.d) + ', ' : ''}${String(it.q).replace('.', ',')} ${esc((it.un || '').toLowerCase())} × ${brl(it.u)}</small></span><span class="row-value">${brl(it.t)}</span></button>`).join('')}</div>`);
  }

  function linhaPreco(h) {
    const W = 320, H = 140, pl = 8, pr = 8, pt = 18, pb = 22;
    const us = h.map((x) => x.u);
    const min = Math.min(...us), max = Math.max(...us);
    const span = max - min || max * 0.1 || 1;
    const x = (i) => pl + (h.length === 1 ? (W - pl - pr) / 2 : (i / (h.length - 1)) * (W - pl - pr));
    const y = (u) => pt + (1 - (u - min) / span) * (H - pt - pb);
    const pts = h.map((p, i) => `${x(i).toFixed(1)},${y(p.u).toFixed(1)}`).join(' ');
    const dm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
    return `<svg class="pchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Preço de ${brl(h[0].u)} a ${brl(h[h.length - 1].u)}">
      <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${h.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.u).toFixed(1)}" r="4.5" class="pdot${p.u === min ? ' min' : ''}"><title>${dm(p.data)}: ${brl(p.u)} (${p.m})</title></circle>`).join('')}
      <text x="${pl}" y="${H - 6}" class="plab">${dm(h[0].data)}</text><text x="${W - pr}" y="${H - 6}" class="plab" text-anchor="end">${dm(h[h.length - 1].data)}</text>
      <text x="${x(h.length - 1).toFixed(1)}" y="${(y(h[h.length - 1].u) - 9).toFixed(1)}" class="plab strong" text-anchor="${h.length === 1 ? 'middle' : 'end'}">${brl(h[h.length - 1].u)}</text>
    </svg>`;
  }

  function produtoDetalhe(k) {
    const h = precosData().hist[k];
    if (!h || !h.length) { toast('Ainda não há preços guardados para este item.'); return; }
    const porMerc = {};
    h.forEach((p) => { if (!porMerc[p.m] || p.data > porMerc[p.m].data) porMerc[p.m] = p; });
    const mercs = Object.values(porMerc).sort((a, b) => a.u - b.u);
    const un = h[h.length - 1].un && h[h.length - 1].un !== 'UN' ? '/' + h[h.length - 1].un.toLowerCase() : '';
    openSheet(esc(k), `
      <div class="cx-total"><small>Último preço, ${esc(dayLabel(h[h.length - 1].data))}</small><strong>${brl(h[h.length - 1].u)}${un}</strong>
        <p class="hint">${h.length > 1 ? `Menor: ${brl(Math.min(...h.map((p) => p.u)))}. Maior: ${brl(Math.max(...h.map((p) => p.u)))}. ${h.length} compras registradas.` : 'Primeira compra registrada. O gráfico aparece a partir da segunda.'}</p></div>
      ${h.length > 1 ? `<div class="card pad">${linhaPreco(h)}</div>` : ''}
      ${mercs.length > 1 ? `<div class="section-head"><h2>Por mercado</h2><small class="hint">último preço em cada um</small></div><div class="card">${mercs.map((p, i) => `<div class="row"><span class="row-main"><span>${esc(p.m)}${i === 0 ? ' <em class="tag">mais barato</em>' : ''}</span><small>${esc(dayLabel(p.data))}</small></span><span class="row-value">${brl(p.u)}</span></div>`).join('')}</div>` : ''}`);
  }

  function telaCombustivel() {
    const { d } = view();
    let html = `<header class="top"><h1 class="page-title">Combustível</h1></header>
      <button class="btn primary block" data-act="novo-abast">${I.fuel()} Registrar abastecimento</button>`;
    if (!d.resumo) return html + loading();
    const c = d.combustivel || { registros: [], postos: [], meses: [] };
    const atual = monthStartIso(new Date());
    const doMes = c.meses.find((x) => x.mes === atual) || { gasto: 0, litros: 0 };
    const precoMes = doMes.litros ? doMes.gasto / doMes.litros : 0;
    html += `<div class="duo"><div class="stat dark"><span>Gasto em ${monthName(atual)}</span><strong>${brl(doMes.gasto)}</strong></div><div class="stat lime"><span>Preço médio do litro</span><strong>${precoMes ? 'R$ ' + precoMes.toFixed(2).replace('.', ',') : '—'}</strong></div></div>`;
    if (!c.registros.length) return html + `<div class="empty">Nenhum abastecimento registrado ainda.</div>`;
    html += `<div class="split"><div class="card pad"><div class="card-title"><h3>Mês a mês</h3><small>Quanto foi para o tanque</small></div>${colsChart(c.meses, 'gasto', atual)}</div><div class="split-col">`;
    if (c.postos.length) {
      html += `<div class="section-head"><h2>Postos</h2></div><div class="card">${c.postos.map((p, i) => `<div class="row"><span class="row-icon">${I.fuel(20)}</span><span class="row-main"><span>${esc(p.posto || 'Sem nome')}${i === 0 && c.postos.length > 1 ? '<span class="badge">mais barato</span>' : ''}</span><small>${p.vezes} abastecimento${p.vezes === 1 ? '' : 's'}, ${p.litros.toFixed(1).replace('.', ',')} L</small></span><span class="row-value">R$ ${p.precoMedio.toFixed(3).replace('.', ',')}<small>por litro</small></span></div>`).join('')}</div>`;
    }
    html += '</div></div>';
    html += `<div class="section-head"><h2>Histórico</h2></div><div class="card">${c.registros.slice(0, 10).map((r) => `<div class="row"><span class="row-icon">${I.fuel(20)}</span><span class="row-main"><span>${esc(r.posto)}</span><small>${dayLabel(r.data)}${r.litros ? ', ' + r.litros.toFixed(1).replace('.', ',') + ' L' : ''}${r.consumo ? ', ' + String(r.consumo).replace('.', ',') + ' km/l' : ''}</small></span><span class="row-value">${brl(r.total)}</span></div>`).join('')}</div>`;
    return html;
  }

  function telaLista() {
    const { lista } = view();
    const feitos = lista.filter((i) => i.comprado).length;
    const pr = (S.data && S.data.precos && S.data.precos.itens) || {};
    const segM = `<div class="seg" role="group" aria-label="Mercado"><button data-act="merc-tab" data-arg="lista" aria-pressed="${S.mercTab !== 'historico'}">Lista</button><button data-act="merc-tab" data-arg="historico" aria-pressed="${S.mercTab === 'historico'}">Histórico</button></div>`;
    if (S.mercTab === 'historico') return `<header class="top"><h1 class="page-title">Mercado</h1><div class="top-actions"><button class="icon-btn" data-act="ler-nota" data-arg="mercado" aria-label="Ler nota fiscal">${I.qr(20)}</button></div></header>${segM}` + telaMercadoStats(view().d);
    let html = `<header class="top"><h1 class="page-title">Mercado</h1><div class="top-actions"><button class="icon-btn" data-act="ler-nota" aria-label="Ler nota fiscal">${I.qr(20)}</button><button class="icon-btn" data-act="novo-item" aria-label="Adicionar item">${I.plus(20)}</button></div></header>
    ${segM}
    <button class="btn dark block nota-btn" data-act="ler-nota">${I.qr(18)} Ler nota fiscal (QR Code)</button>`;
    if (!lista.length) return html + `<div class="empty">Sua lista está vazia.<br><button class="btn dark" data-act="novo-item">Adicionar item</button></div>`;
    html += `<div class="list-progress"><div class="bar"><i style="width:${(feitos / lista.length) * 100}%"></i></div><span>${feitos} de ${lista.length} no carrinho</span></div>`;
    const comPreco = lista.filter((i) => !i.comprado && pr[i.produto]);
    if (comPreco.length) {
      const est = comPreco.reduce((t, i) => t + pr[i.produto].unit * (Number(i.quantidade) || 1), 0);
      html += `<p class="hint">Estimativa do que falta: <b>${brl(est)}</b>, com base no último preço de ${comPreco.length} de ${lista.filter((i) => !i.comprado).length} itens.</p>`;
    }
    if (feitos) html += `<button class="btn ghost block" data-act="limpar-lista">Desmarcar todos</button>`;
    const grupos = {};
    const ordem = [];
    lista.forEach((it) => { const g = it.categoria || 'Outros'; if (!grupos[g]) { grupos[g] = []; ordem.push(g); } grupos[g].push(it); });
    html += '<div class="groups">';
    ordem.forEach((g) => {
      const itens = grupos[g].slice().sort((a, b) => Number(a.comprado) - Number(b.comprado));
      const ok = itens.filter((i) => i.comprado).length;
      html += `<section class="group"><div class="group-label"><span>${esc(g)}</span><span>${ok}/${itens.length}</span></div><div class="card">`;
      html += itens.map((it) => `<button class="item${it.comprado ? ' done' : ''}" data-act="toggle-item" data-id="${esc(it.id)}" aria-pressed="${it.comprado}"><span class="check">${it.comprado ? I.check(16) : ''}</span><span class="item-name">${it.pending ? '<i class="pending-dot"></i>' : ''}${esc(it.produto)}${pr[it.produto] ? `<small class="item-preco">${brl(pr[it.produto].unit)}${pr[it.produto].un && pr[it.produto].un !== 'UN' ? '/' + esc(pr[it.produto].un.toLowerCase()) : ''}, ${esc(pr[it.produto].mercado)}</small>` : ''}</span><span class="item-qty">${it.quantidade ? String(it.quantidade).replace('.', ',') + 'x' : ''}</span></button>`).join('');
      html += '</div></section>';
    });
    html += '</div>';
    return html;
  }

  /* ================= portão: configuração e PIN ================= */
  function telaSetup() {
    return `<div class="gate">
      <div class="logo">C</div>
      <h1>Conectar o Caixa</h1>
      <p>Abra o link de configuração que você recebeu ou preencha os dados abaixo. Eles ficam guardados só neste aparelho.</p>
      <form class="setup-form" id="setup-form">
        <div class="field"><label for="s-nome">Como você quer ser chamado</label><input class="input" id="s-nome" autocomplete="given-name" value="${esc((S.cfg && S.cfg.nome) || '')}"></div>
        <div class="field"><label for="s-url">Endereço do script</label><input class="input" id="s-url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec"></div>
        <div class="field"><label for="s-key">Chave de acesso</label><input class="input" id="s-key" autocomplete="off" type="password"></div>
        <p class="error" id="s-err" hidden></p>
        <button class="btn primary block" type="submit">Conectar</button>
      </form>
    </div>`;
  }

  function telaGate() {
    const g = S.gate;
    const titulos = { unlock: 'Digite seu PIN', create: 'Crie um PIN de 4 dígitos', confirm: 'Repita o PIN' };
    const textos = {
      unlock: g.wait ? `Muitas tentativas. Aguarde ${g.wait} segundos.` : 'Para proteger seus números neste aparelho.',
      create: 'Ele será pedido sempre que você abrir o app depois de alguns minutos fora.',
      confirm: 'Só para garantir que você digitou certo.'
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    return `<div class="gate">
      <div class="logo">${I.lock(34)}</div>
      <h1>${titulos[g.mode]}</h1>
      <p>${g.msg ? esc(g.msg) : textos[g.mode]}</p>
      <div class="dots" aria-label="${g.buf.length} de 4 dígitos">${[0, 1, 2, 3].map((i) => `<i class="${i < g.buf.length ? 'on' : ''}"></i>`).join('')}</div>
      <div class="keypad">${keys.map((k) => `<button data-act="pin" data-arg="${k}">${k}</button>`).join('')}
        <button class="ghost" data-act="${g.mode === 'unlock' ? 'pin-noop' : 'pin-skip'}">${g.mode === 'unlock' ? '' : 'Agora não'}</button>
        <button data-act="pin" data-arg="0">0</button>
        <button class="ghost" data-act="pin-del" aria-label="Apagar">Apagar</button>
      </div>
    </div>`;
  }

  async function hashPin(pin) {
    const salt = LS.get('salt', null) || (() => { const s = uid('s') + uid(); LS.set('salt', s); return s; })();
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function pinDigit(k) {
    const g = S.gate;
    if (g.wait) return;
    g.buf += k; g.msg = '';
    render();
    if (g.buf.length < 4) return;
    if (g.mode === 'unlock') {
      const ok = (await hashPin(g.buf)) === LS.get('pin', null);
      if (ok) { S.gate = null; render(); sync(); return; }
      g.fails = (g.fails || 0) + 1; g.buf = ''; g.msg = 'PIN incorreto.';
      if (g.fails >= 5) {
        g.wait = 30; g.fails = 0;
        const t = setInterval(() => { g.wait -= 1; if (g.wait <= 0) { clearInterval(t); g.wait = 0; } render(); }, 1000);
      }
      render();
    } else if (g.mode === 'create') {
      g.first = g.buf; g.buf = ''; g.mode = 'confirm'; render();
    } else if (g.mode === 'confirm') {
      if (g.buf === g.first) { LS.set('pin', await hashPin(g.buf)); S.gate = null; toast('PIN criado'); render(); }
      else { g.mode = 'create'; g.buf = ''; g.first = ''; g.msg = 'Os PINs não batem. Comece de novo.'; render(); }
    }
  }

  /* ================= folhas (formulários) ================= */
  function openSheet(title, body, onMount) {
    if (!/data-sheet="scan"/.test(body)) pararCamera();
    $sheet.innerHTML = `<div class="sheet-backdrop" data-act="close-sheet"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div class="grabber" aria-hidden="true"></div>
        <div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="icon-btn" data-act="close-sheet" aria-label="Fechar">${I.close(20)}</button></div>
        ${body}
      </div>`;
    document.body.style.overflow = 'hidden';
    if (onMount) onMount($sheet.querySelector('.sheet'));
  }
  function closeSheet() { pararCamera(); $sheet.innerHTML = ''; document.body.style.overflow = ''; }

  const chips = (group, options, selected, labelFn) => `<div class="chips" role="group">${options.map((o) => `<button type="button" class="chip" data-group="${group}" data-value="${esc(o)}" aria-pressed="${o === selected}">${esc(labelFn ? labelFn(o) : o)}</button>`).join('')}</div>`;
  const picked = (root, group) => { const b = root.querySelector(`.chip[data-group="${group}"][aria-pressed="true"], .seg [data-group="${group}"][aria-pressed="true"]`); return b ? b.dataset.value : ''; };
  const segOf = (group, options, selected) => `<div class="seg" role="group">${options.map((o) => `<button type="button" data-group="${group}" data-value="${esc(o)}" aria-pressed="${o === selected}">${esc(o)}</button>`).join('')}</div>`;
  const showError = (root, msg) => { const e = root.querySelector('.error'); e.textContent = msg; e.hidden = !msg; };

  function cfgLists() {
    const c = (S.data && S.data.config) || {};
    return {
      categorias: c.categorias && c.categorias.length ? c.categorias : ['Moradia', 'Contas da casa', 'Compras da casa', 'Alimentação', 'Pets', 'Transporte', 'Estudos', 'Lazer', 'Saúde', 'Dívidas', 'Outros'],
      formas: c.formas && c.formas.length ? c.formas : ['Pix', 'Débito', 'Dinheiro', 'Boleto'].concat(cartoes().map((k) => k.nome)),
      pagoPor: c.pagoPor && c.pagoPor.length ? c.pagoPor : ['Eu', 'Parceiro(a)']
    };
  }

  function formLancamento(opts) {
    opts = opts || {};
    const L = cfgLists();
    const { lancamentos } = view();
    const ed = opts.lanc || null;
    const descs = Array.from(new Set(lancamentos.map((l) => l.descricao))).slice(0, 60);
    const b = opts.base || null;
    const ini = ed ? ed : b ? { forma: b.forma, tipo: b.tipo, pagoPor: b.pagoPor || 'Eu', data: b.data || todayIso(), categoria: b.categoria, descricao: b.descricao, obs: b.obs || '', valor: b.valor }
      : { forma: opts.forma || 'Pix', tipo: 'Pessoal', pagoPor: 'Eu', data: todayIso(), categoria: '', descricao: '', obs: '' };
    if (!ed && ehCartao(ini.forma)) ini.mes = mesFatura(ini.data, ini.forma);
    const ats = ed || b ? [] : atalhos(lancamentos).filter((a) => !ehCartao(opts.forma) || a.forma === opts.forma);
    openSheet(ed ? 'Editar lançamento' : ehCartao(opts.forma) ? 'Compra no ' + opts.forma : 'Novo lançamento', `
      <form id="f-lanc" class="setup-form" novalidate>
        ${opts.nota ? notaTrocar : !ed && !b ? `<button type="button" class="btn ghost block nota-btn" data-act="ler-nota" data-arg="lanc">${I.qr(18)} Ler o QR Code da nota</button>` : ''}
        ${ats.length ? `<div class="field"><span class="label">Atalhos</span><div class="chips scroll atalhos">${ats.map((a, i) => `<button type="button" class="chip" data-atalho="${i}">${esc(a.descricao)}<em>${brl(a.valor)}</em></button>`).join('')}</div></div>` : ''}
        <label class="money"><span>R$</span><span class="sr">Valor</span><input id="f-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" enterkeyhint="next" value="${ed || b ? brl(ini.valor).replace('R$', '').trim() : ''}"></label>
        <div class="field"><label for="f-desc">Descrição</label><input class="input" id="f-desc" list="f-desc-list" autocomplete="off" placeholder="Ex.: Almoço, Uber, Farmácia" value="${esc(ini.descricao)}"><datalist id="f-desc-list">${descs.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
        <div class="field"><span class="label">Categoria</span>${chips('categoria', L.categorias, ini.categoria)}</div>
        <div class="field"><span class="label">Forma de pagamento</span>${chips('forma', L.formas, ini.forma)}</div>
        <div class="field"><span class="label">É um gasto</span>${segOf('tipo', ['Pessoal', 'Casa'], ini.tipo || 'Pessoal')}</div>
        <div class="field" id="f-pagopor" hidden><span class="label">Quem pagou</span>${chips('pagoPor', L.pagoPor, ini.pagoPor || 'Eu')}<p class="hint">Gastos da casa são divididos pelo percentual da planilha.</p></div>
        <div class="grid-2">
          <div class="field"><label for="f-data">Data da compra</label><input class="input" type="date" id="f-data" value="${ini.data || todayIso()}"></div>
          <div class="field"><span class="label">Entra no mês</span><div id="f-mes-box"></div></div>
        </div>
        <p class="hint" id="f-nubank-hint" hidden></p>
        <div class="field"><label for="f-obs">Observações</label><input class="input" id="f-obs" autocomplete="off" value="${esc(ini.obs || '')}"></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">${ed ? 'Salvar alterações' : 'Salvar lançamento'}</button>
        ${ed ? `<button class="btn ghost block" type="button" data-act="lanc" data-id="${esc(ed.id)}">Cancelar</button>` : ''}
      </form>`, (root) => {
      const valor = root.querySelector('#f-valor');
      const dataEl = root.querySelector('#f-data');
      let mesManual = !!ed;
      let mesSel = ini.mes || monthStartIso(fromIso(ini.data || todayIso()));
      const pintaMes = () => {
        const dIso = dataEl.value || todayIso();
        const base = monthStartIso(fromIso(dIso));
        const prox = monthStartIso(new Date(fromIso(base).getFullYear(), fromIso(base).getMonth() + 1, 1));
        const fSel = picked(root, 'forma');
        const k = cartaoDe(fSel);
        const nub = !!k;
        if (!mesManual) mesSel = nub ? mesFatura(dIso, fSel) : base;
        const opcoes = Array.from(new Set([base, prox, mesSel])).sort();
        root.querySelector('#f-mes-box').innerHTML = chips('mes', opcoes, mesSel, monthShort);
        const h = root.querySelector('#f-nubank-hint');
        h.hidden = !nub;
        if (nub) {
          const mf = mesFatura(dIso, fSel);
          h.textContent = `A fatura do ${k.nome} fecha no dia ${k.fech}. Compra feita em ${dIso.slice(8, 10)}/${dIso.slice(5, 7)} cai na fatura de ${monthName(mf)}, que vence dia ${k.venc}.` + (mesSel !== mf ? ' Você escolheu outro mês.' : '');
        }
      };
      pintaMes();
      if (!ed) setTimeout(() => { valor.focus(); if (b) valor.select(); }, 250);
      root.querySelectorAll('[data-atalho]').forEach((btn) => btn.addEventListener('click', () => {
        const a = ats[Number(btn.dataset.atalho)];
        root.querySelector('#f-desc').value = a.descricao;
        selectChip(root, 'categoria', a.categoria);
        selectChip(root, 'forma', a.forma);
        selectChip(root, 'tipo', a.tipo);
        if (a.tipo === 'Casa') selectChip(root, 'pagoPor', a.pagoPor || 'Eu');
        root.querySelector('#f-obs').value = a.obs || '';
        valor.value = brl(a.valor).replace('R$', '').trim();
        root.querySelectorAll('[data-atalho]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
        mesManual = false; syncLancForm(root); pintaMes();
        valor.focus(); valor.select();
      }));
      dataEl.addEventListener('change', () => { mesManual = false; pintaMes(); });
      root.querySelector('#f-desc').addEventListener('change', (e) => {
        if (ed) return;
        const prev = lancamentos.find((l) => l.descricao.toLowerCase() === e.target.value.trim().toLowerCase());
        if (!prev) return;
        selectChip(root, 'categoria', prev.categoria);
        selectChip(root, 'forma', prev.forma);
        selectChip(root, 'tipo', prev.tipo);
        syncLancForm(root); pintaMes();
      });
      root.addEventListener('chip', (e) => {
        if (e.detail === 'mes') { mesManual = true; mesSel = picked(root, 'mes') || mesSel; }
        if (e.detail === 'forma') mesManual = false;
        syncLancForm(root);
        pintaMes();
      });
      syncLancForm(root);
      root.querySelector('#f-lanc').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = parseMoney(valor.value);
        const desc = root.querySelector('#f-desc').value.trim();
        if (!(v > 0)) return showError(root, 'Digite o valor do gasto.');
        if (!desc) return showError(root, 'Escreva uma descrição curta.');
        const categoria = picked(root, 'categoria');
        if (!categoria) return showError(root, 'Escolha uma categoria.');
        const tipo = picked(root, 'tipo') || 'Pessoal';
        const dados = {
          valor: v, descricao: desc, categoria, forma: picked(root, 'forma') || 'Pix', tipo,
          pagoPor: tipo === 'Casa' ? picked(root, 'pagoPor') || 'Eu' : 'Eu',
          data: dataEl.value || todayIso(), mes: picked(root, 'mes') || mesSel,
          obs: root.querySelector('#f-obs').value.trim()
        };
        if (ed) {
          const pend = S.queue.find((o) => o.op === 'addLancamento' && o.id === ed.id);
          if (pend) { pend.data = dados; LS.set('queue', S.queue); render(); sync(); }
          else enqueue('updateLancamento', Object.assign({ id: ed.id }, dados), uid('E'));
          toast('Lançamento corrigido');
        } else {
          enqueue('addLancamento', dados, uid());
          toast(ehCartao(dados.forma) ? `Compra lançada na fatura de ${monthName(dados.mes)} do ${dados.forma}` : 'Lançamento guardado. Enviando para a planilha…');
        }
        if (opts.voltar === 'fatura') telaFatura(); else closeSheet();
      });
    });
  }

  function syncLancForm(root) {
    root.querySelector('#f-pagopor').hidden = picked(root, 'tipo') !== 'Casa';
  }

  function selectChip(root, group, value) {
    if (!value) return;
    root.querySelectorAll(`[data-group="${group}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === value)));
  }

  function formAbastecimento(pre) {
    pre = pre || {};
    const L = cfgLists();
    const c = (S.data && S.data.combustivel) || { postos: [], registros: [] };
    const postos = c.postos.map((p) => p.posto).filter(Boolean);
    const ultimo = c.registros[0];
    const barato = c.postos.length > 1 ? c.postos[0] : null;
    openSheet('Abastecimento', `
      <form id="f-ab" class="setup-form" novalidate>
        ${pre.nota ? notaTrocar : `<button type="button" class="btn ghost block nota-btn" data-act="ler-nota" data-arg="abast">${I.qr(18)} Ler o QR Code da nota</button>`}
        ${barato ? `<p class="hint">Mais barato até agora: <strong>${esc(barato.posto)}</strong>, R$ ${barato.precoMedio.toFixed(3).replace('.', ',')} o litro.</p>` : ''}
        <div class="field"><label for="a-posto">Posto</label><input class="input" id="a-posto" list="a-postos" autocomplete="off" value="${esc(pre.posto || (ultimo ? ultimo.posto : ''))}"><datalist id="a-postos">${postos.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div>
        <div class="grid-2">
          <div class="field"><label for="a-litros">Litros</label><input class="input" id="a-litros" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${pre.litros ? String(pre.litros).replace('.', ',') : ''}"></div>
          <div class="field"><label for="a-preco">Preço do litro</label><input class="input" id="a-preco" inputmode="decimal" autocomplete="off" placeholder="0,000" value="${pre.preco ? String(pre.preco).replace('.', ',') : ultimo && ultimo.preco ? String(ultimo.preco).replace('.', ',') : ''}"></div>
        </div>
        <label class="money"><span>R$</span><span class="sr">Total pago</span><input id="a-total" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${pre.total ? pre.total.toFixed(2).replace('.', ',') : ''}"></label>
        <p class="hint">O total é calculado pelos litros e pelo preço. Se pagou um valor redondo, digite direto aqui.</p>
        <div class="grid-2">
          <div class="field"><label for="a-km">Km no painel</label><input class="input" id="a-km" inputmode="numeric" autocomplete="off" placeholder="Opcional"></div>
          <div class="field"><label for="a-data">Data</label><input class="input" type="date" id="a-data" value="${pre.data || todayIso()}"></div>
        </div>
        <div class="field"><span class="label">Forma de pagamento</span>${chips('forma', L.formas, pre.forma || (ultimo && ultimo.forma) || 'Pix')}</div>
        <div class="field"><label for="a-obs">Observações</label><input class="input" id="a-obs" autocomplete="off" placeholder="Ex.: gasolina comum" value="${esc(pre.obs || '')}"></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar abastecimento</button>
      </form>`, (root) => {
      const litros = root.querySelector('#a-litros');
      const preco = root.querySelector('#a-preco');
      const total = root.querySelector('#a-total');
      let manual = !!pre.total;
      total.addEventListener('input', () => { manual = total.value.trim() !== ''; });
      if (pre.nota) setTimeout(() => root.querySelector('#a-km').focus(), 250);
      const calc = () => {
        if (manual) return;
        const l = parseMoney(litros.value), p = parseMoney(preco.value);
        total.value = l > 0 && p > 0 ? (Math.round(l * p * 100) / 100).toFixed(2).replace('.', ',') : '';
      };
      litros.addEventListener('input', calc); preco.addEventListener('input', calc);
      root.querySelector('#f-ab').addEventListener('submit', (e) => {
        e.preventDefault();
        const posto = root.querySelector('#a-posto').value.trim();
        const t = parseMoney(total.value);
        const l = parseMoney(litros.value), p = parseMoney(preco.value);
        if (!posto) return showError(root, 'Diga em qual posto abasteceu.');
        if (!(t > 0)) return showError(root, 'Preencha litros e preço, ou o total pago.');
        enqueue('addAbastecimento', {
          posto, litros: l > 0 ? l : '', preco: p > 0 ? p : '', total: t, km: parseMoney(root.querySelector('#a-km').value) || '',
          data: root.querySelector('#a-data').value || todayIso(), forma: picked(root, 'forma') || 'Pix', obs: root.querySelector('#a-obs').value.trim(),
          mes: (() => { const dd = root.querySelector('#a-data').value || todayIso(); const f = picked(root, 'forma'); return ehCartao(f) ? mesFatura(dd, f) : monthStartIso(fromIso(dd)); })()
        }, pre.nota && S.ultNota && S.ultNota.n.chave ? 'NA' + S.ultNota.n.chave.slice(-12) : uid('A'));
        closeSheet();
        toast('Abastecimento guardado. Ele também entra nos lançamentos.');
      });
    });
  }

  function formMercado() {
    const L = cfgLists();
    const m = (S.data && S.data.mercado) || { compras: [] };
    const nomes = Array.from(new Set(m.compras.map((c) => c.mercado))).filter(Boolean);
    openSheet('Compra de mercado', `
      <form id="f-mk" class="setup-form" novalidate>
        <button type="button" class="btn dark block nota-btn" data-act="ler-nota" data-arg="mercado">${I.qr(18)} Ler o QR Code da nota</button>
        <label class="money"><span>R$</span><span class="sr">Valor da nota</span><input id="m-valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
        <div class="field"><label for="m-nome">Mercado</label><input class="input" id="m-nome" list="m-nomes" autocomplete="off" value="${esc(nomes[0] || '')}"><datalist id="m-nomes">${nomes.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></div>
        <div class="field"><span class="label">Compra para</span>${segOf('tipo', ['Casa', 'Pessoal'], 'Casa')}</div>
        <div class="field" id="m-pagopor"><span class="label">Quem pagou</span>${chips('pagoPor', L.pagoPor, 'Eu')}</div>
        <div class="field"><span class="label">Forma de pagamento</span>${chips('forma', L.formas.concat([FLASH]), 'Pix')}</div>
        ${flashCampos(L, 0, monthStartIso(new Date()))}
        <div class="field"><label for="m-data">Data</label><input class="input" type="date" id="m-data" value="${todayIso()}"></div>
        <div class="field"><label for="m-obs">Observações</label><input class="input" id="m-obs" autocomplete="off"></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar compra</button>
      </form>`, (root) => {
      setTimeout(() => root.querySelector('#m-valor').focus(), 250);
      const totM = () => parseMoney(root.querySelector('#m-valor').value) || 0;
      root.addEventListener('chip', () => {
        root.querySelector('#m-pagopor').hidden = picked(root, 'tipo') !== 'Casa';
        const fv = root.querySelector('#fl-valor');
        if (picked(root, 'forma') === FLASH && !fv.value && totM()) fv.value = Math.min(totM(), Math.max(0, vaMensal() - flashUsado(monthStartIso(new Date())))).toFixed(2).replace('.', ',');
        flashSync(root, totM);
      });
      root.querySelector('#fl-valor').addEventListener('input', () => flashSync(root, totM));
      root.querySelector('#m-valor').addEventListener('input', () => flashSync(root, totM));
      root.querySelector('#f-mk').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = parseMoney(root.querySelector('#m-valor').value);
        const nome = root.querySelector('#m-nome').value.trim();
        if (!(v > 0)) return showError(root, 'Digite o valor da nota.');
        if (!nome) return showError(root, 'Diga em qual mercado foi.');
        const tipo = picked(root, 'tipo') || 'Casa';
        const fl = flashDados(root, v);
        const dd = root.querySelector('#m-data').value || todayIso();
        const fPag = fl.flash !== undefined ? (fl.formaResto || '') : picked(root, 'forma') || 'Pix';
        enqueue('addMercado', Object.assign({
          valor: v, mercado: nome, tipo, pagoPor: tipo === 'Casa' ? picked(root, 'pagoPor') || 'Eu' : 'Eu',
          forma: fl.flash !== undefined ? (fl.formaResto ? 'Flash + ' + fl.formaResto : FLASH) : picked(root, 'forma') || 'Pix',
          data: dd, mes: ehCartao(fPag) ? mesFatura(dd, fPag) : monthStartIso(fromIso(dd)),
          obs: [root.querySelector('#m-obs').value.trim(), fl.obsFlash].filter(Boolean).join(', ')
        }, fl.flash !== undefined ? { flash: fl.flash, formaResto: fl.formaResto || 'Pix' } : {}), uid('M'));
        closeSheet();
        toast('Compra guardada. Ela também entra nos lançamentos.');
      });
    });
  }

  /* ================= caixinha ================= */
  const MOV_LABEL = { 'Guardar': 'Guardado', 'Resgatar': 'Resgatado', 'Saldo inicial': 'Já estava guardado' };

  /** Agrupa os movimentos pela observação, para separar objetivos como "Poupança Bea". */
  function cxObjetivos(movs) {
    const g = {};
    movs.forEach((m) => {
      const nome = (m.obs || '').trim() || 'Sem objetivo';
      const k = nome.toLowerCase();
      g[k] = g[k] || { nome, total: 0 };
      g[k].total += (m.mov === 'Resgatar' ? -1 : 1) * m.valor;
    });
    return Object.values(g).map((o) => Object.assign(o, { total: Math.round(o.total * 100) / 100 })).filter((o) => Math.abs(o.total) > 0.009).sort((a, b) => b.total - a.total);
  }

  /** Média do que entrou na caixinha por mês (sem o saldo inicial), nos últimos meses com movimento. */
  function cxMediaMensal(movs) {
    const porMes = {};
    movs.filter((m) => m.mov !== 'Saldo inicial').forEach((m) => { porMes[m.mes] = (porMes[m.mes] || 0) + (m.mov === 'Resgatar' ? -1 : 1) * m.valor; });
    const ms = Object.keys(porMes).sort().slice(-3);
    return ms.length ? Math.max(0, Math.round(ms.reduce((t, m) => t + porMes[m], 0) / ms.length * 100) / 100) : 0;
  }

  const cxPlano = () => Object.assign({ mensal: 0, taxa: 0, meta: 0 }, LS.get('cxPlano', {}) || {});

  /** Saldo projetado mês a mês: juros compostos ao mês + aporte no fim de cada mês. */
  function cxProjecao(total, mensal, taxaAno, meses) {
    const r = taxaAno > 0 ? Math.pow(1 + taxaAno / 100, 1 / 12) - 1 : 0;
    const out = [];
    let v = total;
    for (let i = 1; i <= meses; i++) { v = v * (1 + r) + mensal; out.push(Math.round(v * 100) / 100); }
    return out;
  }

  function telaCaixinha() {
    const { caixinha } = view();
    const movs = caixinha.movimentos;
    const objs = cxObjetivos(movs);
    const plano = cxPlano();
    const mensal = plano.mensal || cxMediaMensal(movs);
    const proj = cxProjecao(caixinha.total, mensal, plano.taxa, 36);
    const hoje = fromIso(todayIso());
    const mesN = (n) => { const x = new Date(hoje.getFullYear(), hoje.getMonth() + n, 1); return MESES[x.getMonth()].slice(0, 3) + '/' + String(x.getFullYear()).slice(2); };
    let metaTxt = '';
    if (plano.meta > 0) {
      if (caixinha.total >= plano.meta) metaTxt = `Meta de ${brl(plano.meta)} já alcançada.`;
      else { const i = proj.findIndex((v) => v >= plano.meta); metaTxt = i >= 0 ? `Meta de ${brl(plano.meta)} em ${i + 1} ${i ? 'meses' : 'mês'} (${mesN(i + 1)}).` : `Com esse ritmo, a meta de ${brl(plano.meta)} leva mais de 3 anos.`; }
    }
    const max12 = Math.max(1, ...proj.slice(0, 12));
    const barras = proj.slice(0, 12).map((v, i) => `<i style="height:${Math.max(4, v / max12 * 100).toFixed(1)}%" title="${mesN(i + 1)}: ${brl(v)}"></i>`).join('');
    const projHtml = mensal > 0 ? `
      <div class="cx-proj-grid">
        <div><small>em 3 meses</small><strong>${brl(proj[2])}</strong></div>
        <div><small>em 6 meses</small><strong>${brl(proj[5])}</strong></div>
        <div><small>em 12 meses</small><strong>${brl(proj[11])}</strong></div>
      </div>
      <div class="cx-bars" role="img" aria-label="Projeção dos próximos 12 meses">${barras}</div>
      <div class="cx-bars-legend"><span>${mesN(1)}</span><span>${mesN(12)}</span></div>
      <p class="hint">Guardando ${brl(mensal)} por mês${plano.mensal ? '' : ' (sua média recente)'}${plano.taxa ? `, com rendimento de ${String(plano.taxa).replace('.', ',')}% ao ano` : ', sem contar rendimento'}. ${metaTxt}</p>`
      : `<p class="hint">Diga quanto pretende guardar por mês para ver quanto vai ter em 3, 6 e 12 meses.</p>`;
    openSheet('Caixinha', `
      <div class="cx-total"><small>Guardado no total</small><strong>${brl(caixinha.total)}</strong><p class="hint">Dinheiro guardado não conta como despesa. Ele só sai do saldo do mês em que você guardou, porque deixa de estar disponível para gastar.</p></div>
      <div class="cx-actions"><button class="btn primary" data-act="cx-form" data-arg="Guardar">Guardar</button><button class="btn ghost" data-act="cx-form" data-arg="Resgatar">Resgatar</button></div>
      ${objs.length > 1 || (objs.length === 1 && objs[0].nome !== 'Sem objetivo') ? `<div class="section-head"><h2>Por objetivo</h2></div><div class="card">${objs.map((o) => `<div class="row"><span class="row-main"><span>${esc(o.nome)}</span><small>${caixinha.total ? pct(o.total / caixinha.total) + ' do total' : ''}</small></span><span class="row-value">${brl(o.total)}</span></div>`).join('')}</div>` : ''}
      <div class="section-head"><h2>Projeção</h2><button class="link" data-act="cx-plano">${mensal > 0 ? 'Ajustar' : 'Planejar'}</button></div>
      <div class="card cx-proj">${projHtml}</div>
      <div class="section-head"><h2>Movimentos</h2></div>
      ${movs.length ? `<div class="card">${movs.map((m) => `<div class="row"><span class="row-main"><span>${m.pending ? '<i class="pending-dot" aria-label="aguardando envio"></i>' : ''}${esc(MOV_LABEL[m.mov] || m.mov)}</span><small>${esc([m.data ? m.data.slice(8, 10) + '/' + m.data.slice(5, 7) + '/' + m.data.slice(0, 4) : '', m.obs].filter(Boolean).join(', '))}</small></span><span class="row-value${m.mov === 'Resgatar' ? ' neg' : ''}">${m.mov === 'Resgatar' ? '−' : '+'}${brl(m.valor)}</span><button class="icon-btn sm" data-act="cx-del" data-id="${esc(m.id)}" aria-label="Apagar este movimento">${I.close(16)}</button></div>`).join('')}</div>` : `<div class="empty">Nada registrado ainda. Se você já tem dinheiro na caixinha, registre como “Já estava guardado”.<br><button class="btn dark" data-act="cx-form" data-arg="Saldo inicial">Registrar o que já tenho</button></div>`}`);
  }

  function formPlano() {
    const { caixinha } = view();
    const p = cxPlano();
    const media = cxMediaMensal(caixinha.movimentos);
    const fmt = (v) => (v ? String(v).replace('.', ',') : '');
    openSheet('Planejar a caixinha', `
      <form id="f-plano" class="setup-form" novalidate>
        <div class="field"><label for="pl-mensal">Quanto vou guardar por mês</label><input class="input" id="pl-mensal" inputmode="decimal" placeholder="${media ? fmt(media) : 'Ex.: 500'}" value="${fmt(p.mensal)}"><p class="hint">${media ? `Sua média recente é ${brl(media)}. Deixe vazio para usar a média.` : 'Some tudo o que pretende guardar, por exemplo a Poupança Bea e a reserva.'}</p></div>
        <div class="field"><label for="pl-taxa">Rendimento ao ano (%)</label><input class="input" id="pl-taxa" inputmode="decimal" placeholder="Ex.: 13" value="${fmt(p.taxa)}"><p class="hint">Opcional. Veja no app do Nubank quanto a caixinha rende por ano. Vazio projeta sem rendimento.</p></div>
        <div class="field"><label for="pl-meta">Meta (opcional)</label><input class="input" id="pl-meta" inputmode="decimal" placeholder="Ex.: 5.500" value="${fmt(p.meta)}"></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Ver projeção</button>
      </form>`, (root) => {
      root.querySelector('#f-plano').addEventListener('submit', (e) => {
        e.preventDefault();
        const num = (id) => parseMoney(root.querySelector(id).value) || 0;
        const taxa = num('#pl-taxa');
        if (taxa > 100) return showError(root, 'Confira o rendimento: ele é em % ao ano.');
        LS.set('cxPlano', { mensal: num('#pl-mensal'), taxa, meta: num('#pl-meta') });
        telaCaixinha();
      });
    });
  }

  function formCaixinha(mov) {
    const OPC = ['Guardar', 'Resgatar', 'Já tinha'];
    const toMov = (o) => (o === 'Já tinha' ? 'Saldo inicial' : o);
    const sel = mov === 'Saldo inicial' ? 'Já tinha' : mov || 'Guardar';
    openSheet('Caixinha', `
      <form id="f-cx" class="setup-form" novalidate>
        <div class="field">${segOf('mov', OPC, sel)}</div>
        <label class="money"><span>R$</span><span class="sr">Valor</span><input id="cx-valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
        <p class="hint" id="cx-hint"></p>
        <div class="field" id="cx-data-f"><label for="cx-data">Data</label><input class="input" type="date" id="cx-data" value="${todayIso()}"></div>
        <div class="field"><label for="cx-obs">Objetivo</label><input class="input" id="cx-obs" list="cx-obs-list" autocomplete="off" placeholder="Ex.: Poupança Bea, Reserva"><datalist id="cx-obs-list">${Array.from(new Set(view().caixinha.movimentos.map((m) => (m.obs || '').trim()).filter(Boolean))).map((o) => `<option value="${esc(o)}">`).join('')}</datalist><p class="hint">Use o mesmo nome sempre que guardar para o mesmo fim. A caixinha mostra quanto há em cada objetivo.</p></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar</button>
      </form>`, (root) => {
      const HINT = {
        'Guardar': 'Sai do saldo deste mês, mas não entra nas despesas.',
        'Resgatar': 'Volta para o saldo do mês e sai do total guardado.',
        'Já tinha': 'Só entra no total guardado. Não mexe no saldo de nenhum mês.'
      };
      const upd = () => { const o = picked(root, 'mov') || 'Guardar'; root.querySelector('#cx-hint').textContent = HINT[o]; root.querySelector('#cx-data-f').hidden = o === 'Já tinha'; };
      upd();
      root.addEventListener('chip', upd);
      setTimeout(() => root.querySelector('#cx-valor').focus(), 250);
      root.querySelector('#f-cx').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = parseMoney(root.querySelector('#cx-valor').value);
        if (!(v > 0)) return showError(root, 'Digite o valor.');
        const m = toMov(picked(root, 'mov') || 'Guardar');
        if (m === 'Resgatar' && v > view().caixinha.total + 0.001) return showError(root, `Na caixinha há ${brl(view().caixinha.total)}. Confira o valor.`);
        enqueue('addCaixinha', { mov: m, valor: v, data: m === 'Saldo inicial' ? todayIso() : root.querySelector('#cx-data').value || todayIso(), obs: root.querySelector('#cx-obs').value.trim() }, uid('C'));
        telaCaixinha();
        toast(m === 'Resgatar' ? 'Resgate registrado' : 'Guardado na caixinha');
      });
    });
  }

  /* ================= fatura de um cartão ================= */
  function telaFatura(nome) {
    if (nome && cartaoDe(nome)) S.cartaoSel = nome;
    const K = cartaoAtual();
    const { d, lancamentos } = view();
    const dm = dadosMes(d);
    const mes = dm.mes;
    const meses = mesesLista(d, lancamentos);
    const chipsMes = `<div class="chips scroll mes-chips" role="group" aria-label="Fatura">${meses.map((m) => `<button class="chip" data-act="fat-mes" data-arg="${m}" aria-pressed="${m === mes}">${monthShort(m)}</button>`).join('')}</div>`;
    const cs = cartoes();
    const chipsCartao = cs.length > 1 ? `<div class="seg" role="group" aria-label="Cartão">${cs.map((k) => `<button data-act="fat-cartao" data-arg="${esc(k.nome)}" aria-pressed="${k.nome === K.nome}">${esc(k.nome)}</button>`).join('')}</div>` : '';
    if (dm.carregando) { openSheet('Fatura ' + K.nome, `<div data-sheet="fatura">${chipsCartao}${chipsMes}<div class="empty">Buscando ${monthName(mes)} na planilha…</div></div>`); return; }
    const its = itensDoMes(dm, lancamentos).filter((i) => i.grupo === grupoFatura(K.nome));
    const total = its.reduce((t, i) => t + (Number(i.valor) || 0), 0);
    const parte = its.reduce((t, i) => t + (Number(i.minhaParte) || 0), 0);
    const lanc = its.filter((i) => i.origem === 'Lançamento').sort((a, b) => (a.data < b.data ? 1 : -1));
    const fixas = its.filter((i) => i.origem === 'Fixa');
    const parc = its.filter((i) => i.origem === 'Parcela');
    const linha = (it) => {
      const sub = it.origem === 'Lançamento' ? [it.data ? it.data.slice(8, 10) + '/' + it.data.slice(5, 7) : '', it.categoria].filter(Boolean).join(', ')
        : it.origem === 'Parcela' ? ['Parcela' + (it.parcela ? ' ' + it.parcela : ''), it.categoria].join(', ') : ['Todo mês', it.categoria].join(', ');
      const inner = `<span class="row-main"><span>${it.pending ? '<i class="pending-dot" aria-label="aguardando envio"></i>' : ''}${esc(it.descricao.replace(/ \(parcela\)$/, ''))}</span><small>${esc(sub)}</small></span><span class="row-value">${brl(it.valor)}</span>`;
      if (it.origem === 'Lançamento') return `<button class="row" data-act="lanc" data-id="${esc(it.id)}">${inner}</button>`;
      if (it.origem === 'Fixa') return `<button class="row" data-act="fixa" data-id="${esc(it.descricao)}" data-arg="${esc(mes)}">${inner}</button>`;
      return `<div class="row">${inner}</div>`;
    };
    const venc = `${String(K.venc).padStart(2, '0')}/${mes.slice(5, 7)}`;
    openSheet('Fatura ' + K.nome, `<div data-sheet="fatura">
      ${chipsCartao}${chipsMes}
      <div class="cx-total"><small>Fatura de ${esc(mesLabel(mes, d.mes))}, vence ${venc}</small><strong>${brl(total)}</strong>
      <p class="hint">${Math.abs(parte - total) > 0.009 ? `Sua parte: ${brl(parte)}. ` : ''}Fecha no dia ${K.fech}: compras a partir desse dia vão para a fatura seguinte.</p></div>
      <div class="cx-actions"><button class="btn primary" data-act="fat-novo">Nova compra</button><button class="btn ghost" data-act="fat-conferir">Conferir</button></div>
      <div id="fat-conf" hidden class="field"><label for="fat-real">Valor que o app do ${esc(K.nome)} mostra</label><input class="input" id="fat-real" inputmode="decimal" placeholder="0,00"><p class="hint" id="fat-dif"></p></div>
      <div class="section-head"><h2>Compras</h2><small class="hint">${lanc.length} ${lanc.length === 1 ? 'item' : 'itens'}, toque para editar</small></div>
      <div class="card">${lanc.length ? lanc.map(linha).join('') : '<div class="empty">Nenhuma compra lançada nesta fatura.</div>'}</div>
      ${parc.length ? `<div class="section-head"><h2>Parcelas</h2></div><div class="card">${parc.map(linha).join('')}</div>` : ''}
      ${fixas.length ? `<div class="section-head"><h2>Contas fixas no cartão</h2></div><div class="card">${fixas.map(linha).join('')}</div>` : ''}
    </div>`, (root) => {
      const inp = root.querySelector('#fat-real');
      inp.addEventListener('input', () => {
        const v = parseMoney(inp.value);
        const dif = Math.round((v - total) * 100) / 100;
        root.querySelector('#fat-dif').textContent = !(v > 0) ? '' : Math.abs(dif) < 0.01 ? 'Bate certinho com a planilha.'
          : dif > 0 ? `Faltam ${brl(dif)} em compras na planilha. Procure no app do ${K.nome} o que ainda não foi lançado.`
          : `A planilha tem ${brl(-dif)} a mais. Veja se alguma compra caiu em outra fatura ou foi lançada duas vezes.`;
      });
    });
  }

  /* ================= aba Cartão ================= */
  const addMes = (iso, n) => monthStartIso(new Date(fromIso(iso).getFullYear(), fromIso(iso).getMonth() + n, 1));
  function cartaoDados() {
    const c = Object.assign({ parcelados: [], hist: [] }, (S.data && S.data.cartao) || {});
    const K = cartaoAtual();
    const par = c.parcelados.map((p) => Object.assign({ cartao: 'Nubank' }, p));
    const daSrv = (c.cartoes || []).find((x) => x.nome === K.nome);
    const hist = (daSrv ? daSrv.hist : K.nome === cartoes()[0].nome ? c.hist : []).map((h) => Object.assign({}, h));
    S.queue.forEach((o) => {
      if (o.op === 'addParcelado') par.push(Object.assign({ pending: true, cartao: 'Nubank', fim: addMes(o.data.ini, o.data.n - 1) }, o.data));
      if (o.op === 'deleteParcelado') { const i = par.findIndex((p) => p.descricao === o.data.descricao && p.ini === o.data.ini); if (i >= 0) par.splice(i, 1); }
      const forma = o.op === 'addLancamento' ? o.data.forma : o.op === 'addAbastecimento' ? o.data.forma : o.op === 'addMercado' ? (o.data.flash ? o.data.formaResto : o.data.forma) : '';
      if (forma === K.nome) {
        const v = o.op === 'addAbastecimento' ? o.data.total : o.data.valor - (o.data.flash || 0);
        const h = hist.find((x) => x.mes === (o.data.mes || monthStartIso(fromIso(o.data.data))));
        if (h) { h.total = Math.round((h.total + v) * 100) / 100; h.compras += v; }
      }
    });
    return { K, par: par.filter((p) => p.cartao === K.nome), todosPar: par, hist };
  }

  function telaCartao() {
    const { d } = view();
    if (!d.resumo) return loading();
    const { K, par, hist } = cartaoDados();
    const hoje = fromIso(todayIso());
    const aberta = mesFatura(todayIso(), K.nome);
    const fechada = addMes(aberta, -1);
    const hA = hist.find((h) => h.mes === aberta) || { total: 0, compras: 0, fixas: 0, parcelas: 0 };
    const hF = hist.find((h) => h.mes === fechada) || { total: 0 };
    const dFech = new Date(hoje.getFullYear(), hoje.getMonth() + (hoje.getDate() >= K.fech ? 1 : 0), K.fech);
    const diasFech = Math.round((dFech - hoje) / 86400000);
    const dVencF = new Date(fromIso(fechada).getFullYear(), fromIso(fechada).getMonth(), K.venc);
    const diasVenc = Math.round((dVencF - hoje) / 86400000);
    const ativos = par.filter((p) => p.fim >= aberta || p.fim >= fechada).map((p) => {
      const idx = (fromIso(aberta).getFullYear() - fromIso(p.ini).getFullYear()) * 12 + fromIso(aberta).getMonth() - fromIso(p.ini).getMonth() + 1;
      const pagas = Math.max(0, Math.min(p.n, idx - 1));
      return Object.assign({}, p, { atual: Math.min(p.n, Math.max(1, idx)), resta: Math.round(p.parcela * (p.n - pagas) * 100) / 100, futura: idx < 1 });
    });
    const restaTot = ativos.reduce((t, p) => t + p.resta, 0);
    const cs = cartoes();
    let html = `<header class="top"><h1 class="page-title">Cartão</h1></header>
    ${cs.length > 1 ? `<div class="seg" role="group" aria-label="Cartão">${cs.map((k) => `<button data-act="cartao-sel" data-arg="${esc(k.nome)}" aria-pressed="${k.nome === K.nome}">${esc(k.nome)}</button>`).join('')}</div>` : ''}
    <div class="duo">
      <button class="stat dark tile-btn" data-act="cart-fatura" data-arg="${aberta}"><span>Fatura aberta, ${monthName(aberta)}</span><strong>${brl(hA.total)}</strong><em>fecha ${diasFech === 0 ? 'hoje' : diasFech === 1 ? 'amanhã' : 'em ' + diasFech + ' dias'}</em></button>
      <button class="stat tile-btn" data-act="cart-fatura" data-arg="${fechada}"><span>Fatura de ${monthName(fechada)}</span><strong>${brl(hF.total)}</strong><em>${diasVenc > 1 ? 'vence em ' + diasVenc + ' dias' : diasVenc === 1 ? 'vence amanhã' : diasVenc === 0 ? 'vence hoje' : 'venceu dia ' + K.venc}</em></button>
    </div>
    <div class="cx-actions"><button class="btn primary" data-act="fat-novo">Nova compra</button><button class="btn ghost" data-act="parc-novo">Compra parcelada</button></div>
    <p class="hint">A fatura aberta já soma ${brl(hA.compras)} em compras${hA.parcelas ? `, ${brl(hA.parcelas)} em parcelas` : ''}${hA.fixas ? ` e ${brl(hA.fixas)} de contas fixas` : ''}. Fecha dia ${K.fech} e vence dia ${K.venc}. Toque numa fatura para ver os itens e conferir com o app do ${esc(K.nome)}.</p>`;
    html += `<div class="section-head"><h2>Parcelamentos</h2>${ativos.length ? `<small class="hint">faltam ${brl(restaTot)}</small>` : ''}</div>`;
    html += ativos.length ? `<div class="card">${ativos.map((p) => `<button class="row" data-act="parc-det" data-id="${esc(p.descricao)}" data-arg="${p.ini}"><span class="row-icon">${catIcon(p.categoria)}</span><span class="row-main"><span>${p.pending ? '<i class="pending-dot"></i>' : ''}${esc(p.descricao)}</span><small>${p.futura ? 'Começa em ' + monthName(p.ini) : p.fim < aberta ? `Última parcela, na fatura de ${monthName(p.fim)}` : `Parcela ${p.atual} de ${p.n}, até ${monthShort(p.fim)}`}</small><span class="orc-bar"><i style="width:${((p.futura ? 0 : p.atual) / p.n * 100).toFixed(1)}%"></i></span></span><span class="row-value">${brl(p.parcela)}<small>/mês</small></span></button>`).join('')}</div>`
      : `<p class="hint">Nenhuma compra parcelada em andamento. Use "Compra parcelada" para registrar: cada parcela entra sozinha na fatura certa.</p>`;
    const passado = hist.filter((h) => h.mes <= aberta && (h.total > 0 || h.mes === aberta)).slice(-6);
    if (passado.some((h) => h.total > 0)) {
      const com = passado.filter((h) => h.mes < aberta && h.total > 0);
      const media = com.length ? com.reduce((t, h) => t + h.total, 0) / com.length : 0;
      html += `<div class="card pad"><div class="card-title"><h3>Faturas</h3><small>${media ? `Média de ${brl(media)} nas fechadas` : 'Total de cada fatura'}</small></div>${colsChart(passado, 'total', aberta)}</div>`;
    }
    const fut = hist.filter((h) => h.mes > aberta && h.parcelas + h.fixas > 0);
    if (fut.length) html += `<div class="section-head"><h2>Já comprometido</h2><small class="hint">parcelas e contas fixas</small></div><div class="card">${fut.map((h) => `<div class="row"><span class="row-main"><span>Fatura de ${monthName(h.mes)}</span><small>${brl(h.parcelas)} em parcelas, ${brl(h.fixas)} em contas fixas</small></span><span class="row-value">${brl(h.parcelas + h.fixas)}</span></div>`).join('')}</div>`;
    return html;
  }

  function formParcelado() {
    const L = cfgLists();
    const K = cartaoAtual();
    const aberta = mesFatura(todayIso(), K.nome);
    const opcoesMes = [aberta, addMes(aberta, 1)];
    openSheet('Compra parcelada no ' + K.nome, `
      <form id="f-parc" class="setup-form" novalidate>
        <label class="money"><span>R$</span><span class="sr">Valor total da compra</span><input id="p-total" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
        <div class="field"><label for="p-desc">Descrição</label><input class="input" id="p-desc" autocomplete="off" placeholder="Ex.: Pneus, Celular"></div>
        <div class="field"><span class="label">Parcelas</span>${chips('n', ['2', '3', '4', '5', '6', '10', '12'], '3', (x) => x + 'x')}<input class="input sm" id="p-n" inputmode="numeric" placeholder="Outro número"></div>
        <p class="hint" id="p-info">Digite o valor total e escolha as parcelas.</p>
        <div class="field"><span class="label">Categoria</span>${chips('categoria', L.categorias, '')}</div>
        <div class="field"><span class="label">É um gasto</span>${segOf('tipo', ['Pessoal', 'Casa'], 'Pessoal')}</div>
        <div class="field"><span class="label">Primeira parcela na fatura de</span>${chips('ini', opcoesMes, aberta, monthShort)}<p class="hint">No ${esc(K.nome)}, compras a partir do dia ${K.fech} caem na fatura seguinte.</p></div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar compra parcelada</button>
      </form>`, (root) => {
      const nVal = () => Math.round(Number(root.querySelector('#p-n').value) || Number(picked(root, 'n')) || 0);
      const info = () => {
        const t = parseMoney(root.querySelector('#p-total').value), n = nVal();
        root.querySelector('#p-info').textContent = t > 0 && n > 0 ? `${n}x de ${brl(Math.round(t / n * 100) / 100)}, de ${monthShort(picked(root, 'ini') || aberta)} até ${monthShort(addMes(picked(root, 'ini') || aberta, n - 1))}.` : 'Digite o valor total e escolha as parcelas.';
      };
      setTimeout(() => root.querySelector('#p-total').focus(), 250);
      root.querySelector('#p-total').addEventListener('input', info);
      root.querySelector('#p-n').addEventListener('input', info);
      root.addEventListener('chip', info);
      root.querySelector('#f-parc').addEventListener('submit', (e) => {
        e.preventDefault();
        const t = parseMoney(root.querySelector('#p-total').value), n = nVal();
        const desc = root.querySelector('#p-desc').value.trim();
        if (!(t > 0)) return showError(root, 'Digite o valor total da compra.');
        if (!desc) return showError(root, 'Escreva uma descrição.');
        if (!(n >= 2 && n <= 48)) return showError(root, 'Escolha de 2 a 48 parcelas.');
        const categoria = picked(root, 'categoria');
        if (!categoria) return showError(root, 'Escolha uma categoria.');
        enqueue('addParcelado', { descricao: desc, categoria, tipo: picked(root, 'tipo') || 'Pessoal', parcela: Math.round(t / n * 100) / 100, n, ini: picked(root, 'ini') || aberta, cartao: K.nome }, uid('Q'));
        closeSheet();
        toast(`${desc}: ${n}x de ${brl(Math.round(t / n * 100) / 100)}`);
      });
    });
  }

  function parceladoDetalhe(desc, ini) {
    const p = cartaoDados().todosPar.find((x) => x.descricao === desc && x.ini === ini);
    if (!p) return;
    openSheet(esc(p.descricao), `
      <div class="cx-total"><small>${p.n}x de ${brl(p.parcela)} no ${esc(p.cartao || 'Nubank')}, ${esc(p.categoria || '')}</small><strong>${brl(p.parcela * p.n)}</strong><p class="hint">De ${monthName(p.ini)} até ${monthName(p.fim)}.</p></div>
      <div class="card">${Array.from({ length: p.n }, (_, i) => { const m = addMes(p.ini, i); return `<div class="row"><span class="row-main"><span>Parcela ${i + 1} de ${p.n}</span><small>Fatura de ${monthName(m)}</small></span><span class="row-value">${brl(p.parcela)}</span></div>`; }).join('')}</div>
      <button class="btn danger block" data-act="parc-del" data-id="${esc(p.descricao)}" data-arg="${p.ini}">Apagar compra parcelada</button>`);
  }

  /* ================= Flash (vale-alimentação) ================= */
  const FLASH = 'Flash (VA)';
  const vaMensal = () => Number(S.data && S.data.config && S.data.config.vaMensal) || Number(LS.get('vaMensal', 140)) || 140;
  function flashUsado(mes) {
    const m = (S.data && S.data.mercado && S.data.mercado.compras) || [];
    let t = m.filter((c) => c.mes === mes).reduce((s, c) => { const x = (c.obs || '').match(/Flash R\$ ([\d.,]+)/); return s + (x ? parseMoney(x[1]) : 0); }, 0);
    S.queue.forEach((o) => { if (o.op === 'addMercado' && o.data.flash && monthStartIso(fromIso(o.data.data)) === mes) t += o.data.flash; });
    return Math.round(t * 100) / 100;
  }
  /** Bloco do Flash nos formulários de mercado: valor no Flash e forma do restante. */
  function flashCampos(L, total, mes) {
    const usado = flashUsado(mes);
    const resta = Math.max(0, vaMensal() - usado);
    return `<div id="flash-box" class="field" hidden>
      <label for="fl-valor">Quanto saiu do Flash</label><input class="input" id="fl-valor" inputmode="decimal" value="${total ? Math.min(total, resta || total).toFixed(2).replace('.', ',') : ''}">
      <p class="hint">Flash em ${monthName(mes)}: ${brl(usado)} usados de ${brl(vaMensal())}, restam ${brl(resta)}. O que sai do Flash fica no histórico do mercado, mas não entra nas suas despesas.</p>
      <div id="fl-resto" hidden><span class="label">O restante foi pago com</span>${chips('formaResto', L.formas.filter((f) => f !== FLASH), 'Pix')}</div></div>`;
  }
  function flashSync(root, total) {
    const on = picked(root, 'forma') === FLASH;
    root.querySelector('#flash-box').hidden = !on;
    const fv = parseMoney(root.querySelector('#fl-valor').value) || 0;
    const t = typeof total === 'function' ? total() : total;
    root.querySelector('#fl-resto').hidden = !(on && t - fv > 0.004);
  }
  function flashDados(root, total) {
    if (picked(root, 'forma') !== FLASH) return {};
    const fv = Math.min(total, parseMoney(root.querySelector('#fl-valor').value) || 0);
    const formaResto = total - fv > 0.004 ? picked(root, 'formaResto') || 'Pix' : '';
    return { flash: Math.round(fv * 100) / 100, formaResto, obsFlash: 'Flash R$ ' + fv.toFixed(2).replace('.', ',') };
  }

  /* ================= nota fiscal pelo QR Code ================= */
  let scanStop = null;
  function pararCamera() { if (scanStop) { scanStop(); scanStop = null; } }

  function carregarJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return new Promise((ok, fail) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
      sc.onload = () => ok(window.jsQR); sc.onerror = () => fail(new Error('sem leitor'));
      document.head.appendChild(sc);
    });
  }

  function telaScanner() {
    openSheet('Ler nota fiscal', `<div data-sheet="scan">
      <div class="scan-box"><video id="scan-video" playsinline muted></video><i class="scan-frame"></i></div>
      <div class="field" id="scan-zoom-f" hidden><label for="scan-zoom">Zoom</label><input type="range" id="scan-zoom"></div>
      <p class="hint" id="scan-msg">Afaste o celular uns 20 a 25 cm (de perto a câmera não foca) e use o zoom para o QR Code encher o quadro.</p>
      <label class="btn ghost block nota-btn">${I.qr(18)} Tirar foto do QR Code<input type="file" id="scan-foto" accept="image/*" capture="environment" hidden></label>
      <details class="xp-plain"><summary>Não está lendo? Cole o link da nota</summary>
        <div class="field"><input class="input" id="scan-url" placeholder="https://www.nfce.fazenda.sp.gov.br/..." autocomplete="off"></div>
        <button class="btn ghost block" data-act="nota-url">Buscar nota</button>
        <p class="hint">Dica: a câmera do celular também lê o QR Code e abre a nota no navegador. De lá, toque em Compartilhar e escolha o Caixa.</p>
      </details></div>`);
    const video = document.getElementById('scan-video');
    const msg = (t) => { const m = document.getElementById('scan-msg'); if (m) m.textContent = t; };
    document.getElementById('scan-foto').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      msg('Lendo a foto…');
      const v = await lerQrImagem(f).catch(() => null);
      if (v && /^https?:\/\//i.test(v)) { buscarNota(v); return; }
      msg('Não achei o QR Code na foto. Tire de novo mais de perto, com o QR Code no centro e bem iluminado.');
    });
    let ativo = true;
    let stream = null;
    scanStop = () => { ativo = false; if (stream) stream.getTracks().forEach((t) => t.stop()); };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      } catch (e) { msg('Não consegui abrir a câmera. Permita o acesso à câmera ou cole o link da nota abaixo.'); return; }
      if (!ativo) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream; await video.play().catch(() => {});
      try {
        const track = stream.getVideoTracks()[0];
        const cap = track.getCapabilities ? track.getCapabilities() : {};
        if (cap.focusMode && cap.focusMode.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        if (cap.zoom && cap.zoom.max > 1) {
          const z = document.getElementById('scan-zoom');
          const ini = Math.min(cap.zoom.max, Math.max(cap.zoom.min || 1, 2));
          Object.assign(z, { min: cap.zoom.min || 1, max: cap.zoom.max, step: cap.zoom.step || 0.1, value: ini });
          document.getElementById('scan-zoom-f').hidden = false;
          await track.applyConstraints({ advanced: [{ zoom: ini }] });
          z.addEventListener('input', () => track.applyConstraints({ advanced: [{ zoom: Number(z.value) }] }).catch(() => {}));
        }
      } catch (e) { /* câmera sem foco/zoom ajustável */ }
      let detectar;
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        detectar = async () => { const r = await det.detect(video); return r[0] && r[0].rawValue; };
      } else {
        const jsQR = await carregarJsQR().catch(() => null);
        if (!jsQR) { msg('Este navegador não lê QR Code. Cole o link da nota abaixo.'); return; }
        const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
        detectar = async () => {
          if (!video.videoWidth) return null;
          cv.width = video.videoWidth; cv.height = video.videoHeight; cx.drawImage(video, 0, 0);
          const r = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
          return r && r.data;
        };
      }
      const loop = async () => {
        if (!ativo) return;
        let v = null;
        try { v = await detectar(); } catch (e) { /* tenta de novo */ }
        if (v && /^https?:\/\//i.test(v)) { pararCamera(); if (navigator.vibrate) navigator.vibrate(60); buscarNota(v); return; }
        setTimeout(loop, 250);
      };
      loop();
    })();
  }

  /** Lê o QR Code de uma foto (tenta a imagem inteira e o centro ampliado). */
  async function lerQrImagem(file) {
    const bmp = await createImageBitmap(file);
    const cv = document.createElement('canvas');
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const tentativas = [[0, 0, 1], [0.2, 0.2, 0.6], [0.1, 0.1, 0.8]];
    const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const jsQR = det ? null : await carregarJsQR().catch(() => null);
    for (const [fx, fy, fw] of tentativas) {
      const sx = bmp.width * fx, sy = bmp.height * fy, sw = bmp.width * fw, sh = bmp.height * Math.min(fw, 1 - fy);
      const esc2 = Math.min(1, 1600 / Math.max(sw, sh));
      cv.width = Math.round(sw * esc2); cv.height = Math.round(sh * esc2);
      cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      if (det) { const r = await det.detect(cv).catch(() => []); if (r[0]) return r[0].rawValue; }
      else if (jsQR) { const r = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (r) return r.data; }
    }
    return null;
  }

  async function buscarNota(url) {
    pararCamera();
    openSheet('Ler nota fiscal', `<div class="empty">Buscando a nota na Sefaz…</div>`);
    try {
      const res = await api({ action: 'nota', url });
      S.ultNota = { n: res.data, url };
      const o = S.notaOrigem || 'mercado';
      abrirNotaComo(o === 'auto' ? tipoDaNota(res.data) : o);
    } catch (err) {
      openSheet('Ler nota fiscal', `<div class="empty">${esc(err.network ? 'Sem conexão. Tente de novo quando tiver internet.' : err.message)}<br>
        <button class="btn dark" data-act="ler-nota">Tentar de novo</button>
        <a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Abrir no navegador</a></div>`);
    }
  }

  const normTxt = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  /** Sugere o item da lista para um produto da nota: primeiro pelas ligações já feitas, depois por palavras parecidas. */
  function sugerirItem(desc, lista) {
    const al = (S.data && S.data.precos && S.data.precos.alias) || {};
    const k = normTxt(desc).trim();
    const salvo = Object.keys(al).find((x) => normTxt(x) === k);
    if (salvo && lista.some((i) => i.produto === al[salvo])) return al[salvo];
    const tn = k.split(/[^A-Z]+/).filter((w) => w.length >= 3);
    let best = '', score = 0;
    lista.forEach((i) => {
      const tl = normTxt(i.produto).split(/[^A-Z]+/).filter((w) => w.length >= 3 && !/^(KG|UN|PCT|PACOTE|LITRO|ROLOS)$/.test(w));
      if (!tl.length) return;
      let hit = 0;
      tl.forEach((w) => { if (tn.some((n) => w.startsWith(n) || n.startsWith(w))) hit++; });
      const primeiro = tn[0] && tl[0] && (tl[0].startsWith(tn[0]) || tn[0].startsWith(tl[0]));
      // sem bater a primeira palavra, só aceita se todas as palavras do item baterem e forem longas (evita "LAYS SAL MAR" virar "Sal")
      if (!primeiro && !(hit === tl.length && tl.every((w) => w.length >= 5))) return;
      const sc = hit / tl.length + (primeiro ? 0.5 : 0);
      if (hit && sc > score) { score = sc; best = i.produto; }
    });
    return score >= 0.5 ? best : '';
  }

  function telaNota(n, url) {
    const { lista } = view();
    const L = cfgLists();
    const nomeCurto = nomeDaNota(n);
    const forma = /cr[eé]dito/i.test(n.forma) ? cartoes()[0].nome : /d[eé]bito/i.test(n.forma) ? 'Débito' : /dinheiro/i.test(n.forma) ? 'Dinheiro' : 'Pix';
    const jaFoi = ((S.data && S.data.mercado && S.data.mercado.compras) || []).some((c) => n.chave && (c.obs || '').includes(n.chave.slice(-8)));
    const opts = (sel) => `<option value="">Não está na lista</option>${lista.map((i) => `<option value="${esc(i.produto)}"${i.produto === sel ? ' selected' : ''}>${esc(i.produto)}</option>`).join('')}`;
    openSheet('Nota fiscal', `
      <form id="f-nota" class="setup-form" novalidate>
        <div class="cx-total"><small>${esc(n.emitente || '')}, ${esc(n.data.slice(8, 10) + '/' + n.data.slice(5, 7) + '/' + n.data.slice(0, 4))}</small><strong>${brl(n.total)}</strong>
          <p class="hint">${n.itens.length} ${n.itens.length === 1 ? 'item' : 'itens'}${n.desconto ? `, ${brl(n.desconto)} de desconto` : ''}${n.forma ? ', ' + esc(n.forma) : ''}</p></div>
        ${notaTrocar}
        ${jaFoi ? '<p class="error">Esta nota já foi registrada antes. Salvar de novo não duplica a compra.</p>' : ''}
        <div class="section-head"><h2>Itens</h2><small class="hint">ligue cada um à sua lista</small></div>
        <div class="card nota-itens">${n.itens.map((it, i) => `<div class="row nota-item"><span class="row-main"><span>${esc(it.descricao)}</span><small>${String(it.qtd).replace('.', ',')} ${esc(it.un.toLowerCase())} × ${brl(it.unit)}</small><select class="input sm" data-i="${i}" aria-label="Item da lista para ${esc(it.descricao)}">${opts(sugerirItem(it.descricao, lista))}</select></span><span class="row-value">${brl(it.total)}</span></div>`).join('')}</div>
        <div class="field"><label for="n-merc">Mercado</label><input class="input" id="n-merc" value="${esc(nomeCurto)}" autocomplete="off"></div>
        <div class="field"><span class="label">Compra para</span>${segOf('tipo', ['Casa', 'Pessoal'], 'Casa')}</div>
        <div class="field" id="n-pagopor"><span class="label">Quem pagou</span>${chips('pagoPor', L.pagoPor, 'Eu')}</div>
        <div class="field"><span class="label">Forma de pagamento</span>${chips('forma', L.formas.concat([FLASH]), L.formas.includes(forma) ? forma : 'Pix')}</div>
        ${flashCampos(L, n.total, monthStartIso(fromIso(n.data)))}
        <label class="check-line"><input type="checkbox" id="n-marcar" checked> Marcar na lista os itens ligados</label>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Registrar compra de ${brl(n.total)}</button>
      </form>`, (root) => {
      root.addEventListener('chip', () => { root.querySelector('#n-pagopor').hidden = picked(root, 'tipo') !== 'Casa'; flashSync(root, n.total); });
      root.querySelector('#fl-valor').addEventListener('input', () => flashSync(root, n.total));
      root.querySelector('#f-nota').addEventListener('submit', (e) => {
        e.preventDefault();
        const merc = root.querySelector('#n-merc').value.trim() || nomeCurto;
        const tipo = picked(root, 'tipo') || 'Casa';
        const itens = n.itens.map((it, i) => Object.assign({}, it, { item: root.querySelector(`select[data-i="${i}"]`).value }));
        const sufixo = (n.chave || uid()).slice(-8);
        const fl = flashDados(root, n.total);
        const fPag = fl.flash !== undefined ? (fl.formaResto || '') : picked(root, 'forma') || 'Pix';
        enqueue('addMercado', Object.assign({
          valor: n.total, mercado: merc, tipo, pagoPor: tipo === 'Casa' ? picked(root, 'pagoPor') || 'Eu' : 'Eu',
          forma: fl.flash !== undefined ? (fl.formaResto ? 'Flash + ' + fl.formaResto : FLASH) : picked(root, 'forma') || 'Pix',
          data: n.data, mes: (ehCartao(fPag) ? mesFatura(n.data, fPag) : monthStartIso(fromIso(n.data))),
          obs: ['NFC-e ' + sufixo, fl.obsFlash].filter(Boolean).join(', ')
        }, fl.flash !== undefined ? { flash: fl.flash, formaResto: fl.formaResto || 'Pix' } : {}), n.chave ? 'NF' + n.chave.slice(-12) : uid('M'));
        enqueue('addPrecos', { chave: n.chave, mercado: merc, data: n.data, itens }, uid('P'));
        if (root.querySelector('#n-marcar').checked) {
          const ligados = new Set(itens.map((i) => i.item).filter(Boolean));
          lista.filter((i) => ligados.has(i.produto) && !i.comprado).forEach((i) => enqueue('toggleLista', { id: i.id, comprado: true }, uid('T')));
        }
        closeSheet();
        toast(fl.flash !== undefined ? `Compra registrada: ${brl(fl.flash)} no Flash${n.total - fl.flash > 0.004 ? `, ${brl(n.total - fl.flash)} nas suas despesas` : ', fora das suas despesas'}` : `Compra de ${brl(n.total)} registrada`);
      });
    });
  }

  const RE_COMB = /GASOL|ETANOL|ALCOOL|DIESEL|GNV|COMBUST/;
  /** Decide o que a nota parece ser: abastecimento, mercado ou lançamento comum. */
  function tipoDaNota(n) {
    const itens = n.itens.map((i) => normTxt(i.descricao)).join(' ');
    const emi = normTxt(n.emitente);
    if (RE_COMB.test(itens) || /POSTO|AUTO ?POSTO|COMBUST/.test(emi)) return 'abast';
    if (/SUPERMERC|MERCADO|ATACAD|CARREFOUR|ASSAI|PAO DE ACUCAR|HIPER|SACOLAO|HORTIFRUT|MAKRO|TENDA|ROLDAO|SONDA|DIA BRASIL|EXTRA |SAMS|SAM S|NAGUMO|BIG |ZAFFARI|SAVEGNAGO|OXXO/.test(emi) || n.itens.length >= 6) return 'mercado';
    return 'lanc';
  }
  function categoriaDaNota(n) {
    const t = normTxt(n.emitente + ' ' + n.itens.map((i) => i.descricao).join(' '));
    if (/FARMA|DROGA|RAIA|PACHECO|PANVEL|DROGASIL|ONOFRE/.test(t)) return 'Saúde';
    if (/PET|COBASI|PETZ|RACAO|VETERIN/.test(t)) return 'Pets';
    if (RE_COMB.test(t) || /AUTO PECAS|MOTOPECAS|MOTO PECAS|OFICINA|ESTACION/.test(t)) return 'Transporte';
    if (/RESTAUR|LANCH|PIZZ|BURGER|PADARIA|PANIFIC|CAFE|CAFETERIA|BAR |CHOPP|MC ?DONALD|SUBWAY|HABIB|SORVET|ACAI|COMIDA|ALIMENT/.test(t)) return 'Alimentação';
    if (/CINEMA|INGRESSO|TEATRO|SHOW/.test(t)) return 'Lazer';
    return '';
  }
  const formaDaNota = (n) => (/cr[eé]dito/i.test(n.forma) ? cartoes()[0].nome : /d[eé]bito/i.test(n.forma) ? 'Débito' : /dinheiro/i.test(n.forma) ? 'Dinheiro' : 'Pix');
  const nomeDaNota = (n) => (n.emitente || '').replace(/\b(LTDA|S\.?A\.?|EIRELI|ME|EPP|COMERCIO|COM|IND(USTRIA)?|DE|E|DO|DA)\b\.?/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).split(' ').slice(0, 3).join(' ') || 'Compra';

  function abrirNotaComo(tipo) {
    const { n, url } = S.ultNota;
    if (tipo === 'abast') {
      const comb = n.itens.find((i) => RE_COMB.test(normTxt(i.descricao))) || n.itens[0];
      formAbastecimento({ posto: nomeDaNota(n), litros: comb.un === 'L' || RE_COMB.test(normTxt(comb.descricao)) ? comb.qtd : '', preco: comb.unit, total: n.total, data: n.data, forma: formaDaNota(n), obs: comb.descricao.toLowerCase(), nota: true });
    } else if (tipo === 'lanc') {
      const forma = formaDaNota(n);
      formLancamento({ base: { descricao: nomeDaNota(n), categoria: categoriaDaNota(n), forma, tipo: 'Pessoal', pagoPor: 'Eu', valor: n.total, data: n.data, obs: n.itens.length === 1 ? n.itens[0].descricao.toLowerCase() : n.itens.length + ' itens (NFC-e)' }, nota: true });
    } else telaNota(n, url);
  }
  function escolherTipoNota() {
    const { n } = S.ultNota;
    openSheet('Registrar nota como', `
      <div class="cx-total"><small>${esc(n.emitente || '')}</small><strong>${brl(n.total)}</strong></div>
      <div class="card">
        <button class="row" data-act="nota-como" data-arg="mercado"><span class="row-icon">${I.receipt(20)}</span><span class="row-main"><span>Compra de mercado</span><small>Liga os itens à lista e guarda os preços</small></span></button>
        <button class="row" data-act="nota-como" data-arg="abast"><span class="row-icon">${I.fuel(20)}</span><span class="row-main"><span>Abastecimento</span><small>Litros e preço do combustível</small></span></button>
        <button class="row" data-act="nota-como" data-arg="lanc"><span class="row-icon">${I.plus(20)}</span><span class="row-main"><span>Lançamento</span><small>Qualquer outro gasto</small></span></button>
      </div>`);
  }
  const notaTrocar = '<button type="button" class="link nota-trocar" data-act="nota-tipo">Lido da nota. Não é isso? Registrar como outro tipo</button>';

  /** Link compartilhado com o app (Compartilhar → Caixa). */
  function lerCompartilhado() {
    const q = new URLSearchParams(location.search);
    if (!q.has('share')) return;
    const m = ((q.get('url') || '') + ' ' + (q.get('text') || '') + ' ' + (q.get('title') || '')).match(/https?:\/\/\S+/);
    history.replaceState(null, '', location.pathname + location.hash);
    if (m && S.cfg) { S.notaOrigem = 'auto'; setTimeout(() => buscarNota(m[0]), 400); }
  }

  /* ================= limites do orçamento ================= */
  function orcLista() {
    const { d, orc } = view();
    const dm = dadosMes(d);
    const gasto = {};
    (dm.categorias || []).forEach((c) => { gasto[c.nome] = c.valor; });
    const cats = cfgLists().categorias;
    openSheet('Limites por categoria', `
      <p class="hint">Valores da sua parte, por mês. Toque numa categoria para definir ou mudar o limite.</p>
      <div class="card">${cats.map((c) => `<button class="row" data-act="orc-form" data-arg="${esc(c)}"><span class="row-icon">${catIcon(c)}</span><span class="row-main"><span>${esc(c)}</span><small>Gasto em ${monthName(dm.mes)}: ${brl(gasto[c] || 0)}</small></span><span class="row-value">${orc[c] ? brl(orc[c]) : '<small>sem limite</small>'}</span></button>`).join('')}</div>`);
  }

  function formOrcamento(cat) {
    const { d, orc } = view();
    const dm = dadosMes(d);
    const c = (dm.categorias || []).find((x) => x.nome === cat);
    const atual = orc[cat] || 0;
    openSheet(esc(cat), `
      <form id="f-orc" class="setup-form" novalidate>
        <p class="hint">Limite mensal da sua parte em ${esc(cat)}. Em ${monthName(dm.mes)} você já gastou ${brl(c ? c.valor : 0)}.</p>
        <label class="money"><span>R$</span><span class="sr">Limite</span><input id="orc-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${atual ? brl(atual).replace('R$', '').trim() : ''}"></label>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar limite</button>
        ${atual ? `<button class="btn ghost block" type="button" data-act="orc-del" data-arg="${esc(cat)}">Tirar o limite</button>` : ''}
      </form>`, (root) => {
      setTimeout(() => { const i = root.querySelector('#orc-valor'); i.focus(); i.select(); }, 250);
      root.querySelector('#f-orc').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = parseMoney(root.querySelector('#orc-valor').value);
        if (!(v > 0)) return showError(root, 'Digite o limite do mês.');
        enqueue('setOrcamento', { categoria: cat, limite: v }, uid('O'));
        orcLista();
        toast(`Limite de ${cat}: ${brl(v)}`);
      });
    });
  }

  /* ================= conta fixa com valor do mês ================= */
  function formFixa(desc, mes) {
    const { d, lancamentos } = view();
    const dm = mes === d.mes ? { mes, itens: d.itens || [] } : (S.porMes[mes] && S.porMes[mes].data) || { mes, itens: [] };
    const it = itensDoMes(dm, lancamentos).find((i) => i.origem === 'Fixa' && i.descricao === desc);
    if (!it) return;
    const nomeMes = monthName(mes);
    const todoMes = it.doMes ? it.padrao : it.valor;
    openSheet(esc(desc), `
      <form id="f-fx" class="setup-form" novalidate>
        <p class="hint">Valor da conta em <b>${esc(nomeMes)}</b>. Só este mês muda; os outros continuam com ${todoMes != null ? brl(todoMes) : 'o valor de todo mês'}.</p>
        <label class="money"><span>R$</span><span class="sr">Valor total da conta</span><input id="fx-valor" inputmode="decimal" autocomplete="off" value="${brl(it.valor).replace('R$', '').trim()}"></label>
        ${it.tipo === 'Casa' ? '<p class="hint">Digite o valor total da conta. A sua parte é calculada como nas outras contas da casa.</p>' : ''}
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Salvar valor de ${esc(MESES[fromIso(mes).getMonth()])}</button>
        ${it.doMes ? `<button class="btn ghost block" type="button" data-act="fixa-del" data-id="${esc(desc)}" data-arg="${esc(mes)}">Voltar ao valor de todo mês${todoMes != null ? ' (' + brl(todoMes) + ')' : ''}</button>` : ''}
      </form>`, (root) => {
      setTimeout(() => { const i = root.querySelector('#fx-valor'); i.focus(); i.select(); }, 250);
      root.querySelector('#f-fx').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = parseMoney(root.querySelector('#fx-valor').value);
        if (!(v > 0)) return showError(root, 'Digite o valor da conta.');
        enqueue('setFixaMes', { descricao: desc, mes, valor: v }, uid('F'));
        closeSheet();
        toast(desc + ' de ' + MESES[fromIso(mes).getMonth()] + ': ' + brl(v));
      });
    });
  }

  function formItem() {
    const { lista } = view();
    const cats = Array.from(new Set(lista.map((i) => i.categoria).filter(Boolean)));
    if (!cats.includes('Outros')) cats.push('Outros');
    openSheet('Adicionar à lista', `
      <form id="f-item" class="setup-form" novalidate>
        <div class="field"><label for="i-prod">Produto</label><input class="input" id="i-prod" autocomplete="off" placeholder="Ex.: Café 500g"></div>
        <div class="field"><label for="i-qtd">Quantidade</label><input class="input" id="i-qtd" inputmode="decimal" value="1"></div>
        <div class="field"><span class="label">Seção do mercado</span>${chips('categoria', cats, cats[0])}</div>
        <p class="error" hidden></p>
        <button class="btn primary block" type="submit">Adicionar</button>
      </form>`, (root) => {
      setTimeout(() => root.querySelector('#i-prod').focus(), 250);
      root.querySelector('#f-item').addEventListener('submit', (e) => {
        e.preventDefault();
        const produto = root.querySelector('#i-prod').value.trim();
        if (!produto) return showError(root, 'Escreva o nome do produto.');
        enqueue('addListaItem', { produto, quantidade: parseMoney(root.querySelector('#i-qtd').value) || 1, categoria: picked(root, 'categoria') || 'Outros' }, uid('L'));
        closeSheet();
      });
    });
  }

  function detalheLanc(id) {
    const { lancamentos } = view();
    const l = lancamentos.find((x) => x.id === id);
    if (!l) return;
    const linha = (k, v) => v ? `<div class="row"><span class="row-main"><small>${k}</small><span>${esc(v)}</span></span></div>` : '';
    const auto = /^(AB|MK)-/.test(l.id);
    const pendAdd = S.queue.some((o) => o.op === 'addLancamento' && o.id === l.id);
    openSheet(esc(l.descricao), `
      <label class="money" style="pointer-events:none"><span>R$</span><input value="${brl(l.valor).replace('R$', '').trim()}" readonly tabindex="-1" aria-label="Valor"></label>
      <div class="card">
        ${linha('Data', dayLabel(l.data))}
        ${linha('Categoria', l.categoria || 'Sem categoria')}
        ${linha('Forma de pagamento', l.forma)}
        ${linha('Tipo', l.tipo)}
        ${l.tipo === 'Casa' ? linha('Sua parte', brl(l.minhaParte)) : ''}
        ${linha('Sai de', l.pagoCom)}
        ${linha('Pago por', l.tipo === 'Casa' ? l.pagoPor : '')}
        ${linha('Entra no mês', l.mes ? monthName(l.mes) : '')}
        ${linha('Observações', l.obs)}
      </div>
      ${l.pending ? '<p class="hint"><span class="pending-dot"></span>Ainda não chegou à planilha. Será enviado quando houver conexão.</p>' : ''}
      ${auto ? '<p class="hint">Este lançamento foi criado por um registro de abastecimento ou de mercado. Para mudar ou apagar, use a planilha.</p>'
        : `<div class="cx-actions"><button class="btn dark" data-act="edit-lanc" data-id="${esc(l.id)}">Editar</button><button class="btn ghost" data-act="repetir-lanc" data-id="${esc(l.id)}">Lançar de novo</button></div>
        <button class="btn danger block" data-act="${pendAdd ? 'cancel-pend' : 'delete-lanc'}" data-id="${esc(l.id)}">${pendAdd ? 'Cancelar este lançamento' : 'Apagar lançamento'}</button>`}`);
  }

  function telaConfig() {
    const temPin = !!LS.get('pin', null);
    const quando = S.lastSync ? new Date(S.lastSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca';
    openSheet('Configurações', `
      <div class="field"><label for="c-nome">Seu nome</label><input class="input" id="c-nome" value="${esc((S.cfg && S.cfg.nome) || '')}"></div>
      <button class="btn dark block" data-act="save-name">Salvar nome</button>
      <div class="card"><div class="card-title"><h3>Cartões de crédito</h3></div>${cartoes().map((k) => `<div class="row"><span class="row-main"><span>${esc(k.nome)}</span><small>Fecha dia ${k.fech}, vence dia ${k.venc}</small></span></div>`).join('')}</div>
      <p class="hint">Para incluir um cartão ou mudar os dias, edite a tabela "Cartões de crédito" na aba Config da planilha e sincronize.</p>
      <div class="card">
        <div class="row"><span class="row-main"><small>Última sincronização</small><span>${quando}</span></span></div>
        <div class="row"><span class="row-main"><small>Aguardando envio</small><span>${S.queue.length} item(ns)</span></span></div>
        <div class="row"><span class="row-main"><small>Versão</small><span>${VERSION}</span></span></div>
      </div>
      <button class="btn ghost block" data-act="sync-close">Sincronizar agora</button>
      <button class="btn ghost block" data-act="${temPin ? 'pin-change' : 'pin-create'}">${temPin ? 'Trocar PIN' : 'Criar PIN de abertura'}</button>
      ${temPin ? '<button class="btn ghost block" data-act="pin-remove">Remover PIN</button>' : ''}
      <button class="btn danger block" data-act="disconnect">Desconectar este aparelho</button>
      <p class="hint">Desconectar apaga deste aparelho a chave, o PIN e a cópia dos dados. Nada é apagado da planilha.</p>`);
  }

  /* ================= navegação ================= */
  const NAV = [
    ['inicio', 'Início', I.grid],
    ['lancamentos', 'Lançamentos', I.list],
    ['cartao', 'Cartão', I.card],
    ['estatisticas', 'Estatísticas', I.chart],
    ['lista', 'Mercado', I.cart],
    ['combustivel', 'Combustível', I.fuel]
  ];
  function renderNav(show) {
    $nav.hidden = !show;
    if (!show) return;
    $nav.innerHTML = '<div class="nav-brand" aria-hidden="true"><span>C</span>Caixa</div>' + NAV.map(([id, label, ic]) => `<button data-act="go" data-arg="${id}" aria-label="${label}"${S.screen === id ? ' aria-current="page"' : ''}>${ic()}<span class="nav-label">${label}</span></button>`).join('');
  }

  const TELAS = { inicio: telaInicio, lancamentos: telaLancamentos, cartao: telaCartao, estatisticas: telaEstatisticas, lista: telaLista, combustivel: telaCombustivel };

  function render() {
    const focusId = document.activeElement && document.activeElement.id === 'busca' ? 'busca' : null;
    const caret = focusId ? document.activeElement.selectionStart : 0;
    $app.dataset.screen = !S.cfg || S.gate ? 'gate' : S.screen;
    if (!S.cfg) { $app.innerHTML = telaSetup(); renderNav(false); bindSetup(); return; }
    if (S.gate) { $app.innerHTML = telaGate(); renderNav(false); return; }
    const prevScroll = {};
    $app.querySelectorAll('.mes-chips').forEach((c, i) => { prevScroll[i] = c.scrollLeft; });
    $app.innerHTML = (TELAS[S.screen] || telaInicio)();
    renderNav(true);
    $app.querySelectorAll('.mes-chips').forEach((c, i) => {
      const on = c.querySelector('[aria-pressed="true"]');
      if (i in prevScroll) c.scrollLeft = prevScroll[i];
      if (on && (on.offsetLeft < c.scrollLeft || on.offsetLeft + on.offsetWidth > c.scrollLeft + c.clientWidth)) c.scrollLeft = on.offsetLeft - (c.clientWidth - on.offsetWidth) / 2;
    });
    if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); el.setSelectionRange(caret, caret); } }
  }

  function bindSetup() {
    const f = document.getElementById('setup-form');
    if (!f) return;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = document.getElementById('s-url').value.trim();
      const key = document.getElementById('s-key').value.trim();
      const nome = document.getElementById('s-nome').value.trim();
      const err = document.getElementById('s-err');
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { err.textContent = 'O endereço precisa ser do tipo https://script.google.com/macros/s/…/exec'; err.hidden = false; return; }
      if (key.length < 16) { err.textContent = 'A chave parece curta demais. Copie a chave completa.'; err.hidden = false; return; }
      await connect({ url, key, nome }, err);
    });
  }

  async function connect(cfg, errEl) {
    const prev = S.cfg;
    S.cfg = cfg;
    try {
      const res = await api({ action: 'bootstrap' });
      S.data = res.data; S.lastSync = Date.now();
      LS.set('cfg', cfg); LS.set('data', S.data); LS.set('lastSync', S.lastSync);
      S.gate = LS.get('pin', null) ? null : { mode: 'create', buf: '' };
      render();
    } catch (e) {
      S.cfg = prev;
      const msg = e.code === 'unauthorized' ? 'A chave não confere com a do script.' : e.network ? 'Sem conexão com o script. Confira o endereço e a internet.' : 'Não foi possível conectar: ' + e.message;
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; } else { toast(msg); render(); }
    }
  }

  /* ================= cliques ================= */
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-group]');
    if (chip && chip.closest('#sheet-root')) {
      const root = chip.closest('.sheet');
      root.querySelectorAll(`[data-group="${chip.dataset.group}"]`).forEach((b) => b.setAttribute('aria-pressed', String(b === chip)));
      root.dispatchEvent(new CustomEvent('chip', { detail: chip.dataset.group }));
      return;
    }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act, arg = t.dataset.arg, id = t.dataset.id;
    switch (act) {
      case 'go': S.screen = arg; closeSheet(); render(); window.scrollTo(0, 0); break;
      case 'sync': sync(true); break;
      case 'sync-close': closeSheet(); sync(true); break;
      case 'novo-lanc': formLancamento(); break;
      case 'novo-abast': formAbastecimento(); break;
      case 'novo-mercado': formMercado(); break;
      case 'novo-item': formItem(); break;
      case 'lanc': detalheLanc(id); break;
      case 'fixa': formFixa(id, arg); break;
      case 'fatura': telaFatura(arg); break;
      case 'cart-fatura': escolherMes(arg); telaFatura(); break;
      case 'cartao-sel': S.cartaoSel = arg; render(); break;
      case 'fat-cartao': telaFatura(arg); break;
      case 'parc-novo': formParcelado(); break;
      case 'parc-det': parceladoDetalhe(id, arg); break;
      case 'parc-del':
        if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Toque de novo para apagar'; break; }
        enqueue('deleteParcelado', { descricao: id, ini: arg }, uid('Q')); closeSheet(); toast('Compra parcelada apagada'); break;
      case 'merc-tab': S.mercTab = arg; render(); break;
      case 'nota-det': notaDetalhe(id); break;
      case 'prod-det': produtoDetalhe(id); break;
      case 'ler-nota': S.notaOrigem = arg || 'mercado'; telaScanner(); break;
      case 'nota-tipo': if (S.ultNota) escolherTipoNota(); break;
      case 'nota-como': if (S.ultNota) abrirNotaComo(arg); break;
      case 'nota-url': { const u = (document.getElementById('scan-url').value || '').trim(); if (/^https?:\/\//i.test(u)) buscarNota(u); else toast('Cole o link completo da nota'); break; }
      case 'orc-lista': orcLista(); break;
      case 'orc-form': formOrcamento(arg); break;
      case 'orc-del': enqueue('setOrcamento', { categoria: arg, limite: 0 }, uid('O')); orcLista(); toast('Limite removido'); break;
      case 'repetir-lanc': { const l = view().lancamentos.find((x) => x.id === id); if (l) formLancamento({ base: l }); break; }
      case 'fat-mes': escolherMes(arg); telaFatura(); break;
      case 'fat-novo': formLancamento({ forma: cartaoAtual().nome, voltar: 'fatura' }); break;
      case 'fat-conferir': { const c = document.getElementById('fat-conf'); c.hidden = !c.hidden; if (!c.hidden) document.getElementById('fat-real').focus(); break; }
      case 'edit-lanc': { const l = view().lancamentos.find((x) => x.id === id); if (l) formLancamento({ lanc: l }); break; }
      case 'fixa-del':
        enqueue('deleteFixaMes', { descricao: id, mes: arg }, uid('F'));
        closeSheet(); toast(id + ' volta ao valor de todo mês');
        break;
      case 'close-sheet': closeSheet(); break;
      case 'mes': escolherMes(arg); break;
      case 'filtro-tipo': S.filtro.tipo = arg; render(); break;
      case 'ver-grupo': S.abertos.add('g:' + arg); S.screen = 'estatisticas'; S.statsTab = 'categorias'; render(); window.scrollTo(0, 0); break;
      case 'stats-tab': S.statsTab = arg; render(); break;
      case 'toggle-item': {
        const it = view().lista.find((x) => x.id === id);
        if (!it) break;
        S.queue = S.queue.filter((o) => !(o.op === 'toggleLista' && o.data.id === id));
        enqueue('toggleLista', { id, comprado: !it.comprado });
        break;
      }
      case 'limpar-lista': {
        const feitos = view().lista.filter((x) => x.comprado);
        S.queue = S.queue.filter((o) => o.op !== 'toggleLista');
        feitos.forEach((x) => S.queue.push({ op: 'toggleLista', id: uid(), data: { id: x.id, comprado: false }, ts: Date.now() }));
        LS.set('queue', S.queue); render(); sync();
        break;
      }
      case 'delete-lanc':
        if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Toque de novo para apagar'; break; }
        enqueue('deleteLancamento', { id }); closeSheet(); toast('Lançamento apagado');
        break;
      case 'cancel-pend':
        S.queue = S.queue.filter((o) => o.id !== id && 'AB-' + o.id !== id && 'MK-' + o.id !== id);
        LS.set('queue', S.queue); closeSheet(); render(); toast('Lançamento cancelado');
        break;
      case 'settings': telaConfig(); break;
      case 'caixinha': telaCaixinha(); break;
      case 'cx-form': formCaixinha(arg); break;
      case 'cx-plano': formPlano(); break;
      case 'save-fech': {
        const n = Math.round(Number(document.getElementById('c-fech').value));
        if (!(n >= 1 && n <= 31)) { toast('Digite um dia entre 1 e 31'); break; }
        LS.set('fechNubank', n); closeSheet(); render(); toast('Fechamento da fatura: dia ' + n);
        break;
      }
      case 'cx-del': {
        if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.classList.add('confirm'); t.setAttribute('aria-label', 'Toque de novo para apagar'); toast('Toque no X de novo para apagar'); break; }
        const pend = S.queue.find((o) => o.op === 'addCaixinha' && o.id === id);
        if (pend) { S.queue = S.queue.filter((o) => o !== pend); LS.set('queue', S.queue); render(); } else enqueue('deleteCaixinha', { id });
        telaCaixinha();
        break;
      }
      case 'save-name': {
        const n = document.getElementById('c-nome').value.trim();
        S.cfg = Object.assign({}, S.cfg, { nome: n }); LS.set('cfg', S.cfg); closeSheet(); render(); toast('Nome salvo');
        break;
      }
      case 'pin-create': case 'pin-change': closeSheet(); S.gate = { mode: 'create', buf: '' }; render(); break;
      case 'pin-remove': LS.del('pin'); closeSheet(); toast('PIN removido'); break;
      case 'disconnect':
        if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Toque de novo para desconectar'; break; }
        ['cfg', 'data', 'queue', 'lastSync', 'pin', 'salt'].forEach(LS.del);
        Object.assign(S, { cfg: null, data: null, queue: [], lastSync: null, gate: null });
        closeSheet(); render();
        break;
      case 'pin': pinDigit(arg); break;
      case 'pin-del': if (S.gate) { S.gate.buf = S.gate.buf.slice(0, -1); render(); } break;
      case 'pin-skip': S.gate = null; render(); break;
      default: break;
    }
  });

  document.addEventListener('toggle', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('details.xp')) return;
    if (el.open) S.abertos.add(el.dataset.key); else S.abertos.delete(el.dataset.key);
  }, true);

  document.addEventListener('input', (e) => {
    if (e.target.id === 'busca') { S.filtro.q = e.target.value; render(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $sheet.innerHTML) closeSheet();
    if (e.key === 'Enter' && e.target.matches && e.target.matches('tr[data-act]')) e.target.click();
    if (S.gate && /^[0-9]$/.test(e.key)) pinDigit(e.key);
    if (S.gate && e.key === 'Backspace') { S.gate.buf = S.gate.buf.slice(0, -1); render(); }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = Date.now(); return; }
    if (S.cfg && LS.get('pin', null) && S.hiddenAt && Date.now() - S.hiddenAt > LOCK_AFTER_MS) { closeSheet(); S.gate = { mode: 'unlock', buf: '' }; render(); return; }
    if (S.cfg && !S.gate && (!S.lastSync || Date.now() - S.lastSync > 60000 || S.queue.length)) sync();
  });
  window.addEventListener('online', () => { if (S.cfg && !S.gate) sync(); });

  /* ================= início ================= */
  function readSetupLink() {
    const m = location.hash.match(/^#setup=([A-Za-z0-9_-]+)/);
    if (!m) return null;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const json = decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))));
      const o = JSON.parse(json);
      if (o && o.u && o.k) return { url: o.u, key: o.k, nome: o.n || '' };
    } catch (e) { /* link inválido */ }
    return null;
  }

  const link = readSetupLink();
  if (link) {
    $app.innerHTML = '<div class="gate"><div class="logo">C</div><h1>Conectando…</h1></div>';
    connect(link, null);
  } else {
    if (S.cfg && LS.get('pin', null)) S.gate = { mode: 'unlock', buf: '' };
    render();
    if (S.cfg && !S.gate) { sync(); lerCompartilhado(); }
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
        // procura versão nova sempre que o app volta para a tela
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch(() => {});
      const tinhaControle = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!tinhaControle || document.getElementById('upd-bar')) return;
        const bar = document.createElement('button');
        bar.id = 'upd-bar'; bar.className = 'upd-bar';
        bar.textContent = 'Versão nova do Caixa pronta. Toque para atualizar';
        bar.addEventListener('click', () => location.reload());
        document.body.appendChild(bar);
      });
    });
  }
})();
