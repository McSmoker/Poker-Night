// The bar: Hustle cards, bought with cash on the floor and played at a table, and bounties.
// No DOM, no network.
//
// The card cards work at every card table: Seven Card Stud, Five Card Draw and Blackjack.
// - Peek: during a hand you're still in, see one face-down card of another player
//   who's still in, picked at random. They're told someone peeked, not who. Once a hand.
// - Mulligan: at a card table, on your turn, once a hand, swap one of your face-down
//   cards for a new one. At Street Dice, a shooter who rolls craps on the come-out may roll again
//   (dice.js asks; see `mulligan` there). Everyone at the table sees "Mulligan!".
// - Ace up the Sleeve: at a card table, once a hand, on your turn, swap a face-down card for an ace
//   that's still in the deck. If the dealer notices, you're folded (your chips stay in the
//   pot), stood up and sent to jail, and the whole floor hears the sirens.
// - Loaded Dice: as the shooter, before the come-out, your roll is a sure 7 or 11. If a fader
//   spots it, you pay every fader double their bet, lose the dice and go to jail.
// - Heat: every cheat you play (caught or not) makes the next one easier to spot: caught 1 in 5,
//   then 1 in 3, 1 in 2, 2 in 3. It cools a step every COOL hands you play clean. A caught cheat
//   also pays a fine of twice the card's price, like a crime fine (room.js).
// - Bounty: put cash on another player's head. Whoever takes their last chip collects it;
//   at the end of the night an uncollected bounty goes back to whoever put it up.
//
// You carry at most CARRY cards in all. Prices go up with the stakes: they're multiplied by the
// highest stakes step on the floor. What you pay for a card leaves the game, like bank interest.
// Bots don't buy cards or put up bounties.
import { draw, say, rankOf } from './poker.js';
import { loadedRoll } from './dice.js';

export const CARDS = {
	peek: { title: 'Peek', price: 50 },
	mull: { title: 'Mulligan', price: 100 },
	sleeve: { title: 'Ace up the Sleeve', price: 200 },
	loaded: { title: 'Loaded Dice', price: 200 },
};
export const CARRY = 3; // cards you can carry, in all
export const CATCH = [1 / 5, 1 / 3, 1 / 2, 2 / 3]; // odds a cheat is caught, by heat
export const COOL = 10; // clean hands that cool the heat a step

export const heatOf = (s) => (s && s.heat) || 0;
const caught = (s, rand) => rand(1000) < CATCH[heatOf(s)] * 1000;
// A cheat was played: the heat goes up a step, and this hand isn't clean.
function heatUp(s) {
	s.heat = Math.min(CATCH.length - 1, heatOf(s) + 1);
	s.cheated = true;
	s.clean = 0;
}
// A hand seat s was dealt into is over (bank.js): clean hands cool the heat.
export function cool(s) {
	if (s.cheated) return void delete s.cheated;
	if (!heatOf(s)) return;
	s.clean = (s.clean || 0) + 1;
	if (s.clean >= COOL) {
		s.heat--;
		s.clean = 0;
	}
}
export const BOUNTY_MIN = 100; // times the stakes step

export const cardsOf = (s) => {
	s.cards = s.cards || {};
	for (const k of Object.keys(CARDS)) s.cards[k] = s.cards[k] || 0;
	return s.cards;
};
export const carried = (s) => Object.values(cardsOf(s)).reduce((a, n) => a + n, 0);

// The stakes step prices are multiplied by: the highest one on the floor right now.
export const scale = (room) => Math.max(1, room.mult || 1, ...room.tables.map((t) => t.g.mult || 1));
export const priceOf = (room, kind) => CARDS[kind].price * scale(room);
export const bountyMin = (room) => BOUNTY_MIN * scale(room);
export const menu = (room) => Object.fromEntries(Object.entries(CARDS).map(([k, c]) => [k, { title: c.title, price: priceOf(room, k) }]));

export function buy(room, i, kind, cash) {
	const s = room.seats[i];
	const c = CARDS[kind];
	if (!c) throw new Error('The bar sells Peek, Mulligan, Ace up the Sleeve and Loaded Dice.');
	if (carried(s) >= CARRY) throw new Error(`You already carry ${CARRY} cards. Play one first.`);
	const price = priceOf(room, kind);
	if (cash < price) throw new Error(`A ${c.title} costs ${price} in cash, not borrowed chips.`);
	s.stack -= price;
	s.cards[kind]++;
}

// The card tables: Stud, Five Card Draw and Blackjack all deal from a deck with face-down cards.
const CARD_GAMES = ['stud', 'draw', 'bj', 'poker'];
const cardTable = (t) => CARD_GAMES.includes(t.game);
const still = (s) => !!s && s.inHand && !s.folded;
const ACE = 12;
// Aces still in the undealt part of the deck, by position.
const acesLeft = (h) => h.deck.map((c, p) => (p >= h.ptr && rankOf(c) === ACE ? p : -1)).filter((p) => p >= 0);

// What seat i could play at table t right now (card tables; dice cards are moves in dice.js).
export function hustleFor(t, i) {
	const s = t && t.g.seats[i];
	if (!s || !cardTable(t)) return null;
	const h = t.g.hand;
	const cards = cardsOf(s);
	if (!h || h.phase === 'done' || !still(s)) return null;
	const out = {};
	if (cards.peek && !(h.peeks && h.peeks[i])) {
		const who = t.g.seats.map((o, j) => (j !== i && still(o) && o.up.some((u) => !u) ? j : -1)).filter((j) => j >= 0);
		if (who.length) out.peek = who;
	}
	if (cards.mull && h.toAct === i && !(h.mulls && h.mulls.includes(i))) {
		const down = s.up.map((u, k) => (u ? -1 : k)).filter((k) => k >= 0);
		if (down.length) out.mull = down;
	}
	if (cards.sleeve && h.toAct === i && !(h.sleeves && h.sleeves.includes(i)) && acesLeft(h).length) {
		const down = s.up.map((u, k) => (u || rankOf(s.hole[k]) === ACE ? -1 : k)).filter((k) => k >= 0);
		if (down.length) out.sleeve = down;
	}
	return Object.keys(out).length ? out : null;
}

