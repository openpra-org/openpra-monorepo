//! Minimal cut sets by Monte Carlo.
//!
//! A model has a circuit that samples its basic events with their joint distribution, and a
//! fault tree whose logic over these basic events gives the top event. In a plain fault tree the
//! two are one tree. In the circuit of an HCL request an independent basic event is an input,
//! and a basic event bound to the network is the gate `EV__{event}` over the chain inputs, while
//! the logic stays the fault tree of the request.
//!
//! A cut set is a set of basic events that makes the top event occur when these events occur
//! and every other basic event does not. A minimal cut set has no proper subset that is a cut
//! set. With NOT gates this is the list of the delete-term rule: for a sequence `g AND NOT h`,
//! with `g` and `h` monotone, the minimal cut sets are the minimal cut sets of `g` that do not
//! make `h` occur.
//!
//! **Discovery.** A first run samples the circuit, crude or from the final proposal of a CE-IS
//! run for the top event. A sample in which the top event occurs (a failure) gives the set `S`
//! of the basic events that occur in it, and the logic gives the top event at `S`. When `S`
//! holds no listed cut set, `S` is kept. When `S` holds listed cut sets, each choice of one
//! event from each of them is removed from `S` in a lane of its own (every choice when there
//! are at most [`MAX_HITS`], else [`MAX_HITS`] choices at random), and a rest at which the
//! logic still gives the top event is kept: such a rest holds a cut set that the list lacks.
//! If every choice is tried, the failure gives a cut set that the list lacks whenever `S`
//! holds one: each listed cut set `L` in `S` has an event outside a minimal cut set `M` in `S`
//! that the list lacks, since `L` is not inside `M`, and the choice of these events leaves `M`
//! whole. A listed set that an earlier choice already hits adds no event, so the rests stay as
//! large as they can. Without this step a cut set that occurs mostly together with listed cut
//! sets, as the dependence of a network can make it, would be found only in its rare failures
//! alone. A failure set seen before in the same chunk of work is skipped. A chunk keeps at most
//! [`MAX_KEPT_PER_CHUNK`] sets; a round that drops sets at this limit runs again on the same
//! samples (the samples are a function of their place) once the list has grown, until it drops
//! none or the list stops growing.
//!
//! The main thread reduces the kept sets. The reduction removes the basic events of a set one
//! at a time, and a removal stays when the logic still gives the top event. It ends at a cut
//! set from which no single removal keeps the top event. When every basic event of this set has
//! only the positive sign in the logic, the set is minimal, since a cut set inside it would
//! keep the top event under each removal of an event outside it. A basic event with only the
//! negative sign never stays in the set. A set that holds a basic event of both signs is tested
//! against all its proper subsets when it has at most [`MAX_EXACT_CHECK`] events, and the
//! minimal cut sets among them enter the list. The lanes of one word reduce 64 sets at once.
//! After its reduction a kept set takes the step above again against the list as it stands
//! (with up to [`MAX_HITS_KEPT`] choices), and its rests are kept in turn, until no rest gives
//! the top event: a failure gives every cut set outside the list that it holds, and a cut set
//! that entered the list after the round began costs no failure.
//!
//! **Budget.** A set of probability at least `eta` occurs in `n` crude samples with probability
//! at least `1 - exp(-n eta)`, and each failure gives every set that it holds, within the
//! limits of the choices above. The crude discovery takes `n = ceil(ln(1/delta)/eta)` samples
//! by default, which misses each such set with probability at most `delta`; a list of `N` sets
//! at the cut-off then misses `N delta` of them on average. Under the zero-variance proposal of
//! the top event a set `M` occurs with probability `P(M)/P(top)`, so `n = ln(1/delta)
//! P(top)/eta` samples would do. The proposal of CE-IS falls short of it by the factor `kappa =
//! n_f/ESS` of its final stage (`n_f` samples, effective sample size `ESS`), which counts both
//! the samples without the top event and the spread of the weights. Discovery under CE-IS
//! therefore takes `n = ceil(ln(1/delta) kappa P(top)/eta)` samples from the final proposal, at
//! least [`MIN_CEIS_DISCOVERY_SAMPLES`], and the crude rule from the nominal inputs when `kappa
//! P(top) >= 1`, where the proposal gives no gain. The rule under CE-IS is a heuristic: the
//! weights of a set far from the regions that dominate the top event can exceed their mean.
//!
//! **Estimation.** The inputs of the circuit are independent, so basic events that depend on
//! no common input are independent. The events of a listed set `M` fall into groups whose
//! inputs connect them. A group of one event that is itself an input of the circuit (an
//! independent basic event) has its probability from the fault tree. Any other group, such as
//! the basic events of `M` bound to one network, is a joint that a second run, on a stream of
//! its own, estimates. Then `P(M)` is the product of the exact factors and the estimates of
//! the joints, and its interval is the interval of the joint times the exact factors. The
//! product of the exact factors of the independent basic events of a set bounds its
//! probability, so a set whose bound is below the cut-off is left out of the estimation; it
//! also does not count toward the cap of the list. The same run estimates the top event, the
//! union of the estimated sets, and the residual `P(top AND no estimated set occurs)`, the part
//! of the top event that the sets left out and the sets that discovery missed give. The crude
//! run gives each count the count rule, and a count that stays below `k` the Clopper-Pearson
//! interval at `1 - delta` from the hits of the whole run. Under CE-IS each joint takes a CE-IS
//! run with the joint as its target, and one more CE-IS run, with the union of the top event and
//! the listed sets as its target, gives the top event, the union and the residual as joints.
//!
//! The joints of a set need runs of their own under CE-IS: the proposal of the top event favors
//! the failure regions that dominate the top event, and the weights of a set outside these
//! regions have a heavy tail, so that the joint of such a set from the samples of the top event
//! comes out low with an interval that is too narrow.

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use serde::Serialize;

use crate::core::fault_tree::FaultTree;
use crate::core::gate::{Formula, Gate};
use crate::mc::ceis::{CeisJoint, CeisSettings};
use crate::mc::count_rule::CountRule;
use crate::mc::cpu_engine::{map_chunks, CpuCircuit, EngineSettings, InputSampler, WordSpace};
use crate::mc::dpmc::{CountItem, DpMonteCarloAnalysis, ProductCircuits};
use crate::mc::plan::choose_run_params_for_num_trials;
use crate::mc::stats::clopper_pearson_interval;
use crate::{PraxisError, Result};

/// A set with a basic event of both signs is tested against all its proper subsets up to this
/// number of events.
pub const MAX_EXACT_CHECK: usize = 16;

/// The sets that one chunk of discovery keeps for the reduction; a round that drops sets at
/// this limit runs again.
const MAX_KEPT_PER_CHUNK: usize = 4096;

/// The candidates that one failure with listed cut sets gives in a worker: the choices of one
/// event from each listed cut set in it.
const MAX_HITS: usize = 16;

/// The same for a kept set on the main thread, where few sets take the step.
const MAX_HITS_KEPT: usize = 256;

/// Discovery stops at this many times `max_sets` listed sets in all, whatever their bounds.
const ALL_SETS_FACTOR: usize = 10;

/// The fewest samples of discovery from a CE-IS proposal.
pub const MIN_CEIS_DISCOVERY_SAMPLES: u64 = 1 << 20;

/// The first round of discovery holds this many words; each round doubles it up to
/// [`MAX_ROUND_WORDS`].
const FIRST_ROUND_WORDS: u64 = 64;
const MAX_ROUND_WORDS: u64 = 1 << 16;

