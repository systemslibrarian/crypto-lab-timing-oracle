# crypto-lab-timing-oracle

## What It Is

`crypto-lab-timing-oracle` is a browser demo of timing side-channel behavior in string comparison, WebCrypto HMAC-SHA-256 verification, toy RSA arithmetic, and cache-sensitive memory access patterns. It shows vulnerable and constant-time implementations side by side using live browser timing measurements. The core cryptographic primitives in this demo are HMAC-SHA-256 and RSA, while the timing panels illustrate how implementation choices can leak secret-dependent information. HMAC is a symmetric primitive and RSA is an asymmetric primitive, and both are evaluated here under a side-channel threat model where attackers observe timing differences.

Below the panels, a **Python Challenge** lets students write the attack themselves. Their program recovers a 5-byte MAC from modelled comparison times with random noise, and then fails against the constant-time comparison.

## When to Use It

- Use it to teach why constant-time comparison is required for MAC and secret checks, because it makes timing leakage visible with repeatable measurements.
- Use it in secure coding workshops for HMAC and RSA implementations, because it pairs vulnerable and defensive patterns in one place.
- Use it when validating threat modeling assumptions for browser-adjacent crypto code, because it demonstrates how timing observations can still reveal patterns even with reduced timer precision.
- Do NOT use it as a production cryptography library, because it is an educational demo with intentionally vulnerable code paths.

## Live Demo

