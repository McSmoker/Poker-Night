// Computer players for testing. A bot sees only what a player in its seat would see (the same
// view the host sends to a browser) and answers with the same messages a player sends.
// Bots wander: they pick a table, move on when it gets too small, and leave when they're broke
// or after a big win. One the host placed stays put until it's broke. No DOM, no network.
//
// Bots never take a choice away from a person: at dice they bet or pass only after every person
// who still may has done so. They follow people: they prefer a table where a person sits, filling
// it up to FILL players. A broke bot asks the people in the room (never another bot) and waits up to
// a minute; then it turns to crime. Crimes with a victim only ever hit other bots, never a person,
// and never the gun. Bots never bank.
import { bestHand, compareScore } from './poker.js';

// Each bot is played by the intern it's named after (see art/herdr-bases/interns).
export const BOT_NAMES = ['Bot Fox', 'Bot Panda', 'Bot Shiba', 'Bot Otter', 'Bot Koala', 'Bot Penguin', 'Bot Owl', 'Bot Capybara', 'Bot Frog', 'Bot Tiger'];
export const isBot = (seat) => !!seat && String(seat.id).startsWith('bot:');
export const FILL = 4; // bots fill a person's table up to this many players
export const BOT_ASK_MS = 60000; // how long a broke bot waits for a person to lend before crime

// People (not bots, still connected) in the room other than seat `but`.
const people = (v, but = -1) => v.players.map((p, i) => (p && !p.bot && p.connected && i !== but ? i : -1)).filter((i) => i >= 0);

