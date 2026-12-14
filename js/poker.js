// No-limit poker: the betting, side pots and showdown shared by Hold'em and Stud,
// plus the Hold'em deal. No DOM, no network: the host runs this, tests drive it
// directly. Cards are ints 0..51: rank = c >> 2 (0 = deuce, 12 = ace), suit = c & 3.
// A variant (`g.rules`) deals the cards and says when a street ends; stud.js is the other one.

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const rankOf = (c) => c >> 2;
export const suitOf = (c) => c & 3;
export const cardName = (c) => RANKS[c >> 2] + SUITS[c & 3];
export const parseCard = (s) => RANKS.indexOf(s[0].toUpperCase()) * 4 + SUITS.indexOf(s[1].toLowerCase());

const RANK_WORD = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const RANK_PLURAL = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];

// ---------- shuffling ----------

export function randInt(n) {
	const c = globalThis.crypto;
	if (c && c.getRandomValues) {
		const buf = new Uint32Array(1);
		const limit = Math.floor(0x100000000 / n) * n;
		let x;
		do {
			c.getRandomValues(buf);
			x = buf[0];
		} while (x >= limit);
		return x % n;
	}
	return Math.floor(Math.random() * n);
}

export function newDeck(rand = randInt) {
	const d = [...Array(52).keys()];
	for (let i = 51; i > 0; i--) {
		const j = rand(i + 1);
		[d[i], d[j]] = [d[j], d[i]];
	}
	return d;
}

// ---------- hand evaluation ----------

// Score of exactly five cards: [category, ...tiebreak ranks], compared lexicographically.
export function eval5(cs) {
	const r = cs.map(rankOf).sort((a, b) => b - a);
	const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]));
	const unique = new Set(r).size === 5;
	let straightHigh = -1;
	if (unique) {
		if (r[0] - r[4] === 4) straightHigh = r[0];
		else if (r[0] === 12 && r[1] === 3) straightHigh = 3; // A-2-3-4-5
	}
	const counts = new Map();
	for (const x of r) counts.set(x, (counts.get(x) || 0) + 1);
	const groups = [...counts.entries()].map(([rank, n]) => [n, rank]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
	const byGroup = groups.map((g) => g[1]);
	if (straightHigh >= 0 && flush) return [8, straightHigh];
	if (groups[0][0] === 4) return [7, ...byGroup];
	if (groups[0][0] === 3 && groups[1][0] === 2) return [6, ...byGroup];
	if (flush) return [5, ...r];
	if (straightHigh >= 0) return [4, straightHigh];
	if (groups[0][0] === 3) return [3, ...byGroup];
	if (groups[0][0] === 2 && groups[1][0] === 2) return [2, ...byGroup];
	if (groups[0][0] === 2) return [1, ...byGroup];
	return [0, ...r];
}

export function compareScore(a, b) {
	const n = Math.max(a.length, b.length);
	for (let i = 0; i < n; i++) {
		const d = (a[i] ?? -1) - (b[i] ?? -1);
		if (d) return d;
	}
	return 0;
}

export function handName(score) {
	const [cat, a, b] = score;
	switch (cat) {
		case 8: return a === 12 ? 'Royal flush' : `Straight flush, ${RANK_WORD[a]} high`;
		case 7: return `Four ${RANK_PLURAL[a]}`;
		case 6: return `Full house, ${RANK_PLURAL[a]} over ${RANK_PLURAL[b]}`;
		case 5: return `Flush, ${RANK_WORD[a]} high`;
		case 4: return `Straight, ${RANK_WORD[a]} high`;
		case 3: return `Three ${RANK_PLURAL[a]}`;
		case 2: return `Two pair, ${RANK_PLURAL[a]} and ${RANK_PLURAL[b]}`;
		case 1: return `Pair of ${RANK_PLURAL[a]}`;
		default: return `${RANK_WORD[a]} high`;
	}
}