/// Names of the gates that the estimation adds to the circuit.
const SET_PREFIX: &str = "MCS__";
const UNION_GATE: &str = "MCS__UNION";
const NOT_UNION_GATE: &str = "MCS__NOT_UNION";
const RESIDUAL_GATE: &str = "MCS__RESIDUAL";
const ROOT_GATE: &str = "MCS__ROOT";

/// The model of a Monte Carlo cut set run.
#[derive(Clone, Copy, Debug)]
pub struct McCutSetModel<'a> {
    /// The circuit that samples the basic events.
    pub sampling: &'a FaultTree,
    /// The fault tree whose logic over the basic events gives the top event.
    pub logic: &'a FaultTree,
    /// The name, in `sampling`, of the gate or basic event that samples a basic event of
    /// `logic`; a basic event with no entry keeps its name.
    pub event_nodes: &'a HashMap<String, String>,
}

/// How the second run estimates the probabilities.
#[derive(Clone, Debug, PartialEq)]
pub enum CutSetEstimation {
    /// Crude sampling of at most `cap` samples with the count rule for each count.
    Crude {
        rule: CountRule,
        /// `1 - delta` is the confidence of the Clopper-Pearson interval of a count below `k`.
        delta: f64,
        cap: u64,
    },
    /// CE-IS: one run for the top event gives the proposal of discovery, and one run estimates
    /// every count as a joint.
    Ceis(CeisSettings),
}

/// Settings of a Monte Carlo cut set run.
#[derive(Clone, Debug, PartialEq)]
pub struct McCutSetSettings {
    /// The limit `eta`: the report lists the cut sets whose estimate is at least `eta`.
    pub cut_off: f64,
    /// The probability `delta` with which crude discovery may miss a cut set of probability
    /// `eta`.
    pub miss: f64,
    /// Samples of discovery; by default `ceil(ln(1/miss)/cut_off)` for crude discovery and
    /// `ceil(ln(1/miss) kappa P(top)/cut_off)` from a CE-IS proposal (see the module notes).
    pub discovery_samples: Option<u64>,
    /// Discovery stops when the list holds this many cut sets whose bound (the product of the
    /// probabilities of their independent basic events) is at or above the cut-off, or ten
    /// times as many cut sets in all.
    pub max_sets: usize,
    /// A cut set of more basic events stays in the list of discovery, and the estimation and
    /// the report leave it out.
    pub max_order: Option<usize>,
    pub seed: u64,
    pub threads: usize,
    /// The rule of the crude circuits (`Sliced64` or `Threshold32`).
    pub sampler: InputSampler,
    pub estimation: CutSetEstimation,
    pub watch: bool,
}

/// An estimate of the probability of an event.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McCutSetValue {
    pub hits: u64,
    pub estimate: f64,
    pub interval: Option<(f64, f64)>,
    /// The relative standard error of a CE-IS estimate.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rel_se: Option<f64>,
    /// `count rule`, `Clopper-Pearson` or `CE-IS normal`.
    pub interval_rule: String,
}

/// A minimal cut set with the estimate of its probability.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McCutSet {
    pub events: Vec<String>,
    pub order: usize,
    pub probability: McCutSetValue,
    /// The product of the probabilities of the events of the set that are independent inputs
    /// of the circuit.
    pub exact_factor: f64,
    /// The events of the set whose joint the estimation gives; none when the set holds only
    /// independent basic events.
    pub estimated_events: Vec<String>,
}

/// A joint of basic events that the estimation gives.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McJoint {
    pub events: Vec<String>,
    pub probability: McCutSetValue,
}

/// The state of discovery at the end of a round.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McDiscoveryRound {
    pub samples: u64,
    pub failures: u64,
    pub uncovered_failures: u64,
    pub sets: usize,
}

/// The report of discovery.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McDiscoveryReport {
    /// `crude` or `CE-IS proposal`.
    pub proposal: String,
    pub samples: u64,
    pub failures: u64,
    /// Kept sets of failures whose sets held no listed cut set when their pass began, over all
    /// passes.
    pub uncovered_failures: u64,
    /// Rests of failures that held listed cut sets and still gave the top event without one
    /// event of each of them, over all passes.
    pub masked_failures: u64,
    /// The extra passes of rounds that dropped kept sets at the limit of a chunk.
    pub repeated_rounds: u64,
    /// Distinct sets that the reduction took.
    pub reduced: u64,
    /// Kept sets past the limit of a chunk in the last pass of their round, counted only.
    pub not_kept: u64,
    pub sets_found: usize,
    /// Cut sets that a test against all proper subsets gave.
    pub sets_from_subset_test: usize,
    /// Cut sets with a basic event of both signs and more than [`MAX_EXACT_CHECK`] events,
    /// whose minimality was not tested.
    pub sets_not_tested: usize,
    pub sets_over_order: usize,
    /// The samples up to the round that found the last new cut set.
    pub last_new_set_by_sample: u64,
    /// `samples` or `set cap`.
    pub stopped_by: String,
    pub seconds: f64,
    pub rounds: Vec<McDiscoveryRound>,
}

/// The signs of the basic events in the logic.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McLogicReport {
    pub basic_events: usize,
    pub negative_only: Vec<String>,
    pub both_signs: Vec<String>,
}

/// The cut sets below the limit.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McBelowCutOff {
    pub count: usize,
    pub sum_of_estimates: f64,
    /// The cut sets below the limit, most probable first.
    pub cut_sets: Vec<McCutSet>,
    /// The listed sets that the estimation leaves out, since their bound (the product of the
    /// probabilities of their independent basic events) is below the cut-off, and the sum of
    /// these bounds.
    pub left_out: usize,
    pub sum_of_bounds: f64,
}

/// A CE-IS run of a cut set run.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McCeisRun {
    pub estimate: f64,
    pub rel_se: f64,
    pub final_stage: u8,
    pub target_met: bool,
    pub samples: u64,
    /// The samples of the final stage over its effective sample size; none for the runs of the
    /// estimation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kappa: Option<f64>,
    pub seconds: f64,
}

/// The result of a Monte Carlo cut set run.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct McCutSetResult {
    pub method: String,
    /// `crude` or `CE-IS`.
    pub estimation: String,
    pub cut_off: f64,
    pub seed: u64,
    pub logic: McLogicReport,
    pub discovery: McDiscoveryReport,
    pub estimation_samples: u64,
    pub estimation_seconds: f64,
    /// The CE-IS run for the top event that gave the proposal of discovery.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ceis_for_discovery: Option<McCeisRun>,
    /// The CE-IS run of the estimation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ceis_for_estimation: Option<McCeisRun>,
    pub top: McCutSetValue,
    /// The probability that one or more estimated cut sets occur.
    pub union: McCutSetValue,
    /// The probability that the top event occurs and no estimated cut set occurs: the part of
    /// the top event that the sets left out and the sets that discovery missed give.
    pub residual: McCutSetValue,
    /// The joints of basic events that share inputs, which the sets need.
    pub joints: Vec<McJoint>,
    pub sets_estimated: usize,
    pub sets_above_cut_off: usize,
    pub below_cut_off: McBelowCutOff,
    /// The cut sets whose estimate is at least the limit, most probable first.
    pub cut_sets: Vec<McCutSet>,
    pub seconds: f64,
}

