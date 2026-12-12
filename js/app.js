// Lobby, host/player wiring, timers and the controls shared by every game.
import * as R from './room.js';
import * as B from './bank.js';
import { makeCode, cleanCode, hostTable, joinTable } from './net.js';
import { $, el, fmt, toggle, toast, startCards, endCards } from './ui.js';
import { renderPoker, resetPokerActions } from './ui-poker.js';
import { renderDice, resetDiceActions } from './ui-dice.js';
import { renderBank } from './ui-bank.js';
import { decide, isBot, BOT_NAMES } from './bot.js';

// One renderer per game; `table` is the id of its markup in index.html. Stud draws on the Hold'em table.
const SCREENS = {
	poker: { table: 'poker-table', render: renderPoker, reset: resetPokerActions },
	stud: { table: 'poker-table', render: renderPoker, reset: resetPokerActions },
	dice: { table: 'dice-table', render: renderDice, reset: resetDiceActions },
};

const TURN_MS = 30000;

const app = {
	mode: null, // 'host' | 'client'
	code: '',
	room: null, // host only
	net: null,
	seatOf: new Map(), // host: conn -> seat
	mySeat: -1,
	view: null,
	shownGame: null,
	turnEnds: 0,
	turnTotal: TURN_MS,
	timerOn: false,
	timerKey: null,
	timerHandle: null,
	autoDeal: true,
	autoDealHandle: null,
	autoDealGame: null,
	jailWake: 0,
	jailHandle: null,
	bots: new Map(), // seat -> { timer, mem }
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

$('copy-link').addEventListener('click', async () => {
	try {
		await navigator.clipboard.writeText(inviteLink());
		toast('Invite link copied.');
	} catch {
		toast(inviteLink(), 8000);
	}
});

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

// Everything a seat can ask for, whether it comes from a player, a bot or the host's own page.
function apply(seat, msg) {
	return R.request(app.room, seat, msg);
}

function onHostMessage(conn, msg) {
	const seat = app.seatOf.get(conn);
	try {
		if (msg.t === 'join') {
			if (seat != null) return;
			const s = R.addPlayer(app.room, conn.peer, msg.name);
			app.seatOf.set(conn, s);
			app.net.send(conn, { t: 'welcome', seat: s, code: app.code });
		} else if (seat == null || !apply(seat, msg)) return;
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
	R.settle(app.room);
	manageTimers();
	const turnMs = app.turnEnds ? Math.max(0, app.turnEnds - Date.now()) : 0;
	const turnTotal = app.turnTotal;
	for (const [conn, seat] of app.seatOf) app.net.send(conn, { t: 'view', view: R.viewFor(app.room, seat), turnMs, turnTotal });
	render(R.viewFor(app.room, app.mySeat));
	runBots();
}

// ---------- bots (host only) ----------

function addBot() {
	const taken = new Set(app.room.seats.filter(Boolean).map((s) => s.name));
	const name = BOT_NAMES.find((n) => !taken.has(n)) || 'Bot ' + (app.room.seats.filter(Boolean).length + 1);
	const n = (app.botNo = (app.botNo || 0) + 1);
	R.addPlayer(app.room, 'bot:' + n, name);
}

// Bots leave like a player whose connection drops; their seats free up between hands.
function removeBots() {
	app.room.seats.forEach((s, i) => {
		if (!isBot(s)) return;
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
		if (b.timer || !decide(R.viewFor(room, seat), { mem: { ...b.mem } })) return;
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
setInterval(() => app.mode === 'host' && app.bots.size && runBots(), 3000);

function manageTimers() {
	// Redraw when someone gets out of jail.
	const out = B.nextRelease(app.room);
	if (out !== app.jailWake) {
		app.jailWake = out;
		clearTimeout(app.jailHandle);
		if (out) app.jailHandle = setTimeout(() => { app.jailWake = 0; publish(); }, out - Date.now() + 50);
	}
	const { G, g } = R.active(app.room);
	const key = G.turnKey(g);
	// Some games (dice) are always on a clock; the rest only when the host turns the timer on.
	const forcedMs = G.turnMs ? G.turnMs(g) : 0;
	if (!key || (!app.timerOn && !forcedMs)) {
		clearTimeout(app.timerHandle);
		app.timerKey = null;
		app.turnEnds = 0;
	} else if (key !== app.timerKey) {
		const ms = forcedMs || TURN_MS;
		app.timerKey = key;
		clearTimeout(app.timerHandle);
		app.turnEnds = Date.now() + ms;
		app.turnTotal = ms;
		app.timerHandle = setTimeout(() => {
			if (G.turnKey(g) !== key) return;
			hostDo(() => G.timeout(g));
		}, ms);
	}
	const ready = app.autoDeal && !app.room.ended && !G.live(g) && G.autoDealReady(g);
	if (ready && app.autoDealGame !== G.name) {
		clearTimeout(app.autoDealHandle);
		app.autoDealGame = G.name;
		app.autoDealHandle = setTimeout(() => {
			app.autoDealHandle = null;
			app.autoDealGame = null;
			const now = R.active(app.room);
			if (now.G === G && app.autoDeal && !app.room.ended && !G.live(g) && G.autoDealReady(g)) hostDo(() => R.deal(app.room));
		}, G.autoDealMs);
	} else if (!ready && app.autoDealHandle) {
		clearTimeout(app.autoDealHandle);
		app.autoDealHandle = null;
		app.autoDealGame = null;
	}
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
				app.turnTotal = msg.turnTotal || TURN_MS;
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
	if (app.mode === 'host') hostDo(() => apply(app.mySeat, msg));
	else app.net.send(msg);
}

const ctx = () => ({
	isHost: app.mode === 'host',
	turnEnds: app.turnEnds,
	act: (move, amount) => send({ t: 'game', game: app.view.game, move, amount }),
	removeSeat: (i) => hostDo(() => R.removeSeat(app.room, i)),
});

// ---------- rendering ----------

function render(v) {
	app.view = v;
	if (v.game !== app.shownGame) {
		app.shownGame = v.game;
		for (const sc of Object.values(SCREENS)) {
			sc.reset();
			$(sc.table).hidden = sc.table !== SCREENS[v.game].table;
		}
		const title = v.games.find((x) => x.name === v.game).title;
		document.title = title + ' · Casino Night';
	}
	startCards();
	SCREENS[v.game].render(v, ctx());
	endCards();
	renderGames(v);
	renderBanner(v);
	renderControls(v);
	renderBank(v, send);
	renderStandings(v);
	renderFinal(v);
	$('log').replaceChildren(...v.log.slice().reverse().map((t) => el('li', '', t)));
	tickTimer();
}

// Game tabs: the underdog (or the host, while nobody is behind) switches; everyone sees what's on.
function renderGames(v) {
	const box = $('games');
	box.replaceChildren();
	box.hidden = v.games.length < 2;
	const picks = v.picker === v.you;
	for (const x of v.games) {
		const b = el('button', 'tab' + (x.name === v.game ? ' on' : ''), x.title);
		b.setAttribute('aria-pressed', String(x.name === v.game));
		if (x.name !== v.game) {
			b.disabled = !v.canSwitch;
			const pickerName = v.seats[v.picker] ? v.seats[v.picker].name : 'the host';
			b.title = !picks ? `${pickerName} picks the game` : v.canSwitch ? `Switch the room to ${x.title}` : 'Finish this hand first';
			b.addEventListener('click', () => send({ t: 'switch', game: x.name }));
		}
		box.append(b);
	}
}

// Who the underdog is and whether this hand plays for double.
function renderBanner(v) {
	const box = $('banner');
	box.replaceChildren();
	const u = v.underdog;
	if (v.double.on) box.append(el('span', 'double', 'Double Round: every bet and blind is doubled'));
	else if (v.double.next) box.append(el('span', 'double', 'Double Round called: the next deal plays for double'));
	if (u >= 0) {
		const you = u === v.you;
		const text = you
			? `You're the underdog: you pick the game${v.double.canCall ? ' and can call a Double Round' : ''}.`
			: `${v.seats[u].name} is the underdog and picks the game.`;
		box.append(el('span', 'underdog', text));
	}
	box.hidden = !box.childElementCount;
}

function renderControls(v) {
	const box = $('controls');
	box.replaceChildren();
	const me = v.seats[v.you];
	if (v.double.canCall) {
		const d = el('button', 'double', 'Call a Double Round');
		d.title = 'Every bet and blind doubles for one hand or dice round. Once per game.';
		d.addEventListener('click', () => send({ t: 'double' }));
		box.append(d);
	}
	if (app.mode === 'host') {
		const deal = el('button', 'primary', v.dealLabel || 'Deal');
		deal.disabled = !v.canDeal;
		deal.addEventListener('click', () => hostDo(() => R.deal(app.room)));
		box.append(deal);
		box.append(toggle('Deal next hand automatically', app.autoDeal, (on) => {
			app.autoDeal = on;
			publish();
		}));
		box.append(toggle('30-second turn timer', app.timerOn, (on) => {
			app.timerOn = on;
			app.timerKey = null;
			publish();
		}));
		box.append(Object.assign(el('button', '', 'Add a bot'), { onclick: () => hostDo(addBot) }));
		if (v.seats.some((s, i) => s && app.room.seats[i] && isBot(app.room.seats[i]))) box.append(Object.assign(el('button', '', 'Remove bots'), { onclick: () => hostDo(removeBots) }));
		const cut = el('label', 'toggle');
		const sel = el('select');
		for (const x of [0.02, 0.05, 0.1, 0.15, 0.2]) sel.append(new Option(Math.round(x * 100) + '%', x));
		sel.value = String(v.bank.garnish);
		sel.addEventListener('change', () => send({ t: 'garnish', value: Number(sel.value) }));
		cut.append(el('span', '', 'Debt cut per debt'), sel);
		box.append(cut);
	}
	if (app.mode === 'host') {
		const end = el('button', '', 'End the night');
		end.disabled = v.live;
		end.title = v.live ? 'Finish this hand first' : 'Show everyone the final standings';
		end.addEventListener('click', () => {
			if (confirm('End the night and show everyone the final standings?')) hostDo(() => R.endNight(app.room));
		});
		box.append(end);
	}
	if (me) {
		const sit = el('button', '', me.sittingOut ? 'Sit back in' : 'Sit out');
		sit.addEventListener('click', () => send({ t: 'sitout', out: !me.sittingOut }));
		box.append(sit);
	}
}

const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));

// Everyone's result for the night: chips minus the start stack, minus what they owe, plus what they're owed.
function renderStandings(v) {
	const list = $('standings');
	list.replaceChildren();
	for (const p of v.standings) {
		const li = el('li', p.seat === v.you ? 'me' : '');
		const nameBox = el('span', 'who', p.name + (p.seat === v.you ? ' (you)' : ''));
		if (p.seat === v.leader) nameBox.append(el('small', 'badge lead', 'chip leader'));
		if (p.seat === v.underdog) nameBox.append(el('small', 'badge dog', 'underdog'));
		const b = v.bank.seats[p.seat];
		if (b && b.jailMs) nameBox.append(el('small', 'badge bust', 'in jail'));
		else if (p.stack === 0) nameBox.append(el('small', 'badge bust', 'broke'));
		if (p.owes) nameBox.append(el('small', 'badge debt', `owes ${fmt(p.owes)}`));
		const chips = el('span', 'chips', fmt(p.stack));
		if (p.loaned) {
			chips.append(' ', el('small', 'loaned', `(${fmt(p.loaned)} borrowed)`));
		}
		li.append(nameBox, chips, el('span', 'net ' + (p.net > 0 ? 'up' : p.net < 0 ? 'down' : ''), signed(p.net)));
		list.append(li);
	}
	$('records').textContent = records(v).join(' · ');
}

function records(v) {
	const out = [];
	const { biggestPot: pot, hotStreak: hot } = v.stats;
	if (pot) out.push(`Biggest pot: ${fmt(pot.amount)} to ${pot.name} (${pot.game})`);
	if (hot) out.push(`Hottest dice: ${hot.name}, ${hot.n > 1 ? `${hot.n} wins in a row` : "1 win"}`);
	return out;
}

// The end of the night: final standings for everyone; the host can reopen the tables.
function renderFinal(v) {
	$('final').hidden = !v.ended;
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
	if (app.mode === 'host') {
		const back = el('button', 'primary', 'Keep playing');
		back.addEventListener('click', () => hostDo(() => R.resumeNight(app.room)));
		actions.append(back);
	} else actions.append(el('p', 'hint', 'Thanks for playing. The host can reopen the tables.'));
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
