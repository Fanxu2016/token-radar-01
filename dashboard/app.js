// Token Radar's dashboard, radar-2. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// factors and the protocol's farm plan, and a model sandbox that re-ranks live. No network: every
// byte it shows is in data.js. The farm plan is the same derivation main.ts writes to board.json:
// category, chains, TVL and age decide the action, the capital, the hold and every cost and time.
// No name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlistOnly: params.get('watchlist') === '1',
    tab: params.get('tab') || 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: params.get('p') || null,
    probe: params.get('probe') || null,
    tweak: null // {base_multiple, growth_weight, maturity_range} while the sandbox moves
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), model.breadth_max_chains);
    var breadth = 1 + model.breadth_per_chain * extra;
    return { value: Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMult * maturity * breadth)), growthMult: growthMult, maturity: maturity, breadth: breadth };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // --- farm plan: the same derivation main.ts writes to board.json -------------------------
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  var ACTIONS = [
    { match: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0; },
      act: function (n, cap, ch) { return 'Supply $' + cap + ' of USDC to ' + n + ' on ' + ch + ' and keep the position open.'; },
      act2: function (n, cap) { return 'Borrow $' + Math.round(cap / 2) + ' against the collateral and repay it within the week, so the position shows both sides.'; } },
    { match: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0; },
      act: function (n, cap, ch) { return 'Provide $' + cap + ' of liquidity to ' + n + "'s main pool on " + ch + ' and keep the position open.'; },
      act2: function (n, cap) { return 'Swap $' + Math.round(cap / 2) + ' through the pool once, so the wallet shows trading as well as liquidity.'; } },
    { match: function (c) { return c.indexOf('bridge') >= 0; },
      act: function (n, cap, ch) { return 'Bridge $' + cap + ' of USDC to ' + ch + ' through ' + n + ' and use the bridged funds in its app.'; },
      act2: function (n, cap, ch) { return 'Use the bridged $' + cap + ' in a second app on ' + ch + ' within the same week.'; } },
    { match: function (c) { return c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0; },
      act: function (n, cap) { return 'Stake $' + cap + " of the chain's staking asset through " + n + ' and keep the receipt.'; },
      act2: function (n, cap) { return 'Stake a second tranche of $' + Math.round(cap / 2) + ' and keep that receipt too.'; } },
    { match: function (c) { return c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0; },
      act: function (n, cap) { return 'Deposit $' + cap + ' of USDC as margin on ' + n + ' and open one small hedge.'; },
      act2: function () { return 'Close the hedge and open a fresh one, so the account shows repeated margin use.'; } },
    { match: function (c) { return c.indexOf('prediction') >= 0; },
      act: function (n, cap) { return 'Fund $' + cap + ' and place one market position on ' + n + '.'; },
      act2: function () { return 'Settle the first market and open a second position the same week.'; } },
    { match: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0; },
      act: function (n, cap, ch) { return 'Deposit $' + cap + ' into a ' + n + ' vault on ' + ch + ' and keep the shares.'; },
      act2: function (n, cap) { return 'Move $' + Math.round(cap / 2) + ' into a second vault of the same curator.'; } },
    { match: function (c) { return c.indexOf('stable') >= 0; },
      act: function (n, cap, ch) { return 'Mint or deposit $' + cap + ' of the stable asset through ' + n + ' on ' + ch + '.'; },
      act2: function (n, cap) { return 'Swap $' + Math.round(cap / 2) + " of the stable asset through the protocol's own route."; } },
    { match: function (c) { return c.indexOf('rwa') >= 0; },
      act: function (n, cap, ch) { return 'Mint $' + cap + " of the protocol's yield asset on " + ch + ' and hold it.'; },
      act2: function () { return 'Reinvest the first yield payout into the same asset.'; } },
    { match: function (c) { return c.indexOf('insurance') >= 0; },
      act: function (n, cap, ch) { return 'Buy $' + cap + ' of cover from ' + n + ' on ' + ch + ' and keep the policy.'; },
      act2: function (n, cap) { return 'Top up the cover by $' + Math.round(cap / 2) + ' after the first month.'; } },
    { match: function (c) { return c.indexOf('basis') >= 0; },
      act: function (n, cap, ch) { return 'Deposit $' + cap + " into " + n + "'s basis position on " + ch + ' and hold the hedged leg.'; },
      act2: function () { return 'Rebalance the hedge after the first funding round.'; } },
    { match: function (c) { return c.indexOf('yield') >= 0; },
      act: function (n, cap, ch) { return 'Deposit $' + cap + " into " + n + "'s strategy vault on " + ch + ' and keep the shares.'; },
      act2: function () { return 'Compound the first rewards back into the vault.'; } },
    { match: function (c) { return c.indexOf('chain') >= 0; },
      act: function (n, cap) { return 'Move $' + cap + ' onto ' + n + ' and use its native apps every week.'; },
      act2: function (n) { return 'Interact with a second native app on ' + n + ' the same week.'; } }
  ];
  function actionsFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < ACTIONS.length; i++) {
      if (ACTIONS[i].match(c)) return { act: ACTIONS[i].act(p.name, capital, chain), act2: ACTIONS[i].act2(p.name, capital, chain) };
    }
    return {
      act: 'Deposit $' + capital + ' of USDC into ' + p.name + ' on ' + chain + ' and keep the position open.',
      act2: 'Make a second deposit of $' + Math.round(capital / 2) + ' a week later.'
    };
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var a = actionsFor(p, capital, chain);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: a.act, cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: a.act2, cost: 'about $' + (capital >= 150 ? 6 : 3) + ' of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Open the protocol's own points or rewards page and check the wallet qualifies; never trust a link from a social post.", cost: 'no fee to check', time: '10 minutes' },
      { text: 'If a token launches, claim only from the link the protocol publishes, and never pay anyone to claim for you.', cost: 'gas only at claim time', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then unwind in stages: withdraw half first and keep half for a second snapshot.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // --- filtering / sorting ------------------------------------------------------------------
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function shownValue(r) {
    if (!state.tweak) return r.implied_value_usd;
    var m = Object.assign({}, DATA.model, state.tweak);
    return impliedOf(r, m).value;
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = shownValue(a); bv = shownValue(b); }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function writeState() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.watchlistOnly) p.set('watchlist', '1');
    if (state.tab !== 'pre-token') p.set('tab', state.tab);
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    var url = next ? window.location.pathname + '?' + next : window.location.pathname;
    window.history.replaceState(null, '', url);
  }

  // --- pieces --------------------------------------------------------------------------------
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar' }), el('small', { text: 'pre-token protocols, ranked by implied value' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama protocol index' }))
      )
    );
  }
  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by what a launch would be worth' }),
        el('p', { text: 'The watchlist is the floor: ' + DATA.watchlist_size + ' named protocols that record no token, each at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL. The board scores every protocol still to come, the watchlist and ' + DATA.early_size + ' early rows beyond it. Wrapped, staked and bridged products of tokens that already trade are left off, as the watchlist rule leaves them off. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows beyond the watchlist' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeState(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeState(); render(); });
    var ch = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    ch.addEventListener('change', function () { state.chain = ch.value; writeState(); render(); });
    var wl = el('input', { type: 'checkbox', id: 'watchlist', checked: state.watchlistOnly ? 'checked' : null });
    wl.addEventListener('change', function () { state.watchlistOnly = wl.checked; writeState(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; writeState(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeState(); render(); } });
    var box = el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), ch),
      el('label', { class: 'check', for: 'watchlist' }, wl, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
    if (state.tweak) {
      var top = sortedRows(rows()).slice(0, 3).map(function (r) { return '#' + (sortedRows(rows()).indexOf(r) + 1) + ' ' + r.name; }).join(', ');
      box.appendChild(el('div', { class: 'whatif', text: 'What-if view: ranks recomputed with your sandbox tweaks (' + top + '). The submitted board is unchanged. ' }));
      box.lastChild.appendChild(el('button', { class: 'button', type: 'button', text: 'Reset to the submitted model', onclick: function () { state.tweak = null; syncSandbox(); render(); } }));
    }
    return box;
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }
  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeState(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return shownValue(r); })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r, i) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var shownRank = state.tweak ? i + 1 : r.rank;
      var rankLabel = state.tweak && shownRank !== r.rank ? '#' + shownRank + ' (was #' + r.rank + ')' : '#' + shownRank;
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank num', text: rankLabel }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, el('span', { class: 'pill ' + (r.on_watchlist ? 'watch' : 'early'), text: r.on_watchlist ? 'WATCHLIST' : 'EARLY' })),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((shownValue(r) / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(shownValue(r)) })
        )),
        el('td', null, el('span', { class: 'sub', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }
  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'rank num', text: 'live' }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, el('span', { class: 'pill live', text: 'LIVE' })),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'sub', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }
  function modelPanel() {
    var m = DATA.model;
    var panel = el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.base_multiple + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.breadth_per_chain + ' x min(chains - 1, ' + m.breadth_max_chains + ')) )'
      ),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Breadth counts the chains the protocol runs on: wider distribution reaches more future holders. The board ranks all ' + DATA.board_size + ' protocols still to come, watchlist and early alike; wrapped, staked and bridged products of tokens that already trade are left off the board entirely, and the live-token protocols are set aside with their market caps shown.' })
    );
    var sb = el('div', { class: 'sandbox' },
      el('h3', { text: 'Model sandbox: change the weights, watch the board move' }),
      el('p', { class: 'sub', text: 'This re-ranks your view only. The submitted board stays on the model above.' }),
      el('div', { class: 'sliders' })
    );
    panel.appendChild(sb);
    return panel;
  }
  function syncSandbox() {
    var box = document.querySelector('.sandbox .sliders');
    if (!box) return;
    box.textContent = '';
    var m = DATA.model;
    var defs = [
      { key: 'base_multiple', label: 'Base multiple (TVL x ?)', min: 0.1, max: 0.5, step: 0.05, val: state.tweak ? state.tweak.base_multiple : m.base_multiple },
      { key: 'growth_weight', label: 'Growth weight', min: 0, max: 1, step: 0.1, val: state.tweak ? state.tweak.growth_weight : m.growth_weight },
      { key: 'maturity_range', label: 'Maturity range', min: 0, max: 0.8, step: 0.1, val: state.tweak ? state.tweak.maturity_range : m.maturity_range }
    ];
    defs.forEach(function (d) {
      var out = el('output', { text: String(d.val) });
      var input = el('input', { type: 'range', min: String(d.min), max: String(d.max), step: String(d.step), value: String(d.val), 'aria-label': d.label });
      input.addEventListener('input', function () {
        var t = state.tweak || { base_multiple: m.base_multiple, growth_weight: m.growth_weight, maturity_range: m.maturity_range };
        t[d.key] = parseFloat(input.value);
        state.tweak = t;
        out.textContent = input.value;
        render();
        syncSandbox();
      });
      box.appendChild(el('label', null, d.label + ' ', out, input));
    });
  }
  function foot() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Data: ' + DATA.source + '. Snapshot ' + DATA.as_of + '; the data is sealed and does not move.' }),
      el('p', { text: '"No token" means the protocol records no token in this snapshot, never that it has none. Implied value is this entry\'s own model, not a price and not a promise of a launch.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeState(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeState();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model);
    var match = recomputed.value === row.implied_value_usd;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.on_watchlist ? ' · on the watchlist' : ' · early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: fmtMult(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: fmtMult(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Breadth multiplier' }), el('b', { class: 'num', text: fmtMult(row.breadth_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: match ? 'match' : 'mismatch', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(recomputed.value) + (match ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    if (state.probe) {
      var pre = el('pre', { id: 'probe-steps', text: JSON.stringify(steps) });
      pre.style.display = 'none';
      document.body.appendChild(pre);
    }
  }

  var app = document.getElementById('board');
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    syncSandbox();
    if (state.selected) openDetail(state.selected);
    else if (state.probe) openDetail(state.probe);
  }

  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
