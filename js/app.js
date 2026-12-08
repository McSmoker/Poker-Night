// Lobby, table rendering and the host/player wiring.
import * as P from './poker.js';
import { makeCode, cleanCode, hostTable, joinTable } from './net.js';

const TURN_MS = 30000;
const AUTO_DEAL_MS = 5000;
const SUIT = ['♣', '♦', '♥', '♠'];

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}
const fmt = (n) => Number(n).toLocaleString('en-US');

const app = {
	mode: null, // 'host' | 'client'
	code: '',
	game: null, // host only
	net: null,
	seatOf: new Map(), // host: conn -> seat
	mySeat: -1,
	view: null,
	turnEnds: 0,
	timerOn: false,
	timerKey: null,
	timerHandle: null,
	autoDeal: true,
	autoDealHandle: null,
	actionsKey: '',
};

// ---------- lobby ----------

const store = {
	get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
	set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const params = new URLSearchParams(location.search);
$('name').value = store.get('pokernight-name');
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
	store.set('pokernight-name', name);
	return name;
}

$('host').addEventListener('click', () => {
	const name = readName();
	if (!name) return;
	$('host').disabled = $('join').disabled = true;
	lobbyMsg('Opening a table…');
	$('host').disabled = $('join').disabled = true;
	startHosting(name, 0);
});