/// The finalizer of SplitMix64.
fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// A seed for discovery that differs from the seed of the estimation (SplitMix64).
pub fn discovery_seed(seed: u64) -> u64 {
    let mut z = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// The list of discovery: sorted sets of basic events, each indexed by its first event.
#[derive(Debug, Default)]
struct CutSetList {
    sets: Vec<Vec<u32>>,
    known: HashSet<Vec<u32>>,
    by_first: Vec<Vec<u32>>,
    /// The bound of each basic event: its probability when it is an input of the circuit, else 1.
    bounds: Vec<f64>,
    cut_off: f64,
    /// The listed sets whose bound is at or above the cut-off.
    reachable: usize,
    /// The empty set is a cut set: the top event occurs with no basic event.
    empty: bool,
}

impl CutSetList {
    fn new(bounds: Vec<f64>, cut_off: f64) -> Self {
        Self {
            by_first: vec![Vec::new(); bounds.len()],
            bounds,
            cut_off,
            ..Self::default()
        }
    }

    /// The product of the probabilities of the basic events of `set` that are inputs of the
    /// circuit. The inputs are independent, so the probability of the set is at most this bound.
    fn bound(&self, set: &[u32]) -> f64 {
        set.iter().map(|&e| self.bounds[e as usize]).product()
    }

    /// Whether the list holds `max_sets` sets whose bound reaches the cut-off, or
    /// [`ALL_SETS_FACTOR`] times as many sets in all.
    fn full(&self, max_sets: usize) -> bool {
        self.reachable >= max_sets || self.sets.len() >= max_sets.saturating_mul(ALL_SETS_FACTOR)
    }

    fn len(&self) -> usize {
        self.sets.len()
    }

    /// Whether the sorted set `s` holds a listed cut set.
    fn covers(&self, s: &[u32]) -> bool {
        if self.empty {
            return true;
        }
        s.iter().any(|&e| {
            self.by_first[e as usize].iter().any(|&id| {
                self.sets[id as usize]
                    .iter()
                    .all(|x| s.binary_search(x).is_ok())
            })
        })
    }

    /// The listed cut sets that the sorted set `s` holds, by their place in the list.
    fn contained(&self, s: &[u32], out: &mut Vec<u32>) {
        out.clear();
        for &e in s {
            for &id in &self.by_first[e as usize] {
                if self.sets[id as usize]
                    .iter()
                    .all(|x| s.binary_search(x).is_ok())
                {
                    out.push(id);
                }
            }
        }
    }

    /// Adds a sorted set; returns whether it is new.
    fn insert(&mut self, set: Vec<u32>) -> bool {
        if self.known.contains(&set) {
            return false;
        }
        match set.first() {
            Some(&first) => self.by_first[first as usize].push(self.sets.len() as u32),
            None => self.empty = true,
        }
        if self.bound(&set) >= self.cut_off {
            self.reachable += 1;
        }
        self.known.insert(set.clone());
        self.sets.push(set);
        true
    }
}

/// The logic of the fault tree over its basic events, with a word for each input.
struct Logic<'a> {
    circuit: &'a CpuCircuit,
    events: usize,
    /// Whether each basic event takes both signs.
    both: Vec<bool>,
}

impl Logic<'_> {
    /// Reduces up to 64 sorted sets at once, set `l` in lane `l`, each a set at which the
    /// logic gives the top event. Each lane removes its events in order, and a removal stays
    /// when the top event still occurs.
    fn reduce(&self, sets: &[Vec<u32>]) -> Result<Vec<Vec<u32>>> {
        debug_assert!(sets.len() <= 64);
        let mut current = vec![0u64; self.events];
        for (lane, set) in sets.iter().enumerate() {
            for &e in set {
                current[e as usize] |= 1u64 << lane;
            }
        }
        let lanes = if sets.len() == 64 {
            !0u64
        } else {
            (1u64 << sets.len()) - 1
        };
        let mut words = self.circuit.fresh_words();
        if self.circuit.eval_with_inputs(&current, &mut words) & lanes != lanes {
            return Err(PraxisError::Logic(
                "The logic of the fault tree does not give the top event at the basic events of a failure"
                    .to_string(),
            ));
        }
        let longest = sets.iter().map(Vec::len).max().unwrap_or(0);
        let mut test = vec![0u64; self.events];
        for t in 0..longest {
            test.copy_from_slice(&current);
            let mut tried = 0u64;
            for (lane, set) in sets.iter().enumerate() {
                if let Some(&e) = set.get(t) {
                    test[e as usize] &= !(1u64 << lane);
                    tried |= 1u64 << lane;
                }
            }
            let kept = self.circuit.eval_with_inputs(&test, &mut words) & tried;
            let mut rest = kept;
            while rest != 0 {
                let lane = rest.trailing_zeros() as usize;
                rest &= rest - 1;
                let e = sets[lane][t];
                current[e as usize] &= !(1u64 << lane);
            }
        }
        Ok(sets
            .iter()
            .enumerate()
            .map(|(lane, set)| {
                set.iter()
                    .copied()
                    .filter(|&e| current[e as usize] >> lane & 1 == 1)
                    .collect()
            })
            .collect())
    }

    /// The minimal cut sets among the subsets of `set`, a cut set of at most
    /// [`MAX_EXACT_CHECK`] events, by a test of every subset.
    fn minimal_subsets(&self, set: &[u32]) -> Vec<Vec<u32>> {
        let m = set.len();
        debug_assert!(m <= MAX_EXACT_CHECK);
        let total = 1u64 << m;
        let mut inputs = vec![0u64; self.events];
        let mut words = self.circuit.fresh_words();
        let mut cut: Vec<u64> = Vec::new();
        let mut base = 0u64;
        while base < total {
            let n = (total - base).min(64);
            for (i, &e) in set.iter().enumerate() {
                let mut w = 0u64;
                for l in 0..n {
                    if (base + l) >> i & 1 == 1 {
                        w |= 1u64 << l;
                    }
                }
                inputs[e as usize] = w;
            }
            let mask = if n == 64 { !0u64 } else { (1u64 << n) - 1 };
            let mut top = self.circuit.eval_with_inputs(&inputs, &mut words) & mask;
            while top != 0 {
                let l = u64::from(top.trailing_zeros());
                top &= top - 1;
                cut.push(base + l);
            }
            base += 64;
        }
        // A subset is minimal when no minimal subset of fewer events lies inside it.
        cut.sort_by_key(|&s| (s.count_ones(), s));
        let mut minimal: Vec<u64> = Vec::new();
        for s in cut {
            if !minimal.iter().any(|&h| h & !s == 0) {
                minimal.push(s);
            }
        }
        minimal
            .into_iter()
            .map(|s| {
                (0..m)
                    .filter(|&i| s >> i & 1 == 1)
                    .map(|i| set[i])
                    .collect()
            })
            .collect()
    }

    fn has_both_signs(&self, set: &[u32]) -> bool {
        set.iter().any(|&e| self.both[e as usize])
    }
}

/// What one chunk of discovery gives.
#[derive(Default)]
struct ChunkFailures {
    failures: u64,
    uncovered: u64,
    masked: u64,
    not_kept: u64,
    kept: Vec<Vec<u32>>,
}

/// Candidate sets for the logic, one in each lane of a word, in buffers that the batch reuses.
struct CandidateBatch<'a> {
    logic: &'a Logic<'a>,
    sets: Vec<Vec<u32>>,
    len: usize,
    inputs: Vec<u64>,
    words: Vec<u64>,
    contained: Vec<u32>,
    hit: Vec<u32>,
    tried: Vec<u64>,
}

impl<'a> CandidateBatch<'a> {
    fn new(logic: &'a Logic<'a>) -> Self {
        Self {
            logic,
            sets: vec![Vec::new(); 64],
            len: 0,
            inputs: vec![0u64; logic.events],
            words: logic.circuit.fresh_words(),
            contained: Vec::new(),
            hit: Vec::new(),
            tried: Vec::with_capacity(MAX_HITS),
        }
    }

