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
- **Five Card Draw**: no limit, blinds 10/20, 2 to 6 players. Five cards each, face down. A betting round,
  then the draw: everyone still in swaps up to three cards (click the cards, then Swap), then a last betting
  round and the showdown. Best five cards win, ties split.
- **Blackjack**: 2 to 6 players against each other, no dealer. Everyone bets 50 and gets two cards, the
  first face down. A betting round: check, or raise one more bet (one raise a round), which is called or
  folded. Then the turn goes round the table: Hit or Stand (you can still hit after raising); whoever stands
  is skipped from then on. Over 21 knocks you out at once and turns your cards up; the last one left wins.
  When everyone still in has stood, one last betting round, then closest to 21 takes the pot. A tie splits
  it; if everyone ties, all bets go back. A dealt 21 can only stand. Who goes first moves round every hand.

Stakes rise through the night for the whole casino, on the clock: every 30 minutes after the first hand
with a person in it, the stakes go up a step everywhere (×2, ×3, ×5, ×10 at two hours, then they stay),
shown on each table's sign. Hands with only bots in them don't start the clock. Last call deals one
high-roller hand at ×20. A table where fewer than two players could pay them plays a step lower.

The **community chest**: fines to the court (crimes without a victim, caught cheats) go into it instead of
leaving the game, and so does everything a shot takes. Every 30 minutes on the stakes clock, and once at
the end of the night, it pays out as clean cash to everyone alive, by rank from the bottom: last place gets
the biggest share, first place the smallest. Its total shows on the standings board.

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
  it, and reaches a little over the edge of the game so its rows have room: the tables and who sits where, **You** (your rap sheet, your money, loan
  and debts, and **Walk to the Bank**), **Who's here** (everyone, best night first, with where they are,
  their money and a Flip button), and the host's block at the bottom.
- **Small notes in the bottom-left corner**: someone asking for money (a click opens the Bank window's
  offer form, × says No), and someone paying off a loan or debt they owed you (a click opens the Bank
  window, × puts it away).
- The **host's browser runs everything**: it shuffles, runs the rules and sends each player only what they may
  see. Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night. Cash shows as 💵, borrowed cash as 💸, dirty money from
  crime as grimy green-grey chips, and money in the bank as 🏦. The standings board shows each player's
  score: banked money plus clean chips (dirty and borrowed chips count for nothing, debts don't count either
  way). Everyone starts at 1,000, and nobody goes below 0.
- **The vault** at the Bank window: deposit clean cash and take it out again, any time you're on the floor
  and not in a hand. Banked money can't be bet, robbed or shot, and it counts in the standings. Fines come
  out of it first.
- **Back to the Table**: there are no rebuys. A player at 0 with nothing in the bank walks to the **Bank
  window** on the floor:
  - **Ask the room**: anyone can offer a loan at their own rate, or a gamble (get your cash up to 25%, 50%
    or 75% of the loan before you've lost that much and that's all you pay back; miss it and you owe 1.5×
    the loan), lending up to all their cash but 1, or say No. The bank itself doesn't lend.
  - **Crime** (below).

  Bets come out of dirty chips first, then borrowed ones, and you see them go down as you bet; what you win is
  your own clean cash. When the borrowed chips are
  gone the loan is due: it's paid from your cash, and what's missing becomes a debt. Each debt takes 5% of
  every win (all debts together take at most half) until it's paid. What goes to the bank leaves the game;
  what goes to a friend is theirs. You can pay a loan off early. Nobody lends to a player who owes more than
  3× the start stack: then crime is the only way back. While you owe anything, a red **You owe** badge sits
  in the top bar (it shakes when the debt grows; click it for the Bank), and every seat at a table shows
  🧾 what that player owes.
