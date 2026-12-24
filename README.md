![Lamiscope](.github/banner.png)

# Lamiscope

See who holds a Solana coin, who funded them, and what a trade really did.

[Website](https://www.lamiscope.com) · [Scanner](https://www.lamiscope.com/scanner) · [Docs](https://www.lamiscope.com/docs) · [X](https://x.com/Lamiscope)

**Official CA (Solana)**

```text
LamiGPr7V1p6FMZo6jUygEtPGA7cz4LqLTVrc7cBwgY
```

[Scan it live](https://www.lamiscope.com/scanner#mint=LamiGPr7V1p6FMZo6jUygEtPGA7cz4LqLTVrc7cBwgY)

This is the engine behind [lamiscope.com](https://www.lamiscope.com). It has no dependencies.

## Quick start

Needs Node.js 24.2 or newer.

```sh
git clone https://github.com/lamiscope/lamiscope.git
cd lamiscope
node bin/lamiscope.mjs scan <mint>
```

| Command | Shows |
|---|---|
| `scan <mint>` | Holders, their share of supply, and anything worth checking |
| `links <mint>` | Large wallets first funded by the same address |
| `replay <signature>` | Each step of a transaction and its net result |
| `watch <mint>` | Swaps as they are reported |

A replay looks like this:

```text
Succeeded  slot 485189138  fee 0.000017951 SOL
  1  Axiom Trade: Axiom Trade call
  2    Pump.fun: Sell V3
  3      Token-2022 Program: transferChecked
  4      Pump.fun: Event record
  5    Axiom Trade: Axiom Trade call
  6    System Program: transfer
  7  System Program: transfer
Net for Gq3t…bp9K  −8,658,234.31 Lami…BwgY  +1.1588 SOL
```

## RPC

The public Solana RPC works, but it is slow and refuses some large reads. Set `HELIUS_API_KEY` to use Helius instead. `links` requires it and uses about 460 credits for a new coin.

## Read the rules

| File | Decides |
|---|---|
| [`src/holders.mjs`](src/holders.mjs) | Who holds the coin, and whether the list is complete |
| [`src/view-data.mjs`](src/view-data.mjs) | Why a holder is marked |
| [`src/links.mjs`](src/links.mjs) | When shared funding counts as a link |
| [`src/transaction.js`](src/transaction.js) | What each account gained or lost |
| [`src/describe.js`](src/describe.js) | What each step is called |

The request handlers are in [`api/`](api). List your site in `ALLOWED_ORIGINS` to use them.

## Limits

- Marks are not a safety verdict, and a funding link does not prove two wallets share an owner.
- It does not detect bundles or snipers.
- If a coin has too many holders to read, you get the 20 largest token accounts and a note saying so.
- Step names come from each program's own log, which can say anything.
- `watch` uses a third-party feed. Check a swap with `replay`.

The website's interface and 3D model are not in this repo.

## Contributing

Run `npm test` before a pull request. The tests work offline.

Think a result is wrong? Open an issue with the mint or signature.

## License

[MIT](LICENSE). The Lamiscope name and logo are not included.
