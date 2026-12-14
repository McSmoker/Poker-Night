# Casino Night

Player-vs-player casino games for a few friends in the browser. No house: chips only move between players,
and the aim of the night is to take all your friends' money. Play money, no accounts, no server.

- **Texas Hold'em**: no limit, blinds 10/20. Off the floor for now: its rules stay in the code.
- **Street Dice**: craps the way it started, against a wall. One player shoots and bets on themselves;
  everyone else can bet against any part of it or pass. Once someone has, the shooter can roll without
  waiting for the rest. 7 or 11 on the come-out wins, 2, 3 or 12
  loses, anything else is the point: roll it again before a 7 to win. A seven-out passes the dice. Minimum bet 20.
- **Seven Card Stud**: no limit. Ante 5, the lowest card showing brings it in for 10, three cards down and
  four up, five betting rounds. With eight players the deck can run short on 7th street: then one shared
  card goes face up in the middle.

Stakes rise through the night: every 10 hands a table's stakes go up a step (×2, ×3, ×5, ×10), shown on
its sign. When fewer than two players at the table could pay them, they drop back a step; an empty table
starts over.

- **The floor**: the room is a casino floor seen from above, with one table per game. Each table's sign shows
  its stakes, who sits there and the pot. Click a table to sit down; your chips walk with you, and you sit at
  one table at a time. Tables run on their own. A big pot makes a table glow, and an all-in flashes its sign.
- **The dealer**: an intern stands at every table and deals by themselves: the first hand soon after two
  players sit, then a 5 second pause between hands to see who won. The poker button (who acts last) still
  moves every hand. Tables seat 8.
- **Leave table** takes you back to the floor. In the middle of a hand you stand up when the hand is over.
- **Watch** a table from the rail without sitting down. Players see who's watching; face-down cards stay hidden.
- **Coin flips**: challenge anyone from the side panel (or by clicking them on the floor) and set a stake. If
  they accept, a coin flips on the spot and the winner takes both stakes. Nobody changes tables.
- **The side panel**, at the floor and at every table, folds away with one button and remembers how you left
  it, and reaches a little over the edge of the game so its rows have room: the tables and who sits where, asks for money (Offer or No), your loan and debts with **Walk to the
  Bank**, who's here with their Flip button, the standings, and the host's block at the bottom.
- The **host's browser runs everything**: it shuffles, runs the rules and sends each player only what they may
  see. Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night. Cash shows as 💵, borrowed cash as 💸. The standings
  board shows each player's result: chips minus the start stack, minus what they owe, plus what others owe them.
- **Back to the Table**: there are no rebuys. A player at 0 walks to the **Bank window** on the floor:
  - **Borrow from the bank**: up to half the cash in the room, at 50% interest.
  - **Gamble with the bank**: pick a window. Get your cash up to 25%, 50% or 75% of the loan before you've
    lost that much and that's all you pay back. Miss it and you owe 1.5× the loan.
  - **Ask the room**: anyone can offer a loan at their own rate, or a gamble, lending up to all their cash but 1,
    or say No.
  - **Try crime**: 35% chance of 100 to 500 chips, otherwise 1 to 5 minutes in the jail cell on the floor,
    with a countdown everyone can see. The job plays out on your screen: you sneak across a dark street,
    then a piggy bank pops and the cash flies, or the sirens flash and the bars slam down.
    Crime is for broke players only, as often as you like, and it opens up the more you do it: after one
    job you can bring a **lookout** (55%, half the sentence, they keep 30% of the take); after two you can
    **pick a pocket** on the floor (40% to lift 10% of their cash, at least 20; they notice, not who;
    caught, you go to jail and they know).

  Bets come out of the borrowed chips first, and you see the 💸 go down as you bet; what you win is your
  own cash. When the borrowed chips are
  gone the loan is due: it's paid from your cash, and what's missing becomes a debt. Each debt takes 5% of
  every win (all debts together take at most half) until it's paid. What goes to the bank leaves the game;
  what goes to a friend is theirs. You can pay a loan off early. Nobody lends to a player who owes more than
  3× the start stack: then crime is the only way back. While you owe anything, a red **You owe** badge sits
  in the top bar (it shakes when the debt grows; click it for the Bank), and every seat at a table shows
  🧾 what that player owes.
