//! Streaming, multithreaded CPU evaluation of a DPMC plan.
//!
//! The samples of a run are 64-lane words in the order of iteration, batch and bit pack.
//! Every word draws its inputs from Philox counters keyed by its own coordinates, so a run
//! gives the same samples for every number of threads and every round size. Each thread
//! holds one word for each node of the circuit, so the memory of a run does not grow with
//! the number of samples.
//!
//! Two rules turn random bits into an input:
//!
//! - `Threshold32` compares one 32-bit word with `floor(p 2^32)` for each lane, which
//!   realizes `floor(p 2^32)/2^32`. It is the rule of the GPU kernels.
//! - `Sliced64` compares a 64-bit uniform integer with `q = ceil(p 2^64)` digit by digit,
//!   slicing the comparison over the 64 lanes of a word: a lane is decided at the first
//!   digit at which its fair bit differs from the digit of `q`, and the word stops drawing
//!   when every lane is decided. It realizes `q/2^64`, within `2^-64` above `p`, and reads
//!   `sum_{k=0}^{63} [1 - (1 - 2^-k)^64]` (about 7.34) fair words on average for any `p`
//!   (Pierre, Giamarchi and Schulz 1987), where `Threshold32` reads 32.

use crate::algorithms::pdag::{Pdag, PdagNode};
use crate::mc::bernoulli::threshold_from_probability;
use crate::mc::counter::blueprint_counter_with_increment;
use crate::mc::gpu_soa::GpuSoaPlan;
use crate::mc::packed_gate::eval_gate_word;
use crate::mc::philox::{philox4x32_10, Philox4x32Key};
use crate::mc::plan::{DpMcPlan, GateDescriptor, RunParams};
use crate::{PraxisError, Result};
use std::sync::atomic::{AtomicU64, Ordering};

const TWO_POW_64_F64: f64 = 18_446_744_073_709_551_616.0;

/// The rule that turns random bits into the value of an input.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputSampler {
    Threshold32,
    Sliced64,
}

impl InputSampler {
    /// The number of random bits that decide an input, the `omega` of the resolution bound.
    pub fn bits(self) -> u32 {
        match self {
            Self::Threshold32 => 32,
            Self::Sliced64 => 64,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Threshold32 => "threshold32",
            Self::Sliced64 => "sliced64",
        }
    }
}

/// How one input is drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputRule {
    Never,
    Always,
    /// The input occurs in a lane whose 32-bit word is below the threshold.
    Threshold32(u32),
    /// The input occurs in a lane whose 64-bit uniform integer is below `q`.
    Sliced64(u64),
}

impl InputRule {
    pub fn from_probability(p: f64, sampler: InputSampler) -> Self {
        match sampler {
            InputSampler::Threshold32 => {
                let th = threshold_from_probability(p);
                if th.full_range {
                    Self::Always
                } else if th.t == 0 {
                    Self::Never
                } else {
                    Self::Threshold32(th.t)
                }
            }
            InputSampler::Sliced64 => sliced_rule(p),
        }
    }

    /// The probability with which the rule lets the input occur.
    pub fn realized_probability(self) -> f64 {
        match self {
            Self::Never => 0.0,
            Self::Always => 1.0,
            Self::Threshold32(t) => f64::from(t) / 4_294_967_296.0,
            Self::Sliced64(q) => (q as f64) / TWO_POW_64_F64,
        }
    }
}

/// `q = ceil(p 2^64)` in exact arithmetic from the binary digits of `p`.
fn sliced_rule(p: f64) -> InputRule {
    if p.is_nan() || p <= 0.0 {
        return InputRule::Never;
    }
    if p >= 1.0 {
        return InputRule::Always;
    }
    let bits = p.to_bits();
    let exponent_field = ((bits >> 52) & 0x7ff) as i32;
    let fraction = bits & ((1u64 << 52) - 1);
    let (mantissa, exponent) = if exponent_field == 0 {
        (fraction, -1074)
    } else {
        (fraction | (1u64 << 52), exponent_field - 1075)
    };
    // p = mantissa 2^exponent, so that p 2^64 = mantissa 2^(exponent + 64).
    let shift = exponent + 64;
    let q: u128 = if shift >= 0 {
        u128::from(mantissa) << shift
    } else {
        let s = (-shift) as u32;
        if s >= 127 {
            1
        } else {
            (u128::from(mantissa) + (1u128 << s) - 1) >> s
        }
    };
    if q >= 1u128 << 64 {
        InputRule::Always
    } else {
        InputRule::Sliced64(q as u64)
    }
}