export function peek(t, i, target, rand) {
	const H = hustleFor(t, i);
	if (!H || !H.peek || !H.peek.includes(target)) throw new Error("You can't peek at them now.");
	const h = t.g.hand;
	const o = t.g.seats[target];
	const down = o.up.map((u, k) => (u ? -1 : k)).filter((k) => k >= 0);
	const k = down[rand(down.length)];
	h.peeks = h.peeks || {};
	h.peeks[i] = { seat: target, k };
	h.peeked = [...(h.peeked || []), target];
	t.g.seats[i].cards.peek--;
	say(t.g, `Someone peeked at ${o.name}'s cards.`);
}

export function mulligan(t, i, k) {
	const H = hustleFor(t, i);
	if (!H || !H.mull || !H.mull.includes(k)) throw new Error("You can't play a Mulligan now.");
	const g = t.g;
	const s = g.seats[i];
	s.hole[k] = draw(g);
	g.hand.mulls = [...(g.hand.mulls || []), i];
	s.cards.mull--;
	say(g, `Mulligan! ${s.name} swaps a face-down card.`);
}

// ---------- cheating ----------

// `jail(i, why)` sends seat i to jail and stands them up when the hand is over (room.js).
export function sleeve(t, i, k, rand, jail) {
	const H = hustleFor(t, i);
	if (!H || !H.sleeve || !H.sleeve.includes(k)) throw new Error("You can't use your sleeve now.");
	const g = t.g;
	const h = g.hand;
	const s = g.seats[i];
	s.cards.sleeve--;
	h.sleeves = [...(h.sleeves || []), i];
	const got = caught(s, rand);
	heatUp(s);
	if (got) {
		say(g, `The dealer grabs ${s.name}'s wrist: an ace up the sleeve! Caught cheating.`);
		t.G.action(g, i, { move: 'fold' });
		jail(i, 'sleeve');
		return { caught: true };
	}
	const aces = acesLeft(h);
	const p = aces[rand(aces.length)];
	[h.deck[p], s.hole[k]] = [s.hole[k], h.deck[p]];
	return { caught: false };
}

export function loaded(t, i, rand, jail) {
	if (t.game !== 'dice') throw new Error('Loaded Dice are for Street Dice.');
	const g = t.g;
	const s = g.seats[i];
	const L = t.G.viewFor(g, i).legal;
	if (!L || !L.loaded) throw new Error("You can't swap the dice now.");
	s.cards.loaded--;
	const got = caught(s, rand);
	heatUp(s);
	loadedRoll(g, got);
	if (got) jail(i, 'loaded');
	return { caught: got };
}

// ---------- bounties ----------

const bountiesOf = (room) => room.bounties || (room.bounties = []);
export const bountyOn = (room, j) => bountiesOf(room).filter((b) => b.on === j).reduce((a, b) => a + b.amount, 0);

export function placeBounty(room, i, on, amount, cash) {
	const s = room.seats[i];
	const o = room.seats[on];
	if (!o || on === i) throw new Error('Pick another player.');
	const n = Math.floor(Number(amount));
	const min = bountyMin(room);
	if (!Number.isFinite(n) || n < min) throw new Error(`A bounty is at least ${min}.`);
	if (n > cash) throw new Error(`You have ${cash} in cash for a bounty.`);
	s.stack -= n;
	bountiesOf(room).push({ on, from: i, amount: n });
	say(room, `${s.name} puts a ${n} bounty on ${o.name}'s head.`);
}

// After hands are settled: a player who lost their last chip pays out the bounties on them to
// whoever won the most off that table (or anywhere, for a coin flip on the floor).
// `res` is what bank.settleRound returns; `tableOf(room, i)` finds seat i's table.
export function collect(room, res, tableOf) {
	if (!res || !bountiesOf(room).length) return [];
	const { done, deltas } = res;
	const out = [];
	for (const j of new Set(room.bounties.map((b) => b.on))) {
		const s = room.seats[j];
		if (!done[j] || !s || s.stack !== 0 || deltas[j] >= 0) continue;
		const won = (k) => k !== j && done[k] && deltas[k] > 0;
		let who = room.seats.map((x, k) => k).filter((k) => won(k) && tableOf(room, k) && tableOf(room, k) === tableOf(room, j));
		if (!who.length) who = room.seats.map((x, k) => k).filter(won);
		if (!who.length) continue;
		const k = who.reduce((a, b) => (deltas[b] > deltas[a] ? b : a));
		const total = bountyOn(room, j);
		room.bounties = room.bounties.filter((b) => b.on !== j);
		room.seats[k].stack += total;
		say(room, `${room.seats[k].name} takes ${s.name}'s last chip and collects the ${total} bounty.`);
		out.push({ by: k, on: j, amount: total });
	}
	return out;
}

// The night is over: every bounty nobody collected goes back to whoever put it up.
export function returnBounties(room) {
	for (const b of bountiesOf(room)) if (room.seats[b.from]) room.seats[b.from].stack += b.amount;
	room.bounties = [];
}
