// The casino floor: one set of players and chip stacks, and several game tables running at once.
// Players only play each other, never the house. Your stack walks with you between tables, and
// you sit at one table at a time. No DOM, no network.
//
// Every table keeps its own seats array, indexed like `room.seats`: `t.g.seats[i]` is the same
// player object as `room.seats[i]` while player i sits there, and null otherwise. So seat numbers
// mean the same thing everywhere: in the games, the bank, the views and the bots.
//
// - Every table has a dealer (an intern) who deals by itself: the first hand soon after two
//   players sit, then each next one after a short pause. The poker button still moves every hand.
// - Stakes are the whole casino's and go by the clock: one step every STEP_MS after the first hand
//   with a person in it (hands with only bots don't start the clock), up to ×10. Last call deals
//   one high-roller hand at ×20. A table plays a step lower while fewer than two of the players
//   there could pay them.
// - The community chest: court fines go into it, and it pays out on the same clock and at the end
//   of the night, the most to whoever is last.
// - Leaving in the middle of a hand stands you up when the hand is over.
// - Watching from the rail: you see the table as a player would, without any face-down cards.
// - Challenge: a coin flip between two players, on the spot. The challenger sets the stake.
// - Last call: every table plays one more hand, then the night is over.
//
// There are no rebuys: a player at 0 asks the room for a loan at the Bank window (bank.js).
// Anyone with empty pockets can do crime there. A Don with a gun can end the night with one shot:
// every hand stops and its chips go back, the night is over, and the floor sees the front page.
import { pokerGame, recordPot } from './poker.js';
import { studGame } from './stud.js';
import { diceGame } from './dice.js';
import { drawGame } from './draw.js';
import { blackjackGame } from './blackjack.js';
import * as B from './bank.js';
import * as Bar from './bar.js';
import { LOOKS, INTERNS } from './art-data.js';

// Every game the room knows. Hold'em is off the floor (FLOOR) but its rules stay for tests and later.
export const GAMES = [pokerGame, studGame, drawGame, blackjackGame, diceGame];
export const FLOOR = ['stud', 'draw', 'bj', 'dice'];
export const TABLE_SEATS = 8;
export const FIRST_DEAL_MS = 1500; // the dealer starts the first hand this soon after two players sit
export const DEAL_PAUSE_MS = 5000; // and pauses this long between hands, to see who won
export const STAKES = [1, 2, 3, 5, 10, 20]; // stakes steps, as multiples of the table's base stakes
export const CLOCK_TOP = 4; // the clock stops at ×10; ×20 is only for the last call hand
export const STEP_MS = 30 * 60000; // the stakes step up (and the chest pays out) this often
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
		flips: [], // the last coin flips, newest last
		nextId: 1,
		clock: 0, // counts sit-downs, so "seated longest" is well defined
		lastCall: null, // { at } once the host ends the night
		ended: false,
		shot: null, // { by, on, byName, onName } when a shot ended the night
		level: 0, // the casino's stakes step, an index into STAKES
		clockAt: null, // when the first hand with a person in it was dealt: the stakes clock starts
		ticks: 0, // STEP_MS marks passed on the stakes clock
		mult: 1,
	};
	B.initBank(room, opts);
	for (const name of opts.tables ?? FLOOR) openTable(room, name, { id: name });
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
		id: opts.id ?? G.name,
		game: G.name,
		title: G.title,
		max: opts.max ?? G.max ?? TABLE_SEATS,
		G,
		g: G.create(room),
		since: {}, // seat -> when they sat down (room.clock)
		dealt: 0, // hands dealt here since someone sat down at an empty table
		level: 0, // the stakes step this table plays (the casino's, or lower if it can't pay them)
		leaving: [], // seats that stand up when this hand is over
		watchers: [],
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

// Chips seat i has riding on a hand right now, wherever it sits.
export function inPlay(room, i) {
	const t = tableOf(room, i);
	return t && t.G.inPlay ? t.G.inPlay(t.g, i) : 0;
}

// Chips seat i put into the hand at its table, live or just over (until the next deal).
export function putIn(room, i) {
	const t = tableOf(room, i);
	return t && t.G.putIn ? t.G.putIn(t.g, i) : 0;
}