/// One word of an input under `Threshold32`: 16 Philox blocks of 4 words of 32 bits.
#[inline]
pub(crate) fn sample_word_threshold32(
    event_ord: u32,
    p: u32,
    b: u32,
    t: u32,
    key: Philox4x32Key,
    thr: u32,
) -> u64 {
    let mut out = 0u64;
    for block in 0u32..16u32 {
        let r = philox4x32_10(
            blueprint_counter_with_increment(event_ord, p, b, t, block),
            key,
        );
        for j in 0..4u32 {
            if r[j as usize] < thr {
                out |= 1u64 << (block * 4 + j);
            }
        }
    }
    out
}

/// One word of an input under `Sliced64`. Each Philox block gives 2 fair words of 64 bits;
/// fair word `pos` is the bit of every lane's uniform integer at digit `63 - pos`.
#[inline]
pub(crate) fn sample_word_sliced64(
    event_ord: u32,
    p: u32,
    b: u32,
    t: u32,
    key: Philox4x32Key,
    q: u64,
) -> u64 {
    let mut undecided = !0u64;
    let mut below = 0u64;
    let mut r = [0u32; 4];
    for pos in 0u32..64u32 {
        let fair = if pos & 1 == 0 {
            r = philox4x32_10(
                blueprint_counter_with_increment(event_ord, p, b, t, pos >> 1),
                key,
            );
            u64::from(r[0]) | (u64::from(r[1]) << 32)
        } else {
            u64::from(r[2]) | (u64::from(r[3]) << 32)
        };
        if (q >> (63 - pos)) & 1 == 1 {
            // Digit 1: a lane with the bit 0 is below q, a lane with the bit 1 stays level.
            below |= undecided & !fair;
            undecided &= fair;
        } else {
            // Digit 0: a lane with the bit 1 is above q, a lane with the bit 0 stays level.
            undecided &= !fair;
        }
        // A level lane is not below q once every remaining digit of q is 0.
        if undecided == 0 || (pos < 63 && q << (pos + 1) == 0) {
            break;
        }
    }
    below
}

#[derive(Debug, Clone, Copy)]
struct EventSlot {
    node: usize,
    ord: u32,
    rule: InputRule,
}

/// The circuit of a plan in evaluation order, with the rule of each input.
#[derive(Debug, Clone)]
pub struct CpuCircuit {
    num_nodes: usize,
    root: i32,
    events: Vec<EventSlot>,
    constants: Vec<(usize, bool)>,
    gates: Vec<(usize, GateDescriptor)>,
}

impl CpuCircuit {
    pub fn new(
        pdag: &Pdag,
        plan: &DpMcPlan,
        soa: &GpuSoaPlan,
        rules: &[InputRule],
    ) -> Result<Self> {
        if rules.len() != soa.event_nodes.len() {
            return Err(PraxisError::Logic(format!(
                "Expected {} input rules, got {}",
                soa.event_nodes.len(),
                rules.len()
            )));
        }
        let events = soa
            .event_nodes
            .iter()
            .enumerate()
            .map(|(ord, &node)| EventSlot {
                node: node.unsigned_abs() as usize,
                ord: ord as u32,
                rule: rules[ord],
            })
            .collect();

        let mut constants = Vec::new();
        let mut gates = Vec::new();
        for layer in &soa.layers {
            for &node in &layer.constants {
                let node = node.abs();
                match pdag.get_node(node) {
                    Some(PdagNode::Constant { value, .. }) => {
                        constants.push((node as usize, *value));
                    }
                    other => {
                        return Err(PraxisError::Logic(format!(
                            "Expected constant node {node}, got {other:?}"
                        )))
                    }
                }
            }
            for group in layer.gate_groups.values() {
                for &out_node in &group.out_nodes {
                    let desc = plan.gates.get(&(out_node as i32)).ok_or_else(|| {
                        PraxisError::Logic(format!("missing gate descriptor for node {out_node}"))
                    })?;
                    gates.push((out_node as usize, desc.clone()));
                }
            }
        }

        Ok(Self {
            num_nodes: soa.layout.num_nodes as usize,
            root: plan.root,
            events,
            constants,
            gates,
        })
    }