**[systemslibrarian.github.io/crypto-lab-timing-oracle](https://systemslibrarian.github.io/crypto-lab-timing-oracle/)**

The demo lets you run timing experiments for string comparison, HMAC verification, RSA exponentiation behavior, and cache access timing. You can change controls such as target secret string, attacker guess string, message, and forged MAC hex, then trigger benchmark runs to compare vulnerable versus constant-time outcomes. Iteration counts and experiment parameters are built into each panel button action rather than exposed as free-form inputs. Each panel turns its raw measurements into a plain-language verdict (for example "Timing signal observed this run" or "Signal below noise this run"), scoped to the sample count and machine that produced it rather than asserting the secret is recoverable, renders a chart with a legend and labelled axes, and exposes the underlying numbers in a collapsible data table for screen readers and copy-paste. Benchmarks run after first paint with a visible "Running…" state so the page stays responsive, and charts redraw on resize without re-measuring.

To build intuition independently of noisy browser timers, two panels also include a **deterministic mechanism animation** driven by exact instruction counts (not the clock). Panel 1 steps the vulnerable compare loop byte by byte against your current guess — lighting matched bytes green, stopping visibly at the first mismatch, and showing a running byte-check counter that is lower for the vulnerable path (secret-dependent) than for the constant-time path (always the full length). Panel 3 renders the generated private exponent as a row of bits and animates square-and-multiply performing an extra multiply only on the 1-bits (so its multiply count equals the Hamming weight — the leak) versus the Montgomery ladder doing one square and one multiply on every bit — which is literally what the benchmarked `modPowMontgomeryLadder` does, via a branchless conditional swap, so the animated schedule and the timed routine are the same algorithm. Panel 1 leads with a time-vs-correct-prefix-length line chart (with an optional "modeled, not measured" ideal-signal overlay for when the live timer is too coarse to resolve the leak) and demotes the distribution histogram to the collapsible data section. Every chart carries a plain-language "what am I looking at" caption, and the cache-latency ladder and constant-time panels are annotated inline to say which numbers are measured versus which are a fixed reference.

## Challenge: recover a MAC from noisy times

[Open the Challenge](https://systemslibrarian.github.io/crypto-lab-timing-oracle/#challenge). Panel 2 measures the time of a MAC check for a MAC that it already knows. In the Challenge, students do not know the MAC. They write a Python function `recover(oracle) -> bytes` that finds it. The program runs inside the page.

The game never uses a clock. One time is 100 units for the request, plus 10 units for each byte check of the comparison, plus random noise with a normal distribution (mean 0, standard deviation 10). The byte checks come from the lab's own mechanism models in `src/mechanism.ts`, the ones behind the animation in Panel 1. So the game works the same way on every computer.

**What the program receives.** The service computes the MAC of one public message: HMAC-SHA-256 under a secret key, cut to its first 5 bytes.

- `oracle.info()` returns the public facts: the message, the limits and the time model. It is free, up to 8 times per game.
- `oracle.time_vulnerable(guesses, samples)` sends 1 to 256 guesses to the comparison that stops at the first wrong byte, each guess 1 to 25 times.
- `oracle.time_constant(guesses, samples)` does the same with the comparison that always checks all 5 bytes.
- Both `time_` methods return the list of times for every guess, and whether the service accepted the guess. One guess that is sent once is one request. A game allows 33,000 requests to both comparisons together, in at most 500 calls. So a program puts many guesses into one call.

**What it must return.** The MAC as `bytes`, exactly 5 of them, byte 0 first.

**How a game is won.** The lab's constant-time comparison must accept the returned MAC. One wrong byte loses the game. Every game makes a new secret key, and so a new MAC. An exception, a wrong request, too many requests or calls, a wrong return type or a timeout stops the run as an error. It is never counted as a win.

**What the theory predicts.** The right next byte costs one more byte check, which is as large as the noise of one request. The noise of an average falls with the square root of the number of samples. These rates were worked out by numeric integration of the noise model, not measured:

| Program | Requests per game | Games won |
| --- | --- | --- |
| 1 sample for every guess | 1,280 | about 1 in 277,000 |
| 9 samples for every guess | 9,472 | 10% |
| 16 samples for every guess | 16,640 | 55% |
| 25 samples for every guess | 25,856 | 91% |
| Worked solution: 24 samples, then two more passes over the slowest 64 and 16 guesses | 32,512 | at least 99.99% |
| Worked solution against the constant-time comparison | 32,512 | about 1 in 4 billion |
| Starter: returns five zero bytes | 6 | 1 in 2^40 |

The time of the last byte says nothing, because a right and a wrong last byte both cost 5 byte checks. The program finds this byte from the accepted answer. The work of the attack grows with the length of the MAC: about 8,000 requests for each further byte. A full search gets 256 times longer with each further byte.

**The kit.** The [Python kit](https://systemslibrarian.github.io/crypto-lab-timing-oracle/timing-oracle-python-kit.zip) plays the same game on your own computer with Python 3.10 or newer, and needs nothing else. It holds the starter, the worked solution, a separate Python version of the game and its tests. Its source is in `python/`.

The attack and its remedy are described in [RFC 8439, section 4](https://doi.org/10.17487/RFC8439). A result here says nothing about a real server or a real library.

## What Can Go Wrong

- Naive `==`/`memcmp`-style comparison of secrets, MACs, or tokens returns early on the first mismatched byte, leaking how much of a guess is correct one character at a time.
- Secret-dependent branches and table lookups (square-and-multiply exponentiation, S-box accesses) create data-dependent timing that statistical sampling can amplify into key recovery.
- A "no leak" result in a coarse-timer environment is not a safety proof — a more precise timer, a co-resident attacker, or more samples can resolve a signal this run could not.
- Cache-timing depends on the memory hierarchy and can leak across process and tenant boundaries, so even "constant-time" source can be undermined by the CPU and compiler.
- Source-level constant-time discipline does not guarantee engine-level constant time: a JIT, GC, bounds checks, or string interning can reintroduce data-dependent timing the language cannot control.

## Real-World Usage

- Constant-time comparison (`crypto.timingSafeEqual`, `hmac.compare`, `sodium_memcmp`) is the standard defense for verifying MACs, password hashes, and bearer tokens.
- RSA implementations apply blinding to defend against timing recovery of the private exponent, a class of attack documented by Kocher.
- TLS stacks were hardened against MAC/padding timing oracles such as Lucky 13 by equalizing processing time across valid and invalid records.
- Constant-time programming is a baseline requirement in vetted libraries (libsodium, BoringSSL, the `@noble` family) and in formally verified code such as HACL*.
- Cloud and multi-tenant environments treat cache-timing as a real cross-tenant threat, which is part of why browsers coarsened high-resolution timers after Spectre.

## How to Run Locally

```bash
git clone https://github.com/systemslibrarian/crypto-lab-timing-oracle
cd crypto-lab-timing-oracle
npm install
npm run dev
```

## Related Demos
- [crypto-lab-padding-oracle](https://systemslibrarian.github.io/crypto-lab-padding-oracle/) — another decryption-via-oracle side channel, exploiting CBC/PKCS#7 padding feedback.
- [crypto-lab-kyberslash](https://systemslibrarian.github.io/crypto-lab-kyberslash/) — a real timing attack on ML-KEM via non-constant-time division.
- [crypto-lab-hqc-timing](https://systemslibrarian.github.io/crypto-lab-hqc-timing/) — a decoder timing oracle against the HQC post-quantum KEM.
- [crypto-lab-lattice-fault](https://systemslibrarian.github.io/crypto-lab-lattice-fault/) — fault injection against lattice schemes, a sibling implementation-attack class.
- [crypto-lab-nonce-guard](https://systemslibrarian.github.io/crypto-lab-nonce-guard/) — how nonce misuse, another implementation pitfall, breaks AES-GCM.

## Caveats and Limitations

This is a teaching tool, and two of its mechanisms are illustrative rather than literal. Read these before drawing conclusions from the numbers:

- **The "constant-time" comparators are not guaranteed constant-time at the engine level.** They are written without secret-dependent branches or early exits, which is the correct *source-level* discipline. But JavaScript engines (JIT, bounds checks, string interning, garbage collection) can still introduce data-dependent timing that the language does not let you control. Real constant-time guarantees require a lower-level language and careful compiler/CPU consideration. Treat the constant-time panels as demonstrating the right *pattern*, not a hardened implementation.
- **The L1/L2/L3/DRAM nanosecond figures in the cache panel are fixed illustrative constants, not measurements.** They depict the shape of the memory hierarchy. The *cached vs. uncached* histogram beside them is measured live; the per-level latency table is a static reference diagram, written once into the markup and never rewritten by a benchmark run.

More broadly: browser timers are intentionally coarsened after Spectre mitigations, so a "Signal below noise this run" verdict means this environment could not resolve the leak — not that the underlying code is safe. The vulnerable patterns shown here have leaked real keys in production with precise timers and statistical analysis. The RSA panel uses a deliberately tiny "toy" key for speed and is not a real key size.

## Verification

```bash
npm test                          # Python kit tests, then unit + DOM integration and maintenance error-path controls
npm run test:python               # only the tests of the Python kit
npm run test:challenge-mutations  # 67 deliberate mistakes in the Challenge game; every one must be caught
npm run build                     # type-check (tsc) and produce a production build in dist/
npm run test:e2e                  # build, serve dist/, and drive it in Chromium (claims + a11y + Challenge)
```

The crypto primitives (constant-time comparison, hex parsing, the timing-leak verdicts, and the statistics helpers) are covered by unit tests, and a happy-dom integration test boots the full UI headless. The Challenge game has 14 unit tests in `src/challenge/`, and the Python kit has 15 tests of its own. Both sides reproduce the values in `python/fixtures/mac-recovery.json`, which come from RFC 4231, the OpenSSL command line and a rule worked out by hand. Tests run in CI before every GitHub Pages deploy. No environment variables are required.

`npm run test:e2e` runs three browser suites against the built bundle: `e2e/a11y.spec.ts` (WCAG A/AA across every state the lab renders, at desktop and 380px, in the one theme it ships), `e2e/challenge.spec.ts` (14 tests that run the starter, the worked solution and the control in the page's own Python) and `e2e/claims.spec.ts`, which checks that what the page says matches what it measured. Each panel's verdict is recomputed from the numbers that panel itself rendered — never compared against a fixed sentence — the mechanism counters are checked for internal consistency (inspected + skipped bytes = secret length; naive multiplies = the exponent's Hamming weight), the displayed MAC is re-derived independently with WebCrypto, and every failure path (malformed MAC hex, a fault-injected WebCrypto failure) must both reach its failure state and name its cause. Any uncaught page exception fails the run.

---

*Part of the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*


## Lighthouse quality and publishing

Use Node 22.19+ or Node 24+ and install Chromium with
`npx playwright install chromium`. `npm run quality` builds the application
with a root base and runs Lighthouse 13 three times. The unchanged
`lighthouserc.json` requires accessibility 1.0 and warns below 0.9 for
performance, SEO, and best practices. Each current audit must be readable,
fresh, and complete; runtime errors, missing reports, wrong pages, and failed
audits fail the command. Reports and a passed/failed manifest are retained in
a new `.lighthouseci/audit-*` directory and uploaded by CI even on failure.
Previous reports cannot replace missing current evidence.

`npm run deploy` requests the existing gated `deploy.yml` workflow at `main`.
Unit tests, the production build, and the complete claims/accessibility browser
suite still gate publishing. Lighthouse remains a PR/auto-merge gate with its
existing warning policy. A successful request is not successful deployment;
inspect the workflow and the public application separately. A rejected request
retains its failing exit status.

## Further reading

<!-- BEGIN GENERATED FURTHER READING -->

- **Timing attacks on private-key operations.** Paul C. Kocher. Timing Attacks on Implementations of Diffie-Hellman, RSA, DSS, and Other Systems. Advances in Cryptology – CRYPTO ’96, Springer, 1996, pp. 104-113. [doi:10.1007/3-540-68697-5_9](https://doi.org/10.1007/3-540-68697-5_9). Timing attacks on implementations of Diffie-Hellman, RSA, DSS and other systems; Panel 3 cites this paper beside its square-and-multiply demonstration, and Panel 5 names it as Kocher 1996.
- **Remote timing through network noise.** Scott A. Crosby, Dan S. Wallach, Rudolf H. Riedi. Opportunities and Limits of Remote Timing Attacks. ACM Transactions on Information and System Security 12(3), 2009. [doi:10.1145/1455526.1455530](https://doi.org/10.1145/1455526.1455530). Measures how precisely an attacker can time a server despite network jitter, and designs filters that resolve 15-100 microseconds across the Internet and 100 ns on a local network; the problem of noisy times and repeated samples that the Challenge poses.
- **Lucky Thirteen timing attack on TLS.** Nadhem J. AlFardan, Kenneth G. Paterson. Lucky Thirteen: Breaking the TLS and DTLS Record Protocols. 2013 IEEE Symposium on Security and Privacy, 2013, pp. 526-540. [doi:10.1109/sp.2013.42](https://doi.org/10.1109/sp.2013.42). Distinguishes and recovers plaintext of TLS and DTLS records from small differences in decryption processing time, shown over realistic networks against implementations including OpenSSL; the Lucky Thirteen attack that Panel 5 names.
- **Cache-timing attacks on AES.** Dag Arne Osvik, Adi Shamir, Eran Tromer. Cache Attacks and Countermeasures: The Case of AES. Topics in Cryptology – CT-RSA 2006, Springer, 2005, pp. 1-20. [doi:10.1007/11605805_1](https://doi.org/10.1007/11605805_1). Attacks on AES through the state of the CPU cache, with countermeasures; the cache leak that Panel 4 demonstrates with cached and uncached reads.
- **Timing leaks from JIT compilation.** Tegan Brennan, Nicolás Rosner, Tevfik Bultan. JIT Leaks: Inducing Timing Side Channels through Just-In-Time Compilation. 2020 IEEE Symposium on Security and Privacy, 2020, pp. 1207-1222. [doi:10.1109/sp40000.2020.00007](https://doi.org/10.1109/sp40000.2020.00007). Shows that just-in-time compilation can introduce timing side channels, evaluated on the Java HotSpot VM and Google's V8 JavaScript engine, with examples observable over the Internet; background to the caveat that the constant-time JavaScript here is not guaranteed constant-time at the engine level.
- **Constant-time implementation verification.** José Bacelar Almeida, Manuel Barbosa, Gilles Barthe, François Dupressoir, Michael Emmi. Verifying Constant-Time Implementations. 25th USENIX Security Symposium, 2016, pp. 53-70. [Official proceedings entry](https://www.usenix.org/conference/usenixsecurity16/technical-sessions/presentation/almeida). The published defensive verification method for constant-time software implementations.
- **HMAC specification.** H. Krawczyk, M. Bellare, R. Canetti. HMAC: Keyed-Hashing for Message Authentication. RFC 2104, 1997. [doi:10.17487/RFC2104](https://doi.org/10.17487/RFC2104). The keyed-hash authentication construction used by the verification comparison.
- **RSA specification.** K. Moriarty (editor), B. Kaliski, J. Jonsson, A. Rusch. PKCS #1: RSA Cryptography Specifications Version 2.2. RFC 8017, RFC Editor, 2016. [doi:10.17487/RFC8017](https://doi.org/10.17487/RFC8017). The RSA function and encoding reference for the separate RSA comparison.

<!-- END GENERATED FURTHER READING -->

The page and this list share `src/reading.json`. Run `npm run reading:write` in the application directory after editing it; the build runs `npm run reading:check`. [The verification record](docs/doi-verification.json) records bibliographic metadata and editions. Existing cryptographic code and dated research claims are unchanged.
