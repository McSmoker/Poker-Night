// Computer players for testing. A bot sees only what a player in its seat would see (the same
// view the host sends to a browser) and answers with the same messages a player sends.
// Bots wander: they pick a table, move on when it gets too small, and leave when they're broke
// or after a big win. One the host placed stays put until it's broke. No DOM, no network.
//
// Bots never take a choice away from a person: at dice they bet or pass only after every person
// who still may has done so. They follow people: they prefer a table where a person sits, filling
// it up to FILL players. A broke bot asks the room and waits until every person has answered.
import { bestHand, compareScore } from './poker.js';

// Each bot is played by the intern it's named after (see art/herdr-bases/interns).
export const BOT_NAMES = ['Bot Fox', 'Bot Panda', 'Bot Shiba', 'Bot Otter', 'Bot Koala', 'Bot Penguin', 'Bot Owl', 'Bot Capybara', 'Bot Frog', 'Bot Tiger'];
export const isBot = (seat) => !!seat && String(seat.id).startsWith('bot:');
export const FILL = 4; // bots fill a person's table up to this many players
export const BOT_ASK_MS = 20000; // with no people in the room, how long a broke bot waits for offers

// People (not bots, still connected) in the room other than seat `but`.
const people = (v, but = -1) => v.players.map((p, i) => (p && !p.bot && p.connected && i !== but ? i : -1)).filter((i) => i >= 0);

// How likely `mine` is to beat every live opponent, from random deals of the unseen cards.
// Hold'em: two hole cards each and a five-card board. Stud: seven cards each, some already showing.
export function equity(v, trials = 150, rnd = Math.random) {
	const me = v.seats[v.you];
	const stud = v.variant === 'stud';
	const board = (v.hand && v.hand.board) || [];
	const opps = v.seats.filter((s, i) => s && i !== v.you && s.inHand && !s.folded).slice(0, 4);
	if (!opps.length) return 1;
	const known = new Set([...me.hole, ...board, ...opps.flatMap((o) => o.hole.filter((c) => c != null))]);
	const deck = [];
	for (let c = 0; c < 52; c++) if (!known.has(c)) deck.push(c);
	let score = 0;
	let n = 0;
	for (let t = 0; t < trials; t++) {
		let k = deck.length;
		const draw = () => {
			const j = Math.floor(rnd() * k);
			const c = deck[j];
			deck[j] = deck[--k];
			deck[k] = c;
			return c;
		};
		const need = stud ? 7 - me.hole.length + opps.reduce((t2, o) => t2 + 7 - o.hole.filter((c) => c != null).length, 0) : 5 - board.length + 2 * opps.length;
		if (need > k) break;
		let mine, theirs;
		if (stud) {
			mine = [...me.hole];
			while (mine.length < 7) mine.push(draw());
			theirs = opps.map((o) => {
				const cs = o.hole.filter((c) => c != null);
				while (cs.length < 7) cs.push(draw());
				return cs;
			});
		} else {
			const b = [...board];
			while (b.length < 5) b.push(draw());
			mine = [...me.hole, ...b];
			theirs = opps.map(() => [draw(), draw(), ...b]);
		}
		const my = bestHand(mine).score;
		let result = 1;
		for (const cs of theirs) {
			const c = compareScore(my, bestHand(cs).score);
			if (c < 0) {
				result = 0;
				break;
			}
			if (c === 0) result = Math.min(result, 0.5);
		}
		score += result;
		n++;
	}
	return n ? score / n : 0.5;
}

function poker(v, rnd) {
	const L = v.legal;
	if (!L) return null;
	const e = equity(v, 150, rnd);
	const pot = v.hand.pot;
	const toCall = L.call || 0;
	const price = toCall / (pot + toCall || 1);
	const raiseTo = (share) => {
		if (!L.raise) return null;
		const want = v.hand.currentBet + Math.max(v.bb, Math.round(pot * share));
		return Math.max(L.raise.min, Math.min(L.raise.max, want));
	};
	const raise = (share) => ({ move: 'raise', amount: raiseTo(share) });
	if (L.raise && e > 0.75) return raise(0.5 + rnd() * 0.5);
	if (L.raise && e > 0.55 && rnd() < 0.35) return raise(0.5);
	if (L.raise && rnd() < 0.05) return raise(0.6); // the odd bluff
	if (L.check) return { move: 'check' };
	if (e >= price * 1.1 || (toCall <= v.bb && e > 0.25)) return { move: 'call' };
	return { move: 'fold' };
}

