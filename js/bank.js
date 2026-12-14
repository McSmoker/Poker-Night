// Back to the Table: what a player can do at 0 chips instead of rebuying. No DOM, no network.
//
// - Bank loan: borrow up to half the cash in circulation, owe it back with interest.
// - Friend loan: ask the table; anyone can offer an amount and a rate (or a gamble).
// - Bank gamble: get your cash up to a part of the loan before you've lost that part, and that's
//   all you pay back. Miss it and you owe one and a half times the loan.
// - Try crime: some chips, or a few minutes in jail. Crime is for broke players only, as often as
//   you like, and it opens up the more you do it: after your first job you can bring a lookout
//   (better odds, half the sentence, but they take a cut), after your second you can pick
//   someone's pocket on the floor.
// - Nobody lends to a player who owes more than LIMIT× the start stack: crime is all that's left.
// - A broke player's ask stays up until every other person in the room has offered or said No.
//
// Money comes in two kinds. Loaned chips are the borrowed part of your stack, cash is the rest.
// Bets and losses come out of the loaned part first (you see it go while the hand runs); what you
// win is cash. When the loaned part is gone
// the loan is due: it's paid from cash, and what cash can't cover becomes a debt. Each debt takes
// a cut of everything you win until it's paid off.
//
// Wins and losses are counted per hand (or dice round): `markRound` notes every stack when a
// hand starts and `settleRound` compares when it's over. Getting your own bet back is not a win.
import { inPlay, busy as seatBusy, inLiveHand } from './room.js';
import { randInt } from './poker.js';

export const SETTINGS = {
	bankRate: 0.5, // a bank loan costs 50%
	bankShare: 0.5, // the bank lends up to half the cash in circulation
	garnish: 0.05, // each debt takes 5% of what you win (the host can change it)
	garnishCap: 0.5, // all debts together take at most half
	penalty: 1.5, // a missed gamble: you owe 1.5× what you borrowed
	limit: 3, // no new loans while you owe more than 3× the start stack
	crimeOdds: 0.35,
	crimeMin: 100,
	crimeMax: 500,
	jailMinMs: 60000,
	jailMaxMs: 300000,
	lookoutAt: 1, // jobs tried before a lookout will work with you
	lookoutOdds: 0.55,
	lookoutCut: 0.3, // the lookout keeps this much of the take
	pickAt: 2, // jobs tried before you can pick pockets
	pickOdds: 0.4,
	pickShare: 0.1, // a pickpocket lifts this much of the victim's cash
	pickMin: 20,
	maxRate: 5, // friends can charge up to 500%
};

// The gamble's three windows: pay back this share before you've lost this share.
export const TIERS = [0.25, 0.5, 0.75];

export function initBank(room, opts = {}) {
	room.bank = { settings: { ...SETTINGS, ...(opts.bank || {}) }, requests: {}, offers: [], nextId: 1, crimes: [] };
	room.rand = opts.rand ?? randInt;
}

function say(room, text) {
	room.log.push(text);
	if (room.log.length > 60) room.log.splice(0, room.log.length - 60);
}

const debtsOf = (s) => s.debts || (s.debts = []);
// Loaned chips left right now: in a hand, what you've put in so far is spent from them first.
export const loaned = (s) => {
	if (!s || !s.loan) return 0;
	const spent = s.mark != null ? Math.max(0, s.mark - s.stack) : 0;
	return Math.max(0, s.loan.left - spent);
};
export const cash = (s) => (s ? s.stack - loaned(s) : 0);
const seatByName = (room, name) => room.seats.findIndex((s) => s && s.name === name);
const lenderName = (to) => (to === 'bank' ? 'the bank' : to);
const busy = (room, i) => seatBusy(room, i);
export const jailed = (s, now) => !!s && (s.jailUntil || 0) > now;

// Moves chips in or out of a stack outside the game, so they don't count as a win or a loss.
function move(room, i, n) {
	const s = room.seats[i];
	s.stack += n;
	if (s.mark != null) s.mark += n;
}

// Chips everyone has that are their own: stacks and what's in play, without loaned chips.
export function circulation(room) {
	return room.seats.reduce((t, s, i) => t + (s ? s.stack + inPlay(room, i) - (s.loan ? s.loan.left : 0) : 0), 0);
}

export const bankMax = (room) => Math.floor(circulation(room) * room.bank.settings.bankShare);

