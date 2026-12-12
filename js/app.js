// Lobby, host/player wiring, timers, the floor, the table screen and the host panel.
import * as R from './room.js';
import * as B from './bank.js';
import { makeCode, cleanCode, hostTable, joinTable } from './net.js';
import { $, el, fmt, toggle, toast, startCards, endCards } from './ui.js';
import { renderPoker, resetPokerActions } from './ui-poker.js';
import { renderDice, resetDiceActions } from './ui-dice.js';
import { renderBank } from './ui-bank.js';
import { renderFloor } from './ui-floor.js';
import { decide, isBot, BOT_NAMES } from './bot.js';

// One renderer per game; `table` is the id of its markup in index.html. Stud draws on the Hold'em table.
const SCREENS = {
	poker: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
	stud: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
	dice: { table: 'dice-table', deal: 'd-deal', render: renderDice, reset: resetDiceActions },
};

const app = {
	mode: null, // 'host' | 'client'
	code: '',
	room: null, // host only
	net: null,
	seatOf: new Map(), // host: conn -> seat
	mySeat: -1,
	view: null,
	shownTable: null,
	turnEnds: 0,
	turnTotal: 1,
	clocks: new Map(), // host: table id -> { key, handle, ends, total }
	autoDeals: new Map(), // host: table id -> timeout handle
	jailWake: 0,
	jailHandle: null,
	lastCallHandle: null,
	bots: new Map(), // seat -> { timer, mem }
	challengeTo: -1, // the player picked on the floor
};

// ---------- lobby ----------

