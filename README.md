# Poker Night

No-limit Texas Hold'em for a few friends in the browser. Play money, no accounts, no server.

- The **host's browser is the dealer**: it shuffles, runs the rules and sends each player only their own cards.
- Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Closing the host's tab ends the game.

## Play
Open the page, enter a name, **Host a table**, then **Copy invite link** and send it. Friends open the link,
enter a name and **Join**. Press **Deal** once everyone is seated.

Start stack 1,000, blinds 10/20, up to 8 seats. Broke players can rebuy. A player whose connection drops
is folded and can rejoin under the same name to get their seat and chips back.

## Run locally
The page uses ES modules, so serve it rather than opening the file:

    python3 -m http.server 8000    # then open http://localhost:8000

## Tests
The rules (`js/poker.js`) have no DOM or network code. Run the tests with GJS (the GNOME JavaScript shell):

    gjs -m test/poker.test.js

## Files
- `js/poker.js`: deck, hand evaluator, betting, side pots, per-player views
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, table rendering, controls
- `css/table.css`, `index.html`
