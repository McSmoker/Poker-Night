// Lobby, host/player wiring, timers and the controls shared by every game.
import * as R from './room.js';
import { makeCode, cleanCode, hostTable, joinTable } from './net.js';
import { $, el, fmt, toggle, toast, startCards, endCards } from './ui.js';
import { renderPoker, resetPokerActions } from './ui-poker.js';
import { renderBlackjack, resetBlackjackActions } from './ui-blackjack.js';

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
	timerOn: false,
	timerKey: null,
	timerHandle: null,
	autoDeal: true,
	autoDealHandle: null,
	autoDealGame: null,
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

// Everything a seat can ask for, whether it comes from a player or from the host's own page.
function apply(seat, msg) {
	const room = app.room;
	if (msg.t === 'game') R.action(room, seat, msg);
	else if (msg.t === 'rebuy') R.rebuy(room, seat);
	else if (msg.t === 'sitout') R.setSittingOut(room, seat, !!msg.out);
	else return false;
	return true;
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
	manageTimers();
	const turnMs = app.turnEnds ? Math.max(0, app.turnEnds - Date.now()) : 0;
	for (const [conn, seat] of app.seatOf) app.net.send(conn, { t: 'view', view: R.viewFor(app.room, seat), turnMs });
	render(R.viewFor(app.room, app.mySeat));
}

function manageTimers() {
	const { G, g } = R.active(app.room);
	const key = G.turnKey(g);
	if (!app.timerOn || !key) {
		clearTimeout(app.timerHandle);
		app.timerKey = null;
		app.turnEnds = 0;
	} else if (key !== app.timerKey) {
		app.timerKey = key;
		clearTimeout(app.timerHandle);
		app.turnEnds = Date.now() + TURN_MS;
		app.timerHandle = setTimeout(() => {
			if (G.turnKey(g) !== key) return;
			hostDo(() => G.timeout(g));
		}, TURN_MS);
	}
	const ready = app.autoDeal && !G.live(g) && G.autoDealReady(g);
	if (ready && app.autoDealGame !== G.name) {
		clearTimeout(app.autoDealHandle);
		app.autoDealGame = G.name;
		app.autoDealHandle = setTimeout(() => {
			app.autoDealHandle = null;
			app.autoDealGame = null;
			const now = R.active(app.room);
			if (now.G === G && app.autoDeal && !G.live(g) && G.autoDealReady(g)) hostDo(() => G.deal(g));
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
		resetPokerActions();
		resetBlackjackActions();
		$('poker-table').hidden = v.game !== 'poker';
		$('bj-table').hidden = v.game !== 'blackjack';
		document.title = (v.game === 'poker' ? "Hold'em" : 'Blackjack') + ' · Casino Night';
	}
	startCards();
	if (v.game === 'poker') renderPoker(v, ctx());
	else renderBlackjack(v, ctx());
	endCards();
	renderGames(v);
	renderControls(v);
	$('log').replaceChildren(...v.log.slice().reverse().map((t) => el('li', '', t)));
	tickTimer();
}

// Game tabs: the host switches, everyone else sees what's on.
function renderGames(v) {
	const box = $('games');
	box.replaceChildren();
	for (const x of v.games) {
		const b = el('button', 'tab' + (x.name === v.game ? ' on' : ''), x.title);
		b.setAttribute('aria-pressed', String(x.name === v.game));
		if (app.mode !== 'host') b.disabled = x.name !== v.game;
		else if (x.name !== v.game) {
			b.disabled = !v.canSwitch;
			b.title = v.canSwitch ? `Switch the room to ${x.title}` : 'Finish this hand first';
			b.addEventListener('click', () => hostDo(() => R.switchGame(app.room, x.name)));
		}
		box.append(b);
	}
}

function renderControls(v) {
	const box = $('controls');
	box.replaceChildren();
	const me = v.seats[v.you];
	if (app.mode === 'host') {
		const deal = el('button', 'primary', 'Deal');
		deal.disabled = !v.canDeal;
		deal.addEventListener('click', () => {
			const { G, g } = R.active(app.room);
			hostDo(() => G.deal(g));
		});
		box.append(deal);
		const autoLabel = v.game === 'blackjack' ? 'Deal when everyone has bet' : 'Deal next hand automatically';
		box.append(toggle(autoLabel, app.autoDeal, (on) => {
			app.autoDeal = on;
			publish();
		}));
		box.append(toggle('30-second turn timer', app.timerOn, (on) => {
			app.timerOn = on;
			app.timerKey = null;
			publish();
		}));
	}
	if (me) {
		const sit = el('button', '', me.sittingOut ? 'Sit back in' : 'Sit out');
		sit.addEventListener('click', () => send({ t: 'sitout', out: !me.sittingOut }));
		box.append(sit);
		if (v.canRebuy) {
			const rb = el('button', 'primary', `Rebuy ${fmt(v.startStack)}`);
			rb.addEventListener('click', () => send({ t: 'rebuy' }));
			box.append(rb);
		}
	}
}

function tickTimer() {
	const bar = document.querySelector('.timer i');
	if (!bar || !app.turnEnds) return;
	const left = Math.max(0, app.turnEnds - Date.now());
	bar.style.width = (left / TURN_MS) * 100 + '%';
	bar.classList.toggle('low', left < 8000);
}
setInterval(tickTimer, 250);

function showOverlay(text) {
	$('overlay-text').textContent = text;
	$('overlay').hidden = false;
}
