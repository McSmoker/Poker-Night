# Casino Night

Player-vs-player casino games for a few friends in the browser. No house: chips only move between players,
and the aim of the night is to take all your friends' money. Play money, no accounts, no server.

- **Texas Hold'em**: no limit, blinds 10/20.
- **Street Dice**: craps the way it started, against a wall. One player shoots and bets on themselves;
  everyone else can bet against any part of it or pass. Once someone has, the shooter can roll without
  waiting for the rest. 7 or 11 on the come-out wins, 2, 3 or 12
  loses, anything else is the point: roll it again before a 7 to win. A seven-out passes the dice. Minimum bet 20.
- **Seven Card Stud**: no limit. Ante 5, the lowest card showing brings it in for 10, three cards down and
  four up, five betting rounds. With eight players the deck can run short on 7th street: then one shared
  card goes face up in the middle.

- **The floor**: the room is a casino floor seen from above, with one table per game. Each table's sign shows
  its stakes, who sits there and the pot. Click a table to sit down; your chips walk with you, and you sit at
  one table at a time. Tables run on their own. A big pot makes a table glow, and an all-in flashes its sign.
- **The dealer chip**: whoever sat down first presses **Deal** in the middle of the felt, and sets **Autodeal**
  under it. When they leave, whoever has been seated longest gets the chip. The poker button (who acts last)
  still moves every hand. Poker tables seat 8.
- **Leave table** takes you back to the floor. In the middle of a hand you stand up when the hand is over.
- **Watch** a table from the rail without sitting down. Players see who's watching; face-down cards stay hidden.
- **Heads-up**: challenge a player from the floor in any of the three games. If they accept, a two-seat table
  opens, and it closes when one of you leaves.
- The **host's browser runs everything**: it shuffles, runs the rules and sends each player only what they may
  see. Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night. Cash shows as 💵, borrowed cash as 💸. The standings
  board shows each player's result: chips minus the start stack, minus what they owe, plus what others owe them.
- **Back to the Table**: there are no rebuys. A player at 0 walks to the **Bank window** on the floor:
  - **Borrow from the bank**: up to half the cash in the room, at 50% interest.
  - **Gamble with the bank**: pick a window. Get your cash up to 25%, 50% or 75% of the loan before you've
    lost that much and that's all you pay back. Miss it and you owe 3× the loan.
  - **Ask the room**: anyone can offer a loan at their own rate, or a gamble, lending up to all their cash but 1.
  - **Try crime**: 35% chance of 100 to 500 chips, otherwise 1 to 5 minutes in the jail cell on the floor,
    with a countdown everyone can see.

  Hands you lose use the borrowed chips up first; what you win is your own cash. When the borrowed chips are
  gone the loan is due: it's paid from your cash, and what's missing becomes a debt. Each debt takes 5% of
  every win (all debts together take at most half) until it's paid. What goes to the bank leaves the game;
  what goes to a friend is theirs. You can pay a loan off early.
- **The host panel** (host only, over any screen): add a bot at a table you pick or let it wander, remove
  bots, set the debt cut, copy the invite link and **End the night**: last call lets every table play one more
  hand, then everyone sees the final standings on the floor, the biggest pot and the hottest dice streak.
  Closing the host's tab ends the night for good.
- **Bots** wander: they pick a table, move on when it gets too small, and leave when they're broke or after a
  big win. A bot the host placed stays put until it's broke. They play every game and use the Bank window.
- **The bar** is on the floor. It will sell Hustle cards (Peek and Mulligan) once their rules are decided.

## Play
Open the page, enter a name, **Host a room**, then open the **Host panel** and **Copy invite link**. Friends
open the link, enter a name and **Join**. Everyone walks to a table; the first one seated presses **Deal**.

Start stack 1,000. A player whose connection drops is checked or folded (in dice: counted as passing, or the
dice finish their roll) and can rejoin under the same name to get their seat, table and chips back. No game
has a turn timer.

## Run locally
The page uses ES modules, so serve it rather than opening the file:

    python3 -m http.server 8000    # then open http://localhost:8000

## Tests
The rules have no DOM or network code. Run the tests with GJS (the GNOME JavaScript shell):

    gjs -m test/poker.test.js
    gjs -m test/stud.test.js
    gjs -m test/dice.test.js
    gjs -m test/room.test.js
    gjs -m test/bank.test.js
    gjs -m test/bot.test.js

To see how the economy behaves, let bots play on their own at every table at once (rounds and players are
optional):

    gjs -m test/sim.js 600 8

## Files
- `js/room.js`: the floor: players and chips, the tables, sitting and leaving, the dealer chip, the rail,
  heads-up challenges, last call, standings, and `request`, which handles every message a seat can send
- `js/bank.js`: Back to the Table: loans, gambles, debts, crime and jail
- `js/bot.js`: computer players; `test/sim.js` runs bot-only nights
- `js/poker.js`: deck, hand evaluator, no-limit betting, side pots, showdown; the Hold'em deal
- `js/stud.js`: the Seven Card Stud deal, bring-in and who acts first (betting comes from poker.js)
- `js/dice.js`: Street Dice
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, the host panel, the table screen, the floor's lists
- `js/ui-floor.js`: the drawn floor; `js/ui-poker.js`: the Hold'em and Stud table; `js/ui-dice.js`: the dice
  table; `js/ui-bank.js`: the Bank window, loans and debts; `js/ui.js`: shared helpers
- `js/sprites.js`: the pixel sprites (players, bot interns, the cat) and the one ticker that animates them
- `css/table.css`, `index.html`
- `art/`: the pixel-art sources. `art/herdr-bases/` holds the whole art folder (coworkers with animations,
  animal interns, cat, props) of [herdr-office](https://github.com/DustyPolk/herdr-office) by DustyPolk, MIT
  License (see `art/herdr-bases/LICENSE`); `art/casino/` our cards, chips, dice, room pieces and the extra
  roll/lose moves (see its README); `art/prototype/` early experiments, unused
- `img/`: the sprite sheets the game loads, made from `art/` by `python3 tools/sprites.py` (needs Pillow; it
  also writes `js/art-data.js`). Run it again after changing anything in `art/`
- `test/look.html?screen=floor|poker|stud|dice|bank|jail|lobby`: each screen drawn from a made-up room with no
  network, to check the look (serve the repo root, e.g. `python3 -m http.server`)

### Adding a game
Games are player-vs-player only. A game is a rules module that exports an adapter object (see `pokerGame`)
with `create` (its own seats array, as long as `room.seats`), `live`, `busy`, `dealtIn` (optional: still
in the hand, even folded), `leave` (connection lost), `joined`/`removed` (sat down, stood up), `inPlay`,
`timeout` (moves a stuck hand along, for simulations), `canDeal`/`deal`, `dealLabel`, `autoDealReady`,
`autoDealMs`, `action` and `viewFor`. Add it to `GAMES` in `room.js` (it gets a table on the floor), give it a
spot in `SPOTS` in `ui-floor.js`, write a renderer like `ui-dice.js`, register it in `SCREENS` in `app.js`,
and add its table markup to `index.html`. A new poker variant only needs a rules object like `STUD` and
`pokerAdapter()`.

## Credits
- Pixel art in `art/herdr-bases/` and the sheets made from it in `img/` (the players, interns, cat and
  props): © 2026 DustyPolk, [herdr-office](https://github.com/DustyPolk/herdr-office), MIT License
  (`img/LICENSE-herdr-office`)
