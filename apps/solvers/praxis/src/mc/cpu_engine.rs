//! Streaming, multithreaded CPU evaluation of a DPMC plan.
//!
//! The samples of a run are 64-lane words in the order of iteration, batch and bit pack.
//! Every word draws its inputs from Philox counters keyed by its own coordinates, so a run
//! gives the same samples for every number of threads and every round size. Each thread
//! holds one word for each node of the circuit, so the memory of a run does not grow with
//! the number of samples.
//!
//! Three rules turn random bits into an input:
//!
//! - `Threshold32` compares one 32-bit word with `floor(p 2^32)` for each lane, which
//!   realizes `floor(p 2^32)/2^32`. It is the rule of the GPU kernels.
//! - `Sliced64` compares a 64-bit uniform integer with `q = ceil(p 2^64)` digit by digit,
//!   slicing the comparison over the 64 lanes of a word: a lane is decided at the first
//!   digit at which its fair bit differs from the digit of `q`, and the word stops drawing
//!   when every lane is decided. It realizes `q/2^64`, within `2^-64` above `p`, and reads
//!   `sum_{k=0}^{63} [1 - (1 - 2^-k)^64]` (about 7.34) fair words on average for any `p`
//!   (Pierre, Giamarchi and Schulz 1987), where `Threshold32` reads 32.
//! - `Sparse` targets the same `q/2^64` and draws only the lanes of the rarer value `r` of
//!   the input, so its work follows the number of such lanes. In the stages of
//!   [`run_mixture_stage`], a span of `L` lanes (one to 16 words) takes `K ~ Poisson(L lambda)`
//!   points, `lambda = -ln(1 - r)`, at uniform lanes, and a lane holds the rarer value when one
//!   or more points fall on it. By the splitting property of the Poisson distribution, the
//!   counts of the lanes are independent `Poisson(lambda)`, so each lane holds the rarer value
//!   with the probability `1 - exp(-lambda) = r`, independently. `K` comes from the
//!   inversion of the upper tail of its distribution with a uniform of 64 bits, so the
//!   realized probability departs from `r` only by the rounding of `lambda`, of the Poisson
//!   terms and of the uniform; the grid of the uniform moves it by less than `2^-70` when
//!   `P(K > 0) < 2^-11`. Outside these stages, `Sparse` draws a word as `Sliced64` does.

use crate::algorithms::pdag::{Connective, NodeIndex, Pdag, PdagNode};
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
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InputSampler {
    Threshold32,
    Sliced64,
    /// `Sparse` for the inputs whose rarer value is below [`SPARSE_MAX_RARE`], and `Sliced64`
    /// for the others.
    Sparse,
}

impl InputSampler {
    /// The number of random bits that decide an input, the `omega` of the resolution bound.
    pub fn bits(self) -> u32 {
        match self {
            Self::Threshold32 => 32,
            Self::Sliced64 | Self::Sparse => 64,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Threshold32 => "threshold32",
            Self::Sliced64 => "sliced64",
            Self::Sparse => "sparse",
        }
    }
}

/// Under [`InputSampler::Sparse`], the inputs whose rarer value has a probability below this
/// bound take the `Sparse` rule. The work of `Sparse` grows with that probability, and the work
/// of `Sliced64` does not.
pub const SPARSE_MAX_RARE: f64 = 1.0 / 16.0;