// How likely `mine` is to beat every live opponent, from random deals of the unseen cards.
// Hold'em: two hole cards each and a five-card board. Stud: seven cards each, some already showing.
// Draw: five cards each, as they are (the draw itself isn't counted).
export function equity(v, trials = 150, rnd = Math.random) {
	const me = v.seats[v.you];
	const stud = v.variant === 'stud';
	const five = v.variant === 'draw';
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
		const need = five ? 5 * opps.length : stud ? 7 - me.hole.length + opps.reduce((t2, o) => t2 + 7 - o.hole.filter((c) => c != null).length, 0) : 5 - board.length + 2 * opps.length;
		if (need > k) break;
		let mine, theirs;
		if (five) {
			mine = me.hole;
			theirs = opps.map(() => [draw(), draw(), draw(), draw(), draw()]);
		} else if (stud) {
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

// Five Card Draw, at the draw: keep what makes a hand (a straight, flush or full house stands pat;
// pairs and trips keep their cards), otherwise four to a flush, otherwise the two highest cards.
export function drawPick(hole) {
	const made = bestHand(hole).score[0];
	if (made >= 4 && made !== 7) return [];
	const rank = (c) => c >> 2;
	const counts = new Map();
	for (const c of hole) counts.set(rank(c), (counts.get(rank(c)) || 0) + 1);
	const swapAll = (keep) => hole.map((c, k) => (keep(c, k) ? -1 : k)).filter((k) => k >= 0);
	if (made >= 1) return swapAll((c) => counts.get(rank(c)) > 1).slice(0, 3);
	for (let suit = 0; suit < 4; suit++) if (hole.filter((c) => (c & 3) === suit).length === 4) return swapAll((c) => (c & 3) === suit);
	const top = hole.map((c, k) => [rank(c), k]).sort((x, y) => y[0] - x[0]).slice(0, 2).map((x) => x[1]);
	return swapAll((c, k) => top.includes(k));
}

// Blackjack: hit below 17. Once someone still in stands, keep hitting while what they likely
// have (their face-up cards plus a ten underneath) beats you.
// Betting: raise a strong hand (and now and then a weak one, to bluff); fold a weak one to a raise.
export function blackjack(v, rnd) {
	const L = v.legal;
	const me = v.seats[v.you];
	if (!L || !me || me.total == null) return null;
	// The others still in; the most dangerous of them counts.
	const opps = v.seats.filter((s, i) => s && i !== v.you && s.inHand && !s.folded && !s.busted);
	const o = opps.length ? opps.reduce((a, b) => (b.showing > a.showing ? b : a)) : null;
	const stood = opps.filter((s) => s.stood).map((s) => s.showing + 10).filter((t) => t <= 21);
	const theirs = stood.length ? Math.max(...stood) : 0;
	if (!L.stand) {
		const t = me.total;
		// Before the hits a low total can still grow; once both stand it is what it is.
		const last = v.hand && v.hand.phase === 'last bet';
		const guess = o ? Math.min(21, o.showing + 7) : 17;
		const strong = last ? t >= 20 || (t >= 18 && t > guess) : t >= 19 || t === 11 || t === 10;
		const weak = last ? t < guess - 1 : t >= 13 && t <= 16 && o && o.showing >= 9;
		if (L.fold) return { move: weak && rnd() < 0.6 ? 'fold' : 'call' };
		if (L.raise && (strong ? rnd() < 0.75 : rnd() < 0.1)) return { move: 'raise' };
		return { move: 'check' };
	}
	if (me.total < 12) return { move: 'hit' };
	if (theirs && me.total < theirs && me.total < 20) return { move: 'hit' };
	if (me.total < 17 - (rnd() < 0.2 ? 1 : 0)) return { move: 'hit' };
	return { move: 'stand' };
}

// What to do at 0, with a loan, or when a friend asks for money. `mem` is the bot's own notes.
// Bots don't borrow from bots: a broke bot asks only when a person is in the room, takes a
// person's offer whatever it costs, and turns to crime once every person has said No or after
// BOT_ASK_MS with no offer.
function money(v, rnd, mem, now) {
	const b = v.bank;
	if (!b || !b.me) return null;
	const me = b.me;
	if (me.broke && v.at) return null; // the broke menu is at the Bank window: leave the table first
	if (me.broke) {
		const folks = people(v, v.you);
		// Owing too much (nobody lends), or nobody to ask: it's crime.
		if (me.overLimit || !folks.length) return (mem.askedAt = null), crime(v, rnd);
		const offers = b.offers.filter((o) => o.to === v.you && !v.players[o.from].bot);
		if (offers.length) return { t: 'accept', id: offers.sort((x, y) => x.owed / x.amount - y.owed / y.amount)[0].id };
		if (!me.asking && mem.askedAt == null) {
			mem.askedAt = now;
			return { t: 'ask', amount: 200 + 100 * Math.floor(rnd() * 5) };
		}
		const ask = b.requests.find((r) => r.seat === v.you);
		const allNo = ask && folks.every((j) => ask.no.includes(j));
		if (!allNo && mem.askedAt != null && now - mem.askedAt < BOT_ASK_MS) return null;
		const c = crime(v, rnd); // a crime takes the ask down too
		if (c) mem.askedAt = null;
		return c;
	}
	mem.askedAt = null;
	if (me.loan && me.loan.kind === 'loan' && !me.busy && me.cash >= me.loan.owed * 1.5) return { t: 'pay' };
	for (const r of b.requests) {
		if (r.seat === v.you || v.players[r.seat].bot || b.offers.some((o) => o.from === v.you && o.to === r.seat)) continue;
		if (me.cash < 1500 || rnd() > 0.5) continue;
		const amount = Math.min(r.amount, Math.floor(me.cash / 3));
		if (rnd() < 0.3) return { t: 'offer', to: r.seat, amount, gamble: Math.floor(rnd() * 3) };
		return { t: 'offer', to: r.seat, amount, rate: (20 + 5 * Math.floor(rnd() * 5)) / 100 };
	}
	return null;
}

// A crime from the ones the bot's level has opened. Crimes with a victim only ever hit bots:
// a bot picks or robs another bot, and snatches a pot only where every player is a bot.
// Never the gun: a shot ends the night.
function crime(v, rnd) {
	const b = v.bank;
	if (b.me.crimeBlock) return null;
	const bot = (j) => v.players[j] && v.players[j].bot;
	const marks = (b.me.pickable || []).filter(bot);
	const pots = (b.me.robbable || []).filter((id) => {
		const t = v.tables.find((x) => x.id === id);
		return t && t.seated.length && t.seated.every(bot);
	});
	const options = Object.entries(b.crimeMenu)
		.filter(([, C]) => C.level <= b.me.level)
		.map(([kind, C]) =>
			C.target === 'player' ? marks.length && { t: 'crime', kind, target: marks[Math.floor(rnd() * marks.length)] }
			: C.target === 'table' ? pots.length && { t: 'crime', kind, target: pots[Math.floor(rnd() * pots.length)] }
			: { t: 'crime', kind })
		.filter(Boolean);
	return options.length ? options[Math.floor(rnd() * options.length)] : null;
}

// Whether to get up from the table. mem.placed: the host sat it there.
function getUp(v, rnd, mem, now) {
	const t = v.table;
	if (!v.at || !t || t.leaving) return null;
	const me = v.players[v.you];
	// Out of chips (broke, or with money left only in the bank): get up.
	if (me.stack === 0 && v.bank && v.bank.me && !v.bank.me.busy) return { t: 'leave' };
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

// Enough chips for a table's stakes (the dice minimum or the blackjack bet; a poker table takes any stack).
function canPlay(t, me) {
	const min = t.game === 'dice' || t.game === 'bj' ? Number(t.stakes.replace(/\D/g, '')) || 20 : 1;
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
		const move =
			v.game === 'dice' ? dice(v, rnd, mem, now)
			: v.game === 'bj' ? blackjack(v, rnd)
			: v.legal && v.legal.draw ? { move: 'draw', cards: drawPick(v.seats[v.you].hole) }
			: poker(v, rnd);
		return move && { t: 'game', table: v.at, ...move };
	}
	return findTable(v, rnd, mem, now);
}
