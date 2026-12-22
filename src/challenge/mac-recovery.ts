/**
 * Challenge game: recover a short MAC from the modelled time of a comparison.
 *
 * Every game computes a new MAC with a new random key. The student's program sends guesses for it
 * and receives, for every request, the answer (accepted or refused) and a time. The time is
 * modelled, never measured with a clock:
 *
 *   time = BASE_TIME + CHECK_TIME x (byte checks that the comparison makes) + random noise
 *
 * The number of byte checks comes from the lab's two real mechanism models, the ones that drive
 * the animation in Panel 1:
 *
 *   time_vulnerable  traceVulnerableCompare  stops at the first wrong byte
 *   time_constant    traceConstantCompare    always checks every byte
 *
 * The lab's own constant-time comparison decides whether the returned MAC is right.
 */

import { createBudgetedGame, hexString, type KitJudgement, type StudentGame, type WireValue } from "crypto-lab-hidden-bit/experiments";
import { traceConstantCompare, traceVulnerableCompare } from "../mechanism";
import { constantTimeCompareStrings, sharedPrefixLength } from "../strcmp";

/** The message in Panel 2. It is public. Only its MAC under the service's key is secret. */
export const MESSAGE = "POST /api/transfer?amount=1000";
/** The MAC is the first 5 bytes of HMAC-SHA-256. That is far too short for real use. */
export const MAC_BYTES = 5;
/** One guess sent once is one request. Both comparisons share this budget. */
export const REQUEST_BUDGET = 33_000;
/**
 * Calls to both comparisons together. Every call takes a moment on the page: 1,000 calls can use up the 4 seconds of a
 * game, and above 1,024 calls the page's runner stops the game without a helpful message. So this limit comes first and
 * tells the student what to change.
 */
export const MAX_CALLS = 500;
export const MAX_GUESSES_PER_CALL = 256;
export const MAX_SAMPLES_PER_CALL = 25;
/** `oracle.info()` is free and always returns the same values. */
export const INFO_LIMIT = 8;

/** The time model, in simulated time units. */
export const BASE_TIME = 100;
export const CHECK_TIME = 10;
export const NOISE_SD = 10;

export type ComparePath = "vulnerable" | "constant";

/** A source of independent noise with mean 0 and standard deviation 1 (Box-Muller, from the browser's secure random numbers). */
export function noiseSource(): () => number {
  const pool = new Uint32Array(1024);
  let next = pool.length;
  return () => {
    if (next === pool.length) {
      crypto.getRandomValues(pool);
      next = 0;
    }
    const [radius, angle] = [pool[next], pool[next + 1]];
    next += 2;
    return Math.sqrt(-2 * Math.log((radius + 1) / 2 ** 32)) * Math.cos((2 * Math.PI * angle) / 2 ** 32);
  };
}

/** The first bytes of HMAC-SHA-256 of the message. */
export async function macOf(keyBytes: Uint8Array<ArrayBuffer>, message: string, length = MAC_BYTES): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return new Uint8Array(mac).slice(0, length);
}

/** The service's MAC of the public message under a new random key. */
export function issueMac(): Promise<Uint8Array> {
  return macOf(crypto.getRandomValues(new Uint8Array(32)), MESSAGE);
}

/** The lab's comparisons work on text. One byte becomes one character, so one character check is one byte check. */
const asText = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

export interface TimedReply {
  readonly times: number[];
  readonly accepted: boolean;
}

/** Send one guess `samples` times. The checks are the same every time, and the noise is new every time. */
export function sendGuess(path: ComparePath, mac: Uint8Array, guess: Uint8Array, samples: number, noise: () => number): TimedReply {
  const compare = path === "vulnerable" ? traceVulnerableCompare : traceConstantCompare;
  const { operations, equal } = compare(asText(mac), asText(guess));
  const time = BASE_TIME + CHECK_TIME * operations;
  return {
    times: Array.from({ length: samples }, () => Math.round((time + NOISE_SD * noise()) * 10) / 10),
    accepted: equal
  };
}

