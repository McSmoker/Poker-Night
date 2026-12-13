// The bar: Hustle cards, bought with cash on the floor and played at a table. No DOM, no network.
//
// - Peek (50): during a Stud hand you're still in, see one face-down card of another player
//   who's still in, picked at random. They're told someone peeked, not who. Once a hand.
// - Mulligan (100): at Stud, on your turn on 3rd street, swap one of your two face-down cards
//   for a new one. At Street Dice, a shooter who rolls craps on the come-out may roll again
//   (dice.js asks; see `mulligan` there). Everyone at the table sees "Mulligan!".
//
// You carry at most one of each. What you pay leaves the game, like bank interest.
import { draw, say } from './poker.js';

export const CARDS = {
	peek: { title: 'Peek', price: 50 },
	mull: { title: 'Mulligan', price: 100 },
};

export const cardsOf = (s) => s.cards || (s.cards = { peek: 0, mull: 0 });

export function buy(s, kind, cash) {
	const c = CARDS[kind];
	if (!c) throw new Error('The bar has Peek and Mulligan.');
	if (cardsOf(s)[kind]) throw new Error(`You already carry a ${c.title}.`);
	if (cash < c.price) throw new Error(`A ${c.title} costs ${c.price} in cash, not borrowed chips.`);
	s.stack -= c.price;
	s.cards[kind] = 1;
}

const stud = (t) => t.game === 'stud';
const still = (s) => !!s && s.inHand && !s.folded;

// What seat i could play at table t right now.
export function hustleFor(t, i) {
	const s = t && t.g.seats[i];
	if (!s || !stud(t)) return null;
	const h = t.g.hand;
	const cards = cardsOf(s);
	if (!h || h.phase === 'done' || !still(s)) return null;
	const out = {};
	if (cards.peek && !(h.peeks && h.peeks[i])) {
		const who = t.g.seats.map((o, j) => (j !== i && still(o) && o.up.some((u) => !u) ? j : -1)).filter((j) => j >= 0);
		if (who.length) out.peek = who;
	}
	if (cards.mull && h.street === 0 && h.toAct === i && !(h.mulls && h.mulls.includes(i))) out.mull = [0, 1];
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
	t.g.seats[i].cards.peek = 0;
	say(t.g, `Someone peeked at ${o.name}'s cards.`);
}

export function mulligan(t, i, k) {
	const H = hustleFor(t, i);
	if (!H || !H.mull || !H.mull.includes(k)) throw new Error("You can't play a Mulligan now.");
	const g = t.g;
	const s = g.seats[i];
	s.hole[k] = draw(g);
	g.hand.mulls = [...(g.hand.mulls || []), i];
	s.cards.mull = 0;
	say(g, `Mulligan! ${s.name} swaps a face-down card.`);
}