// What a seat owes (its loan and its debts), and what others owe it.
export function owes(room, i) {
	const s = room.seats[i];
	if (!s) return 0;
	return (s.loan ? s.loan.owed : 0) + debtsOf(s).reduce((t, d) => t + d.amount, 0);
}
export function owedTo(room, i) {
	const me = room.seats[i];
	if (!me) return 0;
	let t = 0;
	for (const s of room.seats) {
		if (!s || s === me) continue;
		if (s.loan && s.loan.from === me.name) t += s.loan.owed;
		for (const d of debtsOf(s)) if (d.to === me.name) t += d.amount;
	}
	return t;
}

// Can seat i use the broke menu right now?
// Owes too much to borrow: the bank and friends say no.
export const overLimit = (room, i) => owes(room, i) > room.bank.settings.limit * room.startStack;
function needCredit(room, i) {
	if (overLimit(room, i)) throw new Error(`You owe more than ${room.bank.settings.limit * room.startStack}. Nobody will lend to you: pay something off, or try crime.`);
}

export function broke(room, i, now = Date.now()) {
	const s = room.seats[i];
	return !!s && s.stack === 0 && !s.loan && !busy(room, i) && !jailed(s, now);
}

function needBroke(room, i, now) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (jailed(s, now)) throw new Error("You're in jail.");
	if (s.stack > 0) throw new Error('You still have chips.');
	if (s.loan) throw new Error('You already have a loan.');
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	return s;
}

const wholeChips = (x, max) => {
	const n = Math.floor(Number(x));
	if (!Number.isFinite(n) || n < 1) throw new Error('Pick an amount.');
	if (n > max) throw new Error(`You can get at most ${max}.`);
	return n;
};

function startLoan(room, i, from, amount, terms) {
	const s = room.seats[i];
	s.loan = { from, amount, left: amount, spent: 0, ...terms };
	move(room, i, amount);
	clearRequest(room, i);
}

export function bankLoan(room, i, amount, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, bankMax(room));
	const owed = Math.ceil(n * (1 + room.bank.settings.bankRate));
	startLoan(room, i, 'bank', n, { kind: 'loan', owed });
	say(room, `${room.seats[i].name} borrows ${n} from the bank and owes ${owed}.`);
}

function gambleTerms(n, tier) {
	const share = TIERS[tier];
	if (share == null) throw new Error('Pick a window.');
	return { kind: 'gamble', tier, owed: Math.ceil(n * share), window: Math.ceil(n * share) };
}

export function bankGamble(room, i, amount, tier, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, bankMax(room));
	const t = gambleTerms(n, Number(tier));
	startLoan(room, i, 'bank', n, t);
	say(room, `${room.seats[i].name} makes a gamble with the bank: ${n} now, pay back only ${t.owed} before losing ${t.window}.`);
}

// ---------- friends ----------

export function askTable(room, i, amount, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const n = wholeChips(amount, 1e9);
	room.bank.requests[i] = { amount: n, no: [] };
	say(room, `${room.seats[i].name} asks the table for ${n}.`);
}

export function clearRequest(room, i) {
	delete room.bank.requests[i];
	room.bank.offers = room.bank.offers.filter((o) => o.to !== i);
}

// Seat `from` says No to seat `to`'s ask (and takes back any offer it made).
export function declineAsk(room, from, to) {
	const r = room.bank.requests[to];
	if (!r || !room.seats[to]) throw new Error("They're not asking any more.");
	if (!r.no.includes(from)) r.no.push(from);
	room.bank.offers = room.bank.offers.filter((o) => !(o.from === from && o.to === to));
	say(room, `${room.seats[from].name} won't lend to ${room.seats[to].name}.`);
}

// Someone left the room: their offers go, and nobody waits for their answer.
export function forgetSeat(room, i) {
	room.bank.offers = room.bank.offers.filter((o) => o.from !== i);
	for (const r of Object.values(room.bank.requests)) r.no = r.no.filter((j) => j !== i);
}