/** The public facts. The program has to find out itself how to use them. */
export function publicInfo(): WireValue {
  return {
    message: MESSAGE,
    mac_bytes: MAC_BYTES,
    request_budget: REQUEST_BUDGET,
    max_calls: MAX_CALLS,
    max_guesses_per_call: MAX_GUESSES_PER_CALL,
    max_samples_per_call: MAX_SAMPLES_PER_CALL,
    base_time: BASE_TIME,
    check_time: CHECK_TIME,
    noise_sd: NOISE_SD
  };
}

export interface RecoveryEvaluation {
  /** How many bytes at the start of the answer are right. */
  readonly leadingRight: number;
  readonly won: boolean;
}

/** The lab's constant-time comparison must accept the whole MAC. */
export function evaluateRecovery(mac: Uint8Array, answer: Uint8Array): RecoveryEvaluation {
  return {
    leadingRight: sharedPrefixLength(asText(mac), asText(answer)),
    won: constantTimeCompareStrings(asText(mac), asText(answer))
  };
}

const grouped = (value: number): string => value.toLocaleString("en-US");

/** Say what happened in plain words. The requests that the program sent point to the reason of a loss. */
export function explainRecovery(
  mac: Uint8Array,
  answer: Uint8Array,
  used: Readonly<Record<ComparePath, number>>
): { readonly title: string; readonly detail: string } {
  const { leadingRight, won } = evaluateRecovery(mac, answer);
  const total = used.vulnerable + used.constant;
  if (won) {
    return {
      title: "MAC recovered",
      detail: `The constant-time comparison accepts your MAC ${hexString(mac)}. You used ${grouped(total)} of ${grouped(REQUEST_BUDGET)} requests: ${grouped(used.vulnerable)} to the vulnerable comparison and ${grouped(used.constant)} to the constant-time comparison.`
    };
  }
  let reason = "The vulnerable comparison stops at the first wrong byte, so all bytes after it are only guesses. Look at the noise too: did you take enough samples to see one more byte check through it?";
  if (total === 0) {
    reason = "Your program sent no requests, so it could only guess.";
  } else if (used.vulnerable === 0) {
    reason = "All your requests went to the constant-time comparison. Its time does not depend on the guess, so it says nothing about the MAC.";
  } else if (leadingRight === MAC_BYTES - 1) {
    reason = `Only the last byte is wrong. Its time says nothing, because a right and a wrong last byte both cost ${MAC_BYTES} byte checks. Look at "accepted" for this byte.`;
  }
  return {
    title: `${leadingRight} of ${MAC_BYTES} leading bytes right`,
    detail: `The MAC was ${hexString(mac)}, and your answer was ${hexString(answer)}. The first wrong byte is byte ${leadingRight} (the count starts at 0). ${reason}`
  };
}

/** Check the two arguments of a request. A wrong one ends the game as an error. */
function readRequest(argument: unknown, path: ComparePath): { guesses: Uint8Array[]; samples: number } {
  if (!Array.isArray(argument) || argument.length !== 2) {
    throw new Error(`Call oracle.time_${path}(guesses, samples) with two values: a list of guesses and the number of samples for each guess.`);
  }
  const [guesses, samples] = argument as [unknown, unknown];
  if (!Array.isArray(guesses) || guesses.length < 1 || guesses.length > MAX_GUESSES_PER_CALL) {
    throw new Error(`The guesses must be a list with 1 to ${MAX_GUESSES_PER_CALL} guesses. Put a single guess into a list too: [guess].`);
  }
  const bad = guesses.findIndex((guess) => !(guess instanceof Uint8Array) || guess.length !== MAC_BYTES);
  if (bad !== -1) {
    throw new Error(`The guess at position ${bad} is not a bytes value with exactly ${MAC_BYTES} bytes.`);
  }
  if (!Number.isInteger(samples) || (samples as number) < 1 || (samples as number) > MAX_SAMPLES_PER_CALL) {
    throw new Error(`The number of samples must be a whole number from 1 to ${MAX_SAMPLES_PER_CALL}.`);
  }
  return { guesses: guesses as Uint8Array[], samples: samples as number };
}

