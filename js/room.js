// The casino floor: one set of players and chip stacks, and several game tables running at once.
// Players only play each other, never the house. Your stack walks with you between tables, and
// you sit at one table at a time. No DOM, no network.
//
// Every table keeps its own seats array, indexed like `room.seats`: `t.g.seats[i]` is the same
// player object as `room.seats[i]` while player i sits there, and null otherwise. So seat numbers
// mean the same thing everywhere: in the games, the bank, the views and the bots.
//
// - The dealer chip (who presses Deal) goes to whoever sat down first, then to whoever has been
//   seated longest. The poker button (who acts last) still moves every hand.
// - Leaving in the middle of a hand stands you up when the hand is over.
// - Watching from the rail: you see the table as a player would, without any face-down cards.
// - Heads-up challenge: a two-seat table that closes when one of the two leaves.
// - Last call: every table plays one more hand, then the night is over.
//
// There are no rebuys: a player at 0 borrows, gambles with the bank or tries crime (bank.js),
// at the Bank window on the floor.
import { pokerGame } from './poker.js';
import { studGame } from './stud.js';
import { diceGame } from './dice.js';
import * as B from './bank.js';
import { LOOKS, INTERNS } from './art-data.js';

export const GAMES = [pokerGame, studGame, diceGame];
export const TABLE_SEATS = 8;
export const DUEL_TABLES = 3; // heads-up tables open at once, at most
export const HOT_POT = 500; // a pot this big makes the table glow on the floor
export const LAST_CALL_MS = 90000; // a table that doesn't deal its last hand by then is skipped

const gameOf = (name) => GAMES.find((x) => x.name === name);

export function newRoom(opts = {}) {
	const room = {
		seats: Array(opts.maxSeats ?? 40).fill(null),
		log: [],
		startStack: opts.startStack ?? 1000,
		tables: [],
		host: opts.host ?? 0,
		stats: { biggestPot: null, hotStreak: null },
		challenges: [],
		nextId: 1,
		clock: 0, // counts sit-downs, so "seated longest" is well defined
		lastCall: null, // { at } once the host ends the night
		ended: false,
	};
	B.initBank(room, opts);
	for (const G of GAMES) openTable(room, G.name, { id: G.name });
	return room;
}

function say(room, text) {
	room.log.push(text);
	if (room.log.length > 60) room.log.splice(0, room.log.length - 60);
}

export function openTable(room, game, opts = {}) {
	const G = gameOf(game);
	if (!G) throw new Error('Unknown game.');
	const t = {
		id: opts.id ?? 'duel' + room.nextId++,
		game: G.name,
		title: G.title,
		max: opts.max ?? TABLE_SEATS,
		G,
		g: G.create(room),
		since: {}, // seat -> when they sat down (room.clock)
		autoDeal: true,
		leaving: [], // seats that stand up when this hand is over
		watchers: [],
		duel: opts.duel ?? null, // [a, b] for a heads-up table
		last: null, // during last call: 'one' (may deal one more), 'playing', 'done'
	};
	room.tables.push(t);
	return t;
}

export const table = (room, id) => room.tables.find((t) => t.id === id) || null;
export const tableOf = (room, i) => room.tables.find((t) => t.g.seats[i]) || null;
export const watching = (room, i) => room.tables.find((t) => t.watchers.includes(i)) || null;
export const seated = (t) => t.g.seats.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
const live = (t) => t.G.live(t.g);

// The seat holding the dealer chip: seated longest, and still connected.
export function dealer(t) {
	let best = -1;
	for (const i of seated(t)) {
		if (!t.g.seats[i].connected) continue;
		if (best < 0 || t.since[i] < t.since[best]) best = i;
	}
	return best;
}

// Chips seat i has riding on a hand right now, wherever it sits.
export function inPlay(room, i) {
	const t = tableOf(room, i);
	return t && t.G.inPlay ? t.G.inPlay(t.g, i) : 0;
}

// Seat i is in a hand that isn't over: its chips can't move outside the game.
export function busy(room, i) {
	const t = tableOf(room, i);
	return !!t && t.G.busy(t.g, i);
}

// Seat i's table has a hand going (folded or not, the hand isn't settled yet).
export function inLiveHand(room, i) {
	const t = tableOf(room, i);
	return !!t && live(t);
}