// A friend's offer: { amount, rate } for a loan, or { amount, gamble: tier }.
export function makeOffer(room, from, to, terms) {
	const s = room.seats[from];
	if (!s) throw new Error('No such seat.');
	if (!room.bank.requests[to] || !room.seats[to]) throw new Error("They're not asking any more.");
	if (from === to) throw new Error("You can't lend to yourself.");
	const max = cash(s) - 1;
	if (max < 1) throw new Error('You need cash of your own to lend.');
	const amount = wholeChips(terms.amount, max);
	const offer = { id: room.bank.nextId++, from, to, amount };
	if (terms.gamble != null) Object.assign(offer, { gamble: Number(terms.gamble) }, gambleTerms(amount, Number(terms.gamble)));
	else {
		const rate = Math.round(Number(terms.rate) * 100) / 100;
		if (!Number.isFinite(rate) || rate < 0 || rate > room.bank.settings.maxRate) throw new Error(`Pick a rate from 0 to ${room.bank.settings.maxRate * 100}%.`);
		Object.assign(offer, { kind: 'loan', rate, owed: Math.ceil(amount * (1 + rate)) });
	}
	room.bank.offers = room.bank.offers.filter((o) => !(o.from === from && o.to === to));
	room.bank.offers.push(offer);
	say(room, `${s.name} offers ${room.seats[to].name} ${amount}${offer.kind === 'gamble' ? ` as a gamble (pay back ${offer.owed})` : ` at ${Math.round(offer.rate * 100)}%`}.`);
	return offer.id;
}

export function withdrawOffer(room, from, id) {
	room.bank.offers = room.bank.offers.filter((o) => !(o.id === id && o.from === from));
}

export function acceptOffer(room, i, id, now = Date.now()) {
	needBroke(room, i, now);
	needCredit(room, i);
	const o = room.bank.offers.find((x) => x.id === id && x.to === i);
	if (!o) throw new Error('That offer is gone.');
	const lender = room.seats[o.from];
	if (!lender) throw new Error('That offer is gone.');
	if (busy(room, o.from)) throw new Error(`${lender.name} is in a hand. Try again when it's over.`);
	if (cash(lender) - 1 < o.amount) throw new Error(`${lender.name} doesn't have that much any more.`);
	move(room, o.from, -o.amount);
	const { kind, owed, tier, window } = o;
	startLoan(room, i, lender.name, o.amount, kind === 'gamble' ? { kind, owed, tier, window } : { kind, owed });
	room.bank.offers = room.bank.offers.filter((x) => x.from !== o.from || cash(lender) - 1 >= x.amount);
	say(room, `${room.seats[i].name} takes ${lender.name}'s ${o.amount} and owes ${owed}.`);
}

// ---------- paying back ----------

// Pays `to` (a name, or 'bank') from seat i's cash. The bank's share just leaves the game.
function payTo(room, i, to, n) {
	if (n <= 0) return;
	move(room, i, -n);
	if (to === 'bank') return;
	const j = seatByName(room, to);
	if (j >= 0) move(room, j, n);
}

export function payEarly(room, i) {
	const s = room.seats[i];
	if (!s || !s.loan) throw new Error('You have no loan.');
	if (busy(room, i)) throw new Error('Wait until this hand is over.');
	const L = s.loan;
	const n = Math.min(cash(s), L.owed);
	if (n <= 0) throw new Error('You have no cash to pay with. Loaned chips can only be lost.');
	payTo(room, i, L.from, n);
	L.owed -= n;
	if (L.owed === 0) {
		s.loan = null; // what's left of the loaned chips is yours now
		say(room, `${s.name} pays off ${lenderName(L.from)}.`);
	} else say(room, `${s.name} pays ${n} toward the loan from ${lenderName(L.from)}; ${L.owed} still owed.`);
}

// ---------- crime ----------

// A jail sentence, in ms, between the settings' min and max.
export function sentence(room) {
	const st = room.bank.settings;
	return st.jailMinMs + room.rand(Math.floor((st.jailMaxMs - st.jailMinMs) / 1000) + 1) * 1000;
}

const jobs = (s) => s.crimes || 0;
export const hasLookout = (room, s) => jobs(s) >= room.bank.settings.lookoutAt;
export const canPick = (room, s) => jobs(s) >= room.bank.settings.pickAt;