/** Check the shape of the answer. A wrong shape is an error, never a loss. */
function readAnswer(raw: unknown): Uint8Array {
  if (typeof raw === "string") {
    throw new Error(`recover(oracle) must return ${MAC_BYTES} bytes, but it returned text (str). Use bytes.fromhex(text) to turn hex text into bytes.`);
  }
  if (!(raw instanceof Uint8Array)) {
    throw new Error(`recover(oracle) must return the MAC as bytes. Use bytes(values) to turn a list of numbers into bytes.`);
  }
  if (raw.length !== MAC_BYTES) {
    throw new Error(`recover(oracle) must return exactly ${MAC_BYTES} bytes, but your answer has ${raw.length}.`);
  }
  return raw;
}

export interface MacRecoveryOptions {
  /** A fixed MAC for tests. Real games always compute a new one. */
  readonly mac?: Uint8Array;
  /** Fixed noise for tests, in standard deviations. */
  readonly noise?: () => number;
}

/** One fresh game for the browser Challenge. */
export async function createMacRecoveryChallenge(options: MacRecoveryOptions = {}): Promise<StudentGame<Uint8Array>> {
  const mac = options.mac ?? (await issueMac());
  const noise = options.noise ?? noiseSource();
  const used: Record<ComparePath, number> = { vulnerable: 0, constant: 0 };
  let calls = 0;
  const timed = (path: ComparePath) => ({
    counted: true,
    // Runs once for each call and before `run`, so a call that breaks a rule is refused before any guess is sent.
    cost: (argument: unknown): number => {
      calls += 1;
      if (calls > MAX_CALLS) {
        throw new Error(`This game allows at most ${MAX_CALLS} calls to the two comparisons together. Put many guesses into one list: one call takes up to ${MAX_GUESSES_PER_CALL}.`);
      }
      const { guesses, samples } = readRequest(argument, path);
      const cost = guesses.length * samples;
      const total = used.vulnerable + used.constant + cost;
      if (total > REQUEST_BUDGET) {
        throw new Error(`This game allows ${grouped(REQUEST_BUDGET)} requests to both comparisons together. This call adds ${grouped(cost)} (guesses x samples), so your total would be ${grouped(total)}.`);
      }
      return cost;
    },
    run(argument: unknown): WireValue {
      const { guesses, samples } = readRequest(argument, path);
      used[path] += guesses.length * samples;
      const replies = guesses.map((guess) => sendGuess(path, mac, guess, samples, noise));
      return { times: replies.map((reply) => reply.times), accepted: replies.map((reply) => reply.accepted) };
    }
  });

  return createBudgetedGame<Uint8Array>({
    budget: REQUEST_BUDGET,
    publicLimit: INFO_LIMIT,
    methods: {
      info: {
        counted: false,
        run(argument: unknown): WireValue {
          if (!Array.isArray(argument) || argument.length > 0) {
            throw new Error("Call oracle.info() with nothing between the parentheses.");
          }
          return publicInfo();
        }
      },
      time_vulnerable: timed("vulnerable"),
      time_constant: timed("constant")
    },
    parseResult: readAnswer,
    judge(answer: Uint8Array): KitJudgement {
      const { won, leadingRight } = evaluateRecovery(mac, answer);
      return {
        won,
        ...explainRecovery(mac, answer, used),
        record: {
          mac: hexString(mac),
          returned: hexString(answer),
          leading_bytes_right: leadingRight,
          requests_vulnerable: used.vulnerable,
          requests_constant: used.constant
        }
      };
    }
  });
}