const store = {
	get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
	set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const params = new URLSearchParams(location.search);
$('name').value = store.get('casinonight-name') || store.get('pokernight-name');
if (params.get('room')) {
	$('code').value = cleanCode(params.get('room'));
	$('host-box').classList.add('quiet');
}
$('code').addEventListener('input', (e) => (e.target.value = cleanCode(e.target.value)));

function lobbyMsg(text) {
	$('lobby-msg').textContent = text || '';
	for (const b of [$('host'), $('join')]) b.disabled = false;
}

function readName() {
	const name = $('name').value.trim();
	if (!name) {
		lobbyMsg('Pick a name first.');
		$('name').focus();
		return null;
	}
	store.set('casinonight-name', name);
	return name;
}

$('host').addEventListener('click', () => {
	const name = readName();
	if (!name) return;
	lobbyMsg('Opening a room…');
	$('host').disabled = $('join').disabled = true;
	startHosting(name, 0);
});

$('join').addEventListener('click', () => {
	const name = readName();
	if (!name) return;
	const code = cleanCode($('code').value);
	if (code.length !== 4) {
		lobbyMsg('The room code has four letters.');
		$('code').focus();
		return;
	}
	lobbyMsg('Connecting…');
	$('host').disabled = $('join').disabled = true;
	startJoining(name, code);
});

for (const id of ['name', 'code']) {
	$(id).addEventListener('keydown', (e) => {
		if (e.key === 'Enter') (cleanCode($('code').value).length === 4 ? $('join') : $('host')).click();
	});
}

function enterRoom() {
	$('lobby').hidden = true;
	$('game').hidden = false;
	$('room-code').textContent = app.code;
	history.replaceState(null, '', '?room=' + app.code);
}

function inviteLink() {
	return location.origin + location.pathname + '?room=' + app.code;
}

// ---------- host ----------

function startHosting(name, tries) {
	const code = makeCode();
	const net = hostTable(code, {
		open() {
			app.mode = 'host';
			app.code = code;
			app.room = R.newRoom();
			app.mySeat = R.addPlayer(app.room, 'host', name);
			app.room.host = app.mySeat;
			enterRoom();
			setupDrawer();
			window.addEventListener('beforeunload', (e) => {
				e.preventDefault();
				e.returnValue = '';
			});
			publish();
		},
		message: onHostMessage,
		leave(conn) {
			const seat = app.seatOf.get(conn);
			app.seatOf.delete(conn);
			if (seat == null) return;
			R.disconnect(app.room, seat);
			publish();
		},
		error(text, err) {
			if (app.mode === 'host') return toast(text);
			net.close();
			if (err && err.type === 'unavailable-id' && tries < 3) startHosting(name, tries + 1);
			else lobbyMsg(text);
		},
	});
	app.net = net;
}

function onHostMessage(conn, msg) {
	const seat = app.seatOf.get(conn);
	try {
		if (msg.t === 'join') {
			if (seat != null) return;
			const s = R.addPlayer(app.room, conn.peer, msg.name);
			app.seatOf.set(conn, s);
			app.net.send(conn, { t: 'welcome', seat: s, code: app.code });
		} else if (seat == null || !R.request(app.room, seat, msg)) return;
	} catch (e) {
		app.net.send(conn, { t: 'error', text: e.message });
		return;
	}
	publish();
}

function hostDo(fn) {
	try {
		fn();
	} catch (e) {
		toast(e.message);
		return;
	}
	publish();
}

// The clock a seat sees: the one at the table it sits at or watches.
function clockFor(seat) {
	const t = R.tableOf(app.room, seat) || R.watching(app.room, seat);
	const c = t && app.clocks.get(t.id);
	return c && c.ends ? { turnMs: Math.max(0, c.ends - Date.now()), turnTotal: c.total } : { turnMs: 0, turnTotal: 1 };
}

// Sends every seat its own view, then draws ours.
function publish() {
	const room = app.room;
	R.tidy(room);
	// Bots that were asked to go leave once they're out of their hand.
	room.seats.forEach((s, i) => isBot(s) && !s.connected && R.removeSeat(room, i));
	manageTimers();
	for (const [conn, seat] of app.seatOf) app.net.send(conn, { t: 'view', view: R.viewFor(room, seat), ...clockFor(seat) });
	const mine = clockFor(app.mySeat);
	app.turnEnds = mine.turnMs ? Date.now() + mine.turnMs : 0;
	app.turnTotal = mine.turnTotal;
	render(R.viewFor(room, app.mySeat));
	runBots();
}

// ---------- bots (host only) ----------

function addBot(tableId) {
	const room = app.room;
	const taken = new Set(room.seats.filter(Boolean).map((s) => s.name));
	const name = BOT_NAMES.find((n) => !taken.has(n)) || 'Bot ' + (room.seats.filter(Boolean).length + 1);
	const n = (app.botNo = (app.botNo || 0) + 1);
	const seat = R.addPlayer(room, 'bot:' + n, name);
	app.bots.set(seat, { timer: null, mem: { placed: !!tableId } });
	if (tableId) R.sit(room, seat, tableId);
}

// Bots leave like a player whose connection drops; their seats free up after their hand.
function removeBots() {
	app.room.seats.forEach((s, i) => {
		if (!isBot(s)) return;
		R.leave(app.room, i);
		R.disconnect(app.room, i);
		R.removeSeat(app.room, i);
	});
}

// Each bot looks at its own view and, if it has something to do, does it after a short pause.
function runBots() {
	const room = app.room;
	for (const [seat, b] of app.bots) if (!isBot(room.seats[seat]) || !room.seats[seat].connected) {
		clearTimeout(b.timer);
		app.bots.delete(seat);
	}
	room.seats.forEach((s, seat) => {
		if (!isBot(s) || !s.connected) return;
		const b = app.bots.get(seat) || { timer: null, mem: {} };
		app.bots.set(seat, b);
		if (b.timer) return;
		// Look first on a copy of the bot's notes: if it has nothing to do, keep what it noted
		// (when it started walking, waiting to deal); if it does, decide again when it acts.
		const probe = { ...b.mem };
		if (!decide(R.viewFor(room, seat), { mem: probe })) {
			b.mem = probe;
			return;
		}
		b.timer = setTimeout(() => {
			b.timer = null;
			if (room.seats[seat] !== s) return;
			const msg = decide(R.viewFor(room, seat), { mem: b.mem });
			if (!msg) return;
			try {
				R.request(room, seat, msg);
			} catch (e) {
				console.warn(s.name, msg, e.message);
				return;
			}
			publish();
		}, 600 + Math.random() * 900);
	});
}
// Bots also wait on the clock (walking over, giving friends time to offer a loan).
setInterval(() => app.mode === 'host' && app.bots.size && runBots(), 3000);

function manageTimers() {
	const room = app.room;
	// Redraw when someone gets out of jail.
	const out = B.nextRelease(room);
	if (out !== app.jailWake) {
		app.jailWake = out;
		clearTimeout(app.jailHandle);
		if (out) app.jailHandle = setTimeout(() => { app.jailWake = 0; publish(); }, out - Date.now() + 50);
	}
	// Last call ends on its own if a table never deals its last hand.
	clearTimeout(app.lastCallHandle);
	if (room.lastCall) app.lastCallHandle = setTimeout(publish, Math.max(0, room.lastCall.at + R.LAST_CALL_MS - Date.now()) + 50);

	const ids = new Set(room.tables.map((t) => t.id));
	for (const [id, c] of app.clocks) if (!ids.has(id)) { clearTimeout(c.handle); app.clocks.delete(id); }
	for (const [id, h] of app.autoDeals) if (!ids.has(id)) { clearTimeout(h); app.autoDeals.delete(id); }

	for (const t of room.tables) {
		const { G, g } = t;
		// Street Dice runs on a clock so the round keeps moving; poker has no turn timer.
		const key = G.turnMs ? G.turnKey(g) : null;
		const c = app.clocks.get(t.id) || { key: null, handle: null, ends: 0, total: 1 };
		app.clocks.set(t.id, c);
		if (!key) {
			clearTimeout(c.handle);
			Object.assign(c, { key: null, ends: 0 });
		} else if (key !== c.key) {
			const ms = G.turnMs(g);
			clearTimeout(c.handle);
			Object.assign(c, { key, ends: Date.now() + ms, total: ms });
			c.handle = setTimeout(() => {
				if (G.turnKey(g) !== key) return;
				hostDo(() => G.timeout(g));
			}, ms);
		}
		const ready = R.autoDealReady(room, t);
		if (ready && !app.autoDeals.has(t.id)) {
			app.autoDeals.set(t.id, setTimeout(() => {
				app.autoDeals.delete(t.id);
				if (room.tables.includes(t) && R.autoDealReady(room, t)) hostDo(() => R.deal(room, t.id));
			}, G.autoDealMs));
		} else if (!ready && app.autoDeals.has(t.id)) {
			clearTimeout(app.autoDeals.get(t.id));
			app.autoDeals.delete(t.id);
		}
	}
}

// ---------- host panel ----------

function setupDrawer() {
	$('host-btn').hidden = false;
	const sel = $('cut');
	for (const x of [0, 0.02, 0.05, 0.1, 0.15, 0.2]) sel.append(new Option(Math.round(x * 100) + '%', x));
	sel.value = String(app.room.bank.settings.garnish);
	sel.addEventListener('change', () => send({ t: 'garnish', value: Number(sel.value) }));
	$('add-bot').addEventListener('click', () => hostDo(() => addBot($('bot-table').value || null)));
	$('remove-bots').addEventListener('click', () => hostDo(removeBots));
	$('end-night').addEventListener('click', () => {
		if (app.view.ended) send({ t: 'resume' });
		else if (confirm('Ring last call? Every table plays one more hand, then the night is over.')) send({ t: 'end' });
	});
}

function openDrawer(on) {
	$('drawer').hidden = !on;
	$('host-btn').setAttribute('aria-expanded', String(on));
	if (on) $('bot-table').focus();
}
$('host-btn').addEventListener('click', () => openDrawer($('drawer').hidden));
$('close-drawer').addEventListener('click', () => {
	openDrawer(false);
	$('host-btn').focus();
});
document.addEventListener('keydown', (e) => {
	if (e.key === 'Escape' && !$('drawer').hidden) {
		openDrawer(false);
		$('host-btn').focus();
	}
});
$('copy-link').addEventListener('click', async () => {
	try {
		await navigator.clipboard.writeText(inviteLink());
		toast('Invite link copied.');
	} catch {
		toast(inviteLink(), 8000);
	}
});

function renderDrawer(v) {
	if (app.mode !== 'host') return;
	const sel = $('bot-table');
	const keep = sel.value;
	sel.replaceChildren(new Option('Wherever it likes', ''), ...v.tables.filter((t) => !t.duel).map((t) => new Option(`${t.title} (${t.seated.length}/${t.max})`, t.id)));
	sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
	$('remove-bots').disabled = !v.players.some((p) => p && p.bot);
	$('cut').value = String(v.bank.garnish);
	const end = $('end-night');
	end.textContent = v.ended ? 'Keep playing' : v.lastCall ? 'Last call is on' : 'End the night';
	end.disabled = v.lastCall;
	$('end-note').textContent = v.ended
		? 'The night is over. Reopen the tables to keep playing.'
		: v.lastCall
			? 'Every table is playing its last hand.'
			: 'Every table plays one more hand, then everyone sees the final standings on the floor.';
}

// ---------- player ----------

function startJoining(name, code) {
	let joinError = '';
	const net = joinTable(code, {
		open() {
			net.send({ t: 'join', name });
		},
		message(msg) {
			if (msg.t === 'welcome') {
				app.mode = 'client';
				app.code = code;
				app.mySeat = msg.seat;
				enterRoom();
			} else if (msg.t === 'view' && app.mode === 'client') {
				app.turnEnds = msg.turnMs ? Date.now() + msg.turnMs : 0;
				app.turnTotal = msg.turnTotal || 1;
				render(msg.view);
			} else if (msg.t === 'error') {
				if (app.mode === 'client') toast(msg.text);
				else {
					joinError = msg.text;
					net.close();
					lobbyMsg(joinError);
				}
			}
		},
		closed(text) {
			if (app.mode === 'client') showOverlay(text);
			else lobbyMsg(joinError || text);
		},
	});
	app.net = net;
}

// ---------- actions from this page ----------

function send(msg) {
	if (app.mode === 'host') hostDo(() => R.request(app.room, app.mySeat, msg));
	else app.net.send(msg);
}

const ctx = () => ({
	isHost: app.mode === 'host',
	turnEnds: app.turnEnds,
	act: (move, amount) => send({ t: 'game', table: app.view.at, move, amount }),
	removeSeat: (i) => hostDo(() => R.removeSeat(app.room, i)),
});

$('leave-table').addEventListener('click', () => {
	const v = app.view;
	if (v.watching) send({ t: 'unwatch' });
	else if (v.table && v.table.leaving) send({ t: 'stay' });
	else send({ t: 'leave' });
});

// ---------- rendering ----------

const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const nameOf = (v, i) => (v.players[i] ? v.players[i].name : 'Someone');

function render(v) {
	app.view = v;
	const t = v.ended ? null : v.table;
	$('floor-view').hidden = !!t;
	$('table-view').hidden = !t;
	renderTopbar(v);
	renderBanner(v);
	if (t) renderTable(v);
	else {
		app.shownTable = null;
		document.title = 'The floor · Casino Night';
		renderFloor(v, floorHandlers);
		renderTableList(v);
		renderPeople(v);
		renderStandings(v);
	}
	renderBank(v, send);
	renderFinal(v);
	renderDrawer(v);
	tickTimer();
}

const floorHandlers = {
	sit: (id) => send({ t: 'sit', table: id }),
	bank() {
		const b = $('bank');
		if (b.hidden) toast("The Bank is for players who are out of cash. Come back when you're broke.");
		else b.scrollIntoView({ behavior: 'smooth', block: 'start' });
	},
	bar: () => toast('The bar will sell Hustle cards, Peek and Mulligan. Their prices and rules are still being decided.', 5000),
	pick(i) {
		app.challengeTo = i;
		renderPeople(app.view);
		const box = $('challenge-box');
		box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		const sel = box.querySelector('select');
		if (sel) sel.focus();
	},
};

function renderTopbar(v) {
	const me = v.players[v.you];
	const loaned = me ? me.loaned : 0;
	$('my-cash').textContent = `💵 ${fmt(me ? me.stack - loaned : 0)}`;
	$('my-loan').textContent = `💸 ${fmt(loaned)}`;
	$('my-loan').hidden = !loaned;
	const leave = $('leave-table');
	const t = v.ended ? null : v.table;
	leave.hidden = !t;
	if (t) leave.textContent = v.watching ? '← Back to the floor' : t.leaving ? 'Stay seated' : '← Leave table';
	$('where').textContent = !t ? (v.ended ? 'The night is over' : 'On the floor') : v.watching ? `Watching ${t.title} from the rail` : t.leaving ? `${t.title} · you stand up after this hand` : `${t.duel ? 'Heads-up ' : ''}${t.title} · ${t.stakes}`;
}

// Last call, and heads-up challenges for you or from you.
function renderBanner(v) {
	const box = $('banner');
	box.replaceChildren();
	if (v.lastCall) box.append(el('span', 'call', 'Last call: every table plays one more hand, then the night is over.'));
	for (const c of v.challenges) {
		const game = v.games.find((x) => x.name === c.game).title;
		const span = el('span', 'duel');
		if (c.to === v.you) {
			span.append(`${nameOf(v, c.from)} challenges you to heads-up ${game}. `);
			const yes = el('button', 'primary small', 'Accept');
			yes.addEventListener('click', () => send({ t: 'answer', id: c.id, yes: true }));
			const no = el('button', 'small', 'Decline');
			no.addEventListener('click', () => send({ t: 'answer', id: c.id, yes: false }));
			span.append(yes, ' ', no);
		} else {
			span.append(`You challenged ${nameOf(v, c.to)} to ${game}. Waiting… `);
			const no = el('button', 'small', 'Withdraw');
			no.addEventListener('click', () => send({ t: 'answer', id: c.id, yes: false }));
			span.append(no);
		}
		box.append(span);
	}
	box.hidden = !box.childElementCount;
}

function renderTableList(v) {
	const list = $('table-list');
	list.replaceChildren();
	for (const t of v.tables) {
		const li = el('li', t.hot ? 'hot' : '');
		const names = t.seated.map((i) => nameOf(v, i)).join(', ') || 'Nobody yet';
		const text = el('div', 'tl-text');
		text.append(el('b', '', t.duel ? `Heads-up ${t.title}` : t.title), el('small', '', `${t.stakes} · ${t.seated.length}/${t.max} · ${names}${t.pot ? ` · pot ${fmt(t.pot)}` : ''}${t.allIn ? ' · all in!' : ''}`));
		const btns = el('div', 'tl-btns');
		if (!t.duel) {
			const sit = el('button', 'primary small', 'Sit down');
			sit.disabled = t.seated.length >= t.max || v.lastCall || v.ended;
			sit.addEventListener('click', () => send({ t: 'sit', table: t.id }));
			btns.append(sit);
		}
		const watch = el('button', 'small', 'Watch');
		watch.disabled = v.ended;
		watch.addEventListener('click', () => send({ t: 'watch', table: t.id }));
		btns.append(watch);
		li.append(text, btns);
		list.append(li);
	}
}

function whereText(v, p) {
	if (p.jailMs) return 'in jail';
	if (p.at) return 'at ' + v.tables.find((t) => t.id === p.at).title;
	if (p.watching) return 'watching ' + v.tables.find((t) => t.id === p.watching).title;
	return 'on the floor';
}

// Everyone in the room, with a Challenge button; the picked player gets a game to choose.
function renderPeople(v) {
	const list = $('people');
	list.replaceChildren();
	const canChallenge = !v.ended && !v.lastCall;
	v.players.forEach((p, i) => {
		if (!p) return;
		const li = el('li', i === v.you ? 'me' : '');
		const loan = p.loaned ? ` 💸 ${fmt(p.loaned)}` : '';
		li.append(el('span', 'who', `${p.name}${i === v.you ? ' (you)' : ''}${p.connected ? '' : ' · away'}`), el('small', '', `${whereText(v, p)} · 💵 ${fmt(p.stack - p.loaned)}${loan}`));
		if (i !== v.you && canChallenge && p.connected) {
			const b = el('button', 'small', 'Challenge');
			b.addEventListener('click', () => floorHandlers.pick(i));
			li.append(b);
		}
		list.append(li);
	});
	const box = $('challenge-box');
	box.replaceChildren();
	const p = v.players[app.challengeTo];
	if (!canChallenge || !p || app.challengeTo === v.you) return;
	const form = el('div', 'challenge');
	const sel = el('select');
	sel.id = 'duel-game';
	sel.setAttribute('aria-label', 'Game');
	for (const g of v.games) sel.append(new Option(g.title, g.name));
	const go = el('button', 'primary small', `Challenge ${p.name}`);
	go.addEventListener('click', () => {
		send({ t: 'challenge', to: app.challengeTo, game: sel.value });
		app.challengeTo = -1;
		renderPeople(app.view);
	});
	const cancel = el('button', 'small', 'Cancel');
	cancel.addEventListener('click', () => {
		app.challengeTo = -1;
		renderPeople(app.view);
	});
	form.append(el('span', '', `Heads-up with ${p.name}:`), sel, go, cancel);
	box.append(form);
}

// Everyone's result for the night: chips minus the start stack, minus what they owe, plus what they're owed.
function renderStandings(v) {
	const list = $('standings');
	list.replaceChildren();
	for (const p of v.standings) {
		const li = el('li', p.seat === v.you ? 'me' : '');
		const nameBox = el('span', 'who', p.name + (p.seat === v.you ? ' (you)' : ''));
		if (p.seat === v.leader) nameBox.append(el('small', 'badge lead', 'chip leader'));
		const b = v.bank.seats[p.seat];
		if (b && b.jailMs) nameBox.append(el('small', 'badge bust', 'in jail'));
		else if (p.stack === 0) nameBox.append(el('small', 'badge bust', 'broke'));
		if (p.owes) nameBox.append(el('small', 'badge debt', `owes ${fmt(p.owes)}`));
		const chips = el('span', 'chips', `💵 ${fmt(p.stack - p.loaned)}`);
		if (p.loaned) chips.append(' ', el('small', 'loaned', `💸 ${fmt(p.loaned)}`));
		li.append(nameBox, chips, el('span', 'net ' + (p.net > 0 ? 'up' : p.net < 0 ? 'down' : ''), signed(p.net)));
		list.append(li);
	}
	$('records').textContent = records(v).join(' · ');
}

function records(v) {
	const out = [];
	const { biggestPot: pot, hotStreak: hot } = v.stats;
	if (pot) out.push(`Biggest pot: ${fmt(pot.amount)} to ${pot.name} (${pot.game})`);
	if (hot) out.push(`Hottest dice: ${hot.name}, ${hot.n > 1 ? `${hot.n} wins in a row` : '1 win'}`);
	return out;
}

// ---------- the table ----------

function renderTable(v) {
	const t = v.table;
	const sc = SCREENS[v.game];
	if (t.id !== app.shownTable) {
		app.shownTable = t.id;
		for (const x of Object.values(SCREENS)) {
			x.reset();
			$(x.table).hidden = x.table !== sc.table;
		}
		document.title = t.title + ' · Casino Night';
	}
	startCards();
	sc.render(v, ctx());
	endCards();
	for (const x of Object.values(SCREENS)) if (x.deal !== sc.deal) $(x.deal).replaceChildren();
	renderDealBox(v, $(sc.deal));
	renderRail(v);
	// A slim strip of the standings, so you know where you are without leaving.
	$('strip').textContent = v.standings.slice(0, 5).map((p, k) => `${k + 1}. ${p.name}${p.seat === v.you ? ' (you)' : ''} ${signed(p.net)}`).join('  ·  ');
}

// The Deal button sits in the middle of the felt; only the dealer can press it.
function renderDealBox(v, box) {
	const t = v.table;
	const live = t.live;
	box.replaceChildren();
	if (live) return;
	const iDeal = t.dealer === v.you;
	const b = el('button', 'deal', v.dealLabel || 'Deal');
	b.disabled = !t.canDeal;
	b.addEventListener('click', () => send({ t: 'deal' }));
	const auto = toggle('Autodeal', t.autoDeal, (on) => send({ t: 'autodeal', on }));
	auto.classList.add('auto');
	auto.querySelector('input').disabled = !iDeal;
	const note = el('small', 'deal-note');
	const dealerName = t.dealer >= 0 ? nameOf(v, t.dealer) : '';
	if (v.lastCall && t.last !== 'one') note.textContent = 'Last call: this table is done.';
	else if (iDeal) note.textContent = t.canDeal ? (t.autoDeal && (v.handNo || v.roundNo) ? 'You hold the dealer chip. The next hand starts on its own.' : 'You hold the dealer chip.') : 'You hold the dealer chip. Waiting for players.';
	else if (dealerName) note.textContent = `${dealerName} holds the dealer chip${t.autoDeal && (v.handNo || v.roundNo) ? '. Autodeal is on' : ''}.`;
	if (iDeal || !v.watching) box.append(b, auto);
	box.append(note);
	box.title = 'The dealer chip goes to whoever sat down first, then to whoever has been seated longest.';
}

function renderRail(v) {
	const t = v.table;
	const parts = [];
	if (t.watchers.length) parts.push(`On the rail: ${t.watchers.map((i) => nameOf(v, i)).join(', ')}`);
	const leaving = t.leavingAll.filter((i) => i !== v.you).map((i) => nameOf(v, i));
	if (leaving.length) parts.push(`${leaving.join(', ')} ${leaving.length > 1 ? 'stand' : 'stands'} up after this hand`);
	const line = $('rail-line');
	line.replaceChildren(parts.join(' · '));
	if (v.watching && !t.duel && t.seated.length < t.max && !v.lastCall) {
		const sit = el('button', 'primary small', 'Sit down');
		sit.addEventListener('click', () => send({ t: 'sit', table: t.id }));
		line.append(' ', sit);
	}
}

// The end of the night: everyone is back on the floor, with the final standings over it.
function renderFinal(v) {
	if (!v.ended) app.finalSeen = false;
	$('final').hidden = !v.ended || app.finalSeen;
	if (!v.ended) return;
	const list = $('final-standings');
	list.replaceChildren();
	for (const p of v.standings) {
		const li = el('li', p.seat === v.you ? 'me' : '');
		li.append(el('span', 'who', p.name), el('span', 'net ' + (p.net > 0 ? 'up' : p.net < 0 ? 'down' : ''), signed(p.net)));
		list.append(li);
	}
	const top = v.standings[0];
	const recs = records(v);
	if (top && top.net > 0) recs.unshift(`${top.name} took the most money: ${signed(top.net)}`);
	$('final-records').replaceChildren(...recs.map((t) => el('li', '', t)));
	const actions = $('final-actions');
	actions.replaceChildren();
	const look = el('button', '', 'Look at the floor');
	look.addEventListener('click', () => {
		app.finalSeen = true;
		$('final').hidden = true;
	});
	if (app.mode === 'host') {
		const back = el('button', 'primary', 'Keep playing');
		back.addEventListener('click', () => send({ t: 'resume' }));
		actions.append(back, ' ', look);
	} else actions.append(el('p', 'hint', 'Thanks for playing. The host can reopen the tables.'), look);
}

function tickTimer() {
	if (!app.turnEnds) return;
	const left = Math.max(0, app.turnEnds - Date.now());
	for (const bar of document.querySelectorAll('.timer i')) {
		bar.style.width = (left / app.turnTotal) * 100 + '%';
		bar.classList.toggle('low', left < 8000);
	}
}
setInterval(tickTimer, 250);

function showOverlay(text) {
	$('overlay-text').textContent = text;
	$('overlay').hidden = false;
}

