# CE-IS verification and benchmarks

Updated 2026-12-07 for `--vrt ce-is` on fault trees and for
`--hcl-circuit inference --vrt ce-is` on HCL requests. The method and its
options are in the [README](../README.md#cross-entropy-importance-sampling) and
in [one-run inference](../src/hcl/REQUEST_SCHEMA.md#rare-top-events---vrt-ce-is).

## Checks

| Check | Reference and result |
| --- | --- |
| Aralia fault trees | The 43 trees of `tests/fixtures/benchmarks/Aralia`, seeds 0 to 4, against the top-event probability of `--algorithm bdd` (42 trees). The 99 % intervals hold it in 207 of 210 runs, and 210 of 215 runs meet the relative width 0.05. |
| Thread count | Every Aralia tree and both NUS9601 circuits give the same estimate, interval and samples on 1, 8 and 24 threads. |
| HCL one-run inference | Six hybrid cases of the HCL benchmark set (sloca_cd1, sloca_cd3, chinese_case1, chinese_case2, vhp_case3 and vhp_case4, not in this repository), seed 1, eps 0.01 and delta 0.05 for the counts, against the exact values of `--hcl-request`: P(top), and P(V = s), P(top \| V = s) and P(V = s \| top) for every state. All 368 intervals hold the exact value. The 4 values without an upper limit belong to states that exclude the top event, and each is 0, the exact value. Each case takes 0.23 to 0.43 s on 24 threads. |
| Plain `--vrt ce-is` after the joint sums | 8 models (chinese, das9601, edf9206, isp9605, nus9601, two generated trees and the NUS9601 hybrid circuit `full`) give the same JSON report, apart from the times, as the build before the joint sums, with both samplers. |
| Unit and CLI tests | `src/mc/ceis.rs`, `src/mc/cpu_engine.rs`, `src/mc/dpmc.rs`, `tests/ceis_cli.rs` and `tests/hcl_cli.rs`. |

## Settings

The defaults of `--vrt ce-is`: the `sparse` sampler, the screen at Z = 4, the
relative width 0.05 at 99 %, and the stage samples 2,000,000, 15,000,000,
60,000,000 and 90,000,000. Machine: Intel i7-13700K (8 P-cores, 8 E-cores, 24
threads), 31.7 GB, Windows 11. Time: the wall time of the `praxis-cli` process
(load, compile and stages), the mean of 5 seeds. Memory: the peak working set
of the process, the maximum of 5 seeds.

## Aralia fault trees

nus9601 has no exact value, because `--algorithm bdd` did not end in 600 s.
Its row gives the estimates and times only.

| Tree | Exact p | Mean of 5 estimates | Max. error | Intervals that hold p | Alpha 0.05 met | Last stage | Samples (mean) | 1 thread (s) | 24 threads (s) | Peak memory, 1 / 24 threads (MiB) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| edf9202 | 7.8130E-1 | 7.8115E-1 | 0.16% | 5/5 | 5/5 | 2 | 1.73E7 | 2.49 | 0.38 | 28 / 25 |
| jbd9601 | 7.5509E-1 | 7.5495E-1 | 0.18% | 5/5 | 5/5 | 2 | 1.73E7 | 2.75 | 0.40 | 24 / 26 |
| edf9203 | 5.9959E-1 | 5.9923E-1 | 0.39% | 5/5 | 5/5 | 2 | 1.73E7 | 2.58 | 0.38 | 25 / 24 |
| edf9204 | 5.2537E-1 | 5.2541E-1 | 0.24% | 5/5 | 5/5 | 2 | 1.73E7 | 1.80 | 0.33 | 25 / 25 |
| ftr10 | 4.4868E-1 | 4.4793E-1 | 0.67% | 5/5 | 5/5 | 2 | 1.73E7 | 1.01 | 0.26 | 23 / 23 |
| edfpa15o | 3.6296E-1 | 3.6319E-1 | 0.67% | 5/5 | 5/5 | 2 | 1.73E7 | 1.44 | 0.30 | 24 / 25 |
| edfpa15b | 3.6274E-1 | 3.6298E-1 | 0.68% | 5/5 | 5/5 | 2 | 1.73E7 | 1.49 | 0.30 | 26 / 24 |
| edfpa15q | 3.6274E-1 | 3.6298E-1 | 0.68% | 5/5 | 5/5 | 2 | 1.73E7 | 1.46 | 0.30 | 25 / 25 |
| das9207 | 3.4670E-1 | 3.4625E-1 | 0.42% | 5/5 | 5/5 | 2 | 1.73E7 | 1.47 | 0.30 | 23 / 23 |
| edf9201 | 3.2459E-1 | 3.2490E-1 | 0.37% | 5/5 | 5/5 | 2 | 1.73E7 | 1.03 | 0.27 | 24 / 26 |
| edfpa14o | 2.9706E-1 | 2.9721E-1 | 0.60% | 5/5 | 5/5 | 2 | 1.73E7 | 1.53 | 0.31 | 24 / 24 |
| edfpa14q | 2.9591E-1 | 2.9630E-1 | 0.65% | 5/5 | 5/5 | 2 | 1.73E7 | 1.55 | 0.31 | 23 / 24 |
| edfpa14b | 2.9562E-1 | 2.9495E-1 | 0.85% | 5/5 | 5/5 | 2 | 1.73E7 | 1.58 | 0.30 | 25 / 25 |
| das9206 | 2.2969E-1 | 2.3036E-1 | 0.81% | 5/5 | 5/5 | 2 | 1.73E7 | 0.74 | 0.24 | 24 / 26 |
| edf9205 | 2.0935E-1 | 2.0965E-1 | 0.71% | 5/5 | 5/5 | 2 | 1.73E7 | 0.90 | 0.26 | 24 / 26 |
| isp9604 | 1.4275E-1 | 1.4258E-1 | 0.93% | 5/5 | 5/5 | 2 | 1.73E7 | 1.05 | 0.27 | 26 / 27 |
| elf9601 | 9.6629E-2 | 9.6658E-2 | 0.42% | 5/5 | 5/5 | 2 | 1.73E7 | 1.41 | 0.30 | 23 / 23 |
| edfpa14p | 8.0706E-2 | 8.1021E-2 | 1.30% | 5/5 | 5/5 | 2 | 1.73E7 | 0.74 | 0.24 | 24 / 26 |
| das9701 | 7.4469E-2 | 7.4405E-2 | 0.56% | 5/5 | 5/5 | 2 | 1.73E7 | 3.54 | 0.49 | 28 / 27 |
| edfpa15p | 7.3630E-2 | 7.3547E-2 | 0.63% | 5/5 | 5/5 | 2 | 1.73E7 | 1.07 | 0.26 | 24 / 25 |
| isp9601 | 5.7124E-2 | 5.7232E-2 | 0.51% | 5/5 | 5/5 | 2 | 1.74E7 | 0.73 | 0.25 | 24 / 23 |
| isp9606 | 5.4317E-2 | 5.4145E-2 | 1.74% | 5/5 | 5/5 | 2 | 1.73E7 | 0.87 | 0.25 | 24 / 25 |
| edfpa14r | 2.0998E-2 | 2.0996E-2 | 0.45% | 5/5 | 5/5 | 2 | 1.73E7 | 1.30 | 0.28 | 24 / 25 |
| edfpa15r | 1.8975E-2 | 1.8904E-2 | 0.86% | 5/5 | 5/5 | 2 | 1.73E7 | 1.21 | 0.29 | 25 / 23 |
| isp9602 | 1.7245E-2 | 1.7244E-2 | 0.92% | 5/5 | 5/5 | 2 | 1.73E7 | 1.43 | 0.30 | 23 / 26 |
| das9201 | 1.3424E-2 | 1.3459E-2 | 1.52% | 5/5 | 5/5 | 2 | 1.74E7 | 0.90 | 0.27 | 24 / 25 |
| das9208 | 1.3018E-2 | 1.3084E-2 | 1.26% | 5/5 | 5/5 | 2 | 1.74E7 | 1.27 | 0.28 | 26 / 23 |
| das9202 | 1.0115E-2 | 1.0115E-2 | 0.48% | 5/5 | 5/5 | 2 | 1.73E7 | 0.81 | 0.25 | 22 / 25 |
| das9601 | 4.2344E-3 | 4.2379E-3 | 1.19% | 5/5 | 5/5 | 2 | 1.84E7 | 1.33 | 0.29 | 24 / 25 |
| isp9603 | 3.2333E-3 | 3.2130E-3 | 2.47% | 4/5 | 5/5 | 2 | 1.74E7 | 1.29 | 0.28 | 24 / 25 |
| baobab3 | 2.2412E-3 | 2.2490E-3 | 1.68% | 5/5 | 5/5 | 2 | 1.74E7 | 1.20 | 0.28 | 24 / 23 |
| cea9601 | 1.4841E-3 | 1.4830E-3 | 1.50% | 5/5 | 5/5 | 2 | 1.87E7 | 1.92 | 0.34 | 24 / 24 |
| das9203 | 1.3488E-3 | 1.3488E-3 | 0.92% | 5/5 | 5/5 | 2 | 1.74E7 | 0.95 | 0.26 | 22 / 23 |
| chinese | 1.1706E-3 | 1.1714E-3 | 0.75% | 5/5 | 5/5 | 2 | 1.73E7 | 0.58 | 0.24 | 23 / 23 |
| baobab2 | 7.1302E-4 | 7.0975E-4 | 3.27% | 4/5 | 5/5 | 2 | 1.76E7 | 0.74 | 0.25 | 23 / 23 |
| baobab1 | 1.0171E-4 | 1.0169E-4 | 1.89% | 5/5 | 5/5 | 2 | 1.98E7 | 0.91 | 0.32 | 25 / 23 |
| isp9605 | 1.3717E-5 | 1.3702E-5 | 1.28% | 5/5 | 5/5 | 2 | 1.91E7 | 0.64 | 0.23 | 24 / 24 |
| nus9601 | Not reported | 9.9903E-6 | Not reported | Not reported | 5/5 | 2 | 1.84E7 | 6.50 | 0.71 | 28 / 35 |
| isp9607 | 9.4951E-7 | 9.4495E-7 | 1.92% | 5/5 | 5/5 | 2 | 1.8E7 | 0.80 | 0.25 | 23 / 23 |
| das9205 | 1.3841E-8 | 1.3838E-8 | 0.83% | 5/5 | 5/5 | 2 | 1.99E7 | 0.50 | 0.22 | 24 / 22 |
| das9204 | 2.1694E-11 | 2.1588E-11 | 2.14% | 5/5 | 5/5 | 2 | 2.12E7 | 0.56 | 0.23 | 23 / 23 |
| edf9206 | 8.6150E-12 | 8.6564E-12 | 1.57% | 5/5 | 5/5 | 2 | 3.64E7 | 1.94 | 0.36 | 23 / 25 |
| das9209 | 1.0580E-13 | 1.0540E-13 | 4.09% | 4/5 | 0/5 | 3 | 1.67E8 | 8.06 | 0.93 | 23 / 26 |

- The three intervals that do not hold p (isp9603, baobab2 and das9209, one
  seed each) agree with the 1 % that a 99 % interval allows: 2.1 misses are
  expected in 210 runs.
- das9209 (p = 1.06E-13) is the only tree that does not meet the width 0.05:
  Stage 3 stops at its cap with widths up to 0.078. Its 5 estimates lie within
  4.1 % of p.
- Stages 0 and 1 draw 1.7E7 samples on every tree, so a tree with p above 0.01
  takes 0.24 to 0.49 s on 24 threads, where crude Monte Carlo needs far fewer
  samples for the same width.
- The sum of the mean times over the 43 trees is 68.1 s on 1 thread and 13.6 s
  on 24 threads. The peak memory is 22 to 35 MiB.

## NUS9601 hybrid circuits

Two circuits of the NUS9601 fault tree (top `r1`, 1,567 basic events of
probability 0.001), not in this repository: `full` replaces e284 and e289 by
the indicator `A = 1` and e290 by `B = 1` of a network H -> A, B in the row
form (1,569 inputs, 1,525 gates), and `full_nobn` keeps all basic events
independent (1,567 inputs, 1,515 gates). Neither has an exact value.

| Model | Threads | Mean | Range | Time (s) | Peak memory (MiB) | Samples | Alpha 0.05 met |
| --- | --- | --- | --- | --- | --- | --- | --- |
| full | 1 | 1.0010E-8 | 9.8694E-9 to 1.0138E-8 | 4.49 | 28 | 3.26E7 | 5/5 |
| full | 8 | 1.0010E-8 | 9.8694E-9 to 1.0138E-8 | 0.81 | 31 | 3.26E7 | 5/5 |
| full | 24 | 1.0010E-8 | 9.8694E-9 to 1.0138E-8 | 0.60 | 36 | 3.26E7 | 5/5 |
| full_nobn | 1 | 1.0047E-8 | 9.9011E-9 to 1.0179E-8 | 4.54 | 28 | 3.25E7 | 5/5 |
| full_nobn | 8 | 1.0047E-8 | 9.9011E-9 to 1.0179E-8 | 0.79 | 31 | 3.25E7 | 5/5 |
| full_nobn | 24 | 1.0047E-8 | 9.9011E-9 to 1.0179E-8 | 0.58 | 35 | 3.25E7 | 5/5 |

## Limits

- The interval is the normal interval of the estimated standard error. It is
  not a proven bound like the count rule of crude Monte Carlo.
- The proposal is one product of independent inputs. A cut set that the pilot
  never hits keeps the probabilities of its inputs, and the run can miss it
  with a narrow interval (see the screen in the README).
- With `--hcl-circuit inference`, a state that excludes the top event has no
  weighted hits, so the joint stop holds Stage 2 to its cap.

## Reproduce

```text
praxis-cli tests/fixtures/benchmarks/Aralia/<tree>.xml --algorithm monte-carlo --vrt ce-is --seed <s> --threads <t> --is-report <tree>-<s>.json
praxis-cli tests/fixtures/benchmarks/Aralia/<tree>.xml --algorithm bdd --output <tree>-bdd.xml
```
