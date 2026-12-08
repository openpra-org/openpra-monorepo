## PRAXIS (PRA eXecution and Insight System)

PRAXIS is a command line tool for Probabilistic Risk Assessment (PRA). This repository contains Rust based implementations of PDAG based algorithms, taking inspiration from techniques introduced by PRA practitioners over the years.

## Installation

### Prerequisites

- Rust 1.70+ (install from [rustup.rs](https://rustup.rs))
- A C++17 compiler for the unchanged SciPy inverse-CDF kernels used by HCL LHS
- For GPU acceleration: CUDA Toolkit 11.0+

### From Source

```bash
# Clone repository
git clone https://github.com/rasheeqqua/praxis.git
cd praxis

# Build (CPU-only)
cargo build --release

# Build with GPU support
cargo build --release --features gpu

# CUDA (NVIDIA)
cargo build --release --features cuda

# Install to system
cargo install --path .

# Run tests
cargo test --lib --tests
```

### Code Quality

```bash
# Format code
cargo fmt

# Lint
cargo clippy -- -D warnings

# Check without building
cargo check
```

## Direct ZBDD cut-set enumeration

`zbdd-direct` constructs the cut-set ZBDD directly from the fault-tree PDAG. It does not build a BDD first and does not apply delete-term approximation.

```bash
praxis-cli model.xml --algorithm zbdd-direct --analysis cutsets-and-probability --approximation mcub --limit-order 6 --output result.xml
```

Order and probability limits are applied during coherent-model construction. Complemented logic is completed by exact consensus before final limits are applied. The direct algorithm currently supports fault-tree input.

`zbdd-end-state` groups event-tree sequence cut sets by end-state name in one shared ZBDD manager. Its output contains grouped cut sets and does not include end-state probability.

## Hybrid Causal Logic

PRAXIS can quantify selected fault-tree basic events through a discrete
TensorBayes network while leaving unbound events independent. HCL is opt-in and
does not change the existing OpenPSA XML or PBF workflows:

```bash
cargo run -- fault-tree.xml --hcl-request hcl-request.json
```

The command emits a JSON result. Canonical BN JSON, embedded XDSL, and XDSL file
sources are supported by request schema version 1. With `--hcl-circuit
<top|joint|evidence>`, PRAXIS writes the same request as one circuit over
independent basic events and runs any `--algorithm` on it, Monte Carlo by
default. With `--hcl-circuit inference`, one Monte Carlo run gives the forward
value `P(top | V = s)` and the backward value `P(V = s | top)` of every network
state; for a rare top event, `--vrt ce-is` gives the top event and the joints
of the states from one CE-IS run. See
[`src/hcl/REQUEST_SCHEMA.md`](src/hcl/REQUEST_SCHEMA.md) for the complete input
contract, including a runnable correlated-AND example. This HCL CLI quantifies
one FT top event; HCL ET runs, evidence batches, uncertainty and point hazard
convolution use the separate Rust application API and Node addon. See the
[capability and source table](src/hcl/README.md#execution-scope-and-sources).

Numerical verification compares conditional Shannon traversal with a frozen
legacy unified network, a test-only Rust unified-network conversion, and direct
enumeration. See [`docs/HCL_VERIFICATION.md`](docs/HCL_VERIFICATION.md).

## Cross-entropy importance sampling

`--vrt ce-is` estimates a rare top-event probability on the CPU by
cross-entropy importance sampling in stages. It draws the inputs with the
`sparse` sampler described below, or with `--sampler sliced64`:

```bash
praxis-cli model.xml --algorithm monte-carlo --vrt ce-is --is-target-width 0.05 --is-confidence 0.99 --is-report ceis.json --output result.xml
```

The stages follow the multi-stage Cross-Entropy Adaptive Importance Sampling
(CE-AIS) algorithm of Batikh and Diaconeasa, with the defaults of its Case B,
and add by default a screen of the pilot after Rubinstein and Glynn (2009),
described below, which the study does not have. Each tilt acts on the rarer
value of an input, so an input with a probability near 1 is tilted toward 0.

- Stage 0, a pilot at 20 times the rarer value of each input, chooses the 50
  inputs that pass the screen and whose rarer value occurs most often among the
  hits, at least 3 times.
- Stage 1 samples the chosen inputs at 25 times and the others at 2 times.
- A cross-entropy refit with shrinkage, a cap of 50 times and a minimum of
  effective hits gives the proposal of Stage 2, which samples the defensive
  mixture of 90% refit proposal and 10% base tilt. Stage 2 stops when the
  normal interval at `--is-confidence` has the relative width
  `--is-target-width`.
- Stage 3, a refit on the pooled sums of Stages 1 and 2 in the same mixture,
  runs only when Stage 2 ends above 1.5 times the target width.

`--is-stage-samples N0,N1,N2,N3` sets the samples of Stages 0 and 1 and the
caps of Stages 2 and 3 (0 skips Stage 0 or Stage 3). The estimate, its
interval, `num-trials` and `successes` come from the final stage. The
`importance-sampling` element of the report gives every stage and the samples
of all stages, and `--is-report` writes the run as JSON with the state of each
stage after each block. Every stage draws its own Philox stream and stops only
at the end of a block of 2^17 samples, so the result depends on the seed and
the settings, not on `--threads`.

The stop reads the estimated relative standard error. A stage that has not yet
visited a part of the top event that its proposal makes rare, such as a cut set
of higher order, can meet the target with an estimate and an interval that are
too low. `--is-min-samples N` holds the stop of Stages 2 and 3 until the stage
has drawn N samples, rounded up to whole blocks (default 0, the rule of the
study).

The pilot rule of the study chooses the 50 inputs with the most hits, so in a
model with many inputs that the top event does not depend on, such inputs can
fill the choice, take the high tilt, and make the weights of Stage 1
degenerate. Stages 2 and 3 can then meet the target with an interval that does
not hold the probability. For this reason the pilot screens the inputs by
default, after the screening method of Rubinstein and Glynn (2009), which keeps
the parameters that do not move the rare event at their nominal values. An
input stays active only if its rarer value occurs among the pilot hits at least
Z = 4 binomial standard deviations more often than the pilot proposal gives it.
The other inputs keep their probabilities in every stage, and the base tilt
counts only the active inputs. The screen does not ask for 3 hits: an input
whose rarer value occurs once or twice among the pilot hits passes it when that
count is Z standard deviations above the pilot proposal, and it then stays
active, cannot be chosen, and keeps its tilt in the base proposal. A screen
that asked for 3 hits kept a cut set that the pilot hit once or twice at its
probability in every stage, and the run missed that cut set with a narrow
interval. The report gives the active inputs as `active-inputs`.
`--is-screen Z` sets Z, and `--is-screen off` restores the pilot rule of the
study.

`sliced64` reads about 7.3 random words of 64 bits for each input in each word
of 64 samples, whatever the probability of the input, and on large models this
work dominates the run. The `sparse` sampler, the default of `--vrt ce-is`,
gives each input the probability that `sliced64` gives it, and draws only the
lanes of the rarer value of each input whose rarer value is below 1/16 in the
proposal of a stage. Over a span of up to 16 words of a stage, such an input
takes a number of points from the Poisson distribution with the mean
`L ln(1/(1 - r))`, for the `L` lanes of the span and the rarer value `r`, and
places each point at a uniform lane. A lane with one or more points holds the
rarer value. By the splitting property of the Poisson distribution, each lane
holds it with the probability `r`, up to rounding, independently of the other
lanes, and the work follows the number of points. The other inputs keep the
`sliced64` rule. The sparse draws use their own Philox counters, so a run with
`--sampler sliced64` draws other samples than a run with the default, from the
same distribution.

The checks against exact values and the times of the Aralia trees are in
[`docs/CEIS_VERIFICATION.md`](docs/CEIS_VERIFICATION.md).

Sources:

- Batikh and Diaconeasa, Cross-Entropy Adaptive Importance Sampling: the
  stages, the refit and the Case B defaults.
- R. Y. Rubinstein and P. W. Glynn (2009), How to deal with the curse of
  dimensionality of likelihood ratios in Monte Carlo simulation, Stochastic
  Models 25(4), 547–568, doi:10.1080/15326340903291248: the screen.

## ZBDD cache sizing

The default array operation cache uses 2^12 entries (about 64 KiB) per ZBDD
engine. This avoids allocating about 1 GiB for every short-lived event-tree
sequence engine. It changes cache capacity, not the solver algorithms or results.

Set `PRAXIS_ZBDD_CACHE_BITS` before starting the process to override the size
(10–30 bits). Large, cache-intensive models may benefit from a larger setting;
`26` restores the former default. With `PRAXIS_ZBDD_GC=1`, the existing default
remains 23 bits. `PRAXIS_OPCACHE=hashmap` with GC off still uses the existing
hash-map caches. The Node addon and native workers inherit these solver defaults.