- **The host's block** (at the bottom of the side panel): add a bot at a table you pick or let it wander,
  remove bots, set the debt cut, copy the invite link and **Last call**: every table plays one more hand, then
  everyone sees the final standings on the floor, the biggest pot and the hottest dice streak. Closing the
  host's tab ends the night for good.
- **Bots** follow people: they prefer a table where a person sits and fill it up to 4 players. They move on
  when a table gets too small, and leave when they're broke or after a big win. A bot the host placed stays
  put until it's broke. Bots never take a choice away from a person: at dice they bet or pass only after every
  person has. A broke bot asks the room and waits until every person has offered or said No.
- **The bar** on the floor sells Hustle cards for cash (the money leaves the game); you carry three in all,
  shown as cards under the table that light up when you can play them. Prices are multiplied by the highest
  stakes step on the floor. Bots don't buy them.
  **Peek** (50): during a Stud hand, see one face-down card of a player still in; they're told someone looked.
  **Mulligan** (100): at Stud, on your turn on 3rd street, swap a face-down card; at Street Dice, roll a
  come-out craps again.
  **Ace up the Sleeve** (200): at Stud, once a hand, on your turn, swap a face-down card for an ace still in
  the deck. 1 in 5 the dealer notices: you fold (your chips stay in the pot), stand up and go to jail.
  **Loaded Dice** (200): as the shooter, before the come-out, a sure 7 or 11. 1 in 5 a fader spots them:
  every fader gets double their bet from you, you lose the dice and go to jail.
  A caught cheat sets off the sirens for the whole floor.
- **Bounties**: at the bar, put cash (100 or more, times the stakes step) on another player's head. A 🎯
  floats over them. Whoever takes their last chip collects it; if nobody does, it comes back at the end
  of the night.
- **Sound**: chips, dice, the coin and a cheer, made in the browser. The 🔊 button in the top bar mutes it.

## Play
Open the page, enter a name, **Host a room**, then open the **Host panel** and **Copy invite link**. Friends
open the link, enter a name and **Join**. Everyone walks to a table, and the dealer starts the game.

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

    gjs -m test/sim.js 600 8          # optional: a borrowing limit (× start stack) and a seed: 600 8 3 11

## Files
- `js/room.js`: the floor: players and chips, the tables, sitting and leaving, the dealers, rising stakes,
  the rail, coin flips, last call, standings, and `request`, which handles every message a seat can send
- `js/bank.js`: Back to the Table: loans, gambles, debts, the borrowing limit, crime and jail
- `js/bar.js`: the Hustle cards (Peek, Mulligan, Ace up the Sleeve, Loaded Dice) and bounties
- `js/bot.js`: computer players; `test/sim.js` runs bot-only nights
- `js/poker.js`: deck, hand evaluator, no-limit betting, side pots, showdown; the Hold'em deal
- `js/stud.js`: the Seven Card Stud deal, bring-in and who acts first (betting comes from poker.js)
- `js/dice.js`: Street Dice
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, the side panel, the table screen, the dealer, coin flips
- `js/ui-floor.js`: the drawn floor; `js/ui-poker.js`: the Hold'em and Stud table; `js/ui-dice.js`: the dice
  table; `js/ui-bank.js`: the Bank window, loans and debts; `js/ui-bar.js`: the bar window;
  `js/sound.js`: the sounds; `js/ui.js`: shared helpers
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
`timeout` (moves a stuck hand along, for simulations), `canDeal`/`deal`, `bigBet` and `stakes` (the
smallest bet that lets you play, and the stakes in words, both at the current step), `action` and `viewFor`.
Add it to `GAMES` and `FLOOR` in `room.js` (it gets a table on the floor), give it a
spot in `SPOTS` in `ui-floor.js`, write a renderer like `ui-dice.js`, register it in `SCREENS` in `app.js`,
and add its table markup to `index.html`. A new poker variant only needs a rules object like `STUD` and
`pokerAdapter()`.

## Credits
- Pixel art in `art/herdr-bases/` and the sheets made from it in `img/` (the players, interns, cat and
  props): © 2026 DustyPolk, [herdr-office](https://github.com/DustyPolk/herdr-office), MIT License
  (`img/LICENSE-herdr-office`)