// A job: `lookout` brings one along (once you've done a job before).
export function tryCrime(room, i, now = Date.now(), lookout = false) {
	const s = needBroke(room, i, now);
	const st = room.bank.settings;
	if (lookout && !hasLookout(room, s)) throw new Error('No lookout will work with you yet. Do a job on your own first.');
	clearRequest(room, i);
	s.crimes = jobs(s) + 1;
	const kind = lookout ? 'lookout' : 'job';
	if (room.rand(1000) < (lookout ? st.lookoutOdds : st.crimeOdds) * 1000) {
		const take = st.crimeMin + room.rand((st.crimeMax - st.crimeMin) / 10 + 1) * 10;
		const cut = lookout ? Math.floor((take * st.lookoutCut) / 10) * 10 : 0;
		const n = take - cut;
		move(room, i, n);
		say(room, lookout ? `${s.name} pulls off a job with a lookout and comes back with ${n}.` : `${s.name} pulls off a job and comes back with ${n}.`);
		return noteCrime(room, i, { kind, ok: true, amount: n, cut });
	}
	const ms = lookout ? Math.round(sentence(room) / 2000) * 1000 : sentence(room);
	s.jailUntil = now + ms;
	say(room, `${s.name} gets caught and goes to jail for ${Math.round(ms / 6000) / 10} minutes.`);
	return noteCrime(room, i, { kind, ok: false, ms });
}

// Who seat i could pick: anyone else with cash who isn't in a hand or in jail.
export function pickable(room, i, now = Date.now()) {
	return room.seats.map((o, j) => (o && j !== i && !jailed(o, now) && !busy(room, j) && cash(o) > 0 ? j : -1)).filter((j) => j >= 0);
}

// Pickpocket: lift a part of someone's cash. They notice their wallet got lighter, not who took it.
// Caught, you go to jail, and they know it was you.
export function pickpocket(room, i, j, now = Date.now()) {
	const s = needBroke(room, i, now);
	const st = room.bank.settings;
	if (!canPick(room, s)) throw new Error(`Pickpocketing opens up after ${st.pickAt} jobs.`);
	if (!pickable(room, i, now).includes(j)) throw new Error("You can't get near their pockets right now.");
	const o = room.seats[j];
	clearRequest(room, i);
	s.crimes = jobs(s) + 1;
	if (room.rand(1000) < st.pickOdds * 1000) {
		const n = Math.min(cash(o), Math.max(st.pickMin, Math.floor(cash(o) * st.pickShare)));
		move(room, j, -n);
		move(room, i, n);
		say(room, `Someone picks ${o.name}'s pocket: ${n} gone.`);
		noteNews(room, { kind: 'picked', amount: n, only: [j] });
		return noteCrime(room, i, { kind: 'pick', ok: true, amount: n, victim: o.name });
	}
	const ms = sentence(room);
	s.jailUntil = now + ms;
	say(room, `${o.name} catches ${s.name} with a hand in their pocket. ${s.name} goes to jail for ${Math.round(ms / 6000) / 10} minutes.`);
	noteNews(room, { kind: 'pickCaught', seat: i, only: [j] });
	return noteCrime(room, i, { kind: 'pick', ok: false, ms, victim: o.name });
}

// News the floor shows as a banner: cheats caught, bounties collected, a lighter wallet.
// `only` limits who sees it.
export function noteNews(room, item) {
	const n = room.news || (room.news = []);
	n.push({ id: room.bank.nextId++, ...item });
	if (n.length > 20) n.shift();
}

// The last few jobs, so the player's screen can play how it went.
function noteCrime(room, i, result) {
	const c = room.bank.crimes || (room.bank.crimes = []);
	c.push({ id: room.bank.nextId++, seat: i, ...result });
	if (c.length > 20) c.shift();
	return result;
}

// When the next jail sentence ends, or 0.
export function nextRelease(room, now = Date.now()) {
	const t = room.seats.filter((s) => jailed(s, now)).map((s) => s.jailUntil);
	return t.length ? Math.min(...t) : 0;
}

// ---------- hands ----------

// Notes the stacks of the seats dealt in (all of them if `seats` is left out).
export function markRound(room, seats) {
	for (const i of seats ?? room.seats.keys()) if (room.seats[i]) room.seats[i].mark = room.seats[i].stack;
}