    /// When `set` holds cut sets of `list`, takes as candidates the rests of `set` without each
    /// choice of one event from each of them (every choice when there are at most `max_hits`,
    /// else `max_hits` choices at random from `offset`) and returns true.
    fn push_rests(
        &mut self,
        list: &CutSetList,
        set: &[u32],
        offset: u64,
        max_hits: usize,
        out: &mut ChunkFailures,
    ) -> bool {
        let mut contained = std::mem::take(&mut self.contained);
        list.contained(set, &mut contained);
        let holds = !contained.is_empty();
        if holds {
            let total = contained.iter().fold(1u64, |acc, &id| {
                acc.saturating_mul(list.sets[id as usize].len().max(1) as u64)
            });
            let mut hit = std::mem::take(&mut self.hit);
            self.tried.clear();
            for k in 0..total.min(max_hits as u64) {
                let index = if total <= max_hits as u64 {
                    k
                } else {
                    mix(offset ^ k) % total
                };
                hitting_set(list, &contained, index, &mut hit);
                let h = hash_set(&hit);
                if self.tried.contains(&h) {
                    continue;
                }
                self.tried.push(h);
                self.push_rest(set, &hit, out);
            }
            self.hit = hit;
        }
        self.contained = contained;
        holds
    }

    /// Takes the events of `set` outside `hit` as a candidate.
    fn push_rest(&mut self, set: &[u32], hit: &[u32], out: &mut ChunkFailures) {
        let bit = 1u64 << self.len;
        let rest = &mut self.sets[self.len];
        rest.clear();
        for &e in set {
            if !hit.contains(&e) {
                rest.push(e);
                self.inputs[e as usize] |= bit;
            }
        }
        self.len += 1;
        if self.len == 64 {
            self.flush(out);
        }
    }

    /// Keeps the candidates at which the logic gives the top event.
    fn flush(&mut self, out: &mut ChunkFailures) {
        let n = self.len;
        if n == 0 {
            return;
        }
        let mask = if n == 64 { !0u64 } else { (1u64 << n) - 1 };
        let mut kept = self
            .logic
            .circuit
            .eval_with_inputs(&self.inputs, &mut self.words)
            & mask;
        for set in &self.sets[..n] {
            for &e in set {
                self.inputs[e as usize] = 0;
            }
        }
        while kept != 0 {
            let lane = kept.trailing_zeros() as usize;
            kept &= kept - 1;
            out.masked += 1;
            if out.kept.len() < MAX_KEPT_PER_CHUNK {
                out.kept.push(self.sets[lane].clone());
            } else {
                out.not_kept += 1;
            }
        }
        self.len = 0;
    }
}

/// Puts into `hit` the choice `index` of one event from each listed set of `contained`, in
/// mixed radix, sorted. A listed set that an earlier choice already hits adds no event, so the
/// rest of `hit` holds the rest of the plain choice of one event from every set.
fn hitting_set(list: &CutSetList, contained: &[u32], mut index: u64, hit: &mut Vec<u32>) {
    hit.clear();
    for &id in contained {
        let listed = &list.sets[id as usize];
        let radix = listed.len().max(1) as u64;
        let e = listed[(index % radix) as usize];
        index /= radix;
        if !listed.iter().any(|x| hit.contains(x)) {
            hit.push(e);
        }
    }
    hit.sort_unstable();
}

/// A hash of a sorted set of events.
fn hash_set(set: &[u32]) -> u64 {
    set.iter().fold(0x2545_F491_4F6C_DD1Du64, |h, &e| {
        mix(h ^ u64::from(e).wrapping_mul(0x9E37_79B9_7F4A_7C15))
    })
}

struct DiscoveryOutcome {
    report: McDiscoveryReport,
}

/// Samples `samples` samples from the circuits of `pc` (each word takes the component of its
/// place in a block of 16 words: `first` words from component 0 and the rest from component 1)
/// and reduces the failures whose sets hold no listed cut set.
#[allow(clippy::too_many_arguments)]
fn discover(
    pc: &ProductCircuits,
    first: u64,
    logic: &Logic,
    list: &mut CutSetList,
    samples: u64,
    max_sets: usize,
    proposal: &str,
) -> Result<DiscoveryOutcome> {
    let t0 = Instant::now();
    let params = choose_run_params_for_num_trials(
        usize::try_from(samples)
            .map_err(|_| PraxisError::Settings("Too many samples of discovery".to_string()))?,
        0,
    )?
    .params;
    let space = WordSpace::new(&params, samples)?;
    let total_words = space.counted_words();
    let components = pc.circuits.len() as u64;
    let component_of = |w: u64| -> usize {
        if components < 2 || w % 16 < first {
            0
        } else {
            1
        }
    };

    let mut report = McDiscoveryReport {
        proposal: proposal.to_string(),
        samples: 0,
        failures: 0,
        uncovered_failures: 0,
        masked_failures: 0,
        repeated_rounds: 0,
        reduced: 0,
        not_kept: 0,
        sets_found: 0,
        sets_from_subset_test: 0,
        sets_not_tested: 0,
        sets_over_order: 0,
        last_new_set_by_sample: 0,
        stopped_by: "samples".to_string(),
        seconds: 0.0,
        rounds: Vec::new(),
    };
    let mut round_words = FIRST_ROUND_WORDS;
    let mut start = 0u64;
    let mut capped = list.full(max_sets);

    while start < total_words && !capped && !list.empty {
        let end = start.saturating_add(round_words).min(total_words);
        let engine = EngineSettings {
            threads: pc.threads,
            round_words,
            chunk_words: round_words.min(1 << 9),
        };
        // A round whose kept sets passed the cap of a chunk runs again on the same samples, once
        // the list has grown, until it drops no failure or the list stops growing.
        let before = list.len();
        let mut repeat = 0u64;
        loop {
            let before_pass = list.len();
            let snapshot: &CutSetList = list;
            let parts = map_chunks(&engine, start, end, |a, b| {
                let mut words: Vec<Vec<u64>> =
                    pc.circuits.iter().map(|c| c.fresh_words()).collect();
                let mut out = ChunkFailures::default();
                let mut occurring: Vec<Vec<u32>> = vec![Vec::new(); 64];
                let mut batch = CandidateBatch::new(logic);
                let mut done: HashSet<u64> = HashSet::new();
                for w in a..b {
                    let c = component_of(w);
                    let circuit = &pc.circuits[c];
                    let (t, bb, p) = space.coords(w);
                    circuit.eval_word(t, bb, p, pc.key, &mut words[c]);
                    let failed = circuit.root_word(&words[c]) & space.lane_mask(w);
                    if failed == 0 {
                        continue;
                    }
                    out.failures += u64::from(failed.count_ones());
                    for set in occurring.iter_mut() {
                        set.clear();
                    }
                    for (i, node) in pc.watch.iter().enumerate() {
                        let x = words[c][node.index];
                        let mut bits = (if node.negated { !x } else { x }) & failed;
                        while bits != 0 {
                            let lane = bits.trailing_zeros() as usize;
                            bits &= bits - 1;
                            occurring[lane].push(i as u32);
                        }
                    }
                    // A failure that holds listed cut sets loses one event of each of them; each
                    // choice of these events, up to MAX_HITS, is a candidate in a lane of the
                    // logic, and a candidate at which the logic still gives the top event holds a
                    // cut set that the list lacks.
                    let mut lanes = failed;
                    while lanes != 0 {
                        let lane = lanes.trailing_zeros() as usize;
                        lanes &= lanes - 1;
                        let set = &occurring[lane];
                        if !done.insert(hash_set(set)) {
                            continue;
                        }
                        let offset = mix(w.wrapping_mul(64).wrapping_add(lane as u64));
                        if !batch.push_rests(snapshot, set, offset, MAX_HITS, &mut out) {
                            out.uncovered += 1;
                            if out.kept.len() < MAX_KEPT_PER_CHUNK {
                                out.kept.push(set.clone());
                            } else {
                                out.not_kept += 1;
                            }
                        }
                    }
                    if done.len() > 1 << 20 {
                        done.clear();
                    }
                }
                batch.flush(&mut out);
                out
            })?;

            let mut dropped = 0u64;
            let mut pending: Vec<Vec<u32>> = Vec::new();
            for part in parts {
                if repeat == 0 {
                    report.failures += part.failures;
                }
                report.uncovered_failures += part.uncovered;
                report.masked_failures += part.masked;
                dropped += part.not_kept;
                pending.extend(part.kept);
            }
            // A kept set can hold more than one cut set outside the list, and cut sets can enter
            // the list after the round began. So each kept set takes the step of the masked
            // failures against the list as it stands after its reduction, and its rests at which
            // the logic gives the top event are reduced in turn, until no rest gives the top event.
            let mut seen: HashSet<Vec<u32>> = HashSet::new();
            let mut batch: Vec<Vec<u32>> = Vec::with_capacity(64);
            let mut pass = 0u64;
            while !pending.is_empty() && !capped {
                let mut deferred: Vec<Vec<u32>> = Vec::new();
                for set in pending.drain(..) {
                    if capped {
                        break;
                    }
                    if !seen.insert(set.clone()) {
                        continue;
                    }
                    if list.covers(&set) {
                        deferred.push(set);
                        continue;
                    }
                    deferred.push(set.clone());
                    batch.push(set);
                    if batch.len() == 64 {
                        capped = reduce_batch(logic, list, &mut batch, &mut report, max_sets)?;
                    }
                }
                if !capped && !batch.is_empty() {
                    capped = reduce_batch(logic, list, &mut batch, &mut report, max_sets)?;
                }
                if capped || deferred.is_empty() {
                    break;
                }
                let mut out = ChunkFailures::default();
                let mut candidates = CandidateBatch::new(logic);
                for (i, set) in deferred.iter().enumerate() {
                    let offset = mix(start
                        ^ (repeat << 48)
                        ^ (pass << 32)
                        ^ (i as u64).wrapping_mul(0x9E37_79B9));
                    candidates.push_rests(list, set, offset, MAX_HITS_KEPT, &mut out);
                }
                candidates.flush(&mut out);
                report.masked_failures += out.masked;
                dropped += out.not_kept;
                pending = out.kept;
                pass += 1;
            }
            if dropped == 0 || capped || list.len() == before_pass {
                report.not_kept += dropped;
                break;
            }
            repeat += 1;
            report.repeated_rounds += 1;
        }
        report.samples += space.samples_in(start, end);
        if list.len() > before {
            report.last_new_set_by_sample = report.samples;
        }
        report.rounds.push(McDiscoveryRound {
            samples: report.samples,
            failures: report.failures,
            uncovered_failures: report.uncovered_failures,
            sets: list.len(),
        });
        start = end;
        round_words = (round_words * 2).min(MAX_ROUND_WORDS);
    }
    if capped {
        report.stopped_by = "set cap".to_string();
    }
    report.sets_found = list.len();
    report.seconds = t0.elapsed().as_secs_f64();
    Ok(DiscoveryOutcome { report })
}

