import type { StudentGame } from "crypto-lab-hidden-bit/experiments";
import { describe, expect, it, vi } from "vitest";
import fixture from "../../python/fixtures/mac-recovery.json";
import {
  CHECK_TIME,
  createMacRecoveryChallenge,
  evaluateRecovery,
  explainRecovery,
  INFO_LIMIT,
  issueMac,
  MAC_BYTES,
  macOf,
  MAX_CALLS,
  MAX_GUESSES_PER_CALL,
  MAX_SAMPLES_PER_CALL,
  MESSAGE,
  noiseSource,
  REQUEST_BUDGET,
  sendGuess,
  type ComparePath
} from "./mac-recovery";

/** Expected values from RFC 4231, the OpenSSL command line and a rule worked out by hand. */
const bytes = (hex: string): Uint8Array<ArrayBuffer> => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const hex = (value: Uint8Array): string => Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
const MAC = bytes(fixture.mac);
const PATHS: readonly ComparePath[] = ["vulnerable", "constant"];

type Game = StudentGame<Uint8Array>;
type Reply = { times: number[][]; accepted: boolean[] };
type Outcome = { won: boolean; title: string; detail: string; record: Record<string, unknown> };

const send = async (game: Game, path: ComparePath, guesses: unknown, samples: unknown = 1): Promise<Reply> =>
  (await game.oracles[`time_${path}`]([guesses, samples])) as unknown as Reply;
const finish = async (game: Game, answer: Uint8Array): Promise<Outcome> =>
  (await game.finish(game.parseResult(answer))) as unknown as Outcome;

const guessWith = (known: number[], next: number): Uint8Array =>
  Uint8Array.from({ length: MAC_BYTES }, (_, index) => known[index] ?? (index === known.length ? next : 0));
const allBytes = Array.from({ length: 256 }, (_, value) => value);

/** The worked attack: three passes of 24 samples for each byte with a time signal, then "accepted" for the last byte. */
async function attack(game: Game, path: ComparePath): Promise<Uint8Array> {
  const known: number[] = [];
  while (known.length < MAC_BYTES - 1) {
    const totals = new Array<number>(256).fill(0);
    let alive = allBytes;
    for (const keep of [64, 16, 1]) {
      const { times } = await send(game, path, alive.map((value) => guessWith(known, value)), 24);
      alive.forEach((value, index) => {
        totals[value] += times[index].reduce((sum, time) => sum + time, 0);
      });
      alive = [...alive].sort((a, b) => totals[b] - totals[a]).slice(0, keep);
    }
    known.push(alive[0]);
  }
  const { accepted } = await send(game, path, allBytes.map((value) => guessWith(known, value)));
  return guessWith(known, Math.max(0, accepted.indexOf(true)));
}

