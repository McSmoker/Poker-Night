// Blackjack: 2 to 6 players against each other, no dealer and no house. No DOM, no network.
//
// Everyone puts up the same bet (BET × the stakes step) and gets two cards: the first face down
// (only you see it), the second face up. A betting round follows: check, or raise one bet (one raise
// a round); a raise is called or folded. Then the turn goes round the table: Hit (one more card,
// face up) or Stand. Whoever stands is skipped from then on. Aces count 1 or 11, faces 10. Going over
// 21 knocks you out at once (your chips stay in the pot, your cards turn up); the last one left takes
// it. When everyone still in has stood there's a last betting round, then the cards come up: closest
// to 21 takes the pot, a tie splits it (a tie between everyone gives all bets back). Who goes first
// moves round the table every hand.
//
// The state is shaped like a poker hand (seat.hole / seat.up, hand.deck / hand.ptr), so the bar's
// Hustle cards work here too: Peek at someone's face-down card, Mulligan or the Sleeve swap yours.
import { newDeck, rankOf, cardName, handFields, recordPot } from './poker.js';

export const BET = 50;
export const SEATS = 6;

export function newDuel(opts = {}) {
	return {
		seats: opts.seats ?? Array(SEATS).fill(null),
		log: opts.log ?? [],
		stats: opts.stats ?? null,
		bet: opts.bet ?? BET,
		mult: 1, // the stakes step: the bet is bet × mult
		button: -1, // who went first last hand
		handNo: 0,
		hand: null,
	};
}