// Best five of five to seven cards.
export function bestHand(cards) {
	let best = null;
	let bestCards = null;
	const n = cards.length;
	for (let a = 0; a < n; a++)
		for (let b = a + 1; b < n; b++)
			for (let c = b + 1; c < n; c++)
				for (let d = c + 1; d < n; d++)
					for (let e = d + 1; e < n; e++) {
						const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
						const s = eval5(five);
						if (!best || compareScore(s, best) > 0) {
							best = s;
							bestCards = five;
						}
					}
	return { score: best, cards: bestCards, name: handName(best) };
}

// ---------- table and hand state ----------

// `up[k]` says hole card k is dealt face up (Stud); Hold'em cards are all face down.
export function handFields() {
	return { inHand: false, hole: [], up: [], bet: 0, total: 0, folded: false, allIn: false, acted: false, best: null };
}

// opts.seats / opts.log / opts.stats: share them with a room (room.js) so chips carry between games.
// opts.rules: the variant, Hold'em by default.
export function newGame(opts = {}) {
	const maxSeats = opts.maxSeats ?? 8;
	return {
		rules: opts.rules ?? HOLDEM,
		sb: opts.sb ?? 10,
		bb: opts.bb ?? 20,
		mult: 1, // the stakes step: blinds, antes and the bring-in are multiplied by it
		startStack: opts.startStack ?? 1000,
		seats: opts.seats ?? Array(maxSeats).fill(null),
		button: -1,
		handNo: 0,
		hand: null,
		log: opts.log ?? [],
		stats: opts.stats ?? null,
	};
}

// Clears the last hand off the table (used when switching games).
export function clearTable(g) {
	g.hand = null;
	for (const s of g.seats) if (s) Object.assign(s, handFields());
}

