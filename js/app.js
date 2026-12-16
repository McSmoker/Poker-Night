// Lobby, host/player wiring, the floor, the table screen and the side panel (with the host's block).
import * as R from './room.js';
import * as B from './bank.js';
import { makeCode, cleanCode, hostTable, joinTable } from './net.js';
import { $, el, fmt, toast, startCards, endCards, refit } from './ui.js';
import { renderPoker, resetPokerActions } from './ui-poker.js';
import { renderDice, resetDiceActions } from './ui-dice.js';
import { renderBank, openBank, rapSheet } from './ui-bank.js';
import { renderBar, openBar, renderHustle } from './ui-bar.js';
import { renderFloor } from './ui-floor.js';
import { decide, isBot, BOT_NAMES } from './bot.js';
import { LOOKS, LOOK_NAMES, person, avatar, intern } from './sprites.js';
import { play, isMuted, setMuted } from './sound.js';
import { showCrimes, washPop } from './ui-crime.js';

// One renderer per game; `table` is the id of its markup in index.html. Stud draws on the Hold'em table.
const SCREENS = {
	poker: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
	stud: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
	dice: { table: 'dice-table', deal: 'd-deal', render: renderDice, reset: resetDiceActions },
	draw: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
	bj: { table: 'poker-table', deal: 'p-deal', render: renderPoker, reset: resetPokerActions },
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
	deals: new Map(), // host: table id -> the dealer's timeout handle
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

// Pick your look: one of the coworkers. The picked one cheers; it's sent with the join.
app.look = LOOKS.includes(store.get('casinonight-look')) ? store.get('casinonight-look') : LOOKS[Math.floor(Math.random() * LOOKS.length)];
function renderLooks() {
	const box = $('looks');
	box.replaceChildren();
	for (const look of LOOKS) {
		const on = look === app.look;
		const b = el('button', 'look' + (on ? ' on' : ''));
		b.type = 'button';
		b.setAttribute('aria-pressed', on);
		b.append(person(look, on ? 'cheer' : 'still', 'lobby', 'loop'), el('span', '', LOOK_NAMES[look]));
		b.addEventListener('click', () => {
			app.look = look;
			store.set('casinonight-look', look);
			renderLooks();
			box.querySelector('.on').focus();
		});
		box.append(b);
	}
}
renderLooks();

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
			app.mySeat = R.addPlayer(app.room, 'host', name, app.look);
			app.room.host = app.mySeat;
			enterRoom();
			setupHost();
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
			const s = R.addPlayer(app.room, conn.peer, msg.name, msg.look);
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

// Sends every seat its own view, then draws ours.
function publish() {
	const room = app.room;
	R.tick(room);
	R.tidy(room);
	// Bots that were asked to go leave once they're out of their hand.
	room.seats.forEach((s, i) => isBot(s) && !s.connected && R.removeSeat(room, i));
	manageTimers();
	for (const [conn, seat] of app.seatOf) app.net.send(conn, { t: 'view', view: R.viewFor(room, seat) });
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
	// The stakes clock: the stakes step up and the community chest pays out, even when nobody acts.
	const tick = R.nextTick(room);
	if (tick !== app.tickWake) {
		app.tickWake = tick;
		clearTimeout(app.tickHandle);
		if (tick) app.tickHandle = setTimeout(() => { app.tickWake = 0; publish(); }, Math.max(0, tick - Date.now()) + 50);
	}
	// Last call ends on its own if a table never deals its last hand.
	clearTimeout(app.lastCallHandle);
	if (room.lastCall) app.lastCallHandle = setTimeout(publish, Math.max(0, room.lastCall.at + R.LAST_CALL_MS - Date.now()) + 50);

	// No turn timers: only the dealers wait on a clock, between hands.
	for (const t of room.tables) {
		const ms = R.dealIn(room, t);
		if (ms >= 0 && !app.deals.has(t.id)) {
			app.deals.set(t.id, setTimeout(() => {
				app.deals.delete(t.id);
				if (R.dealIn(room, t) >= 0) hostDo(() => R.deal(room, t.id));
			}, ms));
		} else if (ms < 0 && app.deals.has(t.id)) {
			clearTimeout(app.deals.get(t.id));
			app.deals.delete(t.id);
		}
	}
}

// ---------- the side panel ----------

// Open or folded, remembered between visits. On narrow screens it slides over the game.
const PANEL_KEY = 'casinonight-panel';
function setPanel(open, remember = true) {
	$('side').hidden = !open;
	$('panel-btn').setAttribute('aria-expanded', String(open));
	$('panel-btn').textContent = open ? 'Hide panel' : 'Show panel';
	$('game').classList.toggle('panel-open', open);
	if (remember) store.set(PANEL_KEY, open ? 'open' : 'closed');
	refit();
}
setPanel(store.get(PANEL_KEY) !== 'closed' && innerWidth > 900, false);
$('panel-btn').addEventListener('click', () => setPanel($('side').hidden));

function syncMute() {
	const b = $('mute-btn');
	b.textContent = isMuted() ? '🔇' : '🔊';
	b.setAttribute('aria-pressed', String(isMuted()));
	b.title = isMuted() ? 'Sound off: click to turn it on' : 'Sound on: click to mute';
}
syncMute();
$('mute-btn').addEventListener('click', () => {
	setMuted(!isMuted());
	syncMute();
	play('chips');
});

// The host's block at the bottom of the side panel.
function setupHost() {
	$('host-box-panel').hidden = false;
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

$('copy-link').addEventListener('click', async () => {
	try {
		await navigator.clipboard.writeText(inviteLink());
		toast('Invite link copied.');
	} catch {
		toast(inviteLink(), 8000);
	}
});

function renderHost(v) {
	if (app.mode !== 'host') return;
	const sel = $('bot-table');
	const keep = sel.value;
	sel.replaceChildren(new Option('Wherever it likes', ''), ...v.tables.map((t) => new Option(`${t.title} (${t.seated.length}/${t.max})`, t.id)));
	sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';
	$('remove-bots').disabled = !v.players.some((p) => p && p.bot);
	$('cut').value = String(v.bank.garnish);
	const end = $('end-night');
	end.textContent = v.ended ? 'Keep playing' : v.lastCall ? 'Last call is on' : 'Last call';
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
			net.send({ t: 'join', name, look: app.look });
		},
		message(msg) {
			if (msg.t === 'welcome') {
				app.mode = 'client';
				app.code = code;
				app.mySeat = msg.seat;
				enterRoom();
			} else if (msg.t === 'view' && app.mode === 'client') {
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
	act: (move, amount, extra) => send({ t: 'game', table: app.view.at, move, amount, ...extra }),
	removeSeat: (i) => hostDo(() => R.removeSeat(app.room, i)),
});

// Walk to the Bank: from a table you stand up first (after the hand), then the window opens on the floor.
function walkToBank() {
	const v = app.view;
	if (v.at && (v.bank.me.broke || v.players[v.you].stack === 0)) {
		app.bankOnFloor = true;
		send({ t: 'leave' });
		toast('You stand up and walk to the Bank window.');
	} else if (!openBank()) toast('The Bank window is on the floor: leave the table first.');
}

$('leave-table').addEventListener('click', () => {
	const v = app.view;
	if (v.watching) send({ t: 'unwatch' });
	else if (v.table && v.table.leaving) send({ t: 'stay' });
	else send({ t: 'leave' });
});

// ---------- rendering ----------

// Up or down on the start stack, for the colour of a score.
const upDown = (v, p) => (p.score > v.startStack ? 'up' : p.score < v.startStack ? 'down' : '');
const nameOf = (v, i) => (v.players[i] ? v.players[i].name : 'Someone');

function render(v) {
	app.view = v;
	const t = v.ended ? null : v.table;
	$('floor-view').hidden = !!t;
	$('game').classList.toggle('on-floor', !t);
	$('table-view').hidden = !t;
	renderTopbar(v);
	renderBanner(v);
	if (t) renderTable(v);
	else {
		app.shownTable = null;
		document.title = 'The floor · Casino Night';
		renderFloor(v, floorHandlers);
	}
	renderTableList(v);
	renderAsks(v);
	renderMoney(v);
	renderRap(v);
	renderPeople(v);
	renderStandings(v);
	renderBank(v, send);
	renderBar(v, send);
	// Walked off a table to the Bank: open it once we're on the floor.
	if (app.bankOnFloor && !v.at) {
		app.bankOnFloor = false;
		openBank();
	}
	// Broke at a table: say once where to go.
	const broke = !!(v.bank && v.bank.me && v.bank.me.broke);
	if (broke && !app.wasBroke && t) toast("You're out of cash. Press Walk to the Bank in the side panel to ask the room for a loan or turn to crime.", 6000);
	app.wasBroke = broke;
	showFlips(v);
	showCrimes(v);
	showNews(v);
	sounds(v);
	renderFinal(v);
	renderHost(v);
	refit();
}

const floorHandlers = {
	sit: (id) => send({ t: 'sit', table: id }),
	bank() {
		if (!openBank()) toast("The Bank window is closed: the night is over.");
	},
	bar: () => openBar(),
	pick(i) {
		app.challengeTo = i;
		if ($('side').hidden) setPanel(true);
		renderPeople(app.view);
		const box = $('challenge-box');
		box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		const inp = box.querySelector('input');
		if (inp) inp.focus();
	},
};

// Dirty chips: drawn grimy, with what's left to wash.
export function dirtyTag(n, cls = 'dirty-pill') {
	const t = el('span', cls);
	t.append(el('i', 'chip c-g grimy'), ` ${fmt(n)}`);
	t.title = 'Dirty money: bet it at a table, a won pot washes it';
	return t;
}

function renderTopbar(v) {
	const me = v.players[v.you];
	const loaned = me ? me.loaned : 0;
	const dirty = me ? me.dirty : 0;
	$('my-cash').textContent = `💵 ${fmt(me ? me.stack - loaned - dirty : 0)}`;
	$('my-loan').textContent = `💸 ${fmt(loaned)}`;
	$('my-loan').hidden = !loaned;
	const d = $('my-dirty');
	d.hidden = !dirty;
	d.replaceChildren(el('i', 'chip c-g grimy'), ` Dirty ${fmt(dirty)}`);
	$('my-bank').textContent = `🏦 ${fmt(me ? me.banked : 0)}`;
	$('my-bank').hidden = !(me && me.banked);
	renderDebt(v);
	const leave = $('leave-table');
	const t = v.ended ? null : v.table;
	leave.hidden = !t;
	if (t) leave.textContent = v.watching ? '← Back to the floor' : t.leaving ? 'Stay seated' : '← Leave table';
	$('where').textContent = !t ? (v.ended ? 'The night is over' : 'On the floor') : v.watching ? `Watching ${t.title} from the rail` : t.leaving ? `${t.title} · you stand up after this hand` : `${t.title} · ${t.stakes}`;
}

// What you owe, always in sight while you owe anything. It shakes when it grows, and a win's cut
// floats off it as it goes to the lender.
function renderDebt(v) {
	const pill = $('my-debt');
	const me = v.players[v.you];
	const owes = me ? me.owes : 0;
	const was = app.owed ?? owes;
	app.owed = owes;
	pill.hidden = !owes;
	if (!owes) return;
	const loan = v.bank && v.bank.me && v.bank.me.loan;
	pill.replaceChildren(el('span', 'lbl', 'You owe'), el('b', '', fmt(owes)));
	if (loan && loan.kind === 'gamble') pill.append(el('small', '', `gamble: lose ${fmt(loan.window - loan.spent)} more and it's ${fmt(Math.ceil(loan.amount * v.bank.penalty))}`));
	else if (v.bank && v.bank.me && v.bank.me.overLimit) pill.append(el('small', '', 'nobody lends to you'));
	if (owes === was) return;
	pill.classList.remove('grew', 'paid');
	void pill.offsetWidth; // restart the animation
	pill.classList.add(owes > was ? 'grew' : 'paid');
	const bit = el('span', 'debt-bit ' + (owes > was ? 'up' : 'down'), (owes > was ? '+' : '−') + fmt(Math.abs(owes - was)));
	pill.append(bit);
	if (owes > was) play('lose');
}
$('my-debt').addEventListener('click', walkToBank);

// Last call, and coin-flip challenges for you or from you.
function renderBanner(v) {
	const box = $('banner');
	box.replaceChildren();
	if (v.lastCall) box.append(el('span', 'call', 'Last call: every table plays one more hand, then the night is over.'));
	for (const c of v.challenges) {
		const span = el('span', 'duel');
		if (c.to === v.you) {
			span.append(`${nameOf(v, c.from)} challenges you to a coin flip for ${fmt(c.stake)}. `);
			const yes = el('button', 'primary small', 'Accept');
			yes.addEventListener('click', () => send({ t: 'answer', id: c.id, yes: true }));
			const no = el('button', 'small', 'Decline');
			no.addEventListener('click', () => send({ t: 'answer', id: c.id, yes: false }));
			span.append(yes, ' ', no);
		} else {
			span.append(`You challenged ${nameOf(v, c.to)} to a coin flip for ${fmt(c.stake)}. Waiting… `);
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
		const here = t.id === v.at || t.id === v.watching;
		const li = el('li', (t.hot ? 'hot' : '') + (here ? ' here' : ''));
		const names = t.seated.map((i) => (i === v.you ? 'You' : nameOf(v, i))).join(', ') || 'Nobody yet';
		// Title and stakes on the left, the buttons beside them; who sits there gets a full-width line below.
		const step = t.level ? ` · step ${t.level + 1}/${t.levels}` : '';
		const title = el('b', 'tl-title', t.title);
		const stakes = el('small', 'tl-stakes', `${t.stakes}${step} · ${t.seated.length}/${t.max}${t.pot ? ` · pot ${fmt(t.pot)}` : ''}${t.allIn ? ' · all in!' : ''}`);
		const who = el('small', 'tl-who', names);
		const btns = el('div', 'tl-btns');
		// From a table you can only look; on the floor you can sit or watch.
		if (!v.at && !here) {
			const sit = el('button', 'primary small', 'Sit down');
			sit.disabled = t.seated.length >= t.max || v.lastCall || v.ended;
			sit.addEventListener('click', () => send({ t: 'sit', table: t.id }));
			const watch = el('button', 'small', 'Watch');
			watch.disabled = v.ended;
			watch.addEventListener('click', () => send({ t: 'watch', table: t.id }));
			btns.append(sit, watch);
		} else if (here) btns.append(el('small', 'here-tag', v.at ? 'you sit here' : 'watching'));
		li.append(title, stakes, btns, who);
		if (t.watchers.length) li.append(el('small', 'tl-who', `Watching: ${t.watchers.map((i) => nameOf(v, i)).join(', ')}`));
		list.append(li);
	}
}

function whereText(v, p) {
	if (p.dead) return 'dead';
	if (p.jailMs > 864e5) return 'in jail for good';
	if (p.jailMs) return 'in jail';
	if (p.at) return 'at ' + v.tables.find((t) => t.id === p.at).title;
	if (p.watching) return 'watching ' + v.tables.find((t) => t.id === p.watching).title;
	return 'on the floor';
}

const canChallenge = (v) => !v.ended && !v.lastCall;

// The coin-flip form for the player you picked (from the list or the floor).
function renderPeople(v) {
	const box = $('challenge-box');
	const p = v.players[app.challengeTo];
	const open = canChallenge(v) && p && app.challengeTo !== v.you;
	// Keep the form as it is while you're typing a stake: bots redraw the screen all the time.
	const key = open ? String(app.challengeTo) : '';
	if (open && box.dataset.key === key && box.contains(document.activeElement)) return;
	box.dataset.key = key;
	box.replaceChildren();
	if (!open) return;
	const form = el('div', 'challenge');
	const me = v.players[v.you];
	const clean = me.stack - me.dirty; // dirty chips don't flip: only a pot washes them
	const stake = el('input', 'num');
	Object.assign(stake, { type: 'number', min: 1, max: clean, step: 10, id: 'flip-stake', inputMode: 'numeric' });
	stake.value = app.flipStake = Math.min(app.flipStake || 100, clean) || 1;
	stake.setAttribute('aria-label', 'Stake');
	stake.addEventListener('input', () => (app.flipStake = Math.max(1, Math.floor(Number(stake.value) || 1))));
	const go = el('button', 'primary small', `Flip ${p.name}`);
	go.disabled = clean < 1;
	go.addEventListener('click', () => {
		send({ t: 'challenge', to: app.challengeTo, stake: app.flipStake });
		app.challengeTo = -1;
		renderPeople(app.view);
	});
	const cancel = el('button', 'small', 'Cancel');
	cancel.addEventListener('click', () => {
		app.challengeTo = -1;
		renderPeople(app.view);
	});
	form.append(el('span', '', `Coin flip with ${p.name} for`), stake, go, cancel);
	form.append(el('small', 'hint', 'If they accept, the coin flips at once: the winner takes both stakes.'));
	box.append(form);
}

// Everyone in the room, best night first: where they are, their money, how they're doing, and a
// Flip button. (Who's here and the standings used to be two boxes.)
function renderStandings(v) {
	const list = $('standings');
	list.replaceChildren();
	// Rows keep the Flip button's place empty when it isn't there, so every number lines up.
	const flippable = (p) => p.seat !== v.you && canChallenge(v) && v.players[p.seat] && v.players[p.seat].connected && !p.dead;
	const anyFlip = v.standings.some(flippable);
	for (const p of v.standings) {
		const i = p.seat;
		const pl = v.players[i];
		if (!pl) continue;
		const li = el('li', i === v.you ? 'me' : '');
		const nameBox = el('span', 'who');
		nameBox.append(el('span', 'nm', p.name + (i === v.you ? ' (you)' : '') + (pl.connected ? '' : ' · away')));
		if (i === v.leader) nameBox.append(el('small', 'badge lead', 'chip leader'));
		if (p.owes) nameBox.append(el('small', 'badge debt', `owes ${fmt(p.owes)}`));
		if (i === v.wanted) nameBox.append(' ', el('span', 'wanted-tag', 'WANTED'));
		const line = el('small', 'line', `${whereText(v, pl)}${!p.dead && p.stack === 0 && !p.banked && !pl.jailMs ? ' · broke' : ''} · 💵 ${fmt(p.stack - p.loaned - p.dirty)}`);
		if (p.banked) line.append(' ', el('span', 'banked', `🏦 ${fmt(p.banked)}`));
		if (p.loaned) line.append(' ', el('span', 'loaned', `💸 ${fmt(p.loaned)}`));
		if (p.dirty) line.append(' ', dirtyTag(p.dirty, 'dirty-tag'));
		const right = el('span', 'right');
		right.append(el('span', 'net ' + upDown(v, p), fmt(p.score)));
		if (anyFlip) {
			const slot = el('span', 'flip-slot');
			if (flippable(p)) {
				const b = el('button', 'small', 'Flip');
				b.title = `Challenge ${p.name} to a coin flip`;
				b.addEventListener('click', () => floorHandlers.pick(i));
				slot.append(b);
			}
			right.append(slot);
		}
		li.append(avatar(pl, pl.connected && !p.dead ? 'still' : 'nap', 'list' + i), nameBox, line, right);
		list.append(li);
	}
	$('records').textContent = records(v).join(' · ');
}

// Small notes in the bottom-left corner. A broke player asking the room for money, for each ask
// you haven't answered: a click opens the Bank window's offer form, × says No. And someone paying
// off what they owed you: a click opens the Bank window, × puts the note away.
function renderAsks(v) {
	const b = v.bank;
	const list = $('asks');
	const asks = b && b.me && !b.me.broke && !v.ended
		? b.requests.filter((r) => r.seat !== v.you && v.players[r.seat] && !r.no.includes(v.you) && !b.offers.some((o) => o.from === v.you && o.to === r.seat))
		: [];
	const paid = app.paid || [];
	const key = JSON.stringify([asks.map((r) => [r.seat, r.amount, nameOf(v, r.seat)]), paid.map((p) => p.id)]);
	if (list.dataset.key === key) return;
	list.dataset.key = key;
	list.hidden = !asks.length && !paid.length;
	const paidNotes = paid.map((p) => {
		const li = el('li', 'paid');
		const gone = () => {
			app.paid = app.paid.filter((x) => x !== p);
			renderAsks(app.view);
		};
		const text = p.what === 'debt' ? 'paid off their debt to you' : p.what === 'gamble' ? 'won the gamble and paid you back' : 'paid back your loan';
		const open = el('button', 'ask', `💰 ${p.name} ${text}`);
		open.title = 'Open the Bank window';
		open.addEventListener('click', () => {
			gone();
			openBank();
		});
		const x = el('button', 'no', '×');
		x.title = x.ariaLabel = 'Dismiss';
		x.addEventListener('click', gone);
		li.append(open, x);
		return li;
	});
	list.replaceChildren(...paidNotes, ...asks.map((r) => {
		const li = el('li', '');
		const ask = el('button', 'ask', `🙋 ${nameOf(v, r.seat)} asks for ${fmt(r.amount)}`);
		ask.title = 'Open the Bank window to make an offer';
		ask.addEventListener('click', () => {
			if (!openBank()) toast('You need cash of your own to lend.');
		});
		const no = el('button', 'no', '×');
		no.title = no.ariaLabel = 'Say No';
		no.addEventListener('click', () => send({ t: 'decline', to: r.seat }));
		li.append(ask, no);
		return li;
	}));
}

// Your rap sheet: level and XP, once you've done a job, at the top of the You box.
function renderRap(v) {
	const me = v.bank && v.bank.me;
	const show = !!me && (me.jobs > 0 || me.xp > 0);
	$('rap').hidden = !show;
	if (!show) return;
	const key = JSON.stringify([me.xp, me.jobs, me.level]);
	if ($('rap').dataset.key === key) return;
	$('rap').dataset.key = key;
	$('rap').replaceChildren(rapSheet(me, v.bank.levels, true));
}

// Your loan and debts, with the way to the Bank.
function renderMoney(v) {
	const b = v.bank;
	const box = $('money');
	if (!b || !b.me) return;
	const me = b.me;
	const mine = b.seats[v.you] || { debts: [] };
	const lines = [];
	if (me.loan) lines.push(`${fmt(me.loan.owed)} to ${me.loan.from}${me.loan.kind === 'gamble' ? ' (a gamble)' : ''}`);
	for (const d of mine.debts) lines.push(`${fmt(d.amount)} to ${d.to} (debt)`);
	// Always there while the night is on: the Bank window is where your cash goes in the vault.
	const show = !v.ended;
	$('money-box').hidden = !show;
	if (!show) return;
	box.replaceChildren();
	if (!me.banked && !me.dirty && !me.broke && !lines.length && !me.owedTo) box.append(el('p', 'hint', 'Bank your cash to keep it safe from robbers: it still counts in the standings.'));
	if (me.banked || me.dirty) {
		const p = el('p', 'hint', me.banked ? `In the bank: 🏦 ${fmt(me.banked)}` : '');
		if (me.dirty) p.append(me.banked ? ' · ' : '', dirtyTag(me.dirty, 'dirty-tag'), ' to wash at a table');
		box.append(p);
	}
	if (me.broke) box.append(el('p', 'broke-note', me.overLimit ? `You're out of cash and owe more than ${fmt(b.limit)}: nobody lends to you. Crime is still open.` : "You're out of cash."));
	if (lines.length) {
		const ul = el('ul', 'debts');
		for (const l of lines) ul.append(el('li', '', l));
		box.append(ul);
	}
	if (me.owedTo) box.append(el('p', 'hint', `Others owe you ${fmt(me.owedTo)}.`));
	const go = el('button', me.broke ? 'primary small' : 'small', 'Walk to the Bank');
	go.addEventListener('click', walkToBank);
	box.append(go);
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
	renderDealer(v, $(sc.deal));
	renderHustle(v, send);
	renderRail(v);
}

// The dealer, an intern behind the table, deals on their own. Between hands they say when the next one comes.
const DEALER = 'raccoon';
function renderDealer(v, box) {
	const t = v.table;
	if (!box.querySelector('.spr')) {
		const who = intern(DEALER);
		who.classList.add('dealer-sprite');
		box.replaceChildren(who, el('small', 'deal-note'));
		box.title = 'The dealer deals every hand by themselves.';
	}
	const note = box.querySelector('.deal-note');
	const key = `${t.id}:${v.handNo ?? v.roundNo}`;
	if (t.live || t.dealIn < 0) app.nextDeal = null;
	else if (!app.nextDeal || app.nextDeal.key !== key) app.nextDeal = { key, at: Date.now() + t.dealIn };
	const players = t.seated.length;
	let text = 'Dealer';
	if (v.lastCall && t.last !== 'one' && !t.live) text = 'Last call: this table is done.';
	else if (t.live) text = t.nextStepMs && t.nextStepMs <= 5 * 60000 ? `Stakes go up in ${Math.max(1, Math.ceil(t.nextStepMs / 60000))} min` : 'Dealer';
	else if (app.nextDeal) text = `Next ${v.game === 'dice' ? 'round' : 'hand'} in ${Math.max(1, Math.ceil((app.nextDeal.at - Date.now()) / 1000))} s`;
	else if (players < 2) text = 'Waiting for a second player';
	else text = 'Waiting for players with chips';
	note.textContent = text;
}
// The countdown ticks between redraws.
setInterval(() => {
	if (app.view && app.view.table && app.nextDeal) {
		const sc = SCREENS[app.view.game];
		if (sc) renderDealer(app.view, $(sc.deal));
	}
}, 500);

function renderRail(v) {
	const t = v.table;
	const parts = [];
	if (t.watchers.length) parts.push(`On the rail: ${t.watchers.map((i) => nameOf(v, i)).join(', ')}`);
	const leaving = t.leavingAll.filter((i) => i !== v.you).map((i) => nameOf(v, i));
	if (leaving.length) parts.push(`${leaving.join(', ')} ${leaving.length > 1 ? 'stand' : 'stands'} up after this hand`);
	const line = $('rail-line');
	line.replaceChildren(parts.join(' · '));
	if (v.watching && t.seated.length < t.max && !v.lastCall) {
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
	frontPage(v);
	const list = $('final-standings');
	list.replaceChildren();
	for (const p of v.standings) {
		const li = el('li', p.seat === v.you ? 'me' : '');
		li.append(el('span', 'who', p.name), el('span', 'net ' + upDown(v, p), fmt(p.score)));
		list.append(li);
	}
	const top = v.standings[0];
	const recs = records(v);
	if (v.shot) recs.unshift(`${v.shot.byName} shot ${v.shot.onName}. ${v.shot.onName}'s ${fmt(v.shot.lost)} on hand is gone, and ${v.shot.byName}'s bank (${fmt(v.shot.seized)}) was seized. It all went into the community chest.`);
	if (top && top.score > 0) recs.unshift(`${top.name} ends the night on top with ${fmt(top.score)}`);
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

// A shot ended the night: the final standings are the front page of the morning paper.
function frontPage(v) {
	const paper = $('final-paper');
	$('final-panel').classList.toggle('paper', !!v.shot);
	paper.hidden = !v.shot;
	$('final-h').textContent = v.shot ? 'Final standings' : 'The night is over';
	if (!v.shot) return;
	const { byName, onName } = v.shot;
	const top = v.standings[0];
	const mast = el('div', 'masthead');
	mast.append(el('small', '', 'Late edition · one chip'), el('b', '', 'The Casino Night Gazette'), el('small', '', new Date(v.shot.at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })));
	const pic = el('div', 'paper-pic');
	const shooter = v.players[v.shot.by];
	const dead = v.players[v.shot.on];
	if (shooter) pic.append(avatar(shooter, 'still', 'paper-a'));
	if (dead) {
		const d = avatar(dead, 'nap', 'paper-b');
		d.classList.add('down');
		pic.append(d);
	}
	const story = el('p', 'story', `${onName} was shot dead on the casino floor last night by ${byName}, who is now behind bars. Every table stopped at once. ${top ? `${top.name} walked away with the most money` : 'Nobody came out ahead'}, by the count of the bank and the chips in hand; dirty money counted for nothing.`);
	paper.replaceChildren(mast, el('h3', 'headline', 'SHOOTING AT CASINO NIGHT'), el('p', 'subhead', `${byName} shoots ${onName}; the night ends`), pic, story);
}

// A coin flip you were in: a coin spins over the screen, then says who won. Each flip shows once.
function showFlips(v) {
	const seen = (app.flipsSeen = app.flipsSeen || new Set());
	const fresh = v.flips.filter((f) => !seen.has(f.id));
	v.flips.forEach((f) => seen.add(f.id));
	if (!app.flipsReady) {
		app.flipsReady = true; // flips from before this page opened don't replay
		return;
	}
	const f = fresh[fresh.length - 1];
	if (!f) return;
	const won = f.winner === v.you;
	const other = nameOf(v, f.a === v.you ? f.b : f.a);
	const coin = $('coin');
	coin.replaceChildren(el('div', 'coin'), el('p', '', won ? `You win ${fmt(f.stake)} from ${other}!` : `${other} wins your ${fmt(f.stake)}.`));
	coin.className = 'coin-flip ' + (won ? 'won' : 'lost');
	coin.hidden = false;
	play('coin');
	setTimeout(() => play(won ? 'win' : 'lose'), 900);
	clearTimeout(app.coinHandle);
	app.coinHandle = setTimeout(() => (coin.hidden = true), 3200);
}

// Sounds from what changed since the last view: bets go in, dice roll, a pot you won.
// Floor-wide news: a cheat caught, a bounty collected, your wallet lighter. Each shows once.
function showNews(v) {
	const items = v.news || [];
	const seen = app.newsSeen || (app.newsSeen = new Set());
	const fresh = items.filter((n) => !seen.has(n.id));
	items.forEach((n) => seen.add(n.id));
	if (!app.newsReady) return void (app.newsReady = true); // news from before this page opened stays quiet
	for (const n of fresh) {
		const who = n.seat === v.you ? 'You' : nameOf(v, n.seat);
		if (n.kind === 'cheat') {
			const how = n.card === 'loaded' ? 'with loaded dice' : 'with an ace up the sleeve';
			toast(n.seat === v.you ? `🚨 Caught cheating ${how}! A ${fmt(n.fine || 0)} fine and ${B.duration(n.ms)} in jail.` : `🚨 Caught cheating! ${who} ${how} at ${n.table}, off to jail.`, 6000);
			play('siren');
		} else if (n.kind === 'bounty') {
			const on = n.on === v.you ? 'you' : nameOf(v, n.on);
			toast(`🎯 ${who} ${n.seat === v.you ? 'collect' : 'collects'} the ${fmt(n.amount)} bounty on ${on}!`, 6000);
			play('chips');
		} else if (n.kind === 'picked') {
			toast(`👛 Your wallet feels lighter: ${fmt(n.amount)} gone. Someone picked your pocket.`, 6000);
			play('lose');
		} else if (n.kind === 'pickCaught') {
			toast(`👛 You catch ${who} with a hand in your pocket. They pay you ${fmt(n.amount)} and go to jail.`, 6000);
			play('siren');
		} else if (n.kind === 'robbed') {
			if (n.on === v.you) toast(`🔫 ${who} holds you up and takes ${fmt(n.amount)}! Money in the bank is safe.`, 6000);
			else if (n.seat !== v.you) toast(`🔫 ${who} holds up ${nameOf(v, n.on)}.`, 4000);
			if (n.seat !== v.you) play('lose');
		} else if (n.kind === 'robCaught') {
			if (n.on === v.you) toast(`🚨 ${who} tries to rob you and gets caught: they pay you ${fmt(n.amount)}.`, 6000);
			else if (n.seat !== v.you) toast(`🚨 ${who} tries to rob ${nameOf(v, n.on)} and gets caught.`, 4000);
			if (n.seat !== v.you) play('siren');
		} else if (n.kind === 'potRobbed') {
			toast(`💰 Pot robbed at ${n.table}! Someone grabs the ${fmt(n.amount)} before anyone can collect.`, 6000);
			play('siren');
		} else if (n.kind === 'potCaught') {
			if (n.seat !== v.you) toast(`🚨 ${who} grabs for the pot at ${n.table} and gets caught: they pay it to the players.`, 6000);
			if (n.seat !== v.you) play('siren');
		} else if (n.kind === 'washed') {
			washPop(n.amount);
		} else if (n.kind === 'paid') {
			(app.paid || (app.paid = [])).push({ id: n.id, name: nameOf(v, n.seat), what: n.what });
			renderAsks(v);
			play('chips');
		} else if (n.kind === 'shot') {
			play('shot');
		}
	}
}

function sounds(v) {
	const was = app.heard || {};
	const t = v.ended ? null : v.table;
	const now = { table: t && t.id, pot: t ? t.pot : 0, hand: v.handNo ?? v.roundNo, rolls: v.round && v.round.rolls ? v.round.rolls.length : 0, stack: v.players[v.you] ? v.players[v.you].stack : 0, live: t && t.live };
	app.heard = now;
	if (!t || was.table !== now.table) return;
	if (now.hand !== was.hand && now.live) play('deal');
	else if (now.rolls > (was.rolls || 0) && now.hand === was.hand) play('dice');
	else if (now.pot > was.pot && now.hand === was.hand) play('chips');
	if (was.live && !now.live && now.stack > was.stack) setTimeout(() => play('win'), 300);
}

// For test/look.js: draw a made-up view as if the host sent it.
export function preview(v) {
	$('lobby').hidden = true;
	$('game').hidden = false;
	render(v);
}

function showOverlay(text) {
	$('overlay-text').textContent = text;
	$('overlay').hidden = false;
}

