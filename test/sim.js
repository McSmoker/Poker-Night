// Bots-only simulator for tuning the economy. Run: gjs -m test/sim.js [hands] [players]
// Plays Hold'em, Street Dice and Stud in turns (100 hands each) on a pretend clock, and prints how
// much money is in the game, how much is owed and how often people end up broke or in jail.
import * as R from '../js/room.js';
import * as B from '../js/bank.js';
import { decide } from '../js/bot.js';

const args = (globalThis.ARGV || []).map(Number);
const HANDS = args[0] || 600;
const PLAYERS = args[1] || 4;
const HAND_MS = 40000; // a hand or dice round takes about this long

let seed = 4242;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const room = R.newRoom({ rand: (n) => Math.floor(rnd() * n) });
for (let i = 0; i < PLAYERS; i++) R.addPlayer(room, 'bot:' + i, 'Bot ' + i);
const mems = room.seats.map(() => ({}));
const seats = () => room.seats.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);

const count = { bank: 0, gamble: 0, friend: 0, crimeWin: 0, jail: 0, defaults: 0, gambleWon: 0, gambleLost: 0, stuck: 0 };
// Counts what happened from the table log, then empties it (the games share the same array).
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
	}
	room.log.length = 0;
}

let now = 0;
const rows = [];
for (let h = 1; h <= HANDS; h++) {
	if (h % 100 === 1 && h > 1) R.switchGame(room, ['poker', 'dice', 'stud'][Math.floor(h / 100) % 3]);
	R.settle(room);
	// Money moves between hands: asking, offering, borrowing, crime.
	for (let k = 0; k < 12; k++) {
		let moved = false;
		for (const i of seats()) {
			const msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
			if (!msg || msg.t === 'game') continue;
			try {
				R.request(room, i, msg, now);
				moved = true;
			} catch {}
		}
		if (!moved) break;
	}
	now += HAND_MS;
	const { G, g } = R.active(room);
	if (!G.canDeal(g)) {
		count.stuck++;
		readLog();
		continue;
	}
	R.deal(room);
	for (let steps = 0; G.live(g) && steps < 400; steps++) {
		let moved = false;
		for (const i of seats()) {
			const msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
			if (!msg || msg.t !== 'game') continue;
			R.request(room, i, msg, now);
			moved = true;
			break;
		}
		if (!moved) G.timeout(g);
	}
	R.settle(room);
	readLog();
	if (h % 50 === 0) {
		const chips = seats().reduce((t, i) => t + room.seats[i].stack, 0);
		const loaned = seats().reduce((t, i) => t + B.loaned(room.seats[i]), 0);
		const owed = seats().reduce((t, i) => t + B.owes(room, i), 0);
		const broke = seats().filter((i) => room.seats[i].stack === 0).length;
		const jailed = seats().filter((i) => B.jailed(room.seats[i], now)).length;
		rows.push([h, room.current, chips, loaned, owed, broke, jailed]);
	}
}

const pad = (x, n) => String(x).padStart(n);
print(`${HANDS} hands, ${PLAYERS} bots, start ${PLAYERS * room.startStack} chips\n`);
print('  hand  game     chips  borrowed    owed  broke  jail');
for (const r of rows) print(`${pad(r[0], 6)}  ${r[1].padEnd(6)} ${pad(r[2], 7)} ${pad(r[3], 9)} ${pad(r[4], 7)} ${pad(r[5], 6)} ${pad(r[6], 5)}`);
print(`\nBank loans ${count.bank} · bank gambles ${count.gamble} · friend loans and gambles ${count.friend}`);
print(`Gambles won ${count.gambleWon}, missed ${count.gambleLost} (bank and friends)`);
print(`Crime: ${count.crimeWin} jobs pulled off, ${count.jail} trips to jail · loans gone bad: ${count.defaults} · hands nobody could play: ${count.stuck}`);
print('\nFinal standings:');
for (const p of R.standings(room)) print(`  ${p.name.padEnd(8)} ${pad(p.stack, 7)} chips, owes ${pad(p.owes, 6)}, net ${pad(p.net, 7)}`);
