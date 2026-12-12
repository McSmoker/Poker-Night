// Bots-only simulator for tuning the economy. Run: gjs -m test/sim.js [rounds] [players]
// Every table on the floor runs at once on a pretend clock. Between hands the bots wander, borrow,
// lend and try crime; now and then two of them play a heads-up duel. Prints how much money is in
// the game, how much is owed, how often people end up broke or in jail, and where everyone sits.
import * as R from '../js/room.js';
import * as B from '../js/bank.js';
import { decide } from '../js/bot.js';

const args = (globalThis.ARGV || []).map(Number);
const ROUNDS = args[0] || 600;
const PLAYERS = args[1] || 8;
const HAND_MS = 40000; // a hand or dice round takes about this long
const STEP_MS = 3000; // between hands, bots think this often

let seed = 4242;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const room = R.newRoom({ rand: (n) => Math.floor(rnd() * n) });
for (let i = 0; i < PLAYERS; i++) R.addPlayer(room, 'bot:' + i, 'Bot ' + i);
const mems = room.seats.map(() => ({}));
const seats = () => room.seats.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);

const count = { bank: 0, gamble: 0, friend: 0, crimeWin: 0, jail: 0, defaults: 0, gambleWon: 0, gambleLost: 0, duels: 0, moves: 0, hands: {}, errors: 0 };
// Counts what happened from the room log, then empties it.
function readLog() {
	for (const line of room.log) {
		if (/borrows .* from the bank/.test(line)) count.bank++;
		else if (/makes a gamble/.test(line)) count.gamble++;
		else if (/takes .*'s \d+/.test(line)) count.friend++;
		else if (/pulls off a job/.test(line)) count.crimeWin++;
		else if (/goes to jail/.test(line)) count.jail++;
		else if (/becomes a debt/.test(line)) count.defaults++;
		else if (/wins the gamble/.test(line)) count.gambleWon++;
		else if (/misses the gamble/.test(line)) count.gambleLost++;
		else if (/sits down at/.test(line)) count.moves++;
	}
	room.log.length = 0;
}

function ask(i, msg) {
	try {
		R.request(room, i, msg, now);
		return true;
	} catch (e) {
		if (msg.t === 'game') throw e; // a bot must never make an illegal move
		count.errors++;
		return false;
	}
}

let now = 0;
const rows = [];
for (let h = 1; h <= ROUNDS; h++) {
	// Between hands: walking, sitting, money, answering challenges.
	for (let k = 0; k < 10; k++) {
		let moved = false;
		for (const i of seats()) {
			const msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
			if (msg && msg.t !== 'game' && ask(i, msg)) moved = true;
		}
		now += STEP_MS;
		if (!moved && k > 2) break;
	}
	// Now and then two bots on the floor (or at a table between hands) play heads-up.
	if (h % 40 === 0) {
		const free = seats().filter((i) => room.seats[i].stack > 200 && !R.busy(room, i) && !R.inLiveHand(room, i));
		if (free.length >= 2) {
			const game = ['poker', 'stud', 'dice'][Math.floor(rnd() * 3)];
			try {
				R.challenge(room, free[0], free[1], game);
				for (const i of [free[1]]) {
					const msg = decide(R.viewFor(room, i, now), { rnd: () => 0, mem: mems[i], now });
					if (msg && msg.t === 'answer' && msg.yes) {
						R.request(room, i, msg, now);
						count.duels++;
					}
				}
			} catch {
				count.errors++;
			}
		}
	}
	// Every table that can deal, deals (the dealer's button or autodeal).
	for (const t of room.tables) {
		if (t.G.live(t.g) || !t.G.canDeal(t.g)) continue;
		R.deal(room, t.id);
		count.hands[t.game] = (count.hands[t.game] || 0) + 1;
	}
	// Play every table to the end of its hand.
	for (const t of room.tables.slice()) {
		for (let steps = 0; t.G.live(t.g); steps++) {
			if (steps > 400) throw new Error(`${t.id}: the hand never ended`);
			let moved = false;
			for (const i of R.seated(t)) {
				const msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
				if (!msg || msg.t !== 'game') continue;
				ask(i, msg);
				moved = true;
				break;
			}
			if (!moved) t.G.timeout(t.g);
		}
	}
	R.tidy(room, now);
	readLog();
	now += HAND_MS;
	if (h % 50 === 0) {
		const chips = seats().reduce((t, i) => t + room.seats[i].stack, 0);
		const loaned = seats().reduce((t, i) => t + B.loaned(room.seats[i]), 0);
		const owed = seats().reduce((t, i) => t + B.owes(room, i), 0);
		const broke = seats().filter((i) => room.seats[i].stack === 0).length;
		const jailed = seats().filter((i) => B.jailed(room.seats[i], now)).length;
		const at = ['poker', 'stud', 'dice'].map((id) => R.seated(R.table(room, id)).length).join('/');
		const floor = seats().filter((i) => !R.tableOf(room, i)).length;
		rows.push([h, at, floor, chips, loaned, owed, broke, jailed]);
	}
}

const pad = (x, n) => String(x).padStart(n);
print(`${ROUNDS} rounds, ${PLAYERS} bots, start ${PLAYERS * room.startStack} chips\n`);
print(' round  H/S/D  floor   chips  borrowed    owed  broke  jail');
for (const r of rows) print(`${pad(r[0], 6)}  ${r[1].padEnd(6)} ${pad(r[2], 4)} ${pad(r[3], 7)} ${pad(r[4], 9)} ${pad(r[5], 7)} ${pad(r[6], 6)} ${pad(r[7], 5)}`);
print(`\nHands dealt: Hold'em ${count.hands.poker || 0} · Stud ${count.hands.stud || 0} · Street Dice ${count.hands.dice || 0} · heads-up duels ${count.duels}`);
print(`Sit-downs ${count.moves} · refused requests ${count.errors}`);
print(`Bank loans ${count.bank} · bank gambles ${count.gamble} · friend loans and gambles ${count.friend}`);
print(`Gambles won ${count.gambleWon}, missed ${count.gambleLost} (bank and friends)`);
print(`Crime: ${count.crimeWin} jobs pulled off, ${count.jail} trips to jail · loans gone bad: ${count.defaults}`);
print('\nFinal standings:');
for (const p of R.standings(room)) print(`  ${p.name.padEnd(8)} ${pad(p.stack, 7)} chips, owes ${pad(p.owes, 6)}, net ${pad(p.net, 7)}`);