// Seats a player on the floor, or gives a disconnected player their seat (and table) back by name.
// `look` is the coworker they picked in the lobby; if someone has it already they get a free one.
// Bots get the intern their name is after ("Bot Fox" is the fox).
export function addPlayer(room, id, rawName, look) {
	const name = String(rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
	const key = name.toLowerCase();
	const back = room.seats.findIndex((s) => s && !s.connected && s.name.toLowerCase() === key);
	if (back >= 0) {
		room.seats[back].id = id;
		room.seats[back].connected = true;
		if (LOOKS.includes(look) && !lookTaken(room, look, back)) room.seats[back].look = look;
		say(room, `${name} is back.`);
		return back;
	}
	if (room.seats.some((s) => s && s.name.toLowerCase() === key)) throw new Error('That name is taken in this room. If it was you, wait a few seconds and join again.');
	const i = room.seats.indexOf(null);
	if (i < 0) throw new Error('The room is full.');
	room.seats[i] = { id, name, look: pickLook(room, String(id).startsWith('bot:'), name, look), stack: room.startStack, connected: true, sittingOut: false, buyins: 1, loan: null, debts: [], jailUntil: 0 };
	say(room, `${name} walks in.`);
	return i;
}

const lookTaken = (room, look, but = -1) => room.seats.some((s, j) => s && j !== but && s.look === look && !String(s.id).startsWith('bot:'));
function pickLook(room, bot, name, look) {
	if (bot) {
		const n = name.replace(/^Bot /, '').toLowerCase();
		return INTERNS.includes(n) ? n : INTERNS[room.seats.filter(Boolean).length % INTERNS.length];
	}
	if (LOOKS.includes(look) && !lookTaken(room, look)) return look;
	return LOOKS.find((l) => !lookTaken(room, l)) || LOOKS[room.seats.filter(Boolean).length % LOOKS.length];
}

export function disconnect(room, i) {
	const s = room.seats[i];
	if (!s || !s.connected) return;
	s.connected = false;
	const w = watching(room, i);
	if (w) w.watchers = w.watchers.filter((j) => j !== i);
	room.challenges = room.challenges.filter((c) => c.from !== i && c.to !== i);
	const t = tableOf(room, i);
	if (t) t.G.leave(t.g, i); // plays a default move if it was their turn
}

// Frees the seat of someone who left the room, once they're out of any hand.
export function removeSeat(room, i) {
	const s = room.seats[i];
	if (!s || s.connected) return false;
	const t = tableOf(room, i);
	if (t && live(t) && heldBy(t, i)) return false;
	if (t) standUp(room, t, i);
	B.clearRequest(room, i);
	room.bank.offers = room.bank.offers.filter((o) => o.from !== i);
	room.seats[i] = null;
	return true;
}

// Seat i was dealt into the hand going on at t: it stays until the hand is over.
function heldBy(t, i) {
	return t.G.dealtIn ? t.G.dealtIn(t.g, i) : t.G.busy(t.g, i);
}

// ---------- sitting, leaving, watching ----------

export function sit(room, i, id, now = Date.now()) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (room.ended) throw new Error('The night is over.');
	const t = table(room, id);
	if (!t) throw new Error('That table is gone.');
	if (t.g.seats[i]) return;
	if (tableOf(room, i)) throw new Error('Leave your table first.');
	if (B.jailed(s, now)) throw new Error("You're in jail.");
	if (t.duel && !t.duel.includes(i)) throw new Error('That table is a private duel.');
	if (seated(t).length >= t.max) throw new Error('That table is full.');
	if (s.stack <= 0) throw new Error('You have no chips. Visit the Bank window first.');
	const w = watching(room, i);
	if (w) w.watchers = w.watchers.filter((j) => j !== i);
	t.g.seats[i] = s;
	t.since[i] = ++room.clock;
	if (t.G.joined) t.G.joined(t.g, i);
	say(room, `${s.name} sits down at ${t.title}.`);
}

// Leave now, or when the hand you're in is over.
export function leave(room, i) {
	const t = tableOf(room, i);
	if (!t) return 'floor';
	if (live(t) && heldBy(t, i)) {
		if (!t.leaving.includes(i)) t.leaving.push(i);
		return 'after';
	}
	standUp(room, t, i);
	return 'now';
}

export function stay(room, i) {
	const t = tableOf(room, i);
	if (t) t.leaving = t.leaving.filter((j) => j !== i);
}