// The part of that someone else matched (a dice bet is cut to what was covered already).
export function calledIn(room, i) {
	const t = tableOf(room, i);
	if (!t) return 0;
	return t.G.called ? t.G.called(t.g, i) : putIn(room, i);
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
	B.forgetSeat(room, i);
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
	if (s.dead) throw new Error("You're dead.");
	if (B.jailed(s, now)) throw new Error("You're in jail.");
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
	if (!seated(t).length) setLevel(t, room.level); // an empty table plays the casino's stakes
	t.dealt = seated(t).length ? t.dealt : 0;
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

// Settles finished hands with the bank, then pays out the bounties on anyone who lost their last chip.
function settle(room, now = Date.now()) {
	for (const b of Bar.collect(room, B.settleRound(room, now), tableOf)) B.noteNews(room, { kind: 'bounty', seat: b.by, on: b.on, amount: b.amount });
}

// A cheat caught at table t: jail, a fine of twice the card's price, and they stand up when the
// hand is over. The floor hears it.
const jailer = (room, t, now) => (i, card) => {
	const s = room.seats[i];
	const amount = 2 * Bar.priceOf(room, card);
	const ms = B.sentence(room) + B.shortMs(room, B.fine(room, i, amount, 'law').short);
	s.jailUntil = now + ms;
	if (!t.leaving.includes(i)) t.leaving.push(i);
	say(room, `${s.name} is caught cheating at ${t.title}: a ${amount} fine and ${B.duration(ms)} in jail.`);
	B.noteNews(room, { kind: 'cheat', seat: i, card, table: t.title, ms, fine: amount });
};

// Stands up whoever asked to leave once their hand is over, and fits the stakes to who's left.
// Call after anything that may have ended a hand.
export function tidy(room, now = Date.now()) {
	settle(room, now);
	for (const t of room.tables) {
		if (live(t)) continue;
		for (const i of t.leaving.slice()) standUp(room, t, i);
		fitStakes(room, t);
		if (room.lastCall && t.last === 'playing') t.last = 'done';
	}
	room.tables.forEach((t) => (t.watchers = t.watchers.filter((i) => room.seats[i])));
	if (room.lastCall && !room.ended) {
		const idle = room.tables.every((t) => !live(t));
		const done = room.tables.every((t) => t.last === 'done' || (t.last === 'one' && !canDealAt(room, t)));
		if (idle && (done || now - room.lastCall.at >= LAST_CALL_MS)) finishNight(room, now);
	}
}

// ---------- coin flips ----------

// A challenge is a coin flip for a stake the challenger sets. If the other player accepts, the coin
// flips on the spot and the winner takes both stakes. Nobody changes tables.
export function challenge(room, from, to, stake) {
	if (room.ended || room.lastCall) throw new Error('The night is ending.');
	const a = room.seats[from];
	const b = room.seats[to];
	if (!a || !b || from === to || a.dead || b.dead) throw new Error('Pick another player.');
	if (!b.connected) throw new Error(`${b.name} is away.`);
	const n = Math.floor(Number(stake));
	if (!Number.isFinite(n) || n < 1) throw new Error('Pick a stake.');
	if (n > a.stack - B.dirty(a)) throw new Error(B.dirty(a) ? `Dirty chips only wash in a pot: you have ${a.stack - B.dirty(a)} clean to put up.` : `You have ${a.stack} to put up.`);
	room.challenges = room.challenges.filter((c) => !(c.from === from && c.to === to));
	const c = { id: room.nextId++, from, to, stake: n };
	room.challenges.push(c);
	say(room, `${a.name} challenges ${b.name} to a coin flip for ${n}.`);
	return c.id;
}

export function answer(room, i, id, yes, now = Date.now()) {
	const c = room.challenges.find((x) => x.id === id && (x.to === i || (x.from === i && !yes)));
	if (!c) throw new Error('That challenge is gone.');
	room.challenges = room.challenges.filter((x) => x !== c);
	if (!yes) {
		if (c.to === i) say(room, `${room.seats[i].name} turns down the coin flip.`);
		return null;
	}
	const pair = [c.from, c.to];
	for (const j of pair) {
		const s = room.seats[j];
		if (!s || !s.connected) throw new Error('They walked away.');
		if (s.stack - B.dirty(s) < c.stake) throw new Error(`${s.name} doesn't have ${c.stake} clean on hand any more.`);
	}
	// Counted like a hand: a loss uses up loaned chips, a win pays debts. A seat in a hand
	// right now is settled with that hand.
	for (const j of pair) if (room.seats[j].mark == null) room.seats[j].mark = room.seats[j].stack;
	const winner = room.rand(2) ? c.from : c.to;
	const loser = winner === c.from ? c.to : c.from;
	room.seats[loser].stack -= c.stake;
	room.seats[winner].stack += c.stake;
	const flip = { id: c.id, a: c.from, b: c.to, stake: c.stake, winner, at: now };
	room.flips.push(flip);
	if (room.flips.length > 20) room.flips.shift();
	recordPot(room.stats, 2 * c.stake, room.seats[winner].name, 'Coin flip');
	say(room, `The coin flips for ${room.seats[winner].name}: they win ${c.stake} from ${room.seats[loser].name}.`);
	return flip;
}

// ---------- dealing ----------

function canDealAt(room, t) {
	if (room.ended || live(t)) return false;
	if (room.lastCall && t.last !== 'one') return false;
	return t.G.canDeal(t.g);
}

// Starts the next hand or dice round at a table. The dealer does this on their own (dealIn says
// when); tests and the simulator call it directly.
export function deal(room, id, now = Date.now()) {
	const t = table(room, id);
	if (!t) throw new Error('That table is gone.');
	if (room.ended) throw new Error('The night is over.');
	if (room.lastCall && t.last !== 'one') throw new Error("Last call: this table's last hand is played.");
	settle(room, now);
	if (room.clockAt == null && seated(t).some((i) => !String(room.seats[i].id).startsWith('bot:'))) room.clockAt = now;
	tick(room, now, t);
	fitStakes(room, t, false);
	B.markRound(room, seated(t));
	t.G.deal(t.g);
	t.dealt++;
	if (room.lastCall) t.last = 'playing';
}

// The stakes clock: every STEP_MS the stakes go up a step all over the floor (up to CLOCK_TOP)
// and the community chest pays out. `quiet` is a table the caller fits itself.
export function tick(room, now = Date.now(), quiet = null) {
	if (room.clockAt == null || room.ended) return;
	const marks = Math.floor((now - room.clockAt) / STEP_MS);
	let up = false;
	while (room.ticks < marks) {
		room.ticks++;
		if (!room.lastCall && room.level < CLOCK_TOP) {
			room.level++;
			room.mult = STAKES[room.level];
			say(room, `The stakes go up all over the floor: ×${room.mult}.`);
			up = true;
		}
		payChest(room, now);
	}
	if (up) for (const x of room.tables) if (!live(x)) fitStakes(room, x, x !== quiet);
}

// When the stakes clock next ticks, or 0 if it hasn't started.
export const nextTick = (room) => (room.clockAt == null || room.ended ? 0 : room.clockAt + (room.ticks + 1) * STEP_MS);

// ---------- the community chest ----------

// Shares out the chest among the living, by rank from the bottom: last place gets N parts, the
// next N−1, … first place 1. The shooter (in jail for good) gets nothing. Paid as clean cash; rounding goes to last place.
export function payChest(room, now = Date.now()) {
	const pot = room.bank.chest || 0;
	if (!pot) return [];
	const who = standings(room)
		.filter((p) => !p.dead && !(room.seats[p.seat].jailUntil - now > B.FOREVER_MS / 2))
		.reverse(); // last place first
	if (!who.length) return [];
	const n = who.length;
	const parts = (n * (n + 1)) / 2;
	const paid = who.map((p, k) => [p.seat, Math.floor((pot * (n - k)) / parts)]);
	paid[0][1] += pot - paid.reduce((t, [, a]) => t + a, 0); // the rounding goes to last place too
	for (const [i, a] of paid) if (a > 0) B.payOut(room, i, a);
	room.bank.chest = 0;
	say(room, `The community chest pays out: ${paid.filter(([, a]) => a > 0).map(([i, a]) => `${a} to ${room.seats[i].name}`).join(', ')}.`);
	return paid.filter(([, a]) => a > 0);
}

// How long until the dealer deals at t, or -1 if they can't: a quick first hand, then a pause.
export function dealIn(room, t) {
	if (!canDealAt(room, t)) return -1;
	return t.dealt ? DEAL_PAUSE_MS : FIRST_DEAL_MS;
}

function setLevel(t, level) {
	t.level = level;
	t.g.mult = STAKES[level];
}

// Players at t who could pay the stakes at a step (the big blind, or the dice minimum).
function payers(t, level) {
	const need = t.G.bigBet(t.g) / t.g.mult * STAKES[level];
	return seated(t).filter((i) => t.g.seats[i].connected && t.g.seats[i].stack >= need).length;
}

// The casino's stakes, or a step lower until at least two of the players at t can pay them.
function fitStakes(room, t, tell = true) {
	if (live(t)) return;
	let level = room.level;
	if (seated(t).length) while (level > 0 && payers(t, level) < 2) level--;
	if (level === t.level) return;
	const up = level > t.level;
	setLevel(t, level);
	if (tell && seated(t).length) say(room, `The stakes at ${t.title} ${up ? 'go up' : 'come back down'}: ${t.G.stakes(t.g)}.`);
}

// ---------- the end of the night ----------

// Last call: every table plays one more hand (the one going on counts), then the night ends.
export function endNight(room, now = Date.now()) {
	if (room.ended || room.lastCall) return;
	room.lastCall = { at: now };
	room.challenges = [];
	room.level = STAKES.length - 1;
	room.mult = STAKES[room.level];
	say(room, `High rollers: ×${room.mult} for the last hand.`);
	for (const t of room.tables) t.last = live(t) ? 'playing' : 'one';
	say(room, '— Last call —');
	tidy(room, now);
}

function finishNight(room, now = Date.now()) {
	payChest(room, now);
	room.ended = true;
	room.lastCall = null;
	Bar.returnBounties(room);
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
	room.shot = null;
	room.level = Math.min(CLOCK_TOP, room.ticks);
	room.mult = STAKES[room.level];
	for (const t of room.tables) t.last = null;
	say(room, '— Back to the tables —');
}

// ---------- the gun ----------

// One shot ends the night. Every hand stops and its chips go back. The dead player's chips in hand
// go into the community chest (only their bank still counts); the shooter's bank is seized into
// the chest too, and they go to jail for good. Then the chest pays out to everyone else.
export function shoot(room, i, j, now = Date.now()) {
	const [s, o] = B.needShot(room, i, j, now);
	for (const t of room.tables) if (live(t) && t.G.abort) t.G.abort(t.g);
	room.bank.potJobs = [];
	settle(room, now);
	s.gun = false;
	s.jailUntil = now + B.FOREVER_MS;
	o.dead = true;
	const lost = B.seize(room, j, 'hand');
	const seized = B.seize(room, i, 'bank');
	room.shot = { by: i, on: j, byName: s.name, onName: o.name, at: now, lost, seized };
	say(room, `A shot rings out. ${s.name} shoots ${o.name}.`);
	B.noteNews(room, { kind: 'shot', seat: i, on: j });
	finishNight(room, now);
}

// ---------- standings ----------

// A seat's score: banked money plus clean chips (counting what's in play). Dirty and loaned chips
// count for nothing, and debts don't count either way: everyone starts at the start stack, and
// nobody goes below 0.
export function score(room, i) {
	const s = room.seats[i];
	if (!s) return 0;
	return Math.max(0, B.banked(s) + s.stack + inPlay(room, i) - (s.dirty || 0) - (s.loan ? s.loan.left : 0));
}

export function standings(room) {
	return room.seats
		.map((s, i) => s && { seat: i, name: s.name, stack: s.stack, loaned: B.loaned(s), dirty: B.dirty(s), banked: B.banked(s), owes: B.owes(room, i), score: score(room, i), connected: s.connected, dead: !!s.dead })
		.filter(Boolean)
		.sort((a, b) => b.score - a.score);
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

// The bar is on the floor too.
function atBar(room, i) {
	if (tableOf(room, i)) throw new Error('The bar is on the floor: leave the table first.');
}

// The table seat i plays at, checked against the one the message names.
function mine(room, i, msg) {
	const t = tableOf(room, i);
	if (!t || (msg.table != null && msg.table !== t.id)) throw new Error("You're not at that table any more.");
	return t;
}

// Everything a seat can ask for, from a browser, a bot or the host's own page. False if unknown.
export function request(room, seat, msg, now = Date.now()) {
	const t = msg && msg.t;
	if (t === 'game' && msg.move === 'loaded') {
		const x = mine(room, seat, msg);
		Bar.loaded(x, seat, room.rand, jailer(room, x, now));
	} else if (t === 'game') action(room, seat, msg);
	else if (t === 'sit') sit(room, seat, String(msg.table), now);
	else if (t === 'leave') leave(room, seat);
	else if (t === 'stay') stay(room, seat);
	else if (t === 'watch') watch(room, seat, String(msg.table));
	else if (t === 'unwatch') stopWatching(room, seat);
	else if (t === 'challenge') challenge(room, seat, Number(msg.to), msg.stake);
	else if (t === 'answer') answer(room, seat, Number(msg.id), !!msg.yes, now);
	else if (t === 'ask') (onFloor(room, seat), B.askTable(room, seat, msg.amount, now));
	else if (t === 'unask') B.clearRequest(room, seat);
	else if (t === 'decline') B.declineAsk(room, seat, Number(msg.to));
	else if (t === 'offer') B.makeOffer(room, seat, Number(msg.to), msg.gamble != null ? { amount: msg.amount, gamble: msg.gamble } : { amount: msg.amount, rate: msg.rate });
	else if (t === 'withdraw') B.withdrawOffer(room, seat, Number(msg.id));
	else if (t === 'accept') (onFloor(room, seat), B.acceptOffer(room, seat, Number(msg.id), now));
	else if (t === 'pay') B.payEarly(room, seat);
	else if (t === 'deposit') (onFloor(room, seat), B.deposit(room, seat, msg.amount));
	else if (t === 'withdraw-bank') (onFloor(room, seat), B.withdraw(room, seat, msg.amount));
	else if (t === 'crime') (onFloor(room, seat), B.crime(room, seat, String(msg.kind), msg.target, now));
	else if (t === 'gun') (atBar(room, seat), B.buyGun(room, seat, now));
	else if (t === 'shoot') (onFloor(room, seat), shoot(room, seat, Number(msg.on), now));
	else if (t === 'home' && String(room.seats[seat].id).startsWith('bot:')) (disconnect(room, seat), removeSeat(room, seat));
	else if (t === 'buy') (atBar(room, seat), Bar.buy(room, seat, String(msg.card), B.cash(room.seats[seat])));
	else if (t === 'bounty') (atBar(room, seat), Bar.placeBounty(room, seat, Number(msg.on), msg.amount, B.cash(room.seats[seat])));
	else if (t === 'sleeve') {
		const x = mine(room, seat, msg);
		Bar.sleeve(x, seat, Number(msg.card), room.rand, jailer(room, x, now));
	}
	else if (t === 'peek') Bar.peek(mine(room, seat, msg), seat, Number(msg.seat), room.rand);
	else if (t === 'mulligan') Bar.mulligan(mine(room, seat, msg), seat, Number(msg.card));
	else if (t === 'garnish' && seat === room.host) room.bank.settings.garnish = Math.max(0, Math.min(0.25, Number(msg.value) || 0));
	else if (t === 'end' && seat === room.host) endNight(room, now);
	else if (t === 'resume' && seat === room.host) resumeNight(room);
	else return false;
	tidy(room, now);
	return true;
}

// ---------- views ----------

// What the floor shows about a table: stakes, who sits and watches, the pot, the heat.
function tableSummary(room, t, now = Date.now()) {
	const v = t.G.viewFor(t.g, -1);
	let pot = 0;
	let allIn = false;
	let toAct = -1; // whose move it is, so the floor can show them thinking
	if (t.G.name === 'dice') {
		const r = v.round;
		if (r && r.phase === 'roll') toAct = r.shooter;
		if (r && r.phase !== 'done') {
			pot = r.line + r.fades.reduce((a, f) => a + f.amount, 0);
			allIn = r.line > 0 && v.seats[r.shooter] && v.seats[r.shooter].stack === 0;
		}
	} else {
		const h = v.hand;
		if (h && h.phase !== 'done') {
			toAct = h.toAct;
			pot = h.pot;
			allIn = v.seats.some((s) => s && s.inHand && !s.folded && s.allIn);
		}
	}
	const stakes = t.G.stakes(t.g);
	return {
		id: t.id,
		game: t.game,
		title: t.title,
		stakes,
		max: t.max,
		seated: seated(t),
		watchers: t.watchers.slice(),
		live: live(t),
		pot,
		hot: pot >= HOT_POT,
		allIn,
		toAct,
		level: t.level,
		levels: STAKES.length,
		nextStepMs: !room.lastCall && room.level < CLOCK_TOP && nextTick(room) ? Math.max(0, nextTick(room) - now) : 0,
		dealIn: dealIn(room, t),
		last: t.last,
	};
}

// The most wanted: whoever has the most XP (ties: nobody), for the poster on the floor wall.
function wanted(room) {
	let best = -1;
	let tie = false;
	room.seats.forEach((s, i) => {
		if (!s || !B.xpOf(s) || s.dead) return;
		if (best < 0 || B.xpOf(s) > B.xpOf(room.seats[best])) [best, tie] = [i, false];
		else if (B.xpOf(s) === B.xpOf(room.seats[best])) tie = true;
	});
	return tie ? -1 : best;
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
		tables: room.tables.map((x) => tableSummary(room, x, now)),
		players: room.seats.map((s, i) => {
			if (!s) return null;
			const x = tableOf(room, i);
			const w = x ? null : watching(room, i);
			return {
				name: s.name,
				look: s.look,
				stack: s.stack,
				loaned: B.loaned(s),
				owes: B.owes(room, i),
				connected: s.connected,
				bot: String(s.id).startsWith('bot:'),
				at: x ? x.id : null,
				watching: w ? w.id : null,
				jailMs: B.jailed(s, now) ? s.jailUntil - now : 0,
				bounty: Bar.bountyOn(room, i),
				dirty: B.dirty(s),
				dirtyIn: Math.max(0, (s.dirty || 0) - B.dirty(s)), // dirty chips riding on a hand
				banked: B.banked(s),
				xp: B.xpOf(s),
				level: B.levelOf(B.xpOf(s)),
				dead: !!s.dead,
			};
		}),
		challenges: room.challenges.filter((c) => c.from === viewer || c.to === viewer).map((c) => ({ ...c })),
		flips: room.flips.filter((f) => f.a === viewer || f.b === viewer).slice(-3).map((f) => ({ ...f })),
		leader: st.length > 1 && st[0].score > st[1].score ? st[0].seat : -1,
		chest: room.bank.chest || 0,
		wanted: wanted(room),
		shot: room.shot && { ...room.shot },
		heat: room.seats[viewer] ? Bar.heatOf(room.seats[viewer]) : 0,
		standings: st,
		lastCall: !!room.lastCall,
		ended: room.ended,
		stats: room.stats,
		startStack: room.startStack,
		bank: B.bankView(room, viewer, now),
		cards: room.seats[viewer] ? { ...Bar.cardsOf(room.seats[viewer]) } : null,
		bar: Bar.menu(room),
		carry: Bar.CARRY,
		bountyMin: Bar.bountyMin(room),
		news: (room.news || []).filter((n) => !n.only || n.only.includes(viewer)).map((n) => ({ ...n })),
		hustle: at ? Bar.hustleFor(at, viewer) : null,
		seats: [],
		legal: null,
	};
	if (t) {
		Object.assign(view, t.G.viewFor(t.g, viewer), { you: viewer, game: t.game });
		view.table = {
			...tableSummary(room, t, now),
			leaving: t.leaving.includes(viewer),
			leavingAll: t.leaving.slice(),
		};
	}
	return view;
}