    pub fn num_nodes(&self) -> usize {
        self.num_nodes
    }

    pub fn root_index(&self) -> usize {
        self.root.unsigned_abs() as usize
    }

    pub fn root_is_negated(&self) -> bool {
        self.root < 0
    }

    fn fresh_words(&self) -> Vec<u64> {
        let mut words = vec![0u64; self.num_nodes];
        for &(node, value) in &self.constants {
            words[node] = if value { !0u64 } else { 0u64 };
        }
        words
    }

    /// Draws the inputs of one word and evaluates every gate in order.
    #[inline]
    fn eval_word(&self, t: u32, b: u32, p: u32, key: Philox4x32Key, words: &mut [u64]) {
        for ev in &self.events {
            words[ev.node] = match ev.rule {
                InputRule::Never => 0u64,
                InputRule::Always => !0u64,
                InputRule::Threshold32(thr) => sample_word_threshold32(ev.ord, p, b, t, key, thr),
                InputRule::Sliced64(q) => sample_word_sliced64(ev.ord, p, b, t, key, q),
            };
        }
        for (out_node, desc) in &self.gates {
            let w = eval_gate_word(desc, words);
            words[*out_node] = w;
        }
    }

    /// The lanes of the word in which the event of interest occurs.
    #[inline]
    fn root_word(&self, words: &[u64]) -> u64 {
        let w = words[self.root_index()];
        if self.root_is_negated() {
            !w
        } else {
            w
        }
    }
}

/// The words of a run in the order of iteration, batch and bit pack, with the number of
/// samples that count; lanes past that number are masked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WordSpace {
    pub iterations: u64,
    pub batches: u32,
    pub bitpacks: u32,
    pub total_samples: u64,
}

impl WordSpace {
    pub fn new(params: &RunParams, total_samples: u64) -> Result<Self> {
        if params.omega != RunParams::DEFAULT_OMEGA {
            return Err(PraxisError::Settings(format!(
                "Only omega={} is supported (got omega={})",
                RunParams::DEFAULT_OMEGA,
                params.omega
            )));
        }
        let batches = u32::try_from(params.b)
            .map_err(|_| PraxisError::Settings("Too many batches".to_string()))?;
        let bitpacks = u32::try_from(params.p)
            .map_err(|_| PraxisError::Settings("Too many bit packs".to_string()))?;
        let space = Self {
            iterations: params.t as u64,
            batches,
            bitpacks,
            total_samples,
        };
        if space.words() == 0 {
            return Err(PraxisError::Settings(
                "A run needs at least one word".to_string(),
            ));
        }
        if total_samples > space.words().saturating_mul(64) {
            return Err(PraxisError::Settings(format!(
                "{total_samples} samples exceed the {} lanes of the run",
                space.words().saturating_mul(64)
            )));
        }
        Ok(space)
    }

    pub fn words(&self) -> u64 {
        self.iterations
            .saturating_mul(u64::from(self.batches))
            .saturating_mul(u64::from(self.bitpacks))
    }

    /// The counter coordinates `(t, b, p)` of word `w`, with `t` counted from 1.
    #[inline]
    fn coords(&self, w: u64) -> (u32, u32, u32) {
        let per_iteration = u64::from(self.batches) * u64::from(self.bitpacks);
        let t = w / per_iteration;
        let rest = w % per_iteration;
        let b = rest / u64::from(self.bitpacks);
        let p = rest % u64::from(self.bitpacks);
        ((t + 1) as u32, b as u32, p as u32)
    }

    #[inline]
    fn lane_mask(&self, w: u64) -> u64 {
        let start = w.saturating_mul(64);
        if start.saturating_add(64) <= self.total_samples {
            !0u64
        } else if start >= self.total_samples {
            0u64
        } else {
            (1u64 << (self.total_samples - start)) - 1
        }
    }

    fn samples_in(&self, start_word: u64, end_word: u64) -> u64 {
        let a = start_word.saturating_mul(64).min(self.total_samples);
        let b = end_word.saturating_mul(64).min(self.total_samples);
        b - a
    }