describe("MAC recovery Challenge", () => {
  it("pins the limits and discloses the public facts and nothing else", async () => {
    expect([MAC_BYTES, REQUEST_BUDGET, MAX_CALLS, MAX_GUESSES_PER_CALL, MAX_SAMPLES_PER_CALL, INFO_LIMIT]).toEqual([5, 33_000, 500, 256, 25, 8]);
    const game = await createMacRecoveryChallenge({ mac: MAC });
    const info = await game.oracles.info([]);
    expect(info).toEqual({
      message: "POST /api/transfer?amount=1000",
      mac_bytes: 5,
      request_budget: 33_000,
      max_calls: 500,
      max_guesses_per_call: 256,
      max_samples_per_call: 25,
      base_time: 100,
      check_time: 10,
      noise_sd: 10
    });
  });

  it("computes the published HMAC values and the separately computed MAC of this game", async () => {
    for (const { key, message, mac } of fixture.rfc4231) {
      expect(hex(await macOf(bytes(key), message, mac.length / 2))).toBe(mac);
    }
    expect(MESSAGE).toBe(fixture.message);
    expect(hex(await macOf(bytes(fixture.key), MESSAGE))).toBe(fixture.mac);
    expect(hex(await macOf(bytes(fixture.key), MESSAGE, 32))).toBe(fixture.full_mac);
  });

  it("reproduces the separately computed times and answers of both comparisons", async () => {
    for (const path of PATHS) {
      let draw = 0;
      const game = await createMacRecoveryChallenge({ mac: MAC, noise: () => fixture.noise[draw++ % fixture.noise.length] });
      const reply = await send(game, path, fixture.guesses.map((row) => bytes(row.guess)), fixture.noise.length);
      expect(reply).toEqual({
        times: fixture.guesses.map((row) => (path === "vulnerable" ? row.vulnerable_times : row.constant_times)),
        accepted: fixture.guesses.map((row) => row.accepted)
      });
      expect(draw).toBe(fixture.guesses.length * fixture.noise.length);
    }
  });

  it("adds new noise to every request, from a normal distribution with mean 0 and deviation 1", async () => {
    const draws = Array.from({ length: 20_000 }, noiseSource());
    const mean = draws.reduce((sum, value) => sum + value, 0) / draws.length;
    const deviation = Math.sqrt(draws.reduce((sum, value) => sum + (value - mean) ** 2, 0) / draws.length);
    // Each bound is more than five standard errors wide.
    expect(Math.abs(mean)).toBeLessThan(0.04);
    expect(Math.abs(deviation - 1)).toBeLessThan(0.03);
    expect(Math.abs(draws.filter((value) => Math.abs(value) > 2).length / draws.length - 0.0455)).toBeLessThan(0.008);

    const game = await createMacRecoveryChallenge({ mac: MAC });
    const { times } = await send(game, "constant", [MAC, MAC], 25);
    // 50 times with one decimal and a deviation of 10: some may be equal, but never most of them.
    expect(new Set(times.flat()).size).toBeGreaterThan(25);
  });

  it("is won by averaging in fresh games, and the constant-time comparison gives the program nothing", async () => {
    const won = await createMacRecoveryChallenge();
    expect(await finish(won, await attack(won, "vulnerable"))).toMatchObject({ won: true, title: "MAC recovered" });

    const control = await createMacRecoveryChallenge();
    const lost = await finish(control, await attack(control, "constant"));
    expect(lost.won).toBe(false);
    expect(lost.detail).toContain("All your requests went to the constant-time comparison");
  });

  it("computes a new MAC with a new key for every game", async () => {
    const importKey = vi.spyOn(crypto.subtle, "importKey");
    const macs = new Set<string>();
    for (let trial = 0; trial < 6; trial += 1) {
      macs.add(hex(await issueMac()));
      macs.add(String((await finish(await createMacRecoveryChallenge(), new Uint8Array(MAC_BYTES))).record.mac));
    }
    const keys = importKey.mock.calls.map((call) => hex(call[1] as Uint8Array));
    importKey.mockRestore();
    expect(macs.size).toBe(12);
    for (const mac of macs) expect(mac).toMatch(/^[0-9a-f]{10}$/);
    // A short key could be found by trying every key.
    expect(new Set(keys).size).toBe(12);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it("needs all five bytes, and one wrong bit in any of them loses", () => {
    expect(evaluateRecovery(MAC, MAC)).toEqual({ leadingRight: 5, won: true });
    for (let position = 0; position < MAC_BYTES; position += 1) {
      const wrong = MAC.slice();
      wrong[position] ^= 1;
      expect(evaluateRecovery(MAC, wrong)).toEqual({ leadingRight: position, won: false });
    }
  });

  it("explains a win and every kind of loss in plain words", () => {
    const explain = (answer: string, vulnerable: number, constant: number): string => {
      const { title, detail } = explainRecovery(MAC, bytes(answer), { vulnerable, constant });
      return `${title}: ${detail}`;
    };
    expect(explain(fixture.mac, 32_512, 256)).toBe(
      "MAC recovered: The constant-time comparison accepts your MAC 16ae59f551. You used 32,768 of 33,000 requests: 32,512 to the vulnerable comparison and 256 to the constant-time comparison."
    );
    expect(explain("16ae000000", 500, 1)).toMatch(
      /^2 of 5 leading bytes right: The MAC was 16ae59f551, and your answer was 16ae000000\. The first wrong byte is byte 2 \(the count starts at 0\)\. .*did you take enough samples/
    );
    expect(explain("0000000000", 0, 0)).toContain("sent no requests");
    expect(explain("0000000000", 0, 1)).toContain("went to the constant-time comparison");
    expect(explain("16ae59f500", 1, 0)).toContain('both cost 5 byte checks. Look at "accepted"');
    expect(explain("16ae59f500", 0, 1)).toContain("went to the constant-time comparison");
  });

  it("stops the game on an answer that is not five bytes", async () => {
    const game = await createMacRecoveryChallenge({ mac: MAC });
    expect(game.parseResult(MAC)).toEqual(MAC);
    expect(() => game.parseResult(fixture.mac)).toThrow(/returned text.*bytes\.fromhex/);
    for (const wrong of [null, 7, [...MAC], { mac: MAC }]) expect(() => game.parseResult(wrong)).toThrow(/must return the MAC as bytes/);
    for (const length of [0, 4, 6, 32]) expect(() => game.parseResult(new Uint8Array(length))).toThrow(new RegExp(`exactly 5 bytes, but your answer has ${length}`));
  });

  it("stops the game on a wrong request", async () => {
    const refuse = async (argument: unknown, says: RegExp): Promise<void> => {
      for (const path of PATHS) {
        const game = await createMacRecoveryChallenge({ mac: MAC });
        await expect(game.oracles[`time_${path}`](argument)).rejects.toThrow(says);
        await expect(game.oracles.info([])).rejects.toThrow(/ended/);
      }
    };
    for (const argument of [[], null, MAC, [[MAC]], [[MAC], 1, 1]]) await refuse(argument, /\(guesses, samples\) with two values/);
    for (const guesses of [MAC, fixture.mac, null, [], Array<unknown>(257).fill(MAC)]) await refuse([guesses, 1], /list with 1 to 256 guesses/);
    for (const guess of [fixture.mac, [...MAC], MAC.slice(1), new Uint8Array(6), 7]) await refuse([[MAC, guess], 1], /guess at position 1 is not a bytes value with exactly 5 bytes/);
    for (const samples of [0, -1, 26, 1.5, "1", true, null]) await refuse([[MAC], samples], /whole number from 1 to 25/);

    const game = await createMacRecoveryChallenge({ mac: MAC });
    await expect(game.oracles.info(1)).rejects.toThrow(/nothing between the parentheses/);
    const full = await createMacRecoveryChallenge({ mac: MAC });
    expect((await send(full, "vulnerable", Array<unknown>(256).fill(MAC), 25)).times.at(-1)).toHaveLength(25);
  });

  it("allows 33,000 requests to both comparisons together and eight free info calls", async () => {
    const guesses = Array<Uint8Array>(240).fill(MAC);
    const spend = async (): Promise<Game> => {
      const game = await createMacRecoveryChallenge({ mac: MAC, noise: () => 0 });
      for (let call = 0; call < INFO_LIMIT; call += 1) await game.oracles.info([]);
      for (let call = 0; call < 5; call += 1) await send(game, PATHS[call % 2], guesses, 25);
      await send(game, "constant", guesses.slice(0, 120), 25);
      return game;
    };
    expect(await finish(await spend(), MAC)).toMatchObject({ won: true });
    for (const path of PATHS) await expect(send(await spend(), path, [MAC])).rejects.toThrow(/allows 33,000 requests to both.*This call adds 1 .*would be 33,001/);
    await expect((await spend()).oracles.info([])).rejects.toThrow(/at most 8 calls/);

    // A call counts with all its guesses and samples, before any of them is sent.
    const large = await createMacRecoveryChallenge({ mac: MAC, noise: () => 0 });
    for (let call = 0; call < 5; call += 1) await send(large, PATHS[call % 2], guesses, 25);
    await expect(send(large, "vulnerable", guesses, 13)).rejects.toThrow(/This call adds 3,120 .*would be 33,120/);
  });

  it("allows 500 calls to both comparisons together", async () => {
    // Above 1,024 calls of all kinds, the page's runner stops a game without saying what to change. This limit must come first.
    expect(MAX_CALLS + INFO_LIMIT).toBeLessThan(1_024);
    const call = async (): Promise<Game> => {
      const game = await createMacRecoveryChallenge({ mac: MAC });
      for (let number = 0; number < 500; number += 1) await send(game, PATHS[number % 2], [MAC]);
      return game;
    };
    expect(await finish(await call(), MAC)).toMatchObject({ won: true, record: { requests_vulnerable: 250, requests_constant: 250 } });
    for (const path of PATHS) await expect(send(await call(), path, [MAC])).rejects.toThrow(/at most 500 calls to the two comparisons.*takes up to 256/);
  });

  it("records the MAC, the answer and the requests to both comparisons", async () => {
    const game = await createMacRecoveryChallenge({ mac: MAC });
    await send(game, "vulnerable", [MAC, MAC], 3);
    await send(game, "vulnerable", [MAC], 1);
    await send(game, "constant", [MAC], 2);
    expect(await finish(game, bytes("16ae590000"))).toMatchObject({
      won: false,
      record: { mac: "16ae59f551", returned: "16ae590000", leading_bytes_right: 3, requests_vulnerable: 7, requests_constant: 2 }
    });
  });

  it("gives equal averages of nine samples the success rate that theory predicts", () => {
    // One byte, 256 guesses, nine samples each, take the slowest: 56.7% by numeric integration.
    // The standard error over 200 bytes is 3.5%, and the bounds are five standard errors wide.
    const trials = 200;
    const noise = noiseSource();
    let right = 0;
    for (let trial = 0; trial < trials; trial += 1) {
      const averages = allBytes.map((value) => {
        const { times } = sendGuess("vulnerable", MAC, guessWith([MAC[0]], value), 9, noise);
        return times.reduce((sum, time) => sum + time, 0) / times.length;
      });
      if (averages.indexOf(Math.max(...averages)) === MAC[1]) right += 1;
    }
    expect(CHECK_TIME).toBe(10);
    expect(right / trials).toBeGreaterThan(0.39);
    expect(right / trials).toBeLessThan(0.74);
  });
});