/// Reduces the sets of `batch`, adds the cut sets to `list` and empties `batch`. Returns whether
/// the list is full (see [`CutSetList::full`]).
fn reduce_batch(
    logic: &Logic,
    list: &mut CutSetList,
    batch: &mut Vec<Vec<u32>>,
    report: &mut McDiscoveryReport,
    max_sets: usize,
) -> Result<bool> {
    report.reduced += batch.len() as u64;
    let reduced = logic.reduce(batch)?;
    batch.clear();
    for set in reduced {
        if logic.has_both_signs(&set) {
            if set.len() <= MAX_EXACT_CHECK {
                for minimal in logic.minimal_subsets(&set) {
                    let smaller = minimal != set;
                    if list.insert(minimal) && smaller {
                        report.sets_from_subset_test += 1;
                    }
                }
            } else if list.insert(set) {
                report.sets_not_tested += 1;
            }
        } else {
            list.insert(set);
        }
        if list.full(max_sets) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// The circuit of the estimation: `sampling` with a gate for each set of two or more events, the
/// union of the sets, the residual and a root over the top event, the union and the residual.
/// Returns the tree and the name of the node of each set.
fn estimation_tree(sampling: &FaultTree, sets: &[Vec<String>]) -> Result<(FaultTree, Vec<String>)> {
    let taken = |name: &str| {
        sampling.gates().contains_key(name)
            || sampling.basic_events().contains_key(name)
            || sampling.house_events().contains_key(name)
    };
    for name in [UNION_GATE, NOT_UNION_GATE, RESIDUAL_GATE, ROOT_GATE] {
        if taken(name) {
            return Err(PraxisError::Settings(format!(
                "The model already has an element named '{name}'"
            )));
        }
    }
    let mut tree = sampling.clone();
    let top = sampling.top_event().to_string();
    let mut nodes = Vec::with_capacity(sets.len());
    for (j, set) in sets.iter().enumerate() {
        match set.as_slice() {
            [] => {
                return Err(PraxisError::Settings(
                    "The top event occurs with no basic event, so the empty set is its only minimal cut set"
                        .to_string(),
                ))
            }
            [single] => nodes.push(single.clone()),
            _ => {
                let name = format!("{SET_PREFIX}{}", j + 1);
                if taken(&name) {
                    return Err(PraxisError::Settings(format!(
                        "The model already has an element named '{name}'"
                    )));
                }
                let mut gate = Gate::new(name.clone(), Formula::And)?;
                for event in set {
                    gate.add_operand(event.clone());
                }
                tree.add_gate(gate)?;
                nodes.push(name);
            }
        }
    }
    let mut union = Gate::new(UNION_GATE.to_string(), Formula::Or)?;
    for node in &nodes {
        union.add_operand(node.clone());
    }
    tree.add_gate(union)?;
    let mut not_union = Gate::new(NOT_UNION_GATE.to_string(), Formula::Not)?;
    not_union.add_operand(UNION_GATE.to_string());
    tree.add_gate(not_union)?;
    let mut residual = Gate::new(RESIDUAL_GATE.to_string(), Formula::And)?;
    residual.add_operand(top.clone());
    residual.add_operand(NOT_UNION_GATE.to_string());
    tree.add_gate(residual)?;
    let mut root = Gate::new(ROOT_GATE.to_string(), Formula::Or)?;
    root.add_operand(top);
    root.add_operand(UNION_GATE.to_string());
    root.add_operand(RESIDUAL_GATE.to_string());
    tree.add_gate(root)?;
    tree.set_top_event(ROOT_GATE);
    Ok((tree, nodes))
}

fn crude_value(item: &CountItem, samples: u64, delta: f64) -> Result<McCutSetValue> {
    Ok(match (item.estimate, item.interval) {
        (Some(estimate), interval) => McCutSetValue {
            hits: item.hits,
            estimate,
            interval,
            rel_se: None,
            interval_rule: "count rule".to_string(),
        },
        (None, _) => McCutSetValue {
            hits: item.hits,
            estimate: if samples > 0 {
                item.hits as f64 / samples as f64
            } else {
                0.0
            },
            interval: clopper_pearson_interval(item.hits, samples, 1.0 - delta),
            rel_se: None,
            interval_rule: "Clopper-Pearson".to_string(),
        },
    })
}

fn ceis_value(joint: &CeisJoint) -> McCutSetValue {
    McCutSetValue {
        hits: joint.hits,
        estimate: joint.estimate,
        interval: joint.interval,
        rel_se: Some(joint.rel_se),
        interval_rule: "CE-IS normal".to_string(),
    }
}

/// Finds the minimal cut sets of a model by Monte Carlo and estimates their probabilities; see
/// the module notes.
pub fn find_cut_sets(model: McCutSetModel, settings: &McCutSetSettings) -> Result<McCutSetResult> {
    let t0 = Instant::now();
    if !(settings.cut_off > 0.0 && settings.cut_off < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The cut-off of Monte Carlo cut sets must lie in (0, 1), got {}",
            settings.cut_off
        )));
    }
    if !(settings.miss > 0.0 && settings.miss < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The miss probability must lie in (0, 1), got {}",
            settings.miss
        )));
    }
    if settings.max_sets == 0 {
        return Err(PraxisError::Settings(
            "The cap on the cut sets must be at least 1".to_string(),
        ));
    }

    // The logic: the fault tree over its basic events.
    let logic_analysis = DpMonteCarloAnalysis::new(model.logic, Some(settings.seed), 1)?;
    let logic_pc = logic_analysis.product_circuits(&[], &[])?;
    let names = logic_pc.inputs.clone();
    let signs = logic_pc.circuits[0].input_signs();
    let logic = Logic {
        circuit: &logic_pc.circuits[0],
        events: names.len(),
        both: signs.iter().map(|&(p, n)| p && n).collect(),
    };
    let logic_report = McLogicReport {
        basic_events: names.len(),
        negative_only: names
            .iter()
            .zip(&signs)
            .filter(|(_, &(p, n))| n && !p)
            .map(|(name, _)| name.clone())
            .collect(),
        both_signs: names
            .iter()
            .zip(&signs)
            .filter(|(_, &(p, n))| p && n)
            .map(|(name, _)| name.clone())
            .collect(),
    };
    let watch: Vec<String> = names
        .iter()
        .map(|name| {
            model
                .event_nodes
                .get(name)
                .cloned()
                .unwrap_or_else(|| name.clone())
        })
        .collect();

    // The proposal and the budget of discovery.
    let crude_budget = ((1.0 / settings.miss).ln() / settings.cut_off).ceil();
    let mut ceis_for_discovery = None;
    let (components, first, proposal, budget) = match &settings.estimation {
        CutSetEstimation::Crude { .. } => (Vec::new(), 16, "crude", crude_budget),
        CutSetEstimation::Ceis(ceis) => {
            let analysis = DpMonteCarloAnalysis::new(model.sampling, Some(settings.seed), 1)?
                .with_threads(settings.threads);
            let outcome = analysis.run_cpu_ceis(ceis, settings.watch)?;
            let final_samples = outcome.stages.last().map_or(0, |stage| stage.samples);
            let kappa = if outcome.ess > 0.0 {
                final_samples as f64 / outcome.ess
            } else {
                f64::INFINITY
            };
            ceis_for_discovery = Some(McCeisRun {
                estimate: outcome.estimate,
                rel_se: outcome.rel_se,
                final_stage: outcome.final_stage,
                target_met: outcome.target_met,
                samples: outcome.samples,
                kappa: kappa.is_finite().then_some(kappa),
                seconds: outcome.seconds,
            });
            let rate = kappa * outcome.estimate;
            if rate.is_finite() && rate < 1.0 {
                let first = ((16.0 * ceis.mixture_weight).round() as u64).clamp(1, 15);
                (
                    vec![outcome.proposal, outcome.base_proposal],
                    first,
                    "CE-IS proposal",
                    (crude_budget * rate)
                        .ceil()
                        .max(MIN_CEIS_DISCOVERY_SAMPLES as f64),
                )
            } else {
                (Vec::new(), 16, "crude", crude_budget)
            }
        }
    };
    let samples = match settings.discovery_samples {
        Some(n) => n,
        None if budget < u64::MAX as f64 => budget as u64,
        None => {
            return Err(PraxisError::Settings(format!(
                "Discovery needs {budget:.3e} samples; raise the cut-off or set the samples of discovery"
            )))
        }
    };
    if samples == 0 {
        return Err(PraxisError::Settings(
            "Discovery needs at least one sample".to_string(),
        ));
    }
    let discovery_analysis =
        DpMonteCarloAnalysis::new(model.sampling, Some(discovery_seed(settings.seed)), 1)?
            .with_sampler(settings.sampler)
            .with_threads(settings.threads);
    let pc = discovery_analysis.product_circuits(&components, &watch)?;
    // The probability of each basic event that is an input of the circuit.
    let circuit = &pc.circuits[0];
    let watch_nodes: Vec<usize> = pc.watch.iter().map(|node| node.index).collect();
    let supports = circuit.supports(&watch_nodes);
    let exact_of: Vec<Option<f64>> = pc
        .watch
        .iter()
        .map(|node| {
            circuit.input_ord(node.index).map(|ord| {
                let p = pc.probabilities[ord];
                if node.negated {
                    1.0 - p
                } else {
                    p
                }
            })
        })
        .collect();
    let bounds: Vec<f64> = exact_of.iter().map(|p| p.unwrap_or(1.0)).collect();
    let mut list = CutSetList::new(bounds, settings.cut_off);
    let discovery = discover(
        &pc,
        first,
        &logic,
        &mut list,
        samples,
        settings.max_sets,
        proposal,
    )?
    .report;

    // The sets that the estimation takes: those of at most the largest order whose bound reaches
    // the cut-off. When no set reaches it, the set of the largest bound stays, so that the report
    // shows the most probable set.
    let mut over_order = 0usize;
    let mut left_out = 0usize;
    let mut sum_of_bounds = 0.0f64;
    let mut largest: Option<(f64, &Vec<u32>)> = None;
    let mut estimated: Vec<Vec<u32>> = Vec::new();
    for set in &list.sets {
        if settings.max_order.is_some_and(|max| set.len() > max) {
            over_order += 1;
            continue;
        }
        let bound = list.bound(set);
        if bound >= settings.cut_off {
            estimated.push(set.clone());
        } else {
            left_out += 1;
            sum_of_bounds += bound;
            if largest.is_none_or(|(b, _)| bound > b) {
                largest = Some((bound, set));
            }
        }
    }
    if estimated.is_empty() {
        if let Some((bound, set)) = largest {
            estimated.push(set.clone());
            left_out -= 1;
            sum_of_bounds -= bound;
        }
    }
    let mut discovery = discovery;
    discovery.sets_over_order = over_order;
    if estimated.is_empty() {
        return Err(PraxisError::Settings(format!(
            "Discovery found no cut set in {} samples ({} failures); raise the samples of discovery",
            discovery.samples, discovery.failures
        )));
    }

    // The factors of each set: exact factors of independent inputs, and joints.
    let mut joint_of: HashMap<Vec<u32>, usize> = HashMap::new();
    let mut joints: Vec<Vec<u32>> = Vec::new();
    let mut parts: Vec<(f64, Vec<usize>)> = Vec::with_capacity(estimated.len());
    for set in &estimated {
        let mut exact = 1.0f64;
        let mut ids = Vec::new();
        for group in groups(set, &supports) {
            match group.as_slice() {
                [e] if exact_of[*e as usize].is_some() => {
                    exact *= exact_of[*e as usize].unwrap_or(1.0);
                }
                _ => {
                    let id = *joint_of.entry(group.clone()).or_insert_with(|| {
                        joints.push(group);
                        joints.len() - 1
                    });
                    ids.push(id);
                }
            }
        }
        parts.push((exact, ids));
    }
    let joint_nodes: Vec<Vec<String>> = joints
        .iter()
        .map(|group| group.iter().map(|&e| watch[e as usize].clone()).collect())
        .collect();

    // The circuit of the estimation, with the union of the sets and the residual.
    let set_nodes: Vec<Vec<String>> = estimated
        .iter()
        .map(|set| set.iter().map(|&e| watch[e as usize].clone()).collect())
        .collect();
    let (tree, _) = estimation_tree(model.sampling, &set_nodes)?;
    let top_name = model.sampling.top_event().to_string();
    let aggregates: Vec<Vec<String>> = vec![
        vec![top_name],
        vec![RESIDUAL_GATE.to_string()],
        vec![UNION_GATE.to_string()],
    ];

    let t1 = Instant::now();
    let mut ceis_for_estimation = None;
    let (aggregate_values, joint_values, estimation_samples, estimation) = match &settings
        .estimation
    {
        CutSetEstimation::Crude { rule, delta, cap } => {
            let cap = usize::try_from(*cap)
                .map_err(|_| PraxisError::Settings("Too many trials".to_string()))?;
            let analysis = DpMonteCarloAnalysis::new(&tree, Some(settings.seed), cap)?
                .with_sampler(settings.sampler)
                .with_threads(settings.threads);
            let mut counts = aggregates.clone();
            counts.extend(joint_nodes.iter().cloned());
            let outcome = analysis.run_cpu_count_rule_many(*rule, &counts, settings.watch)?;
            let mut values = outcome
                .counts
                .iter()
                .map(|item| crude_value(item, outcome.samples, *delta))
                .collect::<Result<Vec<_>>>()?;
            let joint_values = values.split_off(aggregates.len());
            (values, joint_values, outcome.samples, "crude")
        }
        CutSetEstimation::Ceis(ceis) => {
            let analysis = DpMonteCarloAnalysis::new(&tree, Some(settings.seed), 1)?
                .with_threads(settings.threads);
            let outcome = analysis.run_cpu_ceis_events(
                ceis,
                &[ROOT_GATE.to_string()],
                &aggregates,
                false,
                settings.watch,
            )?;
            let mut samples = outcome.samples;
            ceis_for_estimation = Some(McCeisRun {
                estimate: outcome.estimate,
                rel_se: outcome.rel_se,
                final_stage: outcome.final_stage,
                target_met: outcome.target_met,
                samples: outcome.samples,
                kappa: None,
                seconds: outcome.seconds,
            });
            let values = outcome.joints.iter().map(ceis_value).collect();
            let joint_analysis = DpMonteCarloAnalysis::new(model.sampling, Some(settings.seed), 1)?
                .with_threads(settings.threads);
            let mut joint_values = Vec::with_capacity(joint_nodes.len());
            for nodes in &joint_nodes {
                let outcome =
                    joint_analysis.run_cpu_ceis_events(ceis, nodes, &[], false, settings.watch)?;
                samples += outcome.samples;
                joint_values.push(McCutSetValue {
                    hits: outcome.stages.last().map_or(0, |stage| stage.hits),
                    estimate: outcome.estimate,
                    interval: outcome.interval,
                    rel_se: Some(outcome.rel_se),
                    interval_rule: "CE-IS normal".to_string(),
                });
            }
            (values, joint_values, samples, "CE-IS")
        }
    };
    let estimation_seconds = t1.elapsed().as_secs_f64();
    let [top, residual, union]: [McCutSetValue; 3] = aggregate_values
        .try_into()
        .map_err(|_| PraxisError::Logic("A count of the estimation is missing".to_string()))?;
    if joint_values.len() != joints.len() {
        return Err(PraxisError::Logic(
            "A joint of the estimation is missing".to_string(),
        ));
    }

    let event_names = |group: &[u32]| -> Vec<String> {
        let mut events: Vec<String> = group.iter().map(|&e| names[e as usize].clone()).collect();
        events.sort();
        events
    };
    let mut sets: Vec<McCutSet> = Vec::with_capacity(estimated.len());
    for (set, (exact, ids)) in estimated.iter().zip(&parts) {
        let values: Vec<&McCutSetValue> = ids.iter().map(|&id| &joint_values[id]).collect();
        let mut estimated_events: Vec<String> = ids
            .iter()
            .flat_map(|&id| event_names(&joints[id]))
            .collect();
        estimated_events.sort();
        sets.push(McCutSet {
            events: event_names(set),
            order: set.len(),
            probability: product_value(*exact, &values),
            exact_factor: *exact,
            estimated_events,
        });
    }
    sets.sort_by(|a, b| {
        b.probability
            .estimate
            .total_cmp(&a.probability.estimate)
            .then(a.order.cmp(&b.order))
            .then(a.events.cmp(&b.events))
    });
    let sets_estimated = sets.len();
    let split = sets.partition_point(|set| set.probability.estimate >= settings.cut_off);
    let below = sets.split_off(split);
    let joints = joints
        .iter()
        .zip(joint_values)
        .map(|(group, probability)| McJoint {
            events: event_names(group),
            probability,
        })
        .collect();
    Ok(McCutSetResult {
        method: "Monte Carlo cut sets".to_string(),
        estimation: estimation.to_string(),
        cut_off: settings.cut_off,
        seed: settings.seed,
        logic: logic_report,
        discovery,
        estimation_samples,
        estimation_seconds,
        ceis_for_discovery,
        ceis_for_estimation,
        top,
        union,
        residual,
        joints,
        sets_estimated,
        sets_above_cut_off: sets.len(),
        below_cut_off: McBelowCutOff {
            count: below.len(),
            sum_of_estimates: below.iter().map(|set| set.probability.estimate).sum(),
            cut_sets: below,
            left_out,
            sum_of_bounds: sum_of_bounds.max(0.0),
        },
        cut_sets: sets,
        seconds: t0.elapsed().as_secs_f64(),
    })
}