function standUp(room, t, i) {
	const s = t.g.seats[i];
	t.g.seats[i] = null;
	delete t.since[i];
	t.leaving = t.leaving.filter((j) => j !== i);
	if (t.G.removed) t.G.removed(t.g, i);
	if (s) say(room, `${s.name} leaves ${t.title}.`);
	// A duel ends when either player leaves: the other one stands up too, and the table closes.
	if (t.duel) {
		for (const j of seated(t)) {
			t.g.seats[j] = null;
			delete t.since[j];
		}
		room.tables = room.tables.filter((x) => x !== t);
	}
}

export function watch(room, i, id) {
	const t = table(room, id);
	if (!t) throw new Error('That table is gone.');
	if (tableOf(room, i)) throw new Error('Leave your table first.');
	const w = watching(room, i);
	if (w) w.watchers = w.watchers.filter((j) => j !== i);
	t.watchers.push(i);
}

export function stopWatching(room, i) {
	const w = watching(room, i);
	if (w) w.watchers = w.watchers.filter((j) => j !== i);
}

// Stands up whoever asked to leave once their hand is over, and closes empty duel tables.
// Call after anything that may have ended a hand.
export function tidy(room, now = Date.now()) {
	B.settleRound(room);
	for (const t of room.tables.slice()) {
		if (live(t)) continue;
		for (const i of t.leaving.slice()) if (room.tables.includes(t)) standUp(room, t, i);
		if (t.duel && room.tables.includes(t) && seated(t).length < 2) {
			const [i] = seated(t);
			if (i != null) standUp(room, t, i);
			else room.tables = room.tables.filter((x) => x !== t);
		}
		if (room.lastCall && t.last === 'playing') t.last = 'done';
	}
	room.tables.forEach((t) => (t.watchers = t.watchers.filter((i) => room.seats[i])));
	if (room.lastCall && !room.ended) {
		const idle = room.tables.every((t) => !live(t));
		const done = room.tables.every((t) => t.last === 'done' || (t.last === 'one' && !canDealAt(room, t)));
		if (idle && (done || now - room.lastCall.at >= LAST_CALL_MS)) finishNight(room);
	}
}

// ---------- heads-up challenges ----------

export function challenge(room, from, to, game) {
	if (room.ended || room.lastCall) throw new Error('The night is ending.');
	const a = room.seats[from];
	const b = room.seats[to];
	if (!a || !b || from === to) throw new Error('Pick another player.');
	if (!b.connected) throw new Error(`${b.name} is away.`);
	if (!gameOf(game)) throw new Error('Pick a game.');
	if (a.stack <= 0) throw new Error('You have no chips to play with.');
	room.challenges = room.challenges.filter((c) => !(c.from === from && c.to === to));
	const c = { id: room.nextId++, from, to, game };
	room.challenges.push(c);
	say(room, `${a.name} challenges ${b.name} to ${gameOf(game).title}.`);
	return c.id;
}

export function answer(room, i, id, yes, now = Date.now()) {
	const c = room.challenges.find((x) => x.id === id && (x.to === i || (x.from === i && !yes)));
	if (!c) throw new Error('That challenge is gone.');
	room.challenges = room.challenges.filter((x) => x !== c);
	if (!yes) return null;
	const pair = [c.from, c.to];
	for (const j of pair) {
		const s = room.seats[j];
		if (!s || !s.connected) throw new Error('They walked away.');
		if (s.stack <= 0) throw new Error(`${s.name} has no chips.`);
		if (B.jailed(s, now)) throw new Error(`${s.name} is in jail.`);
		const t = tableOf(room, j);
		if (t && live(t) && heldBy(t, j)) throw new Error(`${s.name} is in a hand. Try again when it's over.`);
	}
	if (room.tables.filter((t) => t.duel).length >= DUEL_TABLES) throw new Error('Every heads-up table is taken.');
	for (const j of pair) {
		const t = tableOf(room, j);
		if (t) leave(room, j);
	}
	const t = openTable(room, c.game, { max: 2, duel: pair });
	for (const j of pair) sit(room, j, t.id, now);
	room.challenges = room.challenges.filter((x) => !pair.includes(x.from) && !pair.includes(x.to));
	return t.id;
}

// ---------- dealing ----------

function canDealAt(room, t) {
	if (room.ended || live(t)) return false;
	if (room.lastCall && t.last !== 'one') return false;
	return t.G.canDeal(t.g);
}