function dice(v, rnd, mem, now) {
	const L = v.legal;
	if (!L) return null;
	if (L.roll) return { move: 'roll' };
	// A person still deciding: wait for them, whether we bet against the shooter or are shooting.
	const r = v.round;
	const humanWaiting = r && r.waiting.some((j) => j !== v.you && v.players[j] && !v.players[j].bot);
	if ((L.close || L.pass) && humanWaiting) return null;
	// Shooting with some of the bet covered: give the others a while, then roll.
	if (L.close) {
		const key = v.roundNo;
		if (mem.closeRound !== key) {
			mem.closeRound = key;
			mem.closeAt = now + 12000;
		}
		return now >= mem.closeAt ? { move: 'close' } : null;
	}
	if (L.stake) return { move: 'stake', amount: Math.min(L.stake.max, L.stake.min * (1 + Math.floor(rnd() * 4))) };
	if (L.fade && rnd() < 0.7) return { move: 'fade', amount: Math.max(1, Math.min(L.fade.max, Math.round(L.fade.max * (0.3 + rnd() * 0.7)))) };
	if (L.pass) return { move: 'pass' };
	return null;
}

// A job, with whatever the bot has unlocked: half the time it picks the richest pocket it can
// reach, otherwise it brings a lookout if it has one.
function crime(v, rnd) {
	const me = v.bank.me;
	if (me.pick && me.pickable.length && rnd() < 0.5) {
		const to = me.pickable.reduce((a, b) => (v.players[b].stack > v.players[a].stack ? b : a));
		return { t: 'pick', to };
	}
	return me.lookout ? { t: 'crime', lookout: true } : { t: 'crime' };
}

// What to do at 0, with a loan, or when a friend asks for money. `mem` is the bot's own notes.
function money(v, rnd, mem, now) {
	const b = v.bank;
	if (!b || !b.me) return null;
	const me = b.me;
	if (me.broke && v.at) return null; // the broke menu is at the Bank window: leave the table first
	if (me.broke) {
		// Owing too much: nobody lends, so it's crime.
		if (me.overLimit) return crime(v, rnd);
		const offers = b.offers.filter((o) => o.to === v.you).sort((x, y) => x.owed / x.amount - y.owed / y.amount);
		if (offers.length && offers[0].owed / offers[0].amount < 1 + b.rate) return { t: 'accept', id: offers[0].id };
		if (!me.asking && mem.askedAt == null) {
			mem.askedAt = now;
			return { t: 'ask', amount: 200 + 100 * Math.floor(rnd() * 5) };
		}
		// Wait until every person in the room has offered or said No (forever, if need be).
		// With only bots around, give them a moment.
		const ask = b.requests.find((r) => r.seat === v.you);
		const folks = people(v, v.you);
		if (ask && folks.length) {
			const answered = (j) => ask.no.includes(j) || offers.some((o) => o.from === j);
			if (!folks.every(answered)) return null;
			// Everyone answered: a person's offer beats the bank, whatever it costs.
			const best = offers.find((o) => !v.players[o.from].bot);
			if (best) return { t: 'accept', id: best.id };
		} else if (mem.askedAt != null && now - mem.askedAt < BOT_ASK_MS) return null;
		mem.askedAt = null;
		const x = rnd();
		const amount = Math.min(b.bankMax, 300 + 100 * Math.floor(rnd() * 5));
		if (x < 0.4 || amount < 1) return crime(v, rnd);
		if (x < 0.6) return { t: 'gamble', amount, tier: Math.floor(rnd() * 3) };
		return { t: 'bank', amount };
	}
	mem.askedAt = null;
	if (me.loan && me.loan.kind === 'loan' && !me.busy && me.cash >= me.loan.owed * 1.5) return { t: 'pay' };
	for (const r of b.requests) {
		if (r.seat === v.you || b.offers.some((o) => o.from === v.you && o.to === r.seat)) continue;
		if (me.cash < 1500 || rnd() > 0.5) continue;
		const amount = Math.min(r.amount, Math.floor(me.cash / 3));
		if (rnd() < 0.3) return { t: 'offer', to: r.seat, amount, gamble: Math.floor(rnd() * 3) };
		return { t: 'offer', to: r.seat, amount, rate: (20 + 5 * Math.floor(rnd() * 5)) / 100 };
	}
	return null;
}