function say(g, text) {
	g.log.push(text);
	if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

export const handLive = (g) => !!g.hand && g.hand.phase !== 'done';
const betOf = (g) => g.bet * g.mult;
const ready = (g, s) => !!s && s.connected && !s.sittingOut && s.stack >= betOf(g);
// Dealt in this hand; still in (not folded, not bust).
const players = (g) => g.seats.map((s, i) => (s && s.inHand ? i : -1)).filter((i) => i >= 0);
const alive = (g) => players(g).filter((i) => !g.seats[i].folded && !g.seats[i].busted);
// The next seat after i (going round the table) that passes the test.
function after(g, i, test) {
	const n = g.seats.length;
	for (let k = 1; k <= n; k++) {
		const j = (((i + k) % n) + n) % n;
		if (test(j)) return j;
	}
	return -1;
}

// The best total of a set of cards: aces are 11 unless that busts.
export function total(cards) {
	let sum = 0;
	let aces = 0;
	for (const c of cards) {
		const r = rankOf(c);
		if (r === 12) {
			aces++;
			sum += 11;
		} else sum += Math.min(10, r + 2);
	}
	while (sum > 21 && aces) {
		sum -= 10;
		aces--;
	}
	return sum;
}
const label = (cards) => (cards.length === 2 && total(cards) === 21 ? 'Blackjack' : String(total(cards)));

export function canDeal(g) {
	return !handLive(g) && g.seats.filter((s) => ready(g, s)).length >= 2;
}

// opts.deck: a fixed card order (tests), dealt from the front, round the table in seat order.
export function startHand(g, opts = {}) {
	if (handLive(g)) throw new Error('A hand is already going.');
	if (!canDeal(g)) throw new Error(`Need two players with at least ${betOf(g)} chips.`);
	const bet = betOf(g);
	const dealt = g.seats.map((s, i) => (ready(g, s) ? i : -1)).filter((i) => i >= 0).slice(0, SEATS);
	for (const s of g.seats) if (s) Object.assign(s, handFields(), { stood: false, busted: false });
	g.handNo++;
	// Who goes first moves round the table every hand.
	g.button = after(g, g.button, (j) => dealt.includes(j));
	g.hand = { no: g.handNo, deck: opts.deck ? opts.deck.slice() : newDeck(), ptr: 0, phase: 'bet', toAct: g.button, board: [], showdown: false, results: null, bet, raised: false };
	say(g, `— Hand ${g.handNo}${g.mult > 1 ? ` · stakes ×${g.mult}` : ''} —`);
	for (const i of dealt) {
		const s = g.seats[i];
		s.inHand = true;
		s.stack -= bet;
		s.total = bet;
		if (s.stack === 0) s.allIn = true;
	}
	say(g, `${dealt.length === 2 ? 'Both' : 'Everyone'} bet${dealt.length === 2 ? '' : 's'} ${bet}.`);
	for (const up of [false, true]) for (const i of dealt) give(g, i, up);
	betting(g, 'bet');
}

// A raise is one bet, or what the poorest one still in has left, so everyone can always call it.
const raiseSize = (g) => Math.min(betOf(g), ...alive(g).map((i) => g.seats[i].stack));
const owes = (g, i) => Math.max(...alive(g).map((j) => g.seats[j].total)) - g.seats[i].total;

// A betting round ('bet' after the deal, 'last bet' once all stand). Nothing to bet with: skip it.
function betting(g, phase) {
	const h = g.hand;
	Object.assign(h, { phase, raised: false });
	for (const i of players(g)) Object.assign(g.seats[i], { acted: false, bet: 0 });
	if (raiseSize(g) <= 0) return endBetting(g);
	const ps = alive(g);
	h.toAct = ps.includes(g.button) ? g.button : after(g, g.button, (j) => ps.includes(j));
	awayMoves(g);
}

function endBetting(g) {
	const h = g.hand;
	for (const i of players(g)) g.seats[i].bet = 0;
	if (h.phase === 'last bet') return showdown(g);
	h.phase = 'play';
	for (const i of players(g)) g.seats[i].acted = false;
	if (allStood(g)) return betting(g, 'last bet');
	const can = (j) => alive(g).includes(j) && !g.seats[j].stood;
	h.toAct = can(g.button) ? g.button : after(g, g.button, can);
	awayMoves(g);
}

const betPhase = (h) => h.phase === 'bet' || h.phase === 'last bet';

function give(g, i, up) {
	const h = g.hand;
	const s = g.seats[i];
	s.hole.push(h.deck[h.ptr++]);
	s.up.push(up);
}

function stand(g, i, why = 'stands') {
	const s = g.seats[i];
	s.stood = true;
	s.acted = true;
	say(g, `${s.name} ${why}.`);
}

const allStood = (g) => alive(g).every((i) => g.seats[i].stood);

export function legalMoves(g, i) {
	const h = g.hand;
	const s = g.seats[i];
	if (!handLive(g) || h.toAct !== i || !s || !s.inHand || s.folded || s.busted) return null;
	if (betPhase(h)) {
		const due = owes(g, i);
		if (due > 0) return { call: due, fold: true };
		const r = raiseSize(g);
		return { check: true, raise: !h.raised && r > 0 ? r : 0 };
	}
	if (s.stood) return null;
	// 21 can only stand.
	return { hit: total(s.hole) < 21, stand: true };
}

// Hit, Stand, or Fold (also giving up the hand, when the dealer catches a sleeve).
export function act(g, i, move) {
	const s = g.seats[i];
	if (move === 'fold' && handLive(g) && s && s.inHand && !s.folded && !s.busted) {
		s.folded = true;
		s.acted = true;
		say(g, `${s.name} ${g.hand.phase === 'play' ? 'gives up the hand' : 'folds'}.`);
		return out(g, i, `${s.name} folds`);
	}
	const L = legalMoves(g, i);
	if (!L) throw new Error("It's not your turn.");
	if (total(s.hole) > 21) return bust(g, i); // a Mulligan can swap a card and go over
	if (betPhase(g.hand)) return bet(g, i, move, L);
	if (move === 'hit') {
		if (!L.hit) throw new Error('You have 21: stand.');
		give(g, i, true);
		const t = total(s.hole);
		say(g, `${s.name} hits: ${cardName(s.hole[s.hole.length - 1])}.`);
		if (t > 21) return bust(g, i);
		if (t === 21) stand(g, i, 'makes 21 and stands');
	} else if (move === 'stand') stand(g, i);
	else throw new Error('Hit or stand.');
	next(g, i);
}

function bet(g, i, move, L) {
	const h = g.hand;
	const s = g.seats[i];
	const pay = (n) => {
		s.stack -= n;
		s.total += n;
		s.bet += n;
		if (s.stack === 0) s.allIn = true;
	};
	s.acted = true;
	if (move === 'check' && L.check) say(g, `${s.name} checks.`);
	else if (move === 'raise' && L.raise) {
		pay(L.raise);
		h.raised = true;
		for (const j of alive(g)) if (j !== i) g.seats[j].acted = false;
		say(g, `${s.name} raises ${L.raise}.`);
	} else if (move === 'call' && L.call) {
		pay(L.call);
		say(g, `${s.name} calls ${L.call}.`);
	} else throw new Error(L.call ? 'Call or fold.' : 'Check or raise.');
	nextBet(g, i);
}

// The betting goes on to the next one who hasn't acted or still owes; nobody: the round is over.
function nextBet(g, i) {
	const due = (j) => alive(g).includes(j) && (!g.seats[j].acted || owes(g, j) > 0);
	const o = after(g, i, due);
	if (o < 0) return endBetting(g);
	g.hand.toAct = o;
	awayMoves(g);
}

function bust(g, i) {
	const s = g.seats[i];
	s.busted = true;
	say(g, `${s.name} goes over 21 with ${total(s.hole)}.`);
	return out(g, i, `${s.name} busts`);
}

// Seat i dropped out (fold or bust). One left: they win. Otherwise the hand goes on.
function out(g, i, why) {
	const left = alive(g);
	if (left.length === 1) {
		if (g.seats[i].busted && players(g).length === 2) g.hand.showdown = true;
		return win(g, left, why);
	}
	if (g.hand.toAct !== i) return;
	if (betPhase(g.hand)) return nextBet(g, i);
	next(g, i);
}

// The turn goes round to the next one still in who hasn't stood; everyone stood: the last bet.
function next(g, i) {
	if (allStood(g)) return betting(g, 'last bet');
	const can = (j) => alive(g).includes(j) && !g.seats[j].stood;
	g.hand.toAct = after(g, i, can); // comes back round to i when everyone else stood
	awayMoves(g);
}

// Someone who left checks or folds, and stands on what they have.
function awayMoves(g) {
	const h = g.hand;
	if (handLive(g) && g.seats[h.toAct] && !g.seats[h.toAct].connected) defaultMove(g, h.toAct);
}

function defaultMove(g, i) {
	if (betPhase(g.hand)) return act(g, i, owes(g, i) > 0 ? 'fold' : 'check');
	stand(g, i);
	next(g, i);
}

function showdown(g) {
	const h = g.hand;
	h.showdown = true;
	const ps = alive(g);
	for (const i of ps) say(g, `${g.seats[i].name} shows ${g.seats[i].hole.map(cardName).join(' ')}: ${total(g.seats[i].hole)}.`);
	const top = Math.max(...ps.map((i) => total(g.seats[i].hole)));
	const ws = ps.filter((i) => total(g.seats[i].hole) === top);
	win(g, ws, ws.length > 1 ? `${ws.length === 2 ? 'both' : 'all'} ${top}` : null);
}

// Pays the pot to the winners (split evenly; odd chips go to the first after the button).
// When everyone dealt in ties, it's a push: every bet goes back.
function win(g, ws, why) {
	const h = g.hand;
	const ps = players(g);
	const pot = ps.reduce((t, i) => t + g.seats[i].total, 0);
	h.phase = 'done';
	h.toAct = -1;
	for (const i of ps) {
		const s = g.seats[i];
		s.best = s.busted ? 'Bust' : s.folded ? null : label(s.hole);
	}
	if (ws.length > 1 && ws.length === ps.length) {
		for (const i of ps) g.seats[i].stack += g.seats[i].total;
		h.results = [{ amount: pot, winners: ws, hand: why, push: true }];
		say(g, `A tie, ${why}: all bets go back.`);
		return;
	}
	const order = ws.slice().sort((a, b) => ((a - g.button + g.seats.length) % g.seats.length) - ((b - g.button + g.seats.length) % g.seats.length));
	const share = Math.floor(pot / ws.length);
	order.forEach((w, k) => (g.seats[w].stack += share + (k < pot - share * ws.length ? 1 : 0)));
	const hand = g.seats[ws[0]].best;
	const names = ws.map((w) => g.seats[w].name).join(' and ');
	h.results = [{ amount: pot, winners: ws, hand: why && ws.length === 1 ? why : hand }];
	say(g, ws.length > 1 ? `${names} split ${pot} with ${hand}.` : `${names} wins ${pot}${why ? ` (${why})` : ` with ${hand}`}.`);
	if (g.stats) recordPot(g.stats, pot, names, 'Blackjack');
}

// Shown like a poker table: your own cards, the other's face-up ones (and a card you peeked at).
export function viewFor(g, viewer) {
	const h = g.hand;
	const done = h && h.phase === 'done';
	const pk = h && h.peeks && h.peeks[viewer];
	const seen = (i, k) => !!pk && pk.seat === i && pk.k === k && !done;
	const reveal = (i) => i === viewer || (done && h.showdown) || !!(g.seats[i] && g.seats[i].inHand && g.seats[i].busted);
	const pot = g.seats.reduce((t, s) => t + (s && s.inHand && h && !done ? s.total : 0), 0);
	const front = g.seats.reduce((t, s) => t + (s && s.inHand && h && !done ? s.bet : 0), 0);
	return {
		you: viewer,
		variant: 'bj',
		mult: g.mult,
		button: g.button,
		bet: betOf(g),
		handNo: g.handNo,
		canDeal: canDeal(g),
		seats: g.seats.map(
			(s, i) =>
				s && {
					name: s.name,
					stack: s.stack,
					connected: s.connected,
					sittingOut: s.sittingOut,
					inHand: s.inHand,
					bet: s.inHand && h && !done ? s.bet : 0,
					folded: s.folded,
					allIn: !!s.allIn,
					stood: !!s.stood,
					busted: !!(s.inHand && s.busted),
					hole: s.inHand ? s.hole.map((c, k) => (reveal(i) || s.up[k] || seen(i, k) ? c : null)) : [],
					up: s.inHand ? s.up.slice() : [],
					total: s.inHand && reveal(i) ? total(s.hole) : null,
					showing: s.inHand ? total(s.hole.filter((c, k) => s.up[k])) : null,
					peeked: !!(h && h.peeked && h.peeked.includes(i) && !done),
					best: s.inHand && done && (h.showdown || s.busted) ? s.best : null,
					bestCards: null,
				},
		),
		hand: h && { phase: h.phase, board: [], currentBet: 0, toAct: h.toAct, pot, middle: pot - front, sbSeat: -1, bbSeat: -1, bringIn: -1, showdown: h.showdown, results: h.results },
		legal: legalMoves(g, viewer),
		log: g.log.slice(-40),
	};
}

const inPlay = (g, i) => (handLive(g) && g.seats[i] && g.seats[i].inHand ? g.seats[i].total : 0);
const putIn = (g, i) => (g.hand && g.seats[i] && g.seats[i].inHand ? g.seats[i].total : 0);

export const blackjackGame = {
	name: 'bj',
	title: 'Blackjack',
	max: SEATS,
	create: (room) => newDuel({ seats: Array(room.seats.length).fill(null), stats: room.stats }),
	live: handLive,
	busy: (g, i) => handLive(g) && !!g.seats[i] && g.seats[i].inHand,
	dealtIn: (g, i) => handLive(g) && !!g.seats[i] && g.seats[i].inHand,
	leave(g, i) {
		const s = g.seats[i];
		if (!s) return;
		s.connected = false;
		say(g, `${s.name} left the table.`);
		awayMoves(g);
	},
	joined: (g, i) => Object.assign(g.seats[i], handFields(), { stood: false, busted: false }),
	inPlay,
	putIn,
	// What someone else matched: a raise everyone folded to comes back unwon.
	called: (g, i) => (g.hand && g.seats[i] && g.seats[i].inHand ? Math.min(putIn(g, i), Math.max(0, ...players(g).filter((j) => j !== i).map((j) => putIn(g, j)))) : 0),
	abort(g) {
		if (!handLive(g)) return;
		for (const i of players(g)) g.seats[i].stack += g.seats[i].total;
		for (const i of players(g)) g.seats[i].total = 0;
		Object.assign(g.hand, { phase: 'done', toAct: -1, results: [] });
		say(g, 'The hand stops. All bets go back.');
	},
	timeout(g) {
		if (handLive(g)) defaultMove(g, g.hand.toAct);
	},
	canDeal,
	deal: (g) => startHand(g),
	bigBet: (g) => betOf(g),
	stakes: (g) => `bet ${betOf(g)}`,
	action: (g, i, msg) => act(g, i, String(msg.move)),
	viewFor,
};
