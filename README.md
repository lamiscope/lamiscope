# Lamiscope

The code behind [lamiscope.com](https://www.lamiscope.com) that reads a Solana coin's holders, decides what to mark, and takes a transaction apart. It has no dependencies.

## Run it

Needs Node.js 24.2 or newer.

```sh
node bin/lamiscope.mjs scan <mint>
node bin/lamiscope.mjs replay <signature>
node bin/lamiscope.mjs watch <mint>
node bin/lamiscope.mjs links <mint>
```

It uses the public Solana RPC by default, which is slow and refuses some large reads. Set `HELIUS_API_KEY` to use Helius. `links` needs it, and costs roughly 460 Helius credits for a new coin.

## Where the decisions are made

| Question | File |
|---|---|
| Who holds the coin, and was the list complete? | `src/holders.mjs` |
| Why was this holder marked? | `marks` in `src/view-data.mjs` |
| Who first funded these wallets, and when does that count as a link? | `src/links.mjs` |
| What did each account gain or lose? | `src/transaction.js` |
| Where does a step's name come from? | `src/describe.js` |
| Which swaps does the live feed report? | `src/live.mjs` |

`api/` has the request handlers. They export a standard `fetch(request)` and refuse any site not listed in `ALLOWED_ORIGINS` (comma separated).

## What it does not tell you

- A mark states a size, a role or a movement. It is not a safety verdict.
- A funding link is one payment. It does not prove two wallets have the same owner.
- It does not detect bundles or snipers.
- When a full holder list is too large to read, it falls back to the 20 largest token accounts and says so.
- Step names are what a program wrote in its own log. A program can write anything there.
- Swaps in `watch` come from a third-party feed, `sol.shrine.trade`. Check one with `replay`.

## Not in this repo

The website's interface is not here, because parts of it use components we are not allowed to redistribute. The 3D model is not here either. The live site also keeps funding results in a shared cache, while this code keeps them in memory.

## Tests

```sh
npm test
```

Every RPC reply in the tests is scripted, so they run offline.

If we got something wrong, open an issue with the mint or signature and the line you disagree with.

## License

MIT