// Starts the next hand or dice round at a table. by: the seat pressing Deal (leave it out for
// the host's autodeal, tests and the simulator).
export function deal(room, id, by) {
	const t = table(room, id);
	if (!t) throw new Error('That table is gone.');
	if (room.ended) throw new Error('The night is over.');
	if (by != null && by !== dealer(t)) throw new Error('Only the dealer can deal.');
	if (room.lastCall && t.last !== 'one') throw new Error("Last call: this table's last hand is played.");
	B.settleRound(room);
	B.markRound(room, seated(t));
	t.G.deal(t.g);
	if (room.lastCall) t.last = 'playing';
}

export function setAutoDeal(room, i, on) {
	const t = tableOf(room, i);
	if (!t || dealer(t) !== i) throw new Error('Only the dealer sets autodeal.');
	t.autoDeal = !!on;
}

export function autoDealReady(room, t) {
	return t.autoDeal && canDealAt(room, t) && t.G.autoDealReady(t.g);
}

// ---------- the end of the night ----------

// Last call: every table plays one more hand (the one going on counts), then the night ends.
export function endNight(room, now = Date.now()) {
	if (room.ended || room.lastCall) return;
	room.lastCall = { at: now };
	room.challenges = [];
	for (const t of room.tables) t.last = live(t) ? 'playing' : 'one';
	say(room, '— Last call —');
	tidy(room, now);
}

function finishNight(room) {
	room.ended = true;
	room.lastCall = null;
	for (const t of room.tables.slice()) {
		for (const i of seated(t)) if (room.tables.includes(t)) standUp(room, t, i);
		t.watchers = [];
		t.last = null;
	}
	say(room, '— The night is over —');
}

export function resumeNight(room) {
	room.ended = false;
	room.lastCall = null;
	for (const t of room.tables) t.last = null;
	say(room, '— Back to the tables —');
}

// ---------- standings ----------

// What a seat is up or down on the night: chips (counting what's in play) minus the start stack,
// minus what they owe, plus what others owe them.
export function net(room, i) {
	const s = room.seats[i];
	if (!s) return 0;
	return s.stack + inPlay(room, i) - s.buyins * room.startStack - B.owes(room, i) + B.owedTo(room, i);
}

export function standings(room) {
	return room.seats
		.map((s, i) => s && { seat: i, name: s.name, stack: s.stack, loaned: B.loaned(s), owes: B.owes(room, i), net: net(room, i), connected: s.connected })
		.filter(Boolean)
		.sort((a, b) => b.net - a.net);
}

// ---------- requests ----------

export function action(room, i, msg) {
	if (!room.seats[i]) throw new Error('No such seat.');
	const t = tableOf(room, i);
	if (!t || (msg.table != null && msg.table !== t.id)) throw new Error("You're not at that table any more.");
	t.G.action(t.g, i, msg);
}

// The broke menu is at the Bank window: you walk there from the floor.
function onFloor(room, i) {
	if (tableOf(room, i)) throw new Error('Leave the table and walk to the Bank window first.');
}

// Everything a seat can ask for, from a browser, a bot or the host's own page. False if unknown.
export function request(room, seat, msg, now = Date.now()) {
	const t = msg && msg.t;
	if (t === 'game') action(room, seat, msg);
	else if (t === 'sit') sit(room, seat, String(msg.table), now);
	else if (t === 'leave') leave(room, seat);
	else if (t === 'stay') stay(room, seat);
	else if (t === 'watch') watch(room, seat, String(msg.table));
	else if (t === 'unwatch') stopWatching(room, seat);
	else if (t === 'deal') {
		if (!tableOf(room, seat)) throw new Error("You're not at a table.");
		deal(room, tableOf(room, seat).id, seat);
	}
	else if (t === 'autodeal') setAutoDeal(room, seat, !!msg.on);
	else if (t === 'challenge') challenge(room, seat, Number(msg.to), String(msg.game));
	else if (t === 'answer') answer(room, seat, Number(msg.id), !!msg.yes, now);
	else if (t === 'bank') (onFloor(room, seat), B.bankLoan(room, seat, msg.amount, now));
	else if (t === 'gamble') (onFloor(room, seat), B.bankGamble(room, seat, msg.amount, msg.tier, now));
	else if (t === 'ask') (onFloor(room, seat), B.askTable(room, seat, msg.amount, now));
	else if (t === 'unask') B.clearRequest(room, seat);
	else if (t === 'offer') B.makeOffer(room, seat, Number(msg.to), msg.gamble != null ? { amount: msg.amount, gamble: msg.gamble } : { amount: msg.amount, rate: msg.rate });
	else if (t === 'withdraw') B.withdrawOffer(room, seat, Number(msg.id));
	else if (t === 'accept') (onFloor(room, seat), B.acceptOffer(room, seat, Number(msg.id), now));
	else if (t === 'pay') B.payEarly(room, seat);
	else if (t === 'crime') (onFloor(room, seat), B.tryCrime(room, seat, now));
	else if (t === 'garnish' && seat === room.host) room.bank.settings.garnish = Math.max(0, Math.min(0.25, Number(msg.value) || 0));
	else if (t === 'end' && seat === room.host) endNight(room, now);
	else if (t === 'resume' && seat === room.host) resumeNight(room);
	else return false;
	tidy(room, now);
	return true;
}