    /// The number of words that hold the counted samples.
    fn counted_words(&self) -> u64 {
        self.total_samples.div_ceil(64).min(self.words())
    }
}

/// Threads and the sizes of the units of work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EngineSettings {
    pub threads: usize,
    /// Words between 2 reports to the caller; a run stops only at the end of a round.
    pub round_words: u64,
    /// Words that one thread takes at a time.
    pub chunk_words: u64,
}

impl EngineSettings {
    pub fn with_threads(threads: usize) -> Self {
        let threads = if threads == 0 {
            std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(1)
        } else {
            threads
        };
        Self {
            threads,
            round_words: 1 << 16,
            chunk_words: 1 << 9,
        }
    }
}

impl Default for EngineSettings {
    fn default() -> Self {
        Self::with_threads(0)
    }
}

/// Runs `work` on the chunks of `[start, end)` over the threads and returns the results in
/// the order of the chunks.
fn map_chunks<T, F>(settings: &EngineSettings, start: u64, end: u64, work: F) -> Result<Vec<T>>
where
    T: Send,
    F: Fn(u64, u64) -> T + Sync,
{
    let chunk = settings.chunk_words.max(1);
    let n_chunks = (end - start).div_ceil(chunk);
    let threads = (settings.threads.max(1) as u64).min(n_chunks.max(1)) as usize;
    let bounds = |c: u64| {
        let a = start + c * chunk;
        (a, (a + chunk).min(end))
    };

    if threads <= 1 {
        return Ok((0..n_chunks)
            .map(|c| {
                let (a, b) = bounds(c);
                work(a, b)
            })
            .collect());
    }

    let next = AtomicU64::new(0);
    let per_thread: Vec<Vec<(u64, T)>> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(|| {
                    let mut done = Vec::new();
                    loop {
                        let c = next.fetch_add(1, Ordering::Relaxed);
                        if c >= n_chunks {
                            break;
                        }
                        let (a, b) = bounds(c);
                        done.push((c, work(a, b)));
                    }
                    done
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|h| h.join())
            .collect::<std::result::Result<Vec<_>, _>>()
    })
    .map_err(|_| PraxisError::Logic("A sampling thread panicked".to_string()))?;

    let mut slots: Vec<Option<T>> = (0..n_chunks).map(|_| None).collect();
    for (c, value) in per_thread.into_iter().flatten() {
        slots[c as usize] = Some(value);
    }
    slots
        .into_iter()
        .map(|s| s.ok_or_else(|| PraxisError::Logic("A chunk was not sampled".to_string())))
        .collect()
}

/// Ones of every node over the counted samples, and the number of these samples.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TallyOutcome {
    pub ones: Vec<u64>,
    pub samples: u64,
}

/// Tallies every node over the run. After each round `after_round` receives the tallies and
/// the samples so far, and the run stops early when it returns `true`.
pub fn run_tallies<F>(
    circuit: &CpuCircuit,
    space: &WordSpace,
    key: Philox4x32Key,
    settings: &EngineSettings,
    mut after_round: F,
) -> Result<TallyOutcome>
where
    F: FnMut(&[u64], u64) -> bool,
{
    let total_words = space.counted_words();
    let mut ones = vec![0u64; circuit.num_nodes()];
    let mut samples = 0u64;
    let mut start = 0u64;

    while start < total_words {
        let end = start
            .saturating_add(settings.round_words.max(1))
            .min(total_words);
        let parts = map_chunks(settings, start, end, |a, b| {
            let mut words = circuit.fresh_words();
            let mut acc = vec![0u64; circuit.num_nodes()];
            for w in a..b {
                let (t, bb, p) = space.coords(w);
                circuit.eval_word(t, bb, p, key, &mut words);
                let mask = space.lane_mask(w);
                for (dst, &x) in acc.iter_mut().zip(words.iter()) {
                    *dst += u64::from((x & mask).count_ones());
                }
            }
            acc
        })?;
        for part in parts {
            for (dst, src) in ones.iter_mut().zip(part) {
                *dst += src;
            }
        }
        samples += space.samples_in(start, end);
        start = end;
        if after_round(&ones, samples) {
            break;
        }
    }

    Ok(TallyOutcome { ones, samples })
}