// Once a seat's hand is over: losses use up loaned chips, wins pay debts, loans come due.
// Seats whose table still has a hand going wait for it.
export function settleRound(room) {
	const done = room.seats.map((s, i) => !!s && s.mark != null && !inLiveHand(room, i));
	if (!done.some(Boolean)) return null;
	const deltas = room.seats.map((s, i) => (done[i] ? s.stack - s.mark : 0));
	room.seats.forEach((s, i) => done[i] && delete s.mark);
	const st = room.bank.settings;
	room.seats.forEach((s, i) => {
		if (!done[i]) return;
		const d = deltas[i];
		if (d > 0) garnish(room, i, d);
		const L = s.loan;
		if (!L) return;
		if (d < 0) {
			const burn = Math.min(-d, L.left);
			L.left -= burn;
			L.spent += burn;
		}
		if (L.kind === 'gamble') {
			if (cash(s) >= L.owed) {
				payTo(room, i, L.from, L.owed);
				s.loan = null;
				say(room, `${s.name} wins the gamble and pays ${lenderName(L.from)} only ${L.owed}. The rest is theirs.`);
				return;
			}
			if (L.spent >= L.window) {
				L.kind = 'loan';
				L.owed = Math.ceil(L.amount * st.penalty);
				say(room, `${s.name} misses the gamble and now owes ${lenderName(L.from)} ${L.owed}.`);
			}
		}
		if (L.kind === 'loan' && L.left === 0) {
			const paid = Math.min(cash(s), L.owed);
			payTo(room, i, L.from, paid);
			const rest = L.owed - paid;
			s.loan = null;
			if (rest > 0) {
				debtsOf(s).push({ to: L.from, amount: rest });
				say(room, `${s.name}'s loan from ${lenderName(L.from)} is due. They pay ${paid} and ${rest} becomes a debt.`);
			} else say(room, `${s.name}'s loan from ${lenderName(L.from)} is due and paid: ${paid}.`);
		}
	});
	return { done, deltas };
}

// A cut of every win goes to each debt, oldest first, up to the cap.
function garnish(room, i, won) {
	const s = room.seats[i];
	const debts = debtsOf(s);
	if (!debts.length) return;
	const st = room.bank.settings;
	let budget = Math.floor(won * st.garnishCap);
	for (const d of debts) {
		const cut = Math.min(Math.floor(won * st.garnish), d.amount, budget, cash(s));
		if (cut <= 0) continue;
		payTo(room, i, d.to, cut);
		d.amount -= cut;
		budget -= cut;
		say(room, `${cut} of ${s.name}'s win goes to ${lenderName(d.to)}${d.amount ? ` (${d.amount} left)` : ', debt paid off'}.`);
	}
	s.debts = debts.filter((d) => d.amount > 0);
}

// ---------- the view ----------

export function bankView(room, viewer, now = Date.now()) {
	const st = room.bank.settings;
	const me = room.seats[viewer];
	const seat = (s, i) =>
		s && {
			loaned: loaned(s),
			owes: owes(room, i),
			debts: debtsOf(s).map((d) => ({ to: lenderName(d.to), amount: d.amount })),
			jailMs: jailed(s, now) ? s.jailUntil - now : 0,
			broke: s.stack === 0 && !s.loan,
		};
	const offers = room.bank.offers
		.filter((o) => o.to === viewer || o.from === viewer)
		.map((o) => ({ id: o.id, from: o.from, to: o.to, amount: o.amount, kind: o.kind, rate: o.rate, owed: o.owed, window: o.window }));
	return {
		seats: room.seats.map(seat),
		requests: Object.entries(room.bank.requests).map(([i, r]) => ({ seat: Number(i), amount: r.amount, no: r.no.slice() })),
		offers,
		crimes: (room.bank.crimes || []).filter((c) => c.seat === viewer).slice(-3).map((c) => ({ ...c })),
		me: me && {
			cash: cash(me),
			broke: broke(room, viewer, now),
			busy: busy(room, viewer),
			loan: me.loan && { ...me.loan, from: lenderName(me.loan.from) },
			owedTo: owedTo(room, viewer),
			asking: room.bank.requests[viewer] ? room.bank.requests[viewer].amount : 0,
			overLimit: overLimit(room, viewer),
			jobs: jobs(me),
			lookout: hasLookout(room, me),
			pick: canPick(room, me),
			pickable: pickable(room, viewer, now),
		},
		limit: st.limit * room.startStack,
		bankMax: bankMax(room),
		rate: st.bankRate,
		garnish: st.garnish,
		garnishCap: st.garnishCap,
		penalty: st.penalty,
		crimeOdds: st.crimeOdds,
		crimeMin: st.crimeMin,
		crimeMax: st.crimeMax,
		lookoutAt: st.lookoutAt,
		lookoutOdds: st.lookoutOdds,
		lookoutCut: st.lookoutCut,
		pickAt: st.pickAt,
		pickOdds: st.pickOdds,
		pickShare: st.pickShare,
		pickMin: st.pickMin,
		maxRate: st.maxRate,
		tiers: TIERS,
	};
}