export function say(g, text) {
	g.log.push(text);
	if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

export const handLive = (g) => !!g.hand && g.hand.phase !== 'done';

// Seats a player, or gives a disconnected player their seat back by name.
export function addPlayer(g, id, rawName) {
	const name = String(rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
	const key = name.toLowerCase();
	const back = g.seats.findIndex((s) => s && !s.connected && s.name.toLowerCase() === key);
	if (back >= 0) {
		g.seats[back].id = id;
		g.seats[back].connected = true;
		say(g, `${name} is back.`);
		return back;
	}
	if (g.seats.some((s) => s && s.name.toLowerCase() === key)) throw new Error('That name is taken at this table. If it was you, wait a few seconds and join again.');
	const i = g.seats.indexOf(null);
	if (i < 0) throw new Error('The table is full.');
	g.seats[i] = { id, name, stack: g.startStack, connected: true, sittingOut: false, buyins: 1, ...handFields() };
	say(g, `${name} sits down.`);
	return i;
}

export function setConnected(g, i, connected) {
	const s = g.seats[i];
	if (!s) return;
	s.connected = connected;
	if (!connected) {
		say(g, `${s.name} left the table.`);
		if (handLive(g) && g.hand.toAct === i) {
			if (g.hand.betting === false) return g.rules.away && g.rules.away(g, i); // e.g. stands pat at the draw
			applyMove(g, i, autoMoveFor(g, i));
			advance(g);
		}
	}
}

// Frees the seat of someone who left, between hands only.
export function removeSeat(g, i) {
	const s = g.seats[i];
	if (!s || s.connected) return false;
	if (handLive(g) && s.inHand) return false;
	g.seats[i] = null;
	return true;
}

export function setSittingOut(g, i, out) {
	const s = g.seats[i];
	if (!s) return;
	s.sittingOut = !!out;
	say(g, out ? `${s.name} sits out.` : `${s.name} is back in.`);
}

export function rebuy(g, i) {
	const s = g.seats[i];
	if (!s) throw new Error('No such seat.');
	if (s.stack > 0) throw new Error('You still have chips.');
	if (handLive(g) && s.inHand && !s.folded) throw new Error('Wait until this hand is over.');
	s.stack = g.startStack;
	s.buyins++;
	say(g, `${s.name} buys back in for ${g.startStack}.`);
}

const canAct = (s) => !!s && s.inHand && !s.folded && !s.allIn;

export function nextSeat(g, from, pred) {
	const n = g.seats.length;
	for (let k = 1; k <= n; k++) {
		const i = (((from + k) % n) + n) % n;
		if (pred(g.seats[i], i)) return i;
	}
	return -1;
}

function needsToAct(g, s) {
	if (!canAct(s)) return false;
	const h = g.hand;
	if (s.bet < h.currentBet) return true;
	if (s.acted) return false;
	// Nobody left to bet against: no action needed.
	return g.seats.filter(canAct).length > 1;
}

export function post(g, i, amount, label) {
	const s = g.seats[i];
	const amt = Math.min(amount, s.stack);
	s.stack -= amt;
	s.bet += amt;
	s.total += amt;
	if (s.stack === 0) s.allIn = true;
	say(g, `${s.name} posts ${label} ${amt}${s.allIn ? ' (all in)' : ''}.`);
}

export function draw(g) {
	return g.hand.deck[g.hand.ptr++];
}

export function canDeal(g) {
	if (handLive(g)) return false;
	return g.seats.filter((s) => s && s.connected && !s.sittingOut && s.stack > 0).length >= 2;
}

// opts.deck: a fixed 52-card order (tests), consumed from the front.
export function startHand(g, opts = {}) {
	if (handLive(g)) throw new Error('A hand is already in progress.');
	if (!canDeal(g)) throw new Error('Need at least two players with chips.');
	for (const s of g.seats) {
		if (!s) continue;
		Object.assign(s, handFields());
		s.inHand = s.connected && !s.sittingOut && s.stack > 0;
	}
	g.handNo++;
	g.hand = {
		no: g.handNo,
		deck: opts.deck ? opts.deck.slice() : newDeck(opts.rand),
		ptr: 0,
		board: [],
		phase: '',
		currentBet: 0,
		minRaise: g.bb * g.mult,
		toAct: -1,
		showdown: false,
		results: null,
	};
	say(g, `— Hand ${g.handNo}${g.mult > 1 ? ` · stakes ×${g.mult}` : ''} —`);
	g.rules.deal(g); // posts the forced bets, deals, sets phase and toAct
	advance(g);
}

const inHand = (s) => !!s && s.inHand;

// ---------- Hold'em ----------

const STREETS = { preflop: 'flop', flop: 'turn', turn: 'river' };

export const HOLDEM = {
	deal(g) {
		const h = g.hand;
		const players = g.seats.filter(inHand).length;
		g.button = nextSeat(g, g.button, inHand);
		h.sbSeat = players === 2 ? g.button : nextSeat(g, g.button, inHand);
		h.bbSeat = nextSeat(g, h.sbSeat, inHand);
		h.phase = 'preflop';
		h.currentBet = g.bb * g.mult;
		post(g, h.sbSeat, g.sb * g.mult, 'small blind');
		post(g, h.bbSeat, g.bb * g.mult, 'big blind');
		for (let round = 0; round < 2; round++) {
			let i = g.button;
			for (let k = 0; k < players; k++) {
				i = nextSeat(g, i, inHand);
				g.seats[i].hole.push(draw(g));
			}
		}
		h.toAct = h.bbSeat;
	},
	// Deals the next street and says who acts first; false when betting is over.
	nextStreet(g) {
		const h = g.hand;
		if (h.phase === 'river') return false;
		h.phase = STREETS[h.phase];
		draw(g); // burn
		const count = h.phase === 'flop' ? 3 : 1;
		for (let k = 0; k < count; k++) h.board.push(draw(g));
		say(g, `${h.phase[0].toUpperCase() + h.phase.slice(1)}: ${h.board.map(cardName).join(' ')}`);
		h.toAct = g.button;
		return true;
	},
	// Everyone left is all in before the river: run out the board.
	runOut(g) {
		const h = g.hand;
		while (h.board.length < 5) {
			if (h.board.length === 0) {
				draw(g);
				h.board.push(draw(g), draw(g), draw(g));
			} else {
				draw(g);
				h.board.push(draw(g));
			}
		}
	},
};

// ---------- betting ----------

export function legalMoves(g, i) {
	const h = g.hand;
	const s = g.seats[i];
	if (!handLive(g) || h.toAct !== i || !canAct(s) || h.betting === false) return null;
	const toCall = Math.min(h.currentBet - s.bet, s.stack);
	const maxTo = s.bet + s.stack;
	const othersCanAct = g.seats.some((o, j) => j !== i && canAct(o));
	const canRaise = !s.acted && maxTo > h.currentBet && othersCanAct;
	return {
		fold: true,
		check: toCall === 0,
		call: toCall,
		raise: canRaise ? { min: Math.min(h.currentBet + h.minRaise, maxTo), max: maxTo } : null,
		isBet: h.currentBet === 0,
		currentBet: h.currentBet,
		myBet: s.bet,
	};
}

export function autoMoveFor(g, i) {
	const L = legalMoves(g, i);
	return L && L.check ? { move: 'check' } : { move: 'fold' };
}

function applyMove(g, i, { move, amount }) {
	const L = legalMoves(g, i);
	if (!L) throw new Error("It's not your turn.");
	const s = g.seats[i];
	const h = g.hand;
	switch (move) {
		case 'fold':
			s.folded = true;
			say(g, `${s.name} folds.`);
			break;
		case 'check':
			if (!L.check) throw new Error("You can't check, there's a bet.");
			say(g, `${s.name} checks.`);
			break;
		case 'call': {
			if (L.check) throw new Error('Nothing to call.');
			s.stack -= L.call;
			s.bet += L.call;
			s.total += L.call;
			if (s.stack === 0) s.allIn = true;
			say(g, `${s.name} calls ${L.call}${s.allIn ? ' (all in)' : ''}.`);
			break;
		}
		case 'raise': {
			if (!L.raise) throw new Error("You can't raise now.");
			const to = Math.floor(Number(amount));
			if (!Number.isFinite(to) || to < L.raise.min || to > L.raise.max) {
				throw new Error(`Raise must be between ${L.raise.min} and ${L.raise.max}.`);
			}
			const add = to - s.bet;
			s.stack -= add;
			s.bet = to;
			s.total += add;
			if (s.stack === 0) s.allIn = true;
			const raiseBy = to - h.currentBet;
			const verb = h.currentBet === 0 ? 'bets' : 'raises to';
			if (raiseBy >= h.minRaise) {
				h.minRaise = Math.max(raiseBy, g.bb * g.mult);
				for (const o of g.seats) if (o && o !== s) o.acted = false;
			}
			h.currentBet = to;
			say(g, `${s.name} ${verb} ${to}${s.allIn ? ' (all in)' : ''}.`);
			break;
		}
		default:
			throw new Error('Unknown move.');
	}
	s.acted = true;
}

export function act(g, i, move, amount) {
	applyMove(g, i, { move, amount });
	advance(g);
}

export function advance(g) {
	const h = g.hand;
	for (let guard = 0; guard < 100; guard++) {
		const live = g.seats.filter((s) => s && s.inHand && !s.folded);
		if (live.length === 1) return finish(g);
		const next = nextSeat(g, h.toAct, (s) => needsToAct(g, s));
		if (next >= 0) {
			h.toAct = next;
			const s = g.seats[next];
			if (!s.connected) {
				applyMove(g, next, autoMoveFor(g, next));
				continue;
			}
			return;
		}
		// Street over.
		for (const s of g.seats) {
			if (!s) continue;
			s.bet = 0;
			s.acted = false;
		}
		h.currentBet = 0;
		h.minRaise = g.bb * g.mult;
		const street = g.rules.nextStreet(g);
		if (!street) return finish(g);
		if (street === 'wait') return; // a step that isn't betting (the draw): the variant moves it on

	}
	throw new Error('advance() did not settle');
}

// Side pots from what each player put in. Folded money stays in the pots.
export function buildPots(g) {
	const all = g.seats.filter((s) => s && s.total > 0);
	const live = g.seats.filter((s) => s && s.inHand && !s.folded);
	const levels = [...new Set(live.map((s) => s.total))].sort((a, b) => a - b);
	const pots = [];
	let prev = 0;
	for (const level of levels) {
		let amount = 0;
		for (const s of all) amount += Math.min(s.total, level) - Math.min(s.total, prev);
		const eligible = live.filter((s) => s.total >= level).map((s) => g.seats.indexOf(s));
		if (amount > 0) pots.push({ amount, eligible });
		prev = level;
	}
	let extra = 0;
	for (const s of all) extra += Math.max(0, s.total - prev);
	if (extra > 0) {
		if (pots.length) pots[pots.length - 1].amount += extra;
		else pots.push({ amount: extra, eligible: live.map((s) => g.seats.indexOf(s)) });
	}
	return pots;
}

function finish(g) {
	const h = g.hand;
	h.phase = 'done';
	h.toAct = -1;
	const live = g.seats.map((s, i) => [s, i]).filter(([s]) => s && s.inHand && !s.folded);
	const results = [];
	if (live.length === 1) {
		const [w, wi] = live[0];
		const pot = g.seats.reduce((t, s) => t + (s ? s.total : 0), 0);
		w.stack += pot;
		results.push({ amount: pot, winners: [wi], hand: null });
		say(g, `${w.name} wins ${pot}.`);
	} else {
		if (g.rules.runOut) g.rules.runOut(g);
		for (const [s] of live) s.best = bestHand([...s.hole, ...h.board]);
		h.showdown = true;
		for (const [s] of live) say(g, `${s.name} shows ${s.hole.map(cardName).join(' ')}: ${s.best.name}.`);
		const order = (i) => (i - g.button - 1 + g.seats.length) % g.seats.length;
		for (const pot of buildPots(g)) {
			let best = null;
			let winners = [];
			for (const i of pot.eligible) {
				const sc = g.seats[i].best.score;
				const cmp = best ? compareScore(sc, best) : 1;
				if (cmp > 0) {
					best = sc;
					winners = [i];
				} else if (cmp === 0) winners.push(i);
			}
			winners.sort((a, b) => order(a) - order(b));
			const share = Math.floor(pot.amount / winners.length);
			let rem = pot.amount - share * winners.length;
			for (const i of winners) {
				g.seats[i].stack += share + (rem > 0 ? 1 : 0);
				if (rem > 0) rem--;
			}
			results.push({ amount: pot.amount, winners, hand: handName(best) });
			const names = winners.map((i) => g.seats[i].name).join(' and ');
			say(g, `${names} ${winners.length > 1 ? 'split' : 'wins'} ${pot.amount} with ${handName(best)}.`);
		}
	}
	h.results = results;
	for (const s of g.seats) if (s) s.bet = 0;
	if (g.stats) {
		const amount = results.reduce((t, r) => t + r.amount, 0);
		const names = [...new Set(results.flatMap((r) => r.winners))].map((i) => g.seats[i].name);
		recordPot(g.stats, amount, names.join(' & '), g.rules.title);
	}
}

// Night-long records kept by the room.
export function recordPot(stats, amount, name, game) {
	if (!stats.biggestPot || amount > stats.biggestPot.amount) stats.biggestPot = { amount, name, game };
}

export function totalChips(g) {
	return g.seats.reduce((t, s) => t + (s ? s.stack + (handLive(g) ? s.total : 0) : 0), 0);
}

// What one seat may see. Other players' cards stay hidden until a showdown.
export function viewFor(g, viewer) {
	const h = g.hand;
	const reveal = (s, i) => i === viewer || (h && h.phase === 'done' && h.showdown && s.inHand && !s.folded);
	// Face-up cards (Stud) are on show to everyone, and a card you peeked at (bar.js) to you.
	const pk = h && h.peeks && h.peeks[viewer];
	const seen = (i, k) => !!pk && pk.seat === i && pk.k === k && h.phase !== 'done';
	const shown = (s, i) => (reveal(s, i) ? s.hole.slice() : s.hole.map((c, k) => (s.up[k] || seen(i, k) ? c : null)));
	const committed = g.seats.reduce((t, s) => t + (s ? s.total : 0), 0);
	const onTable = g.seats.reduce((t, s) => t + (s ? s.bet : 0), 0);
	return {
		you: viewer,
		variant: g.rules.name,
		mult: g.mult,
		button: g.button,
		sb: g.sb * g.mult,
		bb: g.bb * g.mult,
		startStack: g.startStack,
		handNo: g.handNo,
		canDeal: canDeal(g),
		seats: g.seats.map((s, i) =>
			s && {
				name: s.name,
				stack: s.stack,
				connected: s.connected,
				sittingOut: s.sittingOut,
				inHand: s.inHand,
				bet: s.bet,
				folded: s.folded,
				allIn: s.allIn,
				hole: s.inHand ? shown(s, i) : [],
				up: s.inHand ? s.up.slice() : [],
				peeked: !!(h && h.peeked && h.peeked.includes(i) && h.phase !== 'done'),
				best: s.best && reveal(s, i) && h.showdown ? s.best.name : null,
				bestCards: s.best && reveal(s, i) && h.showdown ? s.best.cards.slice() : null,
			}),
		hand: h && {
			phase: h.phase,
			board: h.board.slice(),
			currentBet: h.currentBet,
			toAct: h.toAct,
			pot: committed,
			middle: committed - onTable,
			sbSeat: h.sbSeat ?? -1,
			bbSeat: h.bbSeat ?? -1,
			bringIn: h.bringIn ?? -1,
			showdown: h.showdown,
			results: h.results,
		},
		legal: legalMoves(g, viewer),
		log: g.log.slice(-40),
	};
}

// ---------- adapter used by room.js ----------

// Chips this seat has in the pot right now.
export const inPlay = (g, i) => (handLive(g) && g.seats[i] ? g.seats[i].total : 0);
// What seat i put into the last hand, live or over (until the next deal).
export const putIn = (g, i) => (g.hand && g.seats[i] && g.seats[i].inHand ? g.seats[i].total : 0);
// The part of it someone else matched: an all-in nobody called gets its excess back unwon.
export function called(g, i) {
	const mine = putIn(g, i);
	const most = g.seats.reduce((m, s, j) => (s && j !== i && s.inHand ? Math.max(m, s.total) : m), 0);
	return Math.min(mine, most);
}

// Stops the hand: every bet goes back (a shot ended the night).
export function abort(g) {
	if (!handLive(g)) return;
	for (const s of g.seats) {
		if (!s || !s.inHand) continue;
		s.stack += s.total;
		s.total = 0;
		s.bet = 0;
	}
	Object.assign(g.hand, { phase: 'done', toAct: -1, results: [] });
	say(g, 'The hand stops. Every bet goes back.');
}

// One room adapter per variant; they differ only in the rules and the name. Each table gets its
// own seats array, indexed like the room's: room.js puts a player object in it when they sit down.
export function pokerAdapter(name, title, rules, opts = {}) {
	return {
		name,
		title,
		create: (room) => newGame({ ...opts, rules, seats: Array(room.seats.length).fill(null), stats: room.stats, startStack: room.startStack }),
		live: handLive,
		busy: (g, i) => handLive(g) && !!g.seats[i] && g.seats[i].inHand && !g.seats[i].folded,
		// Dealt in, folded or not: their chips are in the pot until the hand is over.
		dealtIn: (g, i) => handLive(g) && !!g.seats[i] && g.seats[i].inHand,
		leave: (g, i) => setConnected(g, i, false),
		joined: (g, i) => Object.assign(g.seats[i], handFields()),
		inPlay,
		putIn,
		called,
		abort,
		timeout(g) {
			if (!handLive(g)) return;
			const i = g.hand.toAct;
			if (g.hand.betting === false) return rules.away && rules.away(g, i);
			act(g, i, autoMoveFor(g, i).move);
		},
		canDeal,
		deal: (g) => startHand(g),
		bigBet: (g) => g.bb * g.mult,
		stakes: (g) => (rules.name === 'stud' ? `ante ${5 * g.mult} · bring-in ${g.sb * g.mult}` : `blinds ${g.sb * g.mult}/${g.bb * g.mult}`),
		action: (g, i, msg) => (rules.action && rules.action(g, i, msg)) || act(g, i, String(msg.move), msg.amount),
		viewFor: (g, i) => (rules.view ? rules.view(g, i, viewFor(g, i)) : viewFor(g, i)),
		max: opts.max,
	};
}

HOLDEM.name = 'holdem';
HOLDEM.title = "Hold'em";
export const pokerGame = pokerAdapter('poker', "Texas Hold'em", HOLDEM);