/// The result of a run that stops at the `k`-th occurrence.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CountOutcome {
    /// The sample, counted from 1, at which the `k`-th occurrence came, if it came.
    pub tau_k: Option<u64>,
    /// Occurrences counted.
    pub hits: u64,
    /// Samples drawn up to the stop, which is `tau_k` or the cap of the run.
    pub samples: u64,
}

/// Samples until the `k`-th occurrence of the event of interest, in the order of the samples,
/// or until the counted samples of `space` are used up. After each round `after_round`
/// receives the occurrences and the samples so far.
pub fn run_until_count<F>(
    circuit: &CpuCircuit,
    space: &WordSpace,
    key: Philox4x32Key,
    settings: &EngineSettings,
    k: u64,
    mut after_round: F,
) -> Result<CountOutcome>
where
    F: FnMut(u64, u64),
{
    if k == 0 {
        return Err(PraxisError::Settings(
            "The stopping count must be at least 1".to_string(),
        ));
    }
    let total_words = space.counted_words();
    let mut hits = 0u64;
    let mut samples = 0u64;
    let mut start = 0u64;

    while start < total_words {
        let end = start
            .saturating_add(settings.round_words.max(1))
            .min(total_words);
        let parts = map_chunks(settings, start, end, |a, b| {
            let mut words = circuit.fresh_words();
            let mut roots = Vec::with_capacity((b - a) as usize);
            for w in a..b {
                let (t, bb, p) = space.coords(w);
                circuit.eval_word(t, bb, p, key, &mut words);
                roots.push(circuit.root_word(&words) & space.lane_mask(w));
            }
            (a, roots)
        })?;

        for (first_word, roots) in parts {
            for (offset, &word) in roots.iter().enumerate() {
                let found = u64::from(word.count_ones());
                if hits + found >= k {
                    let mut rest = word;
                    for _ in 1..(k - hits) {
                        rest &= rest - 1;
                    }
                    let lane = u64::from(rest.trailing_zeros());
                    let w = first_word + offset as u64;
                    let tau_k = w * 64 + lane + 1;
                    return Ok(CountOutcome {
                        tau_k: Some(tau_k),
                        hits: k,
                        samples: tau_k,
                    });
                }
                hits += found;
            }
        }
        samples += space.samples_in(start, end);
        start = end;
        after_round(hits, samples);
    }

    Ok(CountOutcome {
        tau_k: None,
        hits,
        samples,
    })
}

/// The bound of the resolution: realized probabilities within `2^-omega` of the input
/// probabilities change the probability of the event by at most the relative amount
/// `(1 + 2^-omega/p_min)^n - 1`, where `n` counts the inputs with `0 < p < 1` and `p_min` is
/// the smallest of `p` and `1 - p` over them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ResolutionReport {
    pub omega_bits: u32,
    pub inputs: usize,
    pub smallest_input: f64,
    pub relative_bound: f64,
    /// Inputs with `0 < p` that the rule never lets occur.
    pub inputs_never_realized: usize,
}

