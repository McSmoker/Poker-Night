// A casino room: one set of seats and chip stacks shared by every game.
// Players only play each other, never the house. Chips carry over when the game switches.
// No DOM, no network.
//
// Underdog's Call: the player furthest behind picks the next game (the host picks while
// nobody is behind), and may call one Double Round per game: every blind, ante, bring-in
// and minimum line bet doubles for one hand or dice round.
//
// There are no rebuys: a player at 0 borrows, gambles with the bank or tries crime (bank.js).
import { pokerGame } from './poker.js';
import { studGame } from './stud.js';
import { diceGame } from './dice.js';
import * as B from './bank.js';

export const GAMES = [pokerGame, diceGame, studGame];

export function newRoom(opts = {}) {
	const room = {
		seats: Array(opts.maxSeats ?? 8).fill(null),
		log: [],
		startStack: opts.startStack ?? 1000,
		games: {},
		current: null,
		host: opts.host ?? 0, // the host's seat: picks the game while there's no underdog
		stats: { biggestPot: null, hotStreak: null },
		double: { next: false, used: false },
		ended: false,
	};
	B.initBank(room, opts);
	for (const G of GAMES) room.games[G.name] = G.create(room);
	room.current = opts.game ?? GAMES[0].name;
	active(room).G.enter(room.games[room.current]);
	return room;
}

export function active(room) {
	const G = GAMES.find((x) => x.name === room.current);
	return { G, g: room.games[G.name] };
}

function say(room, text) {
	room.log.push(text);
	if (room.log.length > 60) room.log.splice(0, room.log.length - 60);
}

const isLive = (room) => {
	const { G, g } = active(room);
	return G.live(g);
};