// ---------- views ----------

// What the floor shows about a table: stakes, who sits and watches, the pot, the heat.
function tableSummary(room, t) {
	const v = t.G.viewFor(t.g, -1);
	let pot = 0;
	let allIn = false;
	let stakes = '';
	let toAct = -1; // whose move it is, so the floor can show them thinking
	if (t.G.name === 'dice') {
		const r = v.round;
		if (r && r.phase === 'roll') toAct = r.shooter;
		if (r && r.phase !== 'done') {
			pot = r.line + r.fades.reduce((a, f) => a + f.amount, 0);
			allIn = r.line > 0 && v.seats[r.shooter] && v.seats[r.shooter].stack === 0;
		}
		stakes = `min ${v.minBet}`;
	} else {
		const h = v.hand;
		if (h && h.phase !== 'done') {
			toAct = h.toAct;
			pot = h.pot;
			allIn = v.seats.some((s) => s && s.inHand && !s.folded && s.allIn);
		}
		stakes = v.variant === 'stud' ? `ante 5 · bring-in ${v.sb}` : `blinds ${v.sb}/${v.bb}`;
	}
	return {
		id: t.id,
		game: t.game,
		title: t.title,
		stakes,
		max: t.max,
		seated: seated(t),
		watchers: t.watchers.slice(),
		dealer: dealer(t),
		live: live(t),
		pot,
		hot: pot >= HOT_POT,
		allIn,
		toAct,
		duel: t.duel,
		last: t.last,
	};
}

// What one seat sees: the floor, plus the table it sits at or watches.
export function viewFor(room, viewer, now = Date.now()) {
	const st = standings(room);
	const at = tableOf(room, viewer);
	const watch = at ? null : watching(room, viewer);
	const t = at || watch;
	const view = {
		you: viewer,
		host: room.host,
		at: at ? at.id : null,
		watching: watch ? watch.id : null,
		tables: room.tables.map((x) => tableSummary(room, x)),
		players: room.seats.map((s, i) => {
			if (!s) return null;
			const x = tableOf(room, i);
			const w = x ? null : watching(room, i);
			return {
				name: s.name,
				look: s.look,
				stack: s.stack,
				loaned: B.loaned(s),
				connected: s.connected,
				bot: String(s.id).startsWith('bot:'),
				at: x ? x.id : null,
				watching: w ? w.id : null,
				jailMs: B.jailed(s, now) ? s.jailUntil - now : 0,
			};
		}),
		challenges: room.challenges.filter((c) => c.from === viewer || c.to === viewer).map((c) => ({ ...c })),
		games: GAMES.map((x) => ({ name: x.name, title: x.title })),
		leader: st.length > 1 && st[0].net > st[1].net ? st[0].seat : -1,
		standings: st,
		lastCall: !!room.lastCall,
		ended: room.ended,
		stats: room.stats,
		startStack: room.startStack,
		bank: B.bankView(room, viewer, now),
		seats: [],
		legal: null,
	};
	if (t) {
		Object.assign(view, t.G.viewFor(t.g, viewer), { you: viewer, game: t.game, dealLabel: t.G.dealLabel });
		const d = dealer(t);
		view.table = {
			...tableSummary(room, t),
			autoDeal: t.autoDeal,
			canDeal: !!at && d === viewer && canDealAt(room, t),
			leaving: t.leaving.includes(viewer),
			leavingAll: t.leaving.slice(),
		};
	}
	return view;
}