// Whether to get up from the table. mem.placed: the host sat it there.
function getUp(v, rnd, mem, now) {
	const t = v.table;
	if (!v.at || !t || t.leaving) return null;
	const me = v.players[v.you];
	if (v.bank && v.bank.me && v.bank.me.broke) return { t: 'leave' };
	if (mem.placed) return null;
	// A person sits at another table with room in their game: go and join them.
	const hasPerson = (x) => x.seated.some((i) => v.players[i] && !v.players[i].bot);
	if (!hasPerson(t) && v.tables.some((x) => x.id !== t.id && hasPerson(x) && x.seated.length < FILL && canPlay(x, me))) return { t: 'leave' };
	if (mem.sitWith != null && me.stack - mem.sitWith >= v.startStack) {
		mem.restUntil = now + 30000; // a big win: take it for a walk
		return { t: 'leave' };
	}
	if (t.seated.length < 2) {
		if (mem.aloneSince == null) mem.aloneSince = now;
		if (now - mem.aloneSince > 15000) return { t: 'leave' };
	} else mem.aloneSince = null;
	return null;
}

// Enough chips for a table's stakes (the dice minimum; a poker table takes any stack).
function canPlay(t, me) {
	const min = t.game === 'dice' ? Number(t.stakes.replace(/\D/g, '')) || 20 : 1;
	return me.stack >= min;
}

// On the floor with chips: a table where a person sits, up to FILL players; otherwise the busiest one.
function findTable(v, rnd, mem, now) {
	const me = v.players[v.you];
	if (v.at || v.lastCall || me.jailMs || me.stack <= 0) return null;
	if (mem.restUntil && now < mem.restUntil) return null;
	if (mem.floorSince == null) mem.floorSince = now;
	if (now - mem.floorSince < 2000) return null; // walking over
	const folks = (t) => t.seated.filter((i) => v.players[i] && !v.players[i].bot).length;
	// A person's table with FILL players is left to them.
	const open = v.tables.filter((t) => t.seated.length < t.max && canPlay(t, me) && !(folks(t) && t.seated.length >= FILL));
	if (!open.length) return null;
	// People draw bots; a game of three or four is best; a crowded table less so.
	const score = (t) => folks(t) * 10 + Math.min(t.seated.length, 3) - 2 * Math.max(0, t.seated.length - 3) + rnd() * 2;
	const pick = open.sort((a, b) => score(b) - score(a))[0];
	mem.floorSince = null;
	mem.aloneSince = null;
	mem.sitWith = me.stack;
	return { t: 'sit', table: pick.id };
}

// The bot's next message, or null to wait.
export function decide(v, { rnd = Math.random, mem = {}, now = Date.now() } = {}) {
	if (v.ended) return null;
	// A coin flip: take it if it's no more than half the stack.
	const c = (v.challenges || []).find((x) => x.to === v.you);
	if (c) return { t: 'answer', id: c.id, yes: v.players[v.you].stack >= 2 * c.stake && rnd() < 0.7 };
	const up = getUp(v, rnd, mem, now);
	if (up) return up;
	const m = money(v, rnd, mem, now);
	if (m) return m;
	if (v.at) {
		const move = v.game === 'dice' ? dice(v, rnd, mem, now) : poker(v, rnd);
		return move && { t: 'game', table: v.at, ...move };
	}
	return findTable(v, rnd, mem, now);
}
