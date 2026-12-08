# HCL request schema version 1

The HCL request contains BN data or an XDSL source, name-based bindings, base
evidence, and BDD settings. The fault tree remains the normal positional PRAXIS
input so existing OpenPSA XML and PBF loading stay canonical.

This contract quantifies one FT top event and returns probability and diagnostics.
It does not accept the addon's `calculationType`, scenarios or uncertainty settings.
See [execution scope](README.md#execution-scope-and-sources) for the other APIs.

## Runnable FT and canonical BN example

Save this as `fault-tree.xml` in the repository root:

```xml
<?xml version="1.0"?>
<opsa-mef>
  <define-fault-tree name="correlated-and">
    <define-gate name="TOP">
      <and><basic-event name="A"/><basic-event name="B"/></and>
    </define-gate>
    <define-basic-event name="A"><float value="0.2"/></define-basic-event>
    <define-basic-event name="B"><float value="0.24"/></define-basic-event>
  </define-fault-tree>
</opsa-mef>
```

Save this as `hcl-request.json` beside it:

```json
{
  "schema_version": 1,
  "network": {
    "format": "canonical",
    "id": "correlated-example",
    "variables": [
      {
        "name": "A",
        "states": ["false", "true"],
        "probabilities": [0.8, 0.2]
      },
      {
        "name": "B",
        "states": ["false", "true"],
        "parents": ["A"],
        "probabilities": [0.9, 0.1, 0.2, 0.8]
      }
    ]
  },
  "bindings": [
    {"event": "A", "node": "A", "true_states": ["true"]},
    {"event": "B", "node": "B", "true_states": ["true"]}
  ],
  "base_evidence": [],
  "settings": {
    "variable_order": ["A", "B"]
  }
}
```

From the repository root:

```sh
cargo run --manifest-path apps/solvers/praxis/Cargo.toml --bin praxis-cli -- fault-tree.xml --hcl-request hcl-request.json
```

The result's `probability` is approximately `0.16`:
`P(A AND B) = P(A) * P(B | A) = 0.2 * 0.8`.
The two bindings make the BN supply A/B probabilities; the FT's independent
values do not replace that dependence.

To condition on A, change `base_evidence` to
`[{"node":"A","state":"true"}]`. The same FT then returns approximately `0.8`.
Every evidence node/state must exist in the supplied BN; an unlinked BN node can
also provide evidence. The FT need not bind every BN node.

Each variable's flat probability table uses TensorBayes row-major axes
`[parents..., child]`; an optional TensorBayes batch axis is not exposed in the
version 1 request. Parent order is exactly the order in `parents`, and the last
parent varies fastest.

## XDSL sources

To use embedded XDSL, replace the entire `network` object with:

```json
{"format":"xdsl","document":"<smile id=\"correlated-example\"><nodes><cpt id=\"A\"><state id=\"false\"/><state id=\"true\"/><probabilities>0.8 0.2</probabilities></cpt><cpt id=\"B\"><state id=\"false\"/><state id=\"true\"/><parents>A</parents><probabilities>0.9 0.1 0.2 0.8</probabilities></cpt></nodes></smile>"}
```

Alternatively, save that XML document as `network.xdsl` and use:

```json
{"format": "xdsl_file", "path": "network.xdsl"}
```

Relative XDSL paths are resolved against the request file's directory by the
CLI. The minimal importer accepts discrete `<cpt>` nodes with `<state>`,
optional `<parents>`, and `<probabilities>`. GeNIe layout extensions are
ignored. Decision, utility, deterministic, and continuous nodes are rejected.

## Settings

- `variable_order`: optional exact list of every fault-tree basic event.
- `fold_constants`: optional Boolean, default `false`.
- `splice_null_gates`: optional Boolean, default `false`.

When `variable_order` is omitted here, PRAXIS uses its normal BDD ordering.
This differs from the application analysis/addon default, which supplies
HCL_MH's BN-first order. Explicit order takes precedence in both APIs; the GUI
has no manual ordering control. BDD order is separate from BN compilation,
which uses TensorBayes MinFill.

Unknown request fields, names, states, duplicate bindings, duplicate evidence, and
unsupported schema versions are rejected before inference.

## Output and errors

The result is a plain `HclResult` JSON object, not an addon envelope:

| Field | Meaning |
| --- | --- |
| `probability` | FT top-event probability conditional on base evidence |
| `bdd_nodes`, `bdd_variables` | PRAXIS BDD allocation/variable counts |
| `variable_order` | Actual ordered FT basic-event names |
| `bridge` | Point-pass traversal, cache and BN-query counters |
| `junction_tree` | Cliques, largest clique, treewidth and table-entry counts |

By default JSON goes to stdout. Add `--output result.json` to write a file;
add `--print` as well to send the same JSON to stdout. Invalid requests exit
unsuccessfully and report an error on stderr. An event-tree positional input
is rejected with `--hcl-request`; HCL ET execution uses the application API.

The original [CLI](../cli/hcl.rs), [request parser](request.rs),
[settings/result types](model.rs) and [probability API](api.rs) match main commit
`96b949e96ccbb2fa6eef7a27170dfc9cb9f54182`. Supported fields, default values and
error behavior remain unchanged.

## Circuit mode

`--hcl-circuit <top|joint|evidence>` writes the same request and fault tree as
one circuit over independent basic events and runs the selected `--algorithm`
on it (Monte Carlo by default) in place of the HCL quantification;
`--hcl-circuit inference` is described in [one-run inference](#one-run-inference):

```text
praxis-cli fault-tree.xml --hcl-request hcl-request.json --hcl-circuit top --algorithm monte-carlo --rel-error 0.05
praxis-cli fault-tree.xml --hcl-request hcl-request.json --hcl-circuit joint --export-hcl-circuit joint.xml
```

Each row of a CPT with `K` states becomes a chain of `K - 1` inputs
`BN__{node}__r{row}__u{j}`, each true with probability
`theta_j / (theta_j + ... + theta_{K-1})`. The row selects state `s` when inputs
`0..s-1` are false and input `s` is true; the last state needs no input of its
own. The indicator gate `BN__{node}__is__{state}` is the OR over the rows of the
parent indicators AND that condition, and a bound event becomes the gate
`EV__{event}`, the OR of the indicators of its true states. The circuit keeps
only the elements that its top reaches.

| Target | Circuit top | Probability |
| --- | --- | --- |
| `top` | the FT top event | `P(top)`; the base evidence is not applied |
| `joint` | `JOINT`, the top AND `EVIDENCE` | `P(top, evidence)` |
| `evidence` | `EVIDENCE`, the AND of the evidence indicators | `P(evidence)` |

Then `P(top | evidence) = P(joint) / P(evidence)` and
`P(evidence | top) = P(joint) / P(top)`. `--export-hcl-circuit <PATH>` writes the
circuit as OpenPSA MEF XML and exits; each basic event keeps only its point
probability. The request `settings` do not apply to a circuit. A bound event
must not belong to a CCF group, every network node needs at least two states,
and a generated name that meets an existing element name is an error.

## One-run inference

`--hcl-circuit inference` writes the request and the fault tree as one circuit
whose root `INFERENCE` is the OR of the top event, the base evidence (gate
`EVIDENCE`, when it is not empty) and the indicator gate of every state of every
network node. The root only keeps these events in the circuit; its value is not
used. One CPU Monte Carlo run of the circuit then counts, for the base evidence
`E` (always true when the request has none):

| Count | Event |
| --- | --- |
| `evidence_count` | `E`, when the request has base evidence |
| `top_count` | the top event AND `E` |
| `state_count` of state `s` of node `V` | `V = s` AND `E` |
| `joint_count` of state `s` of node `V` | the top event AND `V = s` AND `E` |

Each count follows the count rule of `--rel-error`, `--fail-prob` and
`--stop-count` on its own: the sample of its `k`-th occurrence gives its
estimate. The run ends when every count has come to `k`, or at the cap of
`--num-trials`. The JSON result gives, for every state,

```text
prior     P(V = s | E)       = [V = s AND E] / [E]
forward   P(top | V = s, E)  = [top AND V = s AND E] / [V = s AND E]
backward  P(V = s | top, E)  = [top AND V = s AND E] / [top AND E]
```

and `probability`, `P(top | E)`. A value whose counts all came to `k` has the
basis `count_rule`: with `a = 1/(1 - eps)` and `b = 1/(1 + eps)`, a ratio `r` of
two estimates has the interval `[r b/a, r a/b]`, which holds with confidence at
least `1 - 2 (1 - c*)` (`ratio_confidence`), and a value of one count has
`[b r, a r]` with confidence `c*` (`count_confidence`). When the cap ends the
run first, a value whose numerator stayed below `k` has the basis `fixed_n`: it
is the ratio of the hits of the whole run, with the exact Clopper-Pearson
interval at `1 - delta`. A count whose event cannot occur, such as a state that
excludes the top event, never comes to `k`, so the run of such a model ends at
the cap. The samples of a word depend only on its place in the run and the
seed, so the result is the same for every `--threads`.

```text
praxis-cli fault-tree.xml --hcl-request hcl-request.json --hcl-circuit inference --rel-error 0.01 --fail-prob 0.05 --num-trials 4000000000 --output inference.json
praxis-cli fault-tree.xml --hcl-request hcl-request.json --hcl-circuit inference --export-hcl-circuit inference.xml
```

The inference runs with `--algorithm monte-carlo` on the CPU backend only, with
the `sliced64` sampler unless `--sampler threshold32` is given, and without
`--early-stop`, `--optimize` or explicit run parameters. `--vrt ce-is` is the
only variance reduction it takes.

### Rare top events: `--vrt ce-is`

With `--vrt ce-is`, one CE-IS run (the run of `--vrt ce-is` on a fault tree, with
the same `--is-*` options and `--sampler sparse` or `sliced64`) gives the top event
and its joints in place of `top_count` and `joint_count`:

- CE-IS takes the top event AND `E` as its target in place of the root
  `INFERENCE`. In Stages 2 and 3 it also sums, for every state `V = s`, the
  weights of the hits where `V = s` is true (the joint of the state).
- Stage 2 or 3 stops only when the target and every joint meet its stop rule
  (at least 100 hits and a relative standard error of at most `width / (2 z)`,
  with `width` from `--is-target-width` and `z` from `--is-confidence`), or at
  its cap. `joints_met` gives the joints that met it. A joint that cannot occur
  with the top event never meets it, so such a model runs Stage 2 to its cap.
- The count rule counts `E` and each `V = s AND E` as above, in its own stream
  of samples, with the `sliced64` sampler.

```text
prior     P(V = s | E)       = [V = s AND E] / [E]
forward   P(top | V = s, E)  = IS(top AND V = s AND E) / [V = s AND E]
backward  P(V = s | top, E)  = sum(w [V = s]) / sum(w), over the hits of top AND E
```

`probability` is `IS(top AND E) / [E]`, or the CE-IS estimate alone when the
request has no base evidence. The values of CE-IS have the basis
`importance_sampling`:

- The backward value is the share `R` of the joint in the weights of the hits.
  With `W = sum(w)` and `S = sum(w^2)` over the hits and `S_s = sum(w^2)` over
  the hits of the joint, the delta method gives
  `Var(R) = ((1 - R)^2 S_s + R^2 (S - S_s)) / W^2`. Its normal interval at the
  CE-IS confidence `c_IS` (`--is-confidence`) is cut to `[0, 1]`.
- A CE-IS estimate over a count divides the limits crosswise:
  `[L_IS / U_count, U_IS / L_count]`, with the normal interval of CE-IS at
  `c_IS` and the interval of the count (`[b r, a r]` at `c*`, or the
  Clopper-Pearson interval at `1 - delta` when the cap stopped the count). By
  the union bound it holds with confidence at least
  `1 - (1 - c_IS) - (1 - c_count)`. When `L_count` is 0, it has no upper limit.

A joint that no weighted hit holds, such as a state that excludes the top
event, has the basis `no_hits`: the value 0, the lower limit 0 and no upper
limit, for the forward and the backward value. The JSON result adds
`importance` (the CE-IS run: sampler, width and confidence, final stage, the
target, joints met, samples, seconds, effective sample size, inputs and stages)
and, for every state, `joint_weighted` (hits, estimate, relative standard
error, interval and whether it met the stop rule). `--is-report` is refused,
because the JSON result holds the CE-IS run. The joint sums of a block are
added in the order of its samples, so the result is the same for every
`--threads`. The checks against exact HCL values are in
[CE-IS verification](../../docs/CEIS_VERIFICATION.md).

```text
praxis-cli fault-tree.xml --hcl-request hcl-request.json --hcl-circuit inference --vrt ce-is --rel-error 0.01 --fail-prob 0.05 --num-trials 4000000000 --output inference.json
```