/// The groups of the events of a sorted set whose inputs connect them, each sorted.
fn groups(set: &[u32], supports: &[Vec<u32>]) -> Vec<Vec<u32>> {
    fn find(parent: &mut [usize], mut i: usize) -> usize {
        while parent[i] != i {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        i
    }
    fn overlap(a: &[u32], b: &[u32]) -> bool {
        let (mut i, mut j) = (0, 0);
        while i < a.len() && j < b.len() {
            match a[i].cmp(&b[j]) {
                std::cmp::Ordering::Less => i += 1,
                std::cmp::Ordering::Greater => j += 1,
                std::cmp::Ordering::Equal => return true,
            }
        }
        false
    }
    let k = set.len();
    let mut parent: Vec<usize> = (0..k).collect();
    for a in 0..k {
        for b in a + 1..k {
            if overlap(&supports[set[a] as usize], &supports[set[b] as usize]) {
                let (ra, rb) = (find(&mut parent, a), find(&mut parent, b));
                if ra != rb {
                    parent[rb.max(ra)] = ra.min(rb);
                }
            }
        }
    }
    let mut out: Vec<Vec<u32>> = Vec::new();
    let mut slot: HashMap<usize, usize> = HashMap::new();
    for (i, &e) in set.iter().enumerate() {
        let root = find(&mut parent, i);
        let s = *slot.entry(root).or_insert_with(|| {
            out.push(Vec::new());
            out.len() - 1
        });
        out[s].push(e);
    }
    out
}

/// The probability of a set: the exact factor times the estimates of its joints.
fn product_value(exact: f64, values: &[&McCutSetValue]) -> McCutSetValue {
    match values {
        [] => McCutSetValue {
            hits: 0,
            estimate: exact,
            interval: Some((exact, exact)),
            rel_se: None,
            interval_rule: "exact".to_string(),
        },
        [value] => McCutSetValue {
            hits: value.hits,
            estimate: exact * value.estimate,
            interval: value.interval.map(|(lo, hi)| (exact * lo, exact * hi)),
            rel_se: value.rel_se,
            interval_rule: value.interval_rule.clone(),
        },
        _ => McCutSetValue {
            hits: values.iter().map(|v| v.hits).min().unwrap_or(0),
            estimate: exact * values.iter().map(|v| v.estimate).product::<f64>(),
            interval: values
                .iter()
                .map(|v| v.interval)
                .collect::<Option<Vec<_>>>()
                .map(|bounds| {
                    bounds
                        .iter()
                        .fold((exact, exact), |(lo, hi), &(a, b)| (lo * a, hi * b))
                }),
            rel_se: None,
            interval_rule: "product of the intervals of independent joints".to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::event::BasicEvent;

    fn tree(top: &str, gates: &[(&str, Formula, &[&str])], events: &[(&str, f64)]) -> FaultTree {
        let mut tree = FaultTree::new("FT", top).unwrap();
        for (name, formula, operands) in gates {
            let mut gate = Gate::new(name.to_string(), formula.clone()).unwrap();
            for operand in *operands {
                gate.add_operand(operand.to_string());
            }
            tree.add_gate(gate).unwrap();
        }
        for (name, p) in events {
            tree.add_basic_event(BasicEvent::new(name.to_string(), *p).unwrap())
                .unwrap();
        }
        tree
    }

    fn crude(cap: u64) -> CutSetEstimation {
        CutSetEstimation::Crude {
            rule: CountRule::from_requirement(0.1, 0.05).unwrap(),
            delta: 0.05,
            cap,
        }
    }

    fn settings(cut_off: f64, estimation: CutSetEstimation) -> McCutSetSettings {
        McCutSetSettings {
            cut_off,
            miss: 0.01,
            discovery_samples: None,
            max_sets: 10_000,
            max_order: None,
            seed: 7,
            threads: 2,
            sampler: InputSampler::Sliced64,
            estimation,
            watch: false,
        }
    }

    fn listed(result: &McCutSetResult) -> Vec<Vec<String>> {
        let mut sets: Vec<Vec<String>> = result.cut_sets.iter().map(|s| s.events.clone()).collect();
        sets.sort();
        sets
    }

    fn sets(list: &[&[&str]]) -> Vec<Vec<String>> {
        let mut sets: Vec<Vec<String>> = list
            .iter()
            .map(|s| s.iter().map(|e| e.to_string()).collect())
            .collect();
        sets.sort();
        sets
    }

    #[test]
    fn monotone_tree_gives_its_minimal_cut_sets() {
        // TOP = A B + B C + C D E: minimal cut sets {A,B} 0.02, {B,C} 0.01, {C,D,E} 0.0025.
        let ft = tree(
            "TOP",
            &[
                ("TOP", Formula::Or, &["G1", "G2", "G3"]),
                ("G1", Formula::And, &["A", "B"]),
                ("G2", Formula::And, &["B", "C"]),
                ("G3", Formula::And, &["C", "D", "E"]),
            ],
            &[("A", 0.2), ("B", 0.1), ("C", 0.1), ("D", 0.5), ("E", 0.05)],
        );
        let nodes = HashMap::new();
        let model = McCutSetModel {
            sampling: &ft,
            logic: &ft,
            event_nodes: &nodes,
        };
        let result = find_cut_sets(model, &settings(1e-3, crude(4_000_000))).unwrap();
        assert_eq!(
            listed(&result),
            sets(&[&["A", "B"], &["B", "C"], &["C", "D", "E"]])
        );
        let want = [0.02, 0.01, 0.0025];
        for (set, &p) in result.cut_sets.iter().zip(&want) {
            let e = set.probability.estimate;
            assert!((e - p).abs() < 0.3 * p, "{set:?} is far from {p}");
            assert!(set.probability.interval.is_some());
        }
        assert_eq!(result.residual.hits, 0);
        assert!(result.logic.both_signs.is_empty());
    }

    #[test]
    fn a_cut_set_that_never_occurs_alone_is_found() {
        // TOP = B X + B C with P(X) = 1: {B,C} occurs only together with {B,X}, and the greedy
        // reduction of {B,C,X} removes C before X and ends at {B,X}, so only the step of the
        // masked failures can find {B,C}.
        let ft = tree(
            "TOP",
            &[
                ("TOP", Formula::Or, &["G1", "G2"]),
                ("G1", Formula::And, &["B", "X"]),
                ("G2", Formula::And, &["B", "C"]),
            ],
            &[("B", 0.1), ("C", 0.1), ("X", 1.0)],
        );
        let nodes = HashMap::new();
        let model = McCutSetModel {
            sampling: &ft,
            logic: &ft,
            event_nodes: &nodes,
        };
        let result = find_cut_sets(model, &settings(1e-3, crude(4_000_000))).unwrap();
        assert_eq!(listed(&result), sets(&[&["B", "C"], &["B", "X"]]));
        assert!(result.discovery.masked_failures > 0);
    }

    #[test]
    fn sequences_with_success_branches_give_the_delete_term_list() {
        // TOP = A NOT(B OR C) + A B C: the list is {A} alone; the greedy reduction of a
        // failure with A, B and C stops at {A,B,C}, and the test of its subsets gives {A}.
        let ft = tree(
            "TOP",
            &[
                ("TOP", Formula::Or, &["S1", "S2"]),
                ("S1", Formula::And, &["A", "NBC"]),
                ("NBC", Formula::Not, &["BC"]),
                ("BC", Formula::Or, &["B", "C"]),
                ("S2", Formula::And, &["A", "B", "C"]),
            ],
            &[("A", 0.3), ("B", 0.5), ("C", 0.5)],
        );
        let nodes = HashMap::new();
        let model = McCutSetModel {
            sampling: &ft,
            logic: &ft,
            event_nodes: &nodes,
        };
        let result = find_cut_sets(model, &settings(1e-3, crude(1_000_000))).unwrap();
        assert_eq!(listed(&result), sets(&[&["A"]]));
        let mut both = result.logic.both_signs.clone();
        both.sort();
        assert_eq!(both, vec!["B".to_string(), "C".to_string()]);
    }

    #[test]
    fn logic_reduces_and_tests_subsets() {
        let ft = tree(
            "TOP",
            &[
                ("TOP", Formula::Or, &["S1", "S2"]),
                ("S1", Formula::And, &["A", "NBC"]),
                ("NBC", Formula::Not, &["BC"]),
                ("BC", Formula::Or, &["B", "C"]),
                ("S2", Formula::And, &["A", "B", "C"]),
            ],
            &[("A", 0.3), ("B", 0.5), ("C", 0.5)],
        );
        let analysis = DpMonteCarloAnalysis::new(&ft, Some(1), 1).unwrap();
        let pc = analysis.product_circuits(&[], &[]).unwrap();
        let index = |name: &str| pc.inputs.iter().position(|n| n == name).unwrap() as u32;
        let (a, b, c) = (index("A"), index("B"), index("C"));
        let signs = pc.circuits[0].input_signs();
        let logic = Logic {
            circuit: &pc.circuits[0],
            events: pc.inputs.len(),
            both: signs.iter().map(|&(p, n)| p && n).collect(),
        };
        let mut abc = vec![a, b, c];
        abc.sort();
        let mut ab_ = vec![a, b];
        ab_.sort();
        // {A,B} is no cut set: the reduction must start from a cut set.
        assert!(logic.reduce(&[ab_]).is_err());
        let reduced = logic.reduce(&[abc.clone(), vec![a]]).unwrap();
        assert_eq!(reduced, vec![abc.clone(), vec![a]]);
        assert_eq!(logic.minimal_subsets(&abc), vec![vec![a]]);
    }
}