- **Crime pays dirty**, at the Bank window, for anyone with empty pockets: no clean or borrowed chips in
  hand (dirty chips are fine), so bank your cash first. Crime pays **dirty money**: it can only be bet at a
  table (no bar cards but the gun, no deposits, no paying loans, no lending, no bounties, no coin flips), and
  whatever you put in a pot you win, as far as someone matched it, comes out clean (an all-in nobody
  calls comes back as dirty as it went): the "Washed" pop and a cash-register ring. Crimes that work
  earn XP on one bar, your **rap sheet** in the side panel; a crime that fails earns nothing. Each level opens
  more, and a level-up ends with a mugshot flash. Caught, you pay a **fine** and go to jail: the fine comes
  out of the bank first, then dirty chips in hand (to the victim, or to the court: into the community
  chest). What you can't pay isn't a debt: it's more time in jail, a second for every 10 chips, up to a
  minute more. Takes and fines stay the same whatever the stakes.

  | Level | XP | Crime | Odds | Take | Caught: fine | Jail | XP |
  |---|---|---|---|---|---|---|---|
  | Crook | 0 | Shoplift | 75% | 20–60 | 150 | 30–60 s | 1 |
  | | | Pickpocket | 50% | 10% of their cash in hand (at least 50) | 2× that, to them | 1–2 min | 2 |
  | Goon | 15 | Bar burglary | 30% | 100–200 and a bar card | 500 | 2–4 min | 5 |
  | | | Bank burglary | 30% | 150–300 | 800 | 2–4 min | 6 |
  | Henchman | 45 | Rob the pot | 30% | the pot, at the showdown | the pot, to the players | 3–5 min | 10 |
  | | | Rob | 25% | half their cash in hand | the same, to them | 4–5 min | 10 |
  | Don | 90 | Shoot someone | always | the night | | for good | |

  A pickpocket's victim notices their wallet got lighter, not who took it. Pickpockets and robbers reach
  players at a table too, even in a hand: the chips behind them, never the pot or their last chip. Rob the pot: you wait by a table
  with a hand going, and at the showdown the pot vanishes before anyone collects (everyone who had chips in
  it loses them). **The gun**: the bar sells a Don a gun under the counter for 2,000 in dirty money (the price
  doesn't grow with the stakes). One shot ends the night at once: every hand stops and its bets go back, the
  dead player's cash in hand is gone (only their bank counts), the shooter's bank is seized and they go to
  jail for good. Both go into the community chest, which pays out to everyone else, and the final standings
  show as the front page of the morning paper. The gun is a desperate move: it drags down a leader with
  cash on the table, and never wins you the night. The player with the most XP gets a **wanted poster**
  on the floor wall, with the bounty on their head.
- **The host's block** (at the bottom of the side panel): add a bot at a table you pick or let it wander,
  remove bots, set the debt cut, copy the invite link and **Last call**: every table plays one more hand, then
  everyone sees the final standings on the floor, the biggest pot and the hottest dice streak. Closing the
  host's tab ends the night for good.
- **Bots** do crime when broke, but a crime with a victim (a pickpocket, a robbery, a pot) only ever hits
  another bot, never a person; they never use the gun and never bank. A broke bot asks only the people in the
  room (bots don't lend to bots); if nobody lends within a minute, or everyone says No, it turns to crime. They follow people: they prefer a table where a person sits and fill it up to 4 players. They move on
  when a table gets too small, and leave when they're broke or after a big win. A bot the host placed stays
  put until it's broke. Bots never take a choice away from a person: at dice they bet or pass only after every
  person has.
- **The bar** on the floor sells Hustle cards for cash (the money leaves the game); you carry three in all,
  shown as cards under the table that light up when you can play them. Prices are multiplied by the highest
  stakes step on the floor. Bots don't buy them.
  **Peek** (50): during a hand at a card table (Stud, Draw, Blackjack), see one face-down card of a player still in; they're told someone looked.
  **Mulligan** (100): at a card table, on your turn, swap a face-down card; at Street Dice, roll a
  come-out craps again.
  **Ace up the Sleeve** (200): at a card table, once a hand, on your turn, swap a face-down card for an ace still in
  the deck. If the dealer notices, you fold (your chips stay in the pot), stand up and go to jail.
  **Loaded Dice** (200): as the shooter, before the come-out, a sure 7 or 11. If a fader spots them,
  every fader gets double their bet from you, you lose the dice and go to jail.
  **Heat**: every cheat you play makes the next one easier to spot: caught 1 in 5, then 1 in 3, 1 in 2 and
  2 in 3. It cools a step every 10 hands you play clean; the meter sits beside your cards. A caught cheat
  also pays a fine of twice the card's price, like a crime fine, and sets off the sirens for the whole floor.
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
    gjs -m test/draw.test.js      # Five Card Draw and Blackjack
    gjs -m test/room.test.js
    gjs -m test/bank.test.js
    gjs -m test/bot.test.js

To see how the economy behaves, let bots play on their own at every table at once (rounds and players are
optional):

    gjs -m test/sim.js 600 8          # optional: a borrowing limit (× start stack) and a seed: 600 8 3 11

Bots only shoplift and burgle when broke, so the simulator plays the first two players as crooks: they bank their cash, do the best
crime they can and wash the dirty money at the tables. A fifth argument sets how many crooks (0 for none), and a
sixth tries other crime numbers: `gjs -m test/sim.js 300 8 0 4 2 '{"shoplift":{"take":[20,60]}}'`. The last
line, SUMMARY, says how much money is in play at the end and at its peak, against the start.

## Files
- `js/room.js`: the floor: players and chips, the tables, sitting and leaving, the dealers, rising stakes,
  the rail, coin flips, last call, standings, and `request`, which handles every message a seat can send
- `js/bank.js`: Back to the Table: loans, gambles, debts, the borrowing limit; the vault; dirty money and
  washing; the crime ladder, fines and jail
- `js/bar.js`: the Hustle cards (Peek, Mulligan, Ace up the Sleeve at every card table; Loaded Dice), heat, and bounties
- `js/bot.js`: computer players; `test/sim.js` runs bot-only nights
- `js/poker.js`: deck, hand evaluator, no-limit betting, side pots, showdown; the Hold'em deal
- `js/stud.js`: the Seven Card Stud deal, bring-in and who acts first (betting comes from poker.js)
- `js/dice.js`: Street Dice
- `js/draw.js`: the Five Card Draw deal and the draw (betting comes from poker.js)
- `js/blackjack.js`: Blackjack
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, the side panel, the table screen, the dealer, coin flips
- `js/ui-floor.js`: the drawn floor; `js/ui-poker.js`: the card tables (Hold'em, Stud, Draw, Blackjack);
  `js/ui-dice.js`: the dice table; `js/ui-bank.js`: the Bank window: the vault, loans, debts, crime and the rap sheet; `js/ui-bar.js`:
  the bar window and the heat meter; `js/ui-crime.js`: crimes played out, the mugshot and the "Washed" pop;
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