$('join').addEventListener('click', () => {
	const name = readName();
	if (!name) return;
	const code = cleanCode($('code').value);
	if (code.length !== 4) {
		lobbyMsg('The table code has four letters.');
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

function enterTable() {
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
			app.game = P.newGame();
			app.mySeat = P.addPlayer(app.game, 'host', name);
			enterTable();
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
			if (seat == null || !app.game.seats[seat]) return;
			P.setConnected(app.game, seat, false);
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
	const g = app.game;
	const seat = app.seatOf.get(conn);
	try {
		if (msg.t === 'join') {
			if (seat != null) return;
			const s = P.addPlayer(g, conn.peer, msg.name);
			app.seatOf.set(conn, s);
			app.net.send(conn, { t: 'welcome', seat: s, code: app.code });
		} else {
			if (seat == null) return;
			if (msg.t === 'act') P.act(g, seat, String(msg.move), msg.amount);
			else if (msg.t === 'rebuy') P.rebuy(g, seat);
			else if (msg.t === 'sitout') P.setSittingOut(g, seat, !!msg.out);
			else return;
		}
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
	const g = app.game;
	manageTimers();
	const turnMs = app.turnEnds ? Math.max(0, app.turnEnds - Date.now()) : 0;
	for (const [conn, seat] of app.seatOf) app.net.send(conn, { t: 'view', view: P.viewFor(g, seat), turnMs });
	render(P.viewFor(g, app.mySeat));
}

function manageTimers() {
	const g = app.game;
	const live = P.handLive(g);
	const key = live ? [g.handNo, g.hand.phase, g.hand.toAct, g.hand.currentBet].join(':') : null;
	if (!app.timerOn || !key) {
		clearTimeout(app.timerHandle);
		app.timerKey = null;
		app.turnEnds = 0;
	} else if (key !== app.timerKey) {
		app.timerKey = key;
		clearTimeout(app.timerHandle);
		app.turnEnds = Date.now() + TURN_MS;
		app.timerHandle = setTimeout(() => {
			if (!P.handLive(g)) return;
			const i = g.hand.toAct;
			P.act(g, i, P.autoMoveFor(g, i).move);
			publish();
		}, TURN_MS);
	}
	if (!live && app.autoDeal && g.handNo > 0 && P.canDeal(g)) {
		if (!app.autoDealHandle) {
			app.autoDealHandle = setTimeout(() => {
				app.autoDealHandle = null;
				if (app.autoDeal && P.canDeal(g)) hostDo(() => P.startHand(g));
			}, AUTO_DEAL_MS);
		}
	} else if (app.autoDealHandle) {
		clearTimeout(app.autoDealHandle);
		app.autoDealHandle = null;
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
				enterTable();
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
	const g = app.game;
	const me = app.mySeat;
	if (app.mode === 'host') {
		hostDo(() => {
			if (msg.t === 'act') P.act(g, me, msg.move, msg.amount);
			else if (msg.t === 'rebuy') P.rebuy(g, me);
			else if (msg.t === 'sitout') P.setSittingOut(g, me, msg.out);
		});
	} else app.net.send(msg);
}

// ---------- rendering ----------

// Only cards that weren't on screen before get the deal animation.
let seenCards = new Set();
let nowCards = new Set();
function cardEl(c, hi, key) {
	const id = key + ':' + c;
	nowCards.add(id);
	const fresh = !seenCards.has(id) ? ' fresh' : '';
	if (c == null) return el('div', 'card back' + fresh);
	const rank = P.RANKS[c >> 2];
	const suit = c & 3;
	const d = el('div', `card ${suit === 1 || suit === 2 ? 'red' : 'black'}${hi ? ' hi' : ''}${fresh}`);
	d.append(el('span', 'r', rank === 'T' ? '10' : rank), el('span', 's', SUIT[suit]));
	d.setAttribute('aria-label', P.cardName(c));
	return d;
}

function render(v) {
	app.view = v;
	const h = v.hand;
	const done = h && h.phase === 'done';
	$('blinds').textContent = `Blinds ${v.sb}/${v.bb}${v.handNo ? ` · Hand ${v.handNo}` : ''}`;

	const winners = new Set();
	const hiCards = new Set();
	if (done && h.results) {
		for (const r of h.results) for (const w of r.winners) winners.add(w);
		if (h.showdown) {
			for (const w of h.results[0].winners) for (const c of v.seats[w].bestCards || []) hiCards.add(c);
		}
	}

	// Board, pot, result
	nowCards = new Set();
	const board = $('board');
	board.replaceChildren();
	if (h) h.board.forEach((c, k) => board.append(cardEl(c, hiCards.has(c), `${v.handNo}b${k}`)));
	const potShown = h ? (done ? h.pot : h.middle) : 0;
	$('pot').textContent = potShown ? `Pot ${fmt(potShown)}` : '';
	const result = $('result');
	result.replaceChildren();
	if (done && h.results) {
		for (const r of h.results) {
			const names = r.winners.map((i) => v.seats[i].name).join(' & ');
			const verb = r.winners.length > 1 ? 'split' : 'wins';
			result.append(el('div', '', `${names} ${verb} ${fmt(r.amount)}${r.hand ? ` · ${r.hand}` : ''}`));
		}
	} else if (!h) {
		const players = v.seats.filter(Boolean).length;
		result.append(el('div', 'wait', players < 2 ? 'Waiting for players… share the invite link.' : app.mode === 'host' ? 'Press Deal when everyone is here.' : 'Waiting for the host to deal.'));
	}

	// Seats, placed around the table with you at the bottom
	const seatsBox = $('seats');
	seatsBox.replaceChildren();
	const n = v.seats.length;
	const order = [];
	for (let k = 0; k < n; k++) {
		const i = (v.you + k) % n;
		if (v.seats[i]) order.push(i);
	}
	order.forEach((i, k) => {
		const s = v.seats[i];
		const a = Math.PI / 2 + (k / order.length) * Math.PI * 2;
		const x = 50 + 43 * Math.cos(a);
		const y = 50 + 41 * Math.sin(a);
		const seat = el('div', 'seat');
		seat.style.left = x + '%';
		seat.style.top = y + '%';
		const turn = h && !done && h.toAct === i;
		seat.classList.toggle('me', i === v.you);
		seat.classList.toggle('turn', !!turn);
		seat.classList.toggle('folded', s.inHand && s.folded);
		seat.classList.toggle('out', !s.inHand && !!h);
		seat.classList.toggle('away', !s.connected);
		seat.classList.toggle('winner', winners.has(i));

		const cards = el('div', 'cards');
		s.hole.forEach((c, k) => cards.append(cardEl(c, hiCards.has(c), `${v.handNo}s${i}c${k}`)));
		seat.append(cards);

		const plate = el('div', 'plate');
		plate.append(el('span', 'name', s.name + (i === v.you ? ' (you)' : '')), el('span', 'stack', fmt(s.stack)));
		if (i === v.button) plate.append(el('span', 'dealer', 'D'));
		seat.append(plate);

		let tag = '';
		if (!s.connected) tag = 'Away';
		else if (s.sittingOut) tag = 'Sitting out';
		else if (s.allIn && s.inHand && !s.folded) tag = 'All in';
		else if (s.folded) tag = 'Folded';
		else if (s.stack === 0 && !s.inHand) tag = 'Out of chips';
		if (s.best) tag = s.best;
		if (tag) seat.append(el('div', 'tag', tag));

		if (turn && app.turnEnds) {
			const bar = el('div', 'timer');
			bar.append(el('i'));
			seat.append(bar);
		}

		if (app.mode === 'host' && !s.connected && !(h && !done && s.inHand)) {
			const rm = el('button', 'small remove', 'Remove');
			rm.addEventListener('click', () => hostDo(() => P.removeSeat(app.game, i)));
			seat.append(rm);
		}
		seatsBox.append(seat);

		if (s.bet > 0) {
			const chip = el('div', 'bet', fmt(s.bet));
			chip.style.left = 50 + 26 * Math.cos(a) + '%';
			chip.style.top = 50 + 23 * Math.sin(a) + '%';
			seatsBox.append(chip);
		}
	});

	seenCards = nowCards;
	renderActions(v);
	renderControls(v);

	const log = $('log');
	log.replaceChildren(...v.log.slice().reverse().map((t) => el('li', '', t)));
	tickTimer();
}

function renderActions(v) {
	const box = $('actions');
	const L = v.legal;
	const h = v.hand;
	const key = JSON.stringify([L, v.handNo]);
	if (key === app.actionsKey && L) return; // keep the slider where the player left it
	app.actionsKey = key;
	box.replaceChildren();
	box.classList.toggle('mine', !!L);
	if (!L) {
		if (h && h.phase !== 'done' && h.toAct >= 0) {
			const who = v.seats[h.toAct];
			box.append(el('div', 'waiting', who ? `${who.name} to act…` : ''));
		}
		return;
	}
	const me = v.seats[v.you];
	const fold = el('button', 'fold', 'Fold');
	fold.addEventListener('click', () => send({ t: 'act', move: 'fold' }));
	const passive = el('button', 'call', L.check ? 'Check' : `Call ${fmt(L.call)}${L.call >= me.stack ? ' (all in)' : ''}`);
	passive.addEventListener('click', () => send({ t: 'act', move: L.check ? 'check' : 'call' }));
	const row = el('div', 'row');
	row.append(fold, passive);
	box.append(row);

	if (L.raise) {
		const { min, max } = L.raise;
		const raise = el('div', 'raise');
		const slider = el('input');
		slider.type = 'range';
		slider.min = min;
		slider.max = max;
		slider.step = 1;
		slider.value = min;
		const num = el('input', 'num');
		num.type = 'number';
		num.min = min;
		num.max = max;
		num.value = min;
		num.inputMode = 'numeric';
		const go = el('button', 'raise-go');
		const verb = L.isBet ? 'Bet' : 'Raise to';
		const set = (val) => {
			let x = Math.round(Number(val) || min);
			x = Math.max(min, Math.min(max, x));
			slider.value = x;
			num.value = x;
			go.textContent = x === max ? `All in ${fmt(x)}` : `${verb} ${fmt(x)}`;
			go.dataset.to = x;
		};
		slider.addEventListener('input', () => set(slider.value));
		num.addEventListener('change', () => set(num.value));
		go.addEventListener('click', () => send({ t: 'act', move: 'raise', amount: Number(go.dataset.to) }));

		const presets = el('div', 'presets');
		const toCall = L.currentBet - L.myBet;
		const potAfterCall = v.hand.pot + toCall;
		const options = [
			['Min', min],
			['½ pot', L.currentBet + Math.round(potAfterCall / 2)],
			['Pot', L.currentBet + potAfterCall],
			['All in', max],
		];
		for (const [label, to] of options) {
			const b = el('button', 'small', label);
			b.addEventListener('click', () => set(to));
			presets.append(b);
		}
		set(min);
		raise.append(presets, slider, num, go);
		box.append(raise);
	}
}

function renderControls(v) {
	const box = $('controls');
	box.replaceChildren();
	const me = v.seats[v.you];
	const live = v.hand && v.hand.phase !== 'done';
	if (app.mode === 'host') {
		const deal = el('button', 'primary', 'Deal');
		deal.disabled = !v.canDeal;
		deal.addEventListener('click', () => hostDo(() => P.startHand(app.game)));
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
	}
	if (me) {
		const sit = el('button', '', me.sittingOut ? 'Sit back in' : 'Sit out next hand');
		sit.addEventListener('click', () => send({ t: 'sitout', out: !me.sittingOut }));
		box.append(sit);
		if (me.stack === 0 && !(live && me.inHand && !me.folded)) {
			const rb = el('button', 'primary', `Rebuy ${fmt(v.startStack)}`);
			rb.addEventListener('click', () => send({ t: 'rebuy' }));
			box.append(rb);
		}
	}
}

function toggle(label, on, change) {
	const l = el('label', 'toggle');
	const box = el('input');
	box.type = 'checkbox';
	box.checked = on;
	box.addEventListener('change', () => change(box.checked));
	l.append(box, el('span', '', label));
	return l;
}

function tickTimer() {
	const bar = document.querySelector('.seat .timer i');
	if (!bar || !app.turnEnds) return;
	const left = Math.max(0, app.turnEnds - Date.now());
	bar.style.width = (left / TURN_MS) * 100 + '%';
	bar.classList.toggle('low', left < 8000);
}
setInterval(tickTimer, 250);

// ---------- messages ----------

let toastHandle = null;
function toast(text, ms = 3500) {
	const t = $('toast');
	t.textContent = text;
	t.hidden = false;
	clearTimeout(toastHandle);
	toastHandle = setTimeout(() => (t.hidden = true), ms);
}

function showOverlay(text) {
	$('overlay-text').textContent = text;
	$('overlay').hidden = false;
}