// Seats a player, or gives a disconnected player their seat back by name.
export function addPlayer(room, id, rawName) {
	const name = String(rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
	const key = name.toLowerCase();
	const back = room.seats.findIndex((s) => s && !s.connected && s.name.toLowerCase() === key);
	if (back >= 0) {
		room.seats[back].id = id;
		room.seats[back].connected = true;
		say(room, `${name} is back.`);
		return back;
	}
	if (room.seats.some((s) => s && s.name.toLowerCase() === key)) throw new Error('That name is taken in this room. If it was you, wait a few seconds and join again.');
	const i = room.seats.indexOf(null);
	if (i < 0) throw new Error('The room is full.');
	room.seats[i] = { id, name, stack: room.startStack, connected: true, sittingOut: false, buyins: 1, loan: null, debts: [], jailUntil: 0 };
	for (const G of GAMES) if (G.joined) G.joined(room.games[G.name], i);
	say(room, `${name} sits down.`);
	return i;
}

export function disconnect(room, i) {
	const s = room.seats[i];
	if (!s || !s.connected) return;
	const { G, g } = active(room);
	s.connected = false;
	G.leave(g, i); // logs, plays a default move if it was their turn
}

// Frees the seat of someone who left, between hands only.
export function removeSeat(room, i) {
	const s = room.seats[i];
	if (!s || s.connected) return false;
	const { G, g } = active(room);
	if (G.busy(g, i)) return false;
	for (const X of GAMES) if (X.removed) X.removed(room.games[X.name], i);
	B.clearRequest(room, i);
	room.bank.offers = room.bank.offers.filter((o) => o.from !== i);
	room.seats[i] = null;
	return true;
}

export function setSittingOut(room, i, out) {
	const s = room.seats[i];
	if (!s) return;
	s.sittingOut = !!out;
	const { G, g } = active(room);
	if (out && G.sittingOut) G.sittingOut(g, i);
	say(room, out ? `${s.name} sits out.` : `${s.name} is back in.`);
}

// ---------- standings and Underdog's Call ----------

// What a seat is up or down on the night: chips (counting what's in play) minus the start stack,
// minus what they owe, plus what others owe them.
export function net(room, i) {
	const s = room.seats[i];
	if (!s) return 0;
	const { G, g } = active(room);
	return s.stack + (G.inPlay ? G.inPlay(g, i) : 0) - s.buyins * room.startStack - B.owes(room, i) + B.owedTo(room, i);
}

// The one player furthest behind, if anyone is behind on their own. -1 otherwise.
export function underdog(room) {
	const seats = room.seats.map((s, i) => i).filter((i) => room.seats[i]);
	if (seats.length < 2) return -1;
	const nets = seats.map((i) => net(room, i));
	const low = Math.min(...nets);
	if (low === Math.max(...nets) || nets.filter((x) => x === low).length > 1) return -1;
	const i = seats[nets.indexOf(low)];
	return room.seats[i].connected ? i : -1;
}

// Who picks the game: the underdog, or the host while there isn't one.
export function picker(room) {
	const u = underdog(room);
	return u >= 0 ? u : room.host;
}

// by: the seat asking; leave it out to switch regardless (tests, the host's own code).
export function switchGame(room, name, by) {
	if (name === room.current) return;
	const next = GAMES.find((x) => x.name === name);
	if (!next) throw new Error('Unknown game.');
	if (by != null && by !== picker(room)) throw new Error('Only the underdog picks the game.');
	if (isLive(room)) throw new Error('Finish this hand first.');
	const { G, g } = active(room);
	G.exit(g);
	room.current = name;
	next.enter(room.games[name]);
	room.double = { next: false, used: false };
	say(room, `— Now playing ${next.title}${by != null && by !== room.host ? `, picked by ${room.seats[by].name}` : ''} —`);
}

export function callDouble(room, i) {
	if (i !== underdog(room)) throw new Error('Only the underdog can call a Double Round.');
	if (room.double.used || room.double.next) throw new Error('The Double Round for this game is already called.');
	room.double.next = true;
	say(room, `${room.seats[i].name} calls a Double Round! The next ${isLive(room) ? 'one' : 'deal'} plays for double.`);
}

// Call after anything that may have ended a hand: loans, debts and wins get counted.
export const settle = (room) => B.settleRound(room);

// Starts the next hand or dice round, doubled if the underdog called it.
export function deal(room) {
	if (room.ended) throw new Error('The night is over.');
	const { G, g } = active(room);
	B.settleRound(room);
	g.mult = room.double.next ? 2 : 1;
	B.markRound(room);
	try {
		G.deal(g);
	} catch (e) {
		g.mult = 1;
		throw e;
	}
	if (room.double.next) room.double = { next: false, used: true };
}

export function endNight(room) {
	if (isLive(room)) throw new Error('Finish this hand first.');
	room.ended = true;
	say(room, '— The night is over —');
}

export function resumeNight(room) {
	room.ended = false;
	say(room, '— Back to the tables —');
}

export function standings(room) {
	return room.seats
		.map((s, i) => s && { seat: i, name: s.name, stack: s.stack, loaned: B.loaned(s), owes: B.owes(room, i), net: net(room, i), connected: s.connected })
		.filter(Boolean)
		.sort((a, b) => b.net - a.net);
}

export function action(room, i, msg) {
	if (!room.seats[i]) throw new Error('No such seat.');
	if (msg.game !== room.current) throw new Error('That game is not on any more.');
	const { G, g } = active(room);
	G.action(g, i, msg);
}

// Everything a seat can ask for, from a browser, a bot or the host's own page. False if unknown.
export function request(room, seat, msg, now = Date.now()) {
	const t = msg && msg.t;
	if (t === 'game') action(room, seat, msg);
	else if (t === 'switch') switchGame(room, String(msg.game), seat);
	else if (t === 'double') callDouble(room, seat);
	else if (t === 'sitout') setSittingOut(room, seat, !!msg.out);
	else if (t === 'bank') B.bankLoan(room, seat, msg.amount, now);
	else if (t === 'gamble') B.bankGamble(room, seat, msg.amount, msg.tier, now);
	else if (t === 'ask') B.askTable(room, seat, msg.amount, now);
	else if (t === 'unask') B.clearRequest(room, seat);
	else if (t === 'offer') B.makeOffer(room, seat, Number(msg.to), msg.gamble != null ? { amount: msg.amount, gamble: msg.gamble } : { amount: msg.amount, rate: msg.rate });
	else if (t === 'withdraw') B.withdrawOffer(room, seat, Number(msg.id));
	else if (t === 'accept') B.acceptOffer(room, seat, Number(msg.id), now);
	else if (t === 'pay') B.payEarly(room, seat);
	else if (t === 'crime') B.tryCrime(room, seat, now);
	else if (t === 'garnish' && seat === room.host) room.bank.settings.garnish = Math.max(0, Math.min(0.25, Number(msg.value) || 0));
	else return false;
	return true;
}

// What one seat sees: the room around it plus the current game's own view.
export function viewFor(room, viewer, now = Date.now()) {
	const { G, g } = active(room);
	const live = G.live(g);
	const u = underdog(room);
	const st = standings(room);
	return {
		...G.viewFor(g, viewer),
		game: G.name,
		live,
		dealLabel: G.dealLabel,
		games: GAMES.map((x) => ({ name: x.name, title: x.title })),
		picker: picker(room),
		canSwitch: !live && !room.ended && viewer === picker(room),
		canDeal: !room.ended && G.canDeal(g),
		underdog: u,
		leader: st.length > 1 && st[0].net > st[1].net ? st[0].seat : -1,
		standings: st,
		double: {
			on: live && g.mult > 1,
			next: room.double.next,
			used: room.double.used,
			canCall: viewer === u && !room.double.used && !room.double.next,
		},
		ended: room.ended,
		stats: room.stats,
		startStack: room.startStack,
		bank: B.bankView(room, viewer, now),
	};
}