pub fn resolution_report(probabilities: &[f64], sampler: InputSampler) -> ResolutionReport {
    let omega_bits = sampler.bits();
    let mut inputs = 0usize;
    let mut smallest = f64::INFINITY;
    let mut never = 0usize;
    for &p in probabilities {
        if p > 0.0 && p < 1.0 {
            inputs += 1;
            smallest = smallest.min(p.min(1.0 - p));
            if InputRule::from_probability(p, sampler) == InputRule::Never {
                never += 1;
            }
        }
    }
    let relative_bound = if inputs == 0 {
        0.0
    } else {
        let s = 2f64.powi(-(omega_bits as i32)) / smallest;
        ((inputs as f64) * s.ln_1p()).exp_m1()
    };
    ResolutionReport {
        omega_bits,
        inputs,
        smallest_input: if inputs == 0 { 0.0 } else { smallest },
        relative_bound,
        inputs_never_realized: never,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sliced_rule_is_the_ceiling_of_p_two_to_the_64() {
        assert_eq!(sliced_rule(0.5), InputRule::Sliced64(1u64 << 63));
        assert_eq!(sliced_rule(0.25), InputRule::Sliced64(1u64 << 62));
        assert_eq!(sliced_rule(0.0), InputRule::Never);
        assert_eq!(sliced_rule(1.0), InputRule::Always);
        assert_eq!(sliced_rule(f64::NAN), InputRule::Never);
        // 1E-10 has digits below 2^-64, so the ceiling rounds up by less than 2^-64.
        let q = match sliced_rule(1.0e-10) {
            InputRule::Sliced64(q) => q,
            other => panic!("{other:?}"),
        };
        let realized = (q as f64) / TWO_POW_64_F64;
        assert!(realized >= 1.0e-10 && realized - 1.0e-10 < 1.0e-18);
        // The smallest positive number is realized as 1/2^64.
        assert_eq!(sliced_rule(f64::from_bits(1)), InputRule::Sliced64(1));
    }

    #[test]
    fn threshold32_never_realizes_probabilities_below_two_to_the_minus_32() {
        assert_eq!(
            InputRule::from_probability(1.0e-10, InputSampler::Threshold32),
            InputRule::Never
        );
        assert_ne!(
            InputRule::from_probability(1.0e-10, InputSampler::Sliced64),
            InputRule::Never
        );
    }

    #[test]
    fn sliced64_frequency_matches_its_probability() {
        let key: Philox4x32Key = [0x1234_5678, 0x9abc_def0];
        for &p in &[0.5, 0.1875, 0.05002501251, 1.0e-3] {
            let q = match sliced_rule(p) {
                InputRule::Sliced64(q) => q,
                other => panic!("{other:?}"),
            };
            let words = 20_000u32;
            let mut ones = 0u64;
            for w in 0..words {
                ones += u64::from(sample_word_sliced64(3, w, 0, 1, key, q).count_ones());
            }
            let n = f64::from(words) * 64.0;
            let freq = ones as f64 / n;
            let sd = (p * (1.0 - p) / n).sqrt();
            assert!((freq - p).abs() < 5.0 * sd, "p={p} freq={freq}");
        }
    }

    #[test]
    fn sliced64_lanes_are_independent_of_each_other() {
        // Two lanes of one word occur together with probability p^2.
        let key: Philox4x32Key = [7, 11];
        let q = match sliced_rule(0.3) {
            InputRule::Sliced64(q) => q,
            other => panic!("{other:?}"),
        };
        let mut both = 0u64;
        let words = 40_000u32;
        for w in 0..words {
            let x = sample_word_sliced64(0, w, 0, 1, key, q);
            both += u64::from((x & (x >> 1) & 0x5555_5555_5555_5555).count_ones());
        }
        let n = f64::from(words) * 32.0;
        let freq = both as f64 / n;
        let sd = (0.09 * 0.91 / n).sqrt();
        assert!((freq - 0.09).abs() < 5.0 * sd, "freq={freq}");
    }

    #[test]
    fn resolution_bound_matches_the_example_model() {
        let p = [
            1.0e-2,
            1.0e-6,
            1.0e-2,
            5.0e-4,
            0.050_025_012_506_253_13,
            5.0e-7,
            5.000_002_500_001_25e-5,
        ];
        let r32 = resolution_report(&p, InputSampler::Threshold32);
        assert!((r32.relative_bound - 3.2642e-3).abs() < 1.0e-6);
        let r64 = resolution_report(&p, InputSampler::Sliced64);
        assert!((r64.relative_bound / 7.5894e-13 - 1.0).abs() < 1.0e-4);
        assert_eq!(r64.inputs, 7);
        assert_eq!(r64.inputs_never_realized, 0);
    }

    #[test]
    fn word_space_masks_the_lanes_past_the_samples() {
        let params = RunParams::new(1, 1, 3, 64, 1);
        let space = WordSpace::new(&params, 130).unwrap();
        assert_eq!(space.counted_words(), 3);
        assert_eq!(space.lane_mask(0), !0u64);
        assert_eq!(space.lane_mask(2), 0b11);
        assert_eq!(space.samples_in(0, 3), 130);
        assert_eq!(space.coords(2), (1, 0, 2));
        let params = RunParams::new(2, 3, 4, 64, 1);
        let space = WordSpace::new(&params, params.total_trials_covered() as u64).unwrap();
        assert_eq!(space.coords(0), (1, 0, 0));
        assert_eq!(space.coords(5), (1, 1, 1));
        assert_eq!(space.coords(12), (2, 0, 0));
    }
}