/// How one input is drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputRule {
    Never,
    Always,
    /// The input occurs in a lane whose 32-bit word is below the threshold.
    Threshold32(u32),
    /// The input occurs in a lane whose 64-bit uniform integer is below `q`.
    Sliced64(u64),
    /// The input occurs with the probability `q/2^64`, as under `Sliced64(q)`, and a mixture
    /// stage draws only the lanes of its rarer value (see the module notes).
    Sparse(u64),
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
            InputSampler::Sparse => match sliced_rule(p) {
                Self::Sliced64(q)
                    if (q.min(q.wrapping_neg()) as f64) < SPARSE_MAX_RARE * TWO_POW_64_F64 =>
                {
                    Self::Sparse(q)
                }
                rule => rule,
            },
        }
    }

    /// The probability with which the rule lets the input occur.
    pub fn realized_probability(self) -> f64 {
        match self {
            Self::Never => 0.0,
            Self::Always => 1.0,
            Self::Threshold32(t) => f64::from(t) / 4_294_967_296.0,
            Self::Sliced64(q) | Self::Sparse(q) => (q as f64) / TWO_POW_64_F64,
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

/// One word of an input under its rule. A word alone has no span, so `Sparse(q)` draws the word
/// as `Sliced64(q)` does, with the same probability.
#[inline]
fn draw_input_word(rule: InputRule, ord: u32, t: u32, b: u32, p: u32, key: Philox4x32Key) -> u64 {
    match rule {
        InputRule::Never => 0u64,
        InputRule::Always => !0u64,
        InputRule::Threshold32(thr) => sample_word_threshold32(ord, p, b, t, key, thr),
        InputRule::Sliced64(q) | InputRule::Sparse(q) => sample_word_sliced64(ord, p, b, t, key, q),
    }
}

/// The words of the longest span of a `Sparse` input, a power of 2 up to 16.
const SPAN_WORDS: usize = 16;

/// A cap on the points of a span; the cap ends the inversion of `K` only for the uniform 0.
const MAX_SPAN_POINTS: u32 = 1 << 16;

const TWO_POW_M53: f64 = 1.0 / 9_007_199_254_740_992.0;
const TWO_POW_M64: f64 = 1.0 / TWO_POW_64_F64;

/// The Poisson law of the points of a span: the mean `mu`, `P(K = 0) = exp(-mu)` and
/// `P(K > 0) = -expm1(-mu)`.
#[derive(Debug, Clone, Copy)]
struct PoissonTail {
    mu: f64,
    p0: f64,
    tail0: f64,
}

/// An input that a mixture stage draws by its rarer value: its node, its order, whether the
/// rarer value is 1, and the Poisson law of the points of a span of `2^j` words, `j = 0..=4`.
#[derive(Debug, Clone, Copy)]
struct SparseInput {
    node: usize,
    ord: u32,
    rare_one: bool,
    spans: [PoissonTail; 5],
}

impl SparseInput {
    fn new(node: usize, ord: u32, q: u64) -> Self {
        // q/2^64 <= 1/2: the rarer value is 1, with the probability q/2^64; else it is 0, with
        // the probability (2^64 - q)/2^64.
        let rare_one = q <= 1u64 << 63;
        let rare = if rare_one { q } else { q.wrapping_neg() };
        let lambda = -(-(rare as f64 / TWO_POW_64_F64)).ln_1p();
        let spans = std::array::from_fn(|j| {
            let mu = lambda * (64u64 << j) as f64;
            PoissonTail {
                mu,
                p0: (-mu).exp(),
                tail0: -(-mu).exp_m1(),
            }
        });
        Self {
            node,
            ord,
            rare_one,
            spans,
        }
    }
}

/// The random bits of one span of one input: Philox blocks at the counters
/// `[ord, 2^31 + i, pos, t]`, `i = 0, 1, ...`, for the span that starts at word `pos` of block `t`.
/// No `Sliced64` or `Threshold32` word of a stage uses such a counter, since its second word is
/// `b + 1 = 1`.
struct SpanBits {
    ctr: [u32; 4],
    key: Philox4x32Key,
    buf: u128,
    left: u32,
}

impl SpanBits {
    fn new(key: Philox4x32Key, ord: u32, pos: u32, t: u32) -> Self {
        Self {
            ctr: [ord, 1 << 31, pos, t],
            key,
            buf: 0,
            left: 0,
        }
    }

    /// The next `bits` random bits, `bits <= 64`, from a new block when fewer remain.
    #[inline]
    fn take(&mut self, bits: u32) -> u64 {
        if self.left < bits {
            let r = philox4x32_10(self.ctr, self.key);
            self.ctr[1] += 1;
            self.buf = u128::from(r[0])
                | (u128::from(r[1]) << 32)
                | (u128::from(r[2]) << 64)
                | (u128::from(r[3]) << 96);
            self.left = 128;
        }
        let x = (self.buf as u64) & (u64::MAX >> (64 - bits));
        self.buf >>= bits;
        self.left -= bits;
        x
    }
}

/// `K ~ Poisson(mu)` by the inversion of the upper tail: `K` counts the `k >= 0` with
/// `V < P(K > k)`. `V` is uniform on a grid of `2^-64` below `2^-11` and of `2^-53` above, so
/// that `P(K > 0)` keeps its resolution when `mu` is small.
#[inline]
fn poisson_points(law: &PoissonTail, u: u64) -> u32 {
    let v = if u >> 53 == 0 {
        u as f64 * TWO_POW_M64
    } else {
        (u >> 11) as f64 * TWO_POW_M53
    };
    let mut s = law.tail0;
    let mut pk = law.p0;
    let mut k = 0u32;
    while v < s && k < MAX_SPAN_POINTS {
        k += 1;
        pk *= law.mu / f64::from(k);
        s -= pk;
    }
    k
}

/// Draws the lanes of the rarer value of `input` over a span of `2^j` words into `span[..2^j]`
/// and returns `true`, or returns `false`, with `span` untouched, when no lane holds it.
#[inline]
fn fill_span(input: &SparseInput, j: usize, bits: &mut SpanBits, span: &mut [u64]) -> bool {
    let k = poisson_points(&input.spans[j], bits.take(64));
    if k == 0 {
        return false;
    }
    span[..1 << j].fill(0);
    let lane_bits = 6 + j as u32;
    for _ in 0..k {
        let lane = bits.take(lane_bits) as usize;
        span[lane >> 6] |= 1u64 << (lane & 63);
    }
    true
}

#[derive(Debug, Clone, Copy)]
struct EventSlot {
    node: usize,
    ord: u32,
    rule: InputRule,
}

/// A node of the plan, read as its complement when `negated`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SignedNode {
    pub index: usize,
    pub negated: bool,
}

impl SignedNode {
    /// The node of a signed PDAG index: a negative index is the complement of its node.
    pub fn from_signed(node: NodeIndex) -> Self {
        Self {
            index: node.unsigned_abs() as usize,
            negated: node < 0,
        }
    }
}

/// The circuit of a plan in evaluation order, with the rule of each input.
#[derive(Debug, Clone)]
pub struct CpuCircuit {
    num_nodes: usize,
    root: i32,
    events: Vec<EventSlot>,
    constants: Vec<(usize, bool)>,
    gates: Vec<(usize, GateDescriptor)>,
    /// Whether each node is an input, a constant or a gate of the plan.
    evaluated: Vec<bool>,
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
        let events: Vec<EventSlot> = soa
            .event_nodes
            .iter()
            .enumerate()
            .map(|(ord, &node)| EventSlot {
                node: node.unsigned_abs() as usize,
                ord: ord as u32,
                rule: rules[ord],
            })
            .collect();

        let mut constants: Vec<(usize, bool)> = Vec::new();
        let mut gates: Vec<(usize, GateDescriptor)> = Vec::new();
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

        let num_nodes = soa.layout.num_nodes as usize;
        let mut evaluated = vec![false; num_nodes];
        let nodes = events
            .iter()
            .map(|ev| ev.node)
            .chain(constants.iter().map(|&(node, _)| node))
            .chain(gates.iter().map(|(node, _)| *node));
        for node in nodes {
            match evaluated.get_mut(node) {
                Some(slot) => *slot = true,
                None => {
                    return Err(PraxisError::Logic(format!(
                        "Node {node} lies outside the {num_nodes} nodes of the layout"
                    )))
                }
            }
        }

        Ok(Self {
            num_nodes,
            root: plan.root,
            events,
            constants,
            gates,
            evaluated,
        })
    }

    pub fn num_nodes(&self) -> usize {
        self.num_nodes
    }

    /// Whether the circuit gives node `index` a value: an input, a constant or a gate that the
    /// root reaches.
    pub fn evaluates(&self, index: usize) -> bool {
        self.evaluated.get(index).copied().unwrap_or(false)
    }

    pub fn root_index(&self) -> usize {
        self.root.unsigned_abs() as usize
    }

    pub fn root_is_negated(&self) -> bool {
        self.root < 0
    }

    pub(crate) fn fresh_words(&self) -> Vec<u64> {
        let mut words = vec![0u64; self.num_nodes];
        for &(node, value) in &self.constants {
            words[node] = if value { !0u64 } else { 0u64 };
        }
        words
    }

    /// The number of inputs.
    pub fn num_inputs(&self) -> usize {
        self.events.len()
    }

    /// The node of each input, in the order of the inputs.
    pub fn input_nodes(&self) -> Vec<usize> {
        self.events.iter().map(|ev| ev.node).collect()
    }

    /// Draws the inputs of one word and evaluates every gate in order.
    #[inline]
    pub(crate) fn eval_word(&self, t: u32, b: u32, p: u32, key: Philox4x32Key, words: &mut [u64]) {
        for ev in &self.events {
            words[ev.node] = draw_input_word(ev.rule, ev.ord, t, b, p, key);
        }
        self.eval_gates(words);
    }

    #[inline]
    pub(crate) fn eval_gates(&self, words: &mut [u64]) {
        for (out_node, desc) in &self.gates {
            let w = eval_gate_word(desc, words);
            words[*out_node] = w;
        }
    }

    /// The lanes of the word in which the event of interest occurs.
    #[inline]
    pub(crate) fn root_word(&self, words: &[u64]) -> u64 {
        let w = words[self.root_index()];
        if self.root_is_negated() {
            !w
        } else {
            w
        }
    }

    /// Sets each input to its word in `inputs`, in the order of the inputs, evaluates every
    /// gate, and returns the lanes in which the event of interest occurs. `words` must come from
    /// [`Self::fresh_words`], which holds the constants.
    pub(crate) fn eval_with_inputs(&self, inputs: &[u64], words: &mut [u64]) -> u64 {
        for (ev, &x) in self.events.iter().zip(inputs) {
            words[ev.node] = x;
        }
        self.eval_gates(words);
        self.root_word(words)
    }

    /// The order of the input at `node`, if the node is an input.
    pub(crate) fn input_ord(&self, node: usize) -> Option<usize> {
        self.events.iter().position(|ev| ev.node == node)
    }

    /// For each node of `nodes`, the orders of the inputs that a path down from the node
    /// reaches, sorted: two nodes with no common input are independent.
    pub(crate) fn supports(&self, nodes: &[usize]) -> Vec<Vec<u32>> {
        let mut gate_of = vec![usize::MAX; self.num_nodes];
        for (g, (out_node, _)) in self.gates.iter().enumerate() {
            gate_of[*out_node] = g;
        }
        let mut ord_of = vec![u32::MAX; self.num_nodes];
        for ev in &self.events {
            ord_of[ev.node] = ev.ord;
        }
        let mut seen = vec![false; self.num_nodes];
        nodes
            .iter()
            .map(|&node| {
                seen.iter_mut().for_each(|s| *s = false);
                let mut stack = vec![node];
                let mut out = Vec::new();
                while let Some(n) = stack.pop() {
                    if n >= self.num_nodes || seen[n] {
                        continue;
                    }
                    seen[n] = true;
                    if ord_of[n] != u32::MAX {
                        out.push(ord_of[n]);
                    } else if gate_of[n] != usize::MAX {
                        stack.extend(
                            self.gates[gate_of[n]]
                                .1
                                .operands
                                .iter()
                                .map(|op| op.index.unsigned_abs() as usize),
                        );
                    }
                }
                out.sort_unstable();
                out
            })
            .collect()
    }

    /// The signs with which the event of interest reads each input, in the order of the inputs:
    /// `(positive, negative)`. An input is positive when a path from the root reaches it through
    /// an even number of negations, and negative when a path does through an odd number; an
    /// operand of an XOR or IFF gate takes both signs of its gate. An input with only the
    /// positive sign can only raise the event of interest.
    pub(crate) fn input_signs(&self) -> Vec<(bool, bool)> {
        let mut pos = vec![false; self.num_nodes];
        let mut neg = vec![false; self.num_nodes];
        let root = self.root_index();
        if self.root_is_negated() {
            neg[root] = true;
        } else {
            pos[root] = true;
        }
        // The plan orders the gates by depth, so a gate comes after all its operands; in the
        // reverse order every gate has its signs before its operands take them.
        for (out_node, desc) in self.gates.iter().rev() {
            let (p, n) = (pos[*out_node], neg[*out_node]);
            let (p, n) = match desc.connective {
                Connective::Nand | Connective::Nor => (n, p),
                Connective::Xor | Connective::Iff => (p || n, p || n),
                _ => (p, n),
            };
            for op in &desc.operands {
                let i = op.index.unsigned_abs() as usize;
                let (a, b) = if op.is_negated { (n, p) } else { (p, n) };
                pos[i] |= a;
                neg[i] |= b;
            }
        }
        self.events
            .iter()
            .map(|ev| (pos[ev.node], neg[ev.node]))
            .collect()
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
    pub(crate) fn coords(&self, w: u64) -> (u32, u32, u32) {
        let per_iteration = u64::from(self.batches) * u64::from(self.bitpacks);
        let t = w / per_iteration;
        let rest = w % per_iteration;
        let b = rest / u64::from(self.bitpacks);
        let p = rest % u64::from(self.bitpacks);
        ((t + 1) as u32, b as u32, p as u32)
    }

    #[inline]
    pub(crate) fn lane_mask(&self, w: u64) -> u64 {
        let start = w.saturating_mul(64);
        if start.saturating_add(64) <= self.total_samples {
            !0u64
        } else if start >= self.total_samples {
            0u64
        } else {
            (1u64 << (self.total_samples - start)) - 1
        }
    }

    pub(crate) fn samples_in(&self, start_word: u64, end_word: u64) -> u64 {
        let a = start_word.saturating_mul(64).min(self.total_samples);
        let b = end_word.saturating_mul(64).min(self.total_samples);
        b - a
    }

    /// The number of words that hold the counted samples.
    pub(crate) fn counted_words(&self) -> u64 {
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
pub(crate) fn map_chunks<T, F>(
    settings: &EngineSettings,
    start: u64,
    end: u64,
    work: F,
) -> Result<Vec<T>>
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

/// The result of a run with several counts, each of which stops at its own `k`-th occurrence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CountsOutcome {
    /// For each count, the sample, counted from 1, at which its `k`-th occurrence came, if it
    /// came.
    pub tau_k: Vec<Option<u64>>,
    /// For each count, the occurrences over all the samples of the run.
    pub hits: Vec<u64>,
    /// Samples drawn: up to the end of the round in which the last count came to `k`, or up to
    /// the cap of the run.
    pub samples: u64,
}

/// Samples one stream for several counts. Count `j` occurs in a sample when every node of
/// `counts[j]` is true, and the sample of its `k`-th occurrence gives its `tau_k`, as in
/// [`run_until_count`]. The run ends at the end of the round in which every count has its
/// `k`-th occurrence, or when the counted samples of `space` are used up; the hits go on
/// until the run ends. After each round `after_round` receives the hits, the number of counts
/// that came to `k` and the samples so far.
///
/// The chunks give their hits in the order of the samples. The chunk that holds a `k`-th
/// occurrence is evaluated again, word by word, to find its lane: the samples of a word are a
/// function of its coordinates and the key, so the run gives the same result for every number
/// of threads.
pub fn run_until_counts<F>(
    circuit: &CpuCircuit,
    space: &WordSpace,
    key: Philox4x32Key,
    settings: &EngineSettings,
    counts: &[Vec<SignedNode>],
    k: u64,
    mut after_round: F,
) -> Result<CountsOutcome>
where
    F: FnMut(&[u64], usize, u64),
{
    if k == 0 {
        return Err(PraxisError::Settings(
            "The stopping count must be at least 1".to_string(),
        ));
    }
    if counts.is_empty() {
        return Err(PraxisError::Settings(
            "A run with several counts needs at least one count".to_string(),
        ));
    }
    for (j, nodes) in counts.iter().enumerate() {
        if nodes.is_empty() {
            return Err(PraxisError::Settings(format!("Count {j} names no node")));
        }
        if let Some(node) = nodes.iter().find(|node| !circuit.evaluates(node.index)) {
            return Err(PraxisError::Logic(format!(
                "Count {j} reads node {} that the plan does not evaluate",
                node.index
            )));
        }
    }

    let total_words = space.counted_words();
    let chunk = settings.chunk_words.max(1);
    let mut hits = vec![0u64; counts.len()];
    let mut tau_k: Vec<Option<u64>> = vec![None; counts.len()];
    let mut reached = 0usize;
    let mut samples = 0u64;
    let mut start = 0u64;

    while start < total_words && reached < counts.len() {
        let end = start
            .saturating_add(settings.round_words.max(1))
            .min(total_words);
        let parts = map_chunks(settings, start, end, |a, b| {
            let mut words = circuit.fresh_words();
            let mut found = vec![0u64; counts.len()];
            for w in a..b {
                let (t, bb, p) = space.coords(w);
                circuit.eval_word(t, bb, p, key, &mut words);
                let mask = space.lane_mask(w);
                for (dst, nodes) in found.iter_mut().zip(counts) {
                    *dst += u64::from((count_word(&words, nodes) & mask).count_ones());
                }
            }
            found
        })?;

        for (c, found) in parts.iter().enumerate() {
            let a = start + (c as u64) * chunk;
            let b = (a + chunk).min(end);
            for (j, &n) in found.iter().enumerate() {
                if tau_k[j].is_none() && hits[j] + n >= k {
                    let need = k - hits[j];
                    tau_k[j] = Some(locate_occurrence(
                        circuit, space, key, &counts[j], a, b, need,
                    )?);
                    reached += 1;
                }
                hits[j] += n;
            }
        }
        samples += space.samples_in(start, end);
        start = end;
        after_round(&hits, reached, samples);
    }

    Ok(CountsOutcome {
        tau_k,
        hits,
        samples,
    })
}

/// The lanes of a word in which every node of a count is true.
#[inline]
fn count_word(words: &[u64], nodes: &[SignedNode]) -> u64 {
    nodes.iter().fold(!0u64, |acc, node| {
        let w = words[node.index];
        acc & if node.negated { !w } else { w }
    })
}

/// The sample, counted from 1, of the `need`-th occurrence of a count within the words
/// `[a, b)`, found by evaluating these words again in order.
fn locate_occurrence(
    circuit: &CpuCircuit,
    space: &WordSpace,
    key: Philox4x32Key,
    nodes: &[SignedNode],
    a: u64,
    b: u64,
    need: u64,
) -> Result<u64> {
    let mut words = circuit.fresh_words();
    let mut before = 0u64;
    for w in a..b {
        let (t, bb, p) = space.coords(w);
        circuit.eval_word(t, bb, p, key, &mut words);
        let word = count_word(&words, nodes) & space.lane_mask(w);
        let found = u64::from(word.count_ones());
        if before + found >= need {
            let mut rest = word;
            for _ in 1..(need - before) {
                rest &= rest - 1;
            }
            return Ok(w * 64 + u64::from(rest.trailing_zeros()) + 1);
        }
        before += found;
    }
    Err(PraxisError::Logic(
        "A chunk evaluated again did not give the occurrence that it gave before".to_string(),
    ))
}

/// The sampling plan of one stage of importance sampling: a deterministic mixture of product
/// proposals over the inputs. A block of `sum(words)` consecutive words gives `words[c]` words to
/// component `c`, in the order of the components, so that every block holds the fraction
/// `alpha_c = words[c] / sum(words)` of samples from component `c`, and a stage that ends at the
/// end of a block keeps these fractions exactly.
#[derive(Debug, Clone, PartialEq)]
pub struct MixturePlan {
    /// The rule of every input, in the order of the inputs, for each component.
    pub rules: Vec<Vec<InputRule>>,
    /// The words of a block that each component draws.
    pub words: Vec<u64>,
    /// For each input, the value of the lanes that the sums visit: 0 when `true`, 1 when
    /// `false`. The choice sets the work, not the sums: the value that is rarer under the
    /// mixture keeps the visits few.
    pub visit_zero: Vec<bool>,
    /// The log-likelihood ratios of the components; `None` gives every hit the weight 1.
    pub weights: Option<LogWeights>,
    /// Whether the stage sums `w`, `w^2` and 1 for each input over the hits in which the input
    /// is true.
    pub input_sums: bool,
    /// The event of a hit: every node of the list is true. An empty list takes the root of the
    /// circuit.
    pub target: Vec<SignedNode>,
    /// Events inside the target: a hit counts for joint `j` when every node of `joints[j]` is
    /// true as well. The stage sums `w`, `w^2` and 1 over the hits of each joint.
    pub joints: Vec<Vec<SignedNode>>,
}

/// The log-likelihood ratio `L_j(x) = log f(x)/q_j(x)` of each component `j` of a mixture as
/// `L_j(x) = constants[j] + sum_k terms[k * J + j] [x_{inputs[k]} = v]`, where `J` is the number
/// of components and `v` the visited value of input `inputs[k]`. A hit has the weight
/// `w = f / sum_j alpha_j q_j = 1 / sum_j exp(log_alpha[j] - L_j)`.
#[derive(Debug, Clone, PartialEq)]
pub struct LogWeights {
    pub inputs: Vec<usize>,
    pub constants: Vec<f64>,
    pub terms: Vec<f64>,
    pub log_alpha: Vec<f64>,
}

/// The totals of a stage over its samples so far.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct StageTotals {
    pub samples: u64,
    pub hits: u64,
    pub sum_w: f64,
    pub sum_w2: f64,
}

impl StageTotals {
    fn add(&mut self, other: &StageTotals) {
        self.samples += other.samples;
        self.hits += other.hits;
        self.sum_w += other.sum_w;
        self.sum_w2 += other.sum_w2;
    }
}

/// The sums of a stage: the totals, for each input the sums of `w`, `w^2` and 1 over the hits
/// in which the input is true, and the totals of each joint of the plan. The input sums are
/// zero when the plan asks for none; the totals of a joint count every sample of the stage.
#[derive(Debug, Clone, PartialEq)]
pub struct StageSums {
    pub totals: StageTotals,
    pub sum_w_x: Vec<f64>,
    pub sum_w2_x: Vec<f64>,
    pub hits_x: Vec<u64>,
    pub joints: Vec<StageTotals>,
}

impl StageSums {
    /// Sums with no samples for `inputs` inputs and no joints.
    pub fn empty(inputs: usize) -> Self {
        Self {
            totals: StageTotals::default(),
            sum_w_x: vec![0.0; inputs],
            sum_w2_x: vec![0.0; inputs],
            hits_x: vec![0; inputs],
            joints: Vec::new(),
        }
    }

    /// Adds the sums of another stage over the same inputs. The joints are added when both
    /// sums have the same number of joints; otherwise the sum keeps no joints.
    pub fn add(&mut self, other: &StageSums) {
        self.totals.add(&other.totals);
        for (dst, src) in self.sum_w_x.iter_mut().zip(&other.sum_w_x) {
            *dst += src;
        }
        for (dst, src) in self.sum_w2_x.iter_mut().zip(&other.sum_w2_x) {
            *dst += src;
        }
        for (dst, src) in self.hits_x.iter_mut().zip(&other.hits_x) {
            *dst += src;
        }
        if self.joints.len() == other.joints.len() {
            for (dst, src) in self.joints.iter_mut().zip(&other.joints) {
                dst.add(src);
            }
        } else {
            self.joints.clear();
        }
    }
}

/// The inputs of one mixture component: `(node, order, rule)` of those drawn word by word, and
/// those drawn by span under the `Sparse` rule.
struct ComponentDraws {
    dense: Vec<(usize, u32, InputRule)>,
    sparse: Vec<SparseInput>,
}

/// The sums of one chunk of words, over the visited lanes of each input, and over the hits of
/// each joint; the joints count no samples here.
struct ChunkSums {
    totals: StageTotals,
    visited_w: Vec<f64>,
    visited_w2: Vec<f64>,
    visited_hits: Vec<u64>,
    joints: Vec<StageTotals>,
}

/// The largest number of blocks in a stage: the counter of a word holds `(t + 1) << 6` in 32
/// bits, with `t` the block counted from 1.
pub const MAX_STAGE_BLOCKS: u64 = (1 << 26) - 2;

/// Chunk partial sums of one round take at most this many bytes.
const ROUND_SUM_BYTES: u64 = 256 << 20;

/// Samples one stage of importance sampling in blocks of words, at most `max_blocks` blocks.
/// Word `w` of the stage has the counter coordinates `t = w / B + 1`, `b = 0` and `p = w mod B`
/// for the block size `B`, so a stage with its own `key` draws its own stream. After each block
/// `stop_after_block` receives the totals so far, and the stage ends at that block when it
/// returns `true`.
///
/// The words of a round are drawn on all threads in chunks that never cross a block. The chunks
/// are added in the order of the samples, and the chunks past the block at which the stage ends
/// are dropped, so the sums depend on the key and the plan only: every number of threads gives
/// the same sums, bit for bit. An input under the `Sparse` rule draws its rarer value by span:
/// the words of a chunk and a component, from the first, in spans of the largest power of 2 up
/// to 16 words that fits, each span with its own stream.
pub fn run_mixture_stage<F>(
    circuit: &CpuCircuit,
    plan: &MixturePlan,
    key: Philox4x32Key,
    threads: usize,
    max_blocks: u64,
    mut stop_after_block: F,
) -> Result<StageSums>
where
    F: FnMut(&StageTotals) -> bool,
{
    run_mixture_stage_with_joints(circuit, plan, key, threads, max_blocks, |totals, _| {
        stop_after_block(totals)
    })
}

/// [`run_mixture_stage`] whose stop also reads the totals of the joints of the plan: after
/// each block `stop_after_block` receives the totals of the target and of each joint so far,
/// every joint with the samples of the stage.
pub fn run_mixture_stage_with_joints<F>(
    circuit: &CpuCircuit,
    plan: &MixturePlan,
    key: Philox4x32Key,
    threads: usize,
    max_blocks: u64,
    mut stop_after_block: F,
) -> Result<StageSums>
where
    F: FnMut(&StageTotals, &[StageTotals]) -> bool,
{
    let n_inputs = circuit.num_inputs();
    let components = plan.rules.len();
    if components == 0 || plan.words.len() != components {
        return Err(PraxisError::Settings(format!(
            "A mixture needs one or more components with one word count each, got {} rule sets and {} word counts",
            components,
            plan.words.len()
        )));
    }
    if let Some(rules) = plan.rules.iter().find(|rules| rules.len() != n_inputs) {
        return Err(PraxisError::Logic(format!(
            "A mixture component has {} input rules for {n_inputs} inputs",
            rules.len()
        )));
    }
    if plan.visit_zero.len() != n_inputs {
        return Err(PraxisError::Logic(format!(
            "The mixture visits {} inputs of {n_inputs}",
            plan.visit_zero.len()
        )));
    }
    if let Some(weights) = &plan.weights {
        if weights.constants.len() != components
            || weights.log_alpha.len() != components
            || weights.terms.len() != weights.inputs.len() * components
        {
            return Err(PraxisError::Logic(
                "The log weights do not match the components of the mixture".to_string(),
            ));
        }
        if let Some(&m) = weights.inputs.iter().find(|&&m| m >= n_inputs) {
            return Err(PraxisError::Logic(format!(
                "The log weights name input {m} of {n_inputs}"
            )));
        }
    }
    let block: u64 = plan.words.iter().sum();
    if block == 0 || block > u64::from(u32::MAX) {
        return Err(PraxisError::Settings(format!(
            "A block of the mixture must hold 1 to {} words, got {block}",
            u32::MAX
        )));
    }
    if max_blocks > MAX_STAGE_BLOCKS {
        return Err(PraxisError::Settings(format!(
            "A stage holds at most {MAX_STAGE_BLOCKS} blocks, got {max_blocks}"
        )));
    }
    let events = std::iter::once(&plan.target).chain(&plan.joints);
    for (j, nodes) in events.enumerate() {
        if let Some(node) = nodes.iter().find(|node| !circuit.evaluates(node.index)) {
            let event = if j == 0 {
                "The target".to_string()
            } else {
                format!("Joint {}", j - 1)
            };
            return Err(PraxisError::Logic(format!(
                "{event} reads node {} that the plan does not evaluate",
                node.index
            )));
        }
    }
    let n_joints = plan.joints.len();

    let component_of: Vec<u16> = plan
        .words
        .iter()
        .enumerate()
        .flat_map(|(c, &w)| std::iter::repeat_n(c as u16, w as usize))
        .collect();
    // The end of each component in a block, and its inputs: those drawn word by word, and those
    // drawn by span under the `Sparse` rule.
    let component_end: Vec<u64> = plan
        .words
        .iter()
        .scan(0u64, |end, &w| {
            *end += w;
            Some(*end)
        })
        .collect();
    let draws: Vec<ComponentDraws> = plan
        .rules
        .iter()
        .map(|rules| {
            let mut dense = Vec::new();
            let mut sparse = Vec::new();
            for ev in &circuit.events {
                match rules[ev.ord as usize] {
                    InputRule::Sparse(q) => sparse.push(SparseInput::new(ev.node, ev.ord, q)),
                    rule => dense.push((ev.node, ev.ord, rule)),
                }
            }
            ComponentDraws { dense, sparse }
        })
        .collect();
    let max_sparse = draws.iter().map(|d| d.sparse.len()).max().unwrap_or(0);
    let chunk = gcd(block, 256);
    let sum_bytes = if plan.input_sums {
        24 * n_inputs as u64 + 64
    } else {
        64
    } + 32 * n_joints as u64;
    let by_memory = (ROUND_SUM_BYTES / sum_bytes).min(128);
    let chunks_per_round = by_memory.max(threads.max(1) as u64);
    let blocks_per_round = (chunks_per_round * chunk / block).max(1);
    let settings = EngineSettings {
        threads,
        round_words: blocks_per_round * block,
        chunk_words: chunk,
    };
    let nodes = circuit.input_nodes();
    let sized = if plan.input_sums { n_inputs } else { 0 };

    let work = |a: u64, b: u64| -> ChunkSums {
        let mut words = circuit.fresh_words();
        let mut sums = ChunkSums {
            totals: StageTotals::default(),
            visited_w: vec![0.0; sized],
            visited_w2: vec![0.0; sized],
            visited_hits: vec![0; sized],
            joints: vec![StageTotals::default(); n_joints],
        };
        let mut log_ratios = vec![0.0f64; 64 * components];
        let mut w = [0.0f64; 64];
        let mut spans = vec![0u64; max_sparse * SPAN_WORDS];
        let mut filled: Vec<usize> = Vec::with_capacity(max_sparse);
        let mut start = a;
        while start < b {
            // A span of 2^j words of one component inside the chunk. The `Sparse` inputs draw
            // their rarer value over the whole span; an input with no such lane keeps its other
            // value in every word of the span.
            let pos0 = start % block;
            let t = (start / block + 1) as u32;
            let c = usize::from(component_of[pos0 as usize]);
            let draw = &draws[c];
            let room = (b - start)
                .min(component_end[c] - pos0)
                .min(SPAN_WORDS as u64);
            let j = room.ilog2() as usize;
            let len = 1u64 << j;
            filled.clear();
            for (i, input) in draw.sparse.iter().enumerate() {
                let mut bits = SpanBits::new(key, input.ord, pos0 as u32, t);
                let span = &mut spans[i * SPAN_WORDS..(i + 1) * SPAN_WORDS];
                if fill_span(input, j, &mut bits, span) {
                    filled.push(i);
                } else {
                    words[input.node] = if input.rare_one { 0 } else { !0 };
                }
            }
            start += len;
            for k in 0..len {
                let pos = pos0 + k;
                for &(node, ord, rule) in &draw.dense {
                    words[node] = draw_input_word(rule, ord, t, 0, pos as u32, key);
                }
                for &i in &filled {
                    let input = &draw.sparse[i];
                    let x = spans[i * SPAN_WORDS + k as usize];
                    words[input.node] = if input.rare_one { x } else { !x };
                }
                circuit.eval_gates(&mut words);
                sums.totals.samples += 64;
                let hits = if plan.target.is_empty() {
                    circuit.root_word(&words)
                } else {
                    count_word(&words, &plan.target)
                };
                if hits == 0 {
                    continue;
                }
                match &plan.weights {
                    None => {
                        for_each_lane(hits, |lane| w[lane] = 1.0);
                    }
                    Some(lw) => {
                        for_each_lane(hits, |lane| {
                            log_ratios[lane * components..(lane + 1) * components]
                                .copy_from_slice(&lw.constants);
                        });
                        for (k, &m) in lw.inputs.iter().enumerate() {
                            let x = words[nodes[m]];
                            let value = if plan.visit_zero[m] { !x } else { x };
                            let visited = value & hits;
                            if visited == 0 {
                                continue;
                            }
                            let row = &lw.terms[k * components..(k + 1) * components];
                            for_each_lane(visited, |lane| {
                                let dst =
                                    &mut log_ratios[lane * components..(lane + 1) * components];
                                for (d, r) in dst.iter_mut().zip(row) {
                                    *d += r;
                                }
                            });
                        }
                        for_each_lane(hits, |lane| {
                            w[lane] = mixture_weight(
                                &log_ratios[lane * components..(lane + 1) * components],
                                &lw.log_alpha,
                            );
                        });
                    }
                }
                for_each_lane(hits, |lane| {
                    sums.totals.hits += 1;
                    sums.totals.sum_w += w[lane];
                    sums.totals.sum_w2 += w[lane] * w[lane];
                });
                for (joint, nodes) in sums.joints.iter_mut().zip(&plan.joints) {
                    for_each_lane(count_word(&words, nodes) & hits, |lane| {
                        joint.hits += 1;
                        joint.sum_w += w[lane];
                        joint.sum_w2 += w[lane] * w[lane];
                    });
                }
                if plan.input_sums {
                    for (m, &node) in nodes.iter().enumerate() {
                        let x = words[node];
                        let value = if plan.visit_zero[m] { !x } else { x };
                        let visited = value & hits;
                        for_each_lane(visited, |lane| {
                            sums.visited_w[m] += w[lane];
                            sums.visited_w2[m] += w[lane] * w[lane];
                            sums.visited_hits[m] += 1;
                        });
                    }
                }
            }
        }
        sums
    };

    let total_words = max_blocks * block;
    let mut totals = StageTotals::default();
    let mut visited_w = vec![0.0f64; sized];
    let mut visited_w2 = vec![0.0f64; sized];
    let mut visited_hits = vec![0u64; sized];
    let mut joints = vec![StageTotals::default(); n_joints];
    let mut start = 0u64;
    'rounds: while start < total_words {
        let end = start.saturating_add(settings.round_words).min(total_words);
        let parts = map_chunks(&settings, start, end, work)?;
        for (c, part) in parts.into_iter().enumerate() {
            let chunk_end = (start + (c as u64 + 1) * chunk).min(end);
            totals.add(&part.totals);
            for (dst, src) in visited_w.iter_mut().zip(&part.visited_w) {
                *dst += src;
            }
            for (dst, src) in visited_w2.iter_mut().zip(&part.visited_w2) {
                *dst += src;
            }
            for (dst, src) in visited_hits.iter_mut().zip(&part.visited_hits) {
                *dst += src;
            }
            for (dst, src) in joints.iter_mut().zip(&part.joints) {
                dst.add(src);
                dst.samples = totals.samples;
            }
            if chunk_end.is_multiple_of(block) && stop_after_block(&totals, &joints) {
                break 'rounds;
            }
        }
        start = end;
    }

    let mut sums = StageSums::empty(n_inputs);
    sums.totals = totals;
    sums.joints = joints;
    if plan.input_sums {
        for m in 0..n_inputs {
            if plan.visit_zero[m] {
                sums.sum_w_x[m] = (totals.sum_w - visited_w[m]).max(0.0);
                sums.sum_w2_x[m] = (totals.sum_w2 - visited_w2[m]).max(0.0);
                sums.hits_x[m] = totals.hits - visited_hits[m];
            } else {
                sums.sum_w_x[m] = visited_w[m];
                sums.sum_w2_x[m] = visited_w2[m];
                sums.hits_x[m] = visited_hits[m];
            }
        }
    }
    Ok(sums)
}

