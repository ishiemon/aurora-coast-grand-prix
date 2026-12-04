# Aurora Coast Grand Prix

An original 2D top-down racing game for the browser: three coastal circuits, eight named rival machines, checkpoint-gated laps, drift and event moments, and a results screen that replays how each race was decided.

[![make.fun competition](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/ishiemon/aurora-coast-grand-prix/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/ishiemon/aurora-coast-grand-prix/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

Entry for the make.fun competition **Make the best racing game** (best-racing-game-20261202-2000):
https://make.fun/bounty/best-racing-game-20261202-2000

## Play

Serve `game/` with any static HTTP server and open `game/index.html` in desktop Chrome. The game runs entirely from its own files, with keyboard and mouse, and needs no network.

`node serve.ts` serves the game locally on http://localhost:8080.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to the output directory and writes `dossier.json` with `buildDossier` from `vendor/makefun-game.ts`, as the competition kit prescribes.

## License

MIT — see `LICENSE`.

## About this repository

This repository is an entry for a [make.fun](https://make.fun) competition. make.fun is a contest platform where participants build software with AI assistance and compete on the quality of the result. The code here was produced as a contest submission, with AI tools used as part of the process.
