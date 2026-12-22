/**
 * One deliberate mistake per entry, in the code that decides who wins the Challenge.
 * check-challenge-mutations.mjs applies them one at a time and requires the named test to fail.
 */
export const sourceFile = "src/challenge/mac-recovery.ts";
export const testFile = "src/challenge/mac-recovery.test.ts";

const pinned = "pins the limits and discloses the public facts and nothing else";
const published = "computes the published HMAC values and the separately computed MAC of this game";
const computed = "reproduces the separately computed times and answers of both comparisons";
const noisy = "adds new noise to every request, from a normal distribution with mean 0 and deviation 1";
const attacked = "is won by averaging in fresh games, and the constant-time comparison gives the program nothing";
const newGame = "computes a new MAC with a new key for every game";
const whole = "needs all five bytes, and one wrong bit in any of them loses";
const explained = "explains a win and every kind of loss in plain words";
const answers = "stops the game on an answer that is not five bytes";
const misuse = "stops the game on a wrong request";
const limits = "allows 33,000 requests to both comparisons together and eight free info calls";
const calls = "allows 500 calls to both comparisons together";
const recorded = "records the MAC, the answer and the requests to both comparisons";

export const mutations = [
  // The win rule.
  { name: "four right bytes are enough", owner: whole,
    before: "won: constantTimeCompareStrings(asText(mac), asText(answer))",
    after: "won: sharedPrefixLength(asText(mac), asText(answer)) >= MAC_BYTES - 1" },
  { name: "the first byte is not compared", owner: whole,
    before: "won: constantTimeCompareStrings(asText(mac), asText(answer))",
    after: "won: constantTimeCompareStrings(asText(mac.slice(1)), asText(answer.slice(1)))" },
  { name: "the lowest bit of a byte does not matter", owner: whole,
    before: "won: constantTimeCompareStrings(asText(mac), asText(answer))",
    after: "won: constantTimeCompareStrings(asText(mac.map((byte) => byte | 1)), asText(answer.map((byte) => byte | 1)))" },
  { name: "every finished game is a win", owner: attacked,
    before: "        won,\n        ...explainRecovery", after: "        won: true,\n        ...explainRecovery" },
  { name: "the right leading bytes are counted wrongly", owner: whole,
    before: "leadingRight: sharedPrefixLength(asText(mac), asText(answer)),",
    after: "leadingRight: mac.filter((byte, index) => byte === answer[index]).length," },

  // What each game draws.
  { name: "every game has the same MAC", owner: newGame,
    before: "options.mac ?? (await issueMac())", after: "options.mac ?? (await macOf(new Uint8Array(32), MESSAGE))" },
  { name: "the key is always zero", owner: newGame,
    before: "return macOf(crypto.getRandomValues(new Uint8Array(32)), MESSAGE);", after: "return macOf(new Uint8Array(32), MESSAGE);" },
  { name: "the key has only one random byte", owner: newGame,
    before: "crypto.getRandomValues(new Uint8Array(32))", after: "crypto.getRandomValues(new Uint8Array(1))" },
  { name: "the MAC is another hash", owner: published,
    before: '{ name: "HMAC", hash: "SHA-256" }', after: '{ name: "HMAC", hash: "SHA-512" }' },
  { name: "the MAC is the end of the HMAC value", owner: published,
    before: ".slice(0, length)", after: ".slice(-length)" },
  { name: "another message", owner: pinned,
    before: 'MESSAGE = "POST /api/transfer?amount=1000"', after: 'MESSAGE = "POST /api/transfer?amount=100"' },
  { name: "a shorter MAC than the page says", owner: pinned,
    before: "export const MAC_BYTES = 5;", after: "export const MAC_BYTES = 4;" },

  // The time model and the noise.
  { name: "both paths stop early", owner: computed,
    before: 'path === "vulnerable" ? traceVulnerableCompare : traceConstantCompare', after: "traceVulnerableCompare" },
  { name: "both paths check every byte", owner: computed,
    before: 'path === "vulnerable" ? traceVulnerableCompare : traceConstantCompare', after: "traceConstantCompare" },
  { name: "the two oracle methods are exchanged", owner: computed,
    before: '      time_vulnerable: timed("vulnerable"),\n      time_constant: timed("constant")',
    after: '      time_vulnerable: timed("constant"),\n      time_constant: timed("vulnerable")' },
  { name: "the number of checks does not reach the time", owner: computed,
    before: "BASE_TIME + CHECK_TIME * operations", after: "BASE_TIME + CHECK_TIME * mac.length" },
  { name: "every guess is accepted", owner: computed,
    before: "accepted: equal", after: "accepted: equal || true" },
  { name: "no guess is accepted", owner: computed,
    before: "accepted: equal", after: "accepted: equal && false" },
  { name: "a slower request", owner: pinned,
    before: "export const BASE_TIME = 100;", after: "export const BASE_TIME = 110;" },
  { name: "a cheaper byte check", owner: pinned,
    before: "export const CHECK_TIME = 10;", after: "export const CHECK_TIME = 5;" },
  { name: "less noise than the page says", owner: pinned,
    before: "export const NOISE_SD = 10;", after: "export const NOISE_SD = 1;" },
  { name: "the noise does not reach the time", owner: computed,
    before: "(time + NOISE_SD * noise())", after: "(time + 0 * noise())" },
  { name: "all samples of a guess share one noise value", owner: computed,
    before: "Array.from({ length: samples }, () => Math.round((time + NOISE_SD * noise()) * 10) / 10)",
    after: "Array<number>(samples).fill(Math.round((time + NOISE_SD * noise()) * 10) / 10)" },
  { name: "the times are not rounded", owner: computed,
    before: "Math.round((time + NOISE_SD * noise()) * 10) / 10", after: "time + NOISE_SD * noise()" },
  { name: "the noise repeats", owner: noisy,
    before: "      crypto.getRandomValues(pool);\n", after: "      pool.fill(7);\n" },
  { name: "the noise is never negative", owner: noisy,
    before: "Math.cos((2 * Math.PI * angle) / 2 ** 32)", after: "Math.abs(Math.cos((2 * Math.PI * angle) / 2 ** 32))" },
  { name: "the noise has another distribution", owner: noisy,
    before: "Math.sqrt(-2 * Math.log((radius + 1) / 2 ** 32))", after: "Math.sqrt(2)" },
  { name: "real games have no noise", owner: noisy,
    before: "options.noise ?? noiseSource()", after: "options.noise ?? (() => 0)" },

  // The limits.
  { name: "more requests than the page says", owner: limits,
    before: "export const REQUEST_BUDGET = 33_000;", after: "export const REQUEST_BUDGET = 33_001;" },
  { name: "a call with many guesses costs one guess", owner: limits,
    before: "const cost = guesses.length * samples;", after: "const cost = samples;" },
  { name: "samples are free", owner: limits,
    before: "const cost = guesses.length * samples;", after: "const cost = guesses.length;" },
  { name: "each comparison has a budget of its own", owner: limits,
    before: "const total = used.vulnerable + used.constant + cost;", after: "const total = used[path] + cost;" },
  { name: "requests are not counted", owner: limits,
    before: "    counted: true,\n", after: "    counted: false,\n" },
  { name: "more calls than the page says", owner: pinned,
    before: "export const MAX_CALLS = 500;", after: "export const MAX_CALLS = 1_000;" },
  { name: "the last allowed call is refused", owner: calls,
    before: "if (calls > MAX_CALLS) {", after: "if (calls >= MAX_CALLS) {" },
  { name: "calls are not counted", owner: calls,
    before: "      calls += 1;\n", after: "" },
  { name: "calls to the constant-time comparison are not counted", owner: calls,
    before: "      calls += 1;\n", after: '      calls += path === "vulnerable" ? 1 : 0;\n' },
  { name: "more info calls than the page says", owner: limits,
    before: "export const INFO_LIMIT = 8;", after: "export const INFO_LIMIT = 9;" },
  { name: "info calls use up the requests", owner: limits,
    before: "        counted: false,\n", after: "        counted: true,\n" },

  // What info() tells.
  { name: "info gives the wrong MAC length", owner: pinned,
    before: "mac_bytes: MAC_BYTES,", after: "mac_bytes: MAC_BYTES + 1," },
  { name: "info gives the wrong budget", owner: pinned,
    before: "request_budget: REQUEST_BUDGET,", after: "request_budget: REQUEST_BUDGET / 2," },
  { name: "info gives the wrong number of calls", owner: pinned,
    before: "max_calls: MAX_CALLS,", after: "max_calls: REQUEST_BUDGET," },
  { name: "info gives the wrong number of guesses", owner: pinned,
    before: "max_guesses_per_call: MAX_GUESSES_PER_CALL,", after: "max_guesses_per_call: MAX_GUESSES_PER_CALL - 1," },
  { name: "info gives the wrong number of samples", owner: pinned,
    before: "max_samples_per_call: MAX_SAMPLES_PER_CALL,", after: "max_samples_per_call: MAX_SAMPLES_PER_CALL - 1," },
  { name: "info gives the wrong base time", owner: pinned,
    before: "base_time: BASE_TIME,", after: "base_time: 0," },
  { name: "info gives the wrong check time", owner: pinned,
    before: "check_time: CHECK_TIME,", after: "check_time: BASE_TIME," },
  { name: "info gives the wrong noise", owner: pinned,
    before: "noise_sd: NOISE_SD\n", after: "noise_sd: 0\n" },
  { name: "info gives another message", owner: pinned,
    before: "    message: MESSAGE,\n", after: '    message: "",\n' },

  // Requests.
  { name: "257 guesses are accepted", owner: misuse,
    before: "export const MAX_GUESSES_PER_CALL = 256;", after: "export const MAX_GUESSES_PER_CALL = 257;" },
  { name: "26 samples are accepted", owner: misuse,
    before: "export const MAX_SAMPLES_PER_CALL = 25;", after: "export const MAX_SAMPLES_PER_CALL = 26;" },
  { name: "an empty list of guesses is accepted", owner: misuse,
    before: "guesses.length < 1 || ", after: "" },
  { name: "zero samples are accepted", owner: misuse,
    before: "(samples as number) < 1 || ", after: "(samples as number) < 0 || " },
  { name: "part of a sample is accepted", owner: misuse,
    before: "!Number.isInteger(samples)", after: 'typeof samples !== "number"' },
  { name: "guesses of any length are accepted", owner: misuse,
    before: " || guess.length !== MAC_BYTES);", after: ");" },
  { name: "text is accepted as a guess", owner: misuse,
    before: "!(guess instanceof Uint8Array) || guess.length !== MAC_BYTES", after: "guess.length !== MAC_BYTES && guess.length !== 2 * MAC_BYTES" },
  { name: "a third argument is ignored", owner: misuse,
    before: "argument.length !== 2", after: "argument.length < 2" },
  { name: "info accepts an argument", owner: misuse,
    before: "!Array.isArray(argument) || argument.length > 0", after: "Array.isArray(argument) && argument.length > 0" },

  // Answers.
  { name: "an answer of any length is accepted", owner: answers,
    before: "raw.length !== MAC_BYTES", after: "raw.length === 0" },
  { name: "text gets no advice", owner: answers,
    before: 'typeof raw === "string"', after: 'typeof raw === "symbol"' },
  { name: "a list of numbers is accepted as an answer", owner: answers,
    before: "  if (!(raw instanceof Uint8Array)) {", after: "  if (Array.isArray(raw)) return Uint8Array.from(raw);\n  if (!(raw instanceof Uint8Array)) {" },

  // What the student reads.
  { name: "the result does not say that nothing was sent", owner: explained,
    before: "if (total === 0) {", after: "if (total < 0) {" },
  { name: "the result does not explain the constant-time comparison", owner: explained,
    before: "} else if (used.vulnerable === 0) {", after: "} else if (used.vulnerable < 0) {" },
  { name: "the result does not explain the last byte", owner: explained,
    before: "leadingRight === MAC_BYTES - 1", after: "leadingRight === MAC_BYTES" },
  { name: "the result gives the wrong total", owner: explained,
    before: "const total = used.vulnerable + used.constant;", after: "const total = used.vulnerable;" },
  { name: "the requests are not added up", owner: recorded,
    before: "used[path] += guesses.length * samples;", after: "used[path] = guesses.length * samples;" },
  { name: "the record exchanges the two comparisons", owner: recorded,
    before: "requests_vulnerable: used.vulnerable,\n          requests_constant: used.constant",
    after: "requests_vulnerable: used.constant,\n          requests_constant: used.vulnerable" },
  { name: "the record shows the answer as the MAC", owner: recorded,
    before: "mac: hexString(mac),", after: "mac: hexString(answer)," }
];