/// Calls `f` with each lane that is set in `bits`, from the lowest.
#[inline]
fn for_each_lane<F: FnMut(usize)>(mut bits: u64, mut f: F) {
    while bits != 0 {
        f(bits.trailing_zeros() as usize);
        bits &= bits - 1;
    }
}

/// The weight `1 / sum_j exp(log_alpha[j] - L_j)` of a hit from its log-likelihood ratios.
#[inline]
fn mixture_weight(log_ratios: &[f64], log_alpha: &[f64]) -> f64 {
    if log_ratios.len() == 1 {
        return (log_ratios[0] - log_alpha[0]).exp();
    }
    let mut z_max = f64::NEG_INFINITY;
    for (l, a) in log_ratios.iter().zip(log_alpha) {
        z_max = z_max.max(a - l);
    }
    let s: f64 = log_ratios
        .iter()
        .zip(log_alpha)
        .map(|(l, a)| (a - l - z_max).exp())
        .sum();
    (-(z_max + s.ln())).exp()
}

fn gcd(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a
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

    fn sliced_q(p: f64) -> u64 {
        match sliced_rule(p) {
            InputRule::Sliced64(q) => q,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn sparse_rule_takes_the_inputs_whose_rarer_value_is_below_one_sixteenth() {
        let rule = |p: f64| InputRule::from_probability(p, InputSampler::Sparse);
        assert_eq!(rule(1.0e-3), InputRule::Sparse(sliced_q(1.0e-3)));
        assert_eq!(rule(0.99), InputRule::Sparse(sliced_q(0.99)));
        assert_eq!(rule(0.25), InputRule::Sliced64(sliced_q(0.25)));
        assert_eq!(rule(0.0625), InputRule::Sliced64(sliced_q(0.0625)));
        assert_eq!(rule(0.0), InputRule::Never);
        assert_eq!(rule(1.0), InputRule::Always);
        assert_eq!(
            rule(1.0e-3).realized_probability(),
            InputRule::Sliced64(sliced_q(1.0e-3)).realized_probability()
        );
        assert!(SparseInput::new(0, 0, sliced_q(1.0e-3)).rare_one);
        assert!(!SparseInput::new(0, 0, sliced_q(0.99)).rare_one);
    }

    #[test]
    fn poisson_points_follow_the_poisson_law() {
        // The mean, the share of K = 0 and the variance of K against the law, for the spans of
        // one and 16 words of a rare and a frequent rarer value.
        let key: Philox4x32Key = [0x0bad_cafe, 0x5eed];
        for &r in &[1.0e-6, 1.0e-3, 0.01, 0.06] {
            let input = SparseInput::new(0, 0, sliced_q(r));
            for j in [0usize, 4] {
                let law = input.spans[j];
                let n = 200_000u32;
                let mut bits = SpanBits::new(key, 9, j as u32, 1);
                let (mut sum, mut sum2, mut zeros) = (0.0f64, 0.0f64, 0u32);
                for _ in 0..n {
                    let k = f64::from(poisson_points(&law, bits.take(64)));
                    sum += k;
                    sum2 += k * k;
                    zeros += u32::from(k == 0.0);
                }
                let nf = f64::from(n);
                let (mu, mean) = (law.mu, sum / nf);
                let tag = format!("r={r} j={j} mu={mu}");
                assert!(
                    (mean - mu).abs() < 5.0 * (mu / nf).sqrt(),
                    "{tag} mean={mean}"
                );
                let f0 = f64::from(zeros) / nf;
                let sd0 = (law.p0 * (1.0 - law.p0) / nf).sqrt();
                assert!(
                    (f0 - law.p0).abs() <= 5.0 * sd0 + 1.0e-12,
                    "{tag} P(K=0)={f0}"
                );
                let var = sum2 / nf - mean * mean;
                let sd_var = ((mu + 2.0 * mu * mu) / nf).sqrt();
                assert!((var - mu).abs() < 5.0 * sd_var, "{tag} var={var}");
            }
        }
        // The uniform 0 lies below P(K > 0), and the top uniform above it for a small mean.
        let law = SparseInput::new(0, 0, sliced_q(0.01)).spans[0];
        assert!(poisson_points(&law, 0) >= 1);
        assert_eq!(poisson_points(&law, u64::MAX), 0);
    }

    #[test]
    fn sparse_spans_give_independent_lanes_with_the_rarer_probability() {
        let key: Philox4x32Key = [3, 5];
        for &(p, spans) in &[
            (1.0e-3, 20_000u32),
            (0.02, 2_000),
            (0.06, 1_000),
            (0.98, 2_000),
        ] {
            let input = SparseInput::new(0, 0, sliced_q(p));
            let r = if input.rare_one { p } else { 1.0 - p };
            for j in 0..5usize {
                let words = 1usize << j;
                let mut span = [0u64; SPAN_WORDS];
                let (mut ones, mut pairs, mut cross) = (0u64, 0u64, 0u64);
                for s in 0..spans {
                    let mut bits = SpanBits::new(key, 2, s, j as u32 + 1);
                    if !fill_span(&input, j, &mut bits, &mut span) {
                        continue;
                    }
                    for w in 0..words {
                        let x = span[w];
                        ones += u64::from(x.count_ones());
                        pairs += u64::from((x & (x >> 1)).count_ones());
                        if w + 1 < words {
                            cross += (x >> 63) & span[w + 1] & 1;
                        }
                    }
                }
                let tag = format!("p={p} j={j}");
                // The lanes, the neighbours in a word, and the last lane of a word with the first
                // of the next: r and r^2. Neighbour pairs share lanes, so their bound is 6 sd.
                let lanes = f64::from(spans) * (64 * words) as f64;
                let freq = ones as f64 / lanes;
                let sd = (r * (1.0 - r) / lanes).sqrt();
                assert!((freq - r).abs() < 5.0 * sd, "{tag} freq={freq}");
                let n2 = f64::from(spans) * (63 * words) as f64;
                let f2 = pairs as f64 / n2;
                let sd2 = (r * r * (1.0 - r * r) / n2).sqrt();
                assert!(
                    (f2 - r * r).abs() < 6.0 * sd2 + 1.0 / n2,
                    "{tag} pairs={f2}"
                );
                if words > 1 {
                    let nx = f64::from(spans) * (words - 1) as f64;
                    let fx = cross as f64 / nx;
                    let sdx = (r * r * (1.0 - r * r) / nx).sqrt();
                    assert!(
                        (fx - r * r).abs() < 6.0 * sdx + 2.0 / nx,
                        "{tag} cross={fx}"
                    );
                }
            }
        }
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
