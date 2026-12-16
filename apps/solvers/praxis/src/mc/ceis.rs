//! Cross-entropy importance sampling (CE-IS) on the DPMC circuit.
//!
//! The inputs of the circuit (the basic events, and the chain inputs of the network rows of an
//! HCL circuit) are independent, so a product proposal `q` has the likelihood ratio
//!
//! ```text
//! log f(x)/q(x) = C + sum_m a_m x_m,
//! C   = sum_m log((1 - p_m) / (1 - q_m)),
//! a_m = log(p_m (1 - q_m) / (q_m (1 - p_m))),
//! ```
//!
//! where only the inputs with `q_m != p_m` enter. Both `p` and `q` are the probabilities that
//! the `Sliced64` rule realizes, so the estimate is unbiased for the probability that the crude
//! `Sliced64` run estimates. The `Sparse` rule, the default of the pipeline, realizes the same
//! probabilities and draws only the lanes of the rarer value of the inputs whose rarer value is
//! below 1/16 (see [`InputSampler::Sparse`]).
//!
//! The pipeline follows the multi-stage algorithm of the published Cross-Entropy Adaptive
//! Importance Sampling study of Batikh and Diaconeasa, with the defaults of its Case B, and adds
//! by default the screen of Stage 0 at `z_s = 4`, which the study does not have. The tilt and
//! every safeguard act on the rarer value of each input, `r_m = min(p_m, 1 - p_m)`, so that a
//! chain input with `p` near 1 is tilted toward 0; for an input with `p <= 0.5` this is the
//! rule of the study unchanged.
//!
//! - Stage 0, a pilot without weights at the tilt `c_exp`: the `K` inputs whose rarer value
//!   occurs most often in the hits, at least `h_min` times, are chosen. With the screen `z_s`
//!   (4 by default, none in the study), an input stays active only if the hits hold its rarer
//!   value at least `z_s` binomial standard deviations more often than the pilot proposal gives
//!   it; only active inputs can be chosen, and an input that is not active keeps its
//!   probability in Stage 1, in every refit and in the base proposal, whose tilt then counts
//!   only the active inputs. This follows the screening method of Rubinstein and Glynn (2009),
//!   which keeps the parameters that do not move the rare event at their nominal values to
//!   limit the variance of the likelihood ratio. Without the screen, in a model with many
//!   inputs on which the top event does not depend, such inputs can fill the choice and make
//!   the weights of Stage 1 degenerate, and Stages 2 and 3 can then meet the target with an
//!   interval that does not hold the probability. The screen does not ask for `h_min` hits: an
//!   input whose rarer value occurs once or twice among the pilot hits passes it when that
//!   count is `z_s` standard deviations above the pilot proposal, and keeps its tilt in the base
//!   proposal. With `h_min` hits for activity, a cut set that the pilot hit fewer than `h_min`
//!   times kept its probability in every stage, and the run missed it with a narrow interval.
//! - Stage 1, exploration: the chosen inputs at the tilt `c_hi`, the others at `c_oth`.
//! - The refit of the cross-entropy method (Rubinstein 1999; de Boer et al. 2005): the weighted
//!   frequency of the rarer value among the hits, shrunk toward `r_m` with the pseudo-count
//!   `lambda` in units of the effective hits of the input, capped at `c_max r_m`, and the
//!   proposal of the stage before kept below `n_min` effective hits.
//! - Stage 2, the defensive mixture `alpha q_2 + (1 - alpha) q_base` (Hesterberg 1995), with
//!   `q_base` at the tilt `clip(T_fail / sum_m r_m, 1, 50)`. It is a deterministic mixture with
//!   the balance-heuristic weight `f / sum_j alpha_j q_j` (Veach and Guibas 1995; Owen and Zhou
//!   2000), and it stops when the normal interval at the confidence has the relative width
//!   `alpha*`. The setting `N_stop` (0 in the study) holds the stop until the stage has that
//!   many samples, so that the stage can visit a part of the top event that its proposal makes
//!   rare before the standard error is trusted.
//! - Stage 3, only if Stage 2 ends above `kappa alpha*`: a refit on the pooled sums of Stages 1
//!   and 2, and the same defensive mixture with `q_3` in place of `q_2`. The Python prototype
//!   found that `q_3` alone loses the samples that need a value which the refit made rare.
//!
//! Each stage draws its own Philox stream, and the stages stop only at the end of a block, so
//! the result depends on the seed and the settings only, not on the number of threads.

use crate::mc::cpu_engine::{
    run_mixture_stage_with_joints, CpuCircuit, InputRule, InputSampler, LogWeights, MixturePlan,
    SignedNode, StageSums, StageTotals, MAX_STAGE_BLOCKS,
};
use crate::mc::philox::{philox4x32_10, Philox4x32Key};
use crate::{PraxisError, Result};
use serde::Serialize;
use statrs::distribution::{ContinuousCDF, Normal};
use std::time::Instant;

const LN_2_POW_64: f64 = 64.0 * std::f64::consts::LN_2;

/// The settings of the CE-IS pipeline. The defaults are those of Case B (the nus9601 tree) of
/// the published CE-AIS study, as in the Python prototype, with the screen `z_s = 4` and the
/// `Sparse` rule added; `screen_z: None` restores the pilot rule of the study, and
/// `sampler: InputSampler::Sliced64` draws every input in every word.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CeisSettings {
    /// Samples of a block, the unit of the mixture fractions and of the stopping check
    /// (`B = 2^17`). A multiple of 64.
    pub block_samples: u64,
    /// The rule of the inputs: `Sparse` (the default), which draws only the lanes of the rarer
    /// value of an input whose rarer value is below 1/16 (see [`InputSampler::Sparse`]), or
    /// `Sliced64` for every input. Both realize the same probabilities, so the two rules
    /// estimate the same probability from different samples.
    pub sampler: InputSampler,
    /// Stage 0: the samples (`N0`; 0 skips the stage), the tilt of the rarer values (`c_exp`),
    /// the inputs to choose (`K`), the hits with the rarer value that an input needs for the
    /// choice (`h_min`), and the screen (`z_s`; 4 by default, none in the study): with it, an
    /// input stays active only if its rarer value occurs among the pilot hits at least `z_s`
    /// binomial standard deviations more often than the pilot proposal gives it, with any number
    /// of hits; only active inputs can be chosen, and the inputs that are not active keep their
    /// probabilities in every later stage and do not count in the base tilt.
    pub pilot_samples: u64,
    pub pilot_tilt: f64,
    pub chosen_inputs: usize,
    pub min_pilot_hits: u64,
    pub screen_z: Option<f64>,
    /// Stage 1: the samples (`N1`), the tilt of the chosen inputs (`c_hi`) and of the others
    /// (`c_oth`). Without Stage 0 every input takes the base tilt.
    pub explore_samples: u64,
    pub chosen_tilt: f64,
    pub other_tilt: f64,
    /// The refit: the pseudo-count (`lambda`), the cap of the tilt (`c_max`), the effective hits
    /// below which an input keeps its proposal (`n_min`), and the bounds `[q_min, 1 - q_min]`.
    pub shrinkage: f64,
    pub max_tilt: f64,
    pub min_effective_hits: f64,
    pub min_probability: f64,
    /// Stage 2: the weight of the refit proposal in the defensive mixture (`alpha_ce`), the cap
    /// of samples (`N2`), and the expected failures that set the base tilt (`T_fail`).
    pub mixture_weight: f64,
    pub main_samples: u64,
    pub target_failures: f64,
    /// Stage 3: whether it can run, the factor `kappa`, and the cap of samples (`N3`).
    pub refit_stage: bool,
    pub refit_factor: f64,
    pub refit_samples: u64,
    /// The stop of Stages 2 and 3: the relative width `alpha* = (U - L)/p` of the normal
    /// interval at the confidence, and the hits and the samples (`N_stop`) that a stage needs
    /// before it can stop. The stop is read at the end of a block, so `N_stop` counts as whole
    /// blocks.
    pub target_width: f64,
    pub confidence: f64,
    pub min_hits: u64,
    pub min_stop_samples: u64,
}

impl Default for CeisSettings {
    fn default() -> Self {
        Self {
            block_samples: 1 << 17,
            sampler: InputSampler::Sparse,
            pilot_samples: 2_000_000,
            pilot_tilt: 20.0,
            chosen_inputs: 50,
            min_pilot_hits: 3,
            screen_z: Some(4.0),
            explore_samples: 15_000_000,
            chosen_tilt: 25.0,
            other_tilt: 2.0,
            shrinkage: 1.0,
            max_tilt: 50.0,
            min_effective_hits: 2.0,
            min_probability: 1e-9,
            mixture_weight: 0.9,
            main_samples: 60_000_000,
            target_failures: 10.0,
            refit_stage: true,
            refit_factor: 1.5,
            refit_samples: 90_000_000,
            target_width: 0.05,
            confidence: 0.99,
            min_hits: 100,
            min_stop_samples: 0,
        }
    }
}

impl CeisSettings {
    fn validate(&self) -> Result<()> {
        let fail = |what: &str| Err(PraxisError::Settings(format!("CE-IS: {what}")));
        let positive = |x: f64| x.is_finite() && x > 0.0;
        if self.block_samples == 0 || !self.block_samples.is_multiple_of(64) {
            return fail("the block must hold a positive multiple of 64 samples");
        }
        if self.block_samples / 64 > u64::from(u32::MAX) {
            return fail("the block holds too many words");
        }
        if self.sampler == InputSampler::Threshold32 {
            return fail("the sampler must be sliced64 or sparse");
        }
        if !(positive(self.pilot_tilt) && positive(self.chosen_tilt) && positive(self.other_tilt)) {
            return fail("every tilt must be positive and finite");
        }
        if self.screen_z.is_some_and(|z| !z.is_finite()) {
            return fail("the screen z_s must be finite");
        }
        if !positive(self.shrinkage) {
            return fail("the pseudo-count lambda must be positive");
        }
        if !(self.max_tilt.is_finite() && self.max_tilt >= 1.0) {
            return fail("the cap c_max must be at least 1");
        }
        if !(self.min_effective_hits.is_finite() && self.min_effective_hits >= 0.0) {
            return fail("n_min must be finite and at least 0");
        }
        if !(self.min_probability > 0.0 && self.min_probability < 0.5) {
            return fail("q_min must lie in (0, 0.5)");
        }
        if !(self.mixture_weight > 0.0 && self.mixture_weight <= 1.0) {
            return fail("the mixture weight alpha_ce must lie in (0, 1]");
        }
        if !positive(self.target_failures) {
            return fail("T_fail must be positive");
        }
        if !(positive(self.refit_factor) && positive(self.target_width)) {
            return fail("kappa and the target width must be positive");
        }
        if !(self.confidence > 0.0 && self.confidence < 1.0) {
            return fail("the confidence must lie in (0, 1)");
        }
        if self.explore_samples == 0 || self.main_samples == 0 {
            return fail("Stages 1 and 2 need samples");
        }
        if self.refit_stage && self.refit_samples == 0 {
            return fail("Stage 3 needs samples, or refit_stage = false");
        }
        Ok(())
    }

    /// The z value of the two-sided normal interval at the confidence.
    pub fn z(&self) -> f64 {
        Normal::new(0.0, 1.0)
            .map(|n| n.inverse_cdf(1.0 - (1.0 - self.confidence) / 2.0))
            .unwrap_or(f64::NAN)
    }
}

/// The state of a stage after one of its blocks.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CeisTracePoint {
    pub samples: u64,
    pub seconds: f64,
    pub estimate: f64,
    pub rel_se: f64,
    pub hits: u64,
    pub ess: f64,
}

/// One stage of a CE-IS run.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CeisStage {
    pub stage: u8,
    /// The components of the mixture that drew samples.
    pub components: usize,
    pub samples: u64,
    pub hits: u64,
    /// `sum(w)/n`. Stage 0 has no weights, so there it is the fraction of hits.
    pub estimate: f64,
    pub rel_se: f64,
    pub ess: f64,
    /// `2 z rel_se`, the relative width of the normal interval at the confidence.
    pub width: f64,
    pub seconds: f64,
    /// The state after each block.
    pub trace: Vec<CeisTracePoint>,
}

/// The result of a CE-IS run. The estimate, its interval and its width come from the samples of
/// the final stage; the samples and the seconds count every stage.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CeisOutcome {
    pub method: String,
    pub sampler: String,
    pub settings: CeisSettings,
    pub inputs: usize,
    pub estimate: f64,
    pub rel_se: f64,
    pub width: f64,
    pub confidence: f64,
    /// The normal interval `estimate (1 -+ z rel_se)`, cut at 0; none without hits.
    pub interval: Option<(f64, f64)>,
    pub ess: f64,
    pub final_stage: u8,
    /// Whether the final stage reached the target width.
    pub target_met: bool,
    pub samples: u64,
    pub seconds: f64,
    /// Stage 0: the inputs eligible for the choice (`h_min` hits or more and, with the screen,
    /// active), the inputs that pass the screen and stay active (none without the screen, where
    /// every input is active), and the names of the chosen inputs.
    pub eligible_inputs: Option<usize>,
    pub active_inputs: Option<usize>,
    pub chosen_inputs: Vec<String>,
    /// The tilt of `q_base`, `clip(T_fail / sum_m r_m, 1, 50)`, with the sum over the inputs
    /// that pass the screen.
    pub base_tilt: f64,
    /// The refit after Stage 1: the inputs it moved and the largest factor `q_r / r` over the
    /// inputs, with `q_r` the smaller of `q` and `1 - q`.
    pub inputs_moved: usize,
    pub max_inflation: f64,
    /// The same factor after the refit for Stage 3, if Stage 2 missed its target.
    pub refit_max_inflation: Option<f64>,
    pub stages: Vec<CeisStage>,
    pub peak_rss_mib: Option<f64>,
    /// The joints of the events, from the samples of the final stage; none in a run for the
    /// root of the circuit.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub joints: Vec<CeisJoint>,
    /// The input probabilities of the refit component of the final stage, in the order of the
    /// inputs.
    #[serde(skip)]
    pub proposal: Vec<f64>,
    /// The input probabilities of the base component of the final stage, in the order of the
    /// inputs.
    #[serde(skip)]
    pub base_proposal: Vec<f64>,
}

/// Multiplies the probability of the rarer value of each input by `c`, capped at 0.5.
pub fn rare_value_tilt(p: &[f64], c: f64) -> Vec<f64> {
    p.iter()
        .map(|&p| {
            let r = p.min(1.0 - p);
            let rt = if r > 0.0 { (c * r).min(0.5) } else { 0.0 };
            if p <= 0.5 {
                rt
            } else {
                1.0 - rt
            }
        })
        .collect()
}

/// A product proposal as the `Sliced64` or the `Sparse` rule realizes it, with its
/// log-likelihood terms against the realized input probabilities.
#[derive(Debug, Clone, PartialEq)]
pub struct Proposal {
    pub rules: Vec<InputRule>,
    /// The realized probability of `x_m = 1`.
    pub realized: Vec<f64>,
    pub a: Vec<f64>,
    pub c: f64,
}

impl Proposal {
    /// The proposal `q` for the inputs with the probabilities `p`, with the rules of `sampler`
    /// (`Sliced64` or `Sparse`). An input with `p` equal to 0 or 1 keeps its value.
    pub fn new(p: &[f64], q: &[f64], sampler: InputSampler) -> Result<Self> {
        if p.len() != q.len() {
            return Err(PraxisError::Logic(format!(
                "A proposal for {} inputs has {} probabilities",
                p.len(),
                q.len()
            )));
        }
        let mut rules = Vec::with_capacity(p.len());
        let mut realized = Vec::with_capacity(p.len());
        let mut a = Vec::with_capacity(p.len());
        let mut c_terms = Vec::new();
        for (m, (&pm, &qm)) in p.iter().zip(q).enumerate() {
            let rule_p = InputRule::from_probability(pm, sampler);
            let Some((p1, p0)) = realized_logs(rule_p) else {
                rules.push(rule_p);
                realized.push(rule_p.realized_probability());
                a.push(0.0);
                continue;
            };
            let rule_q = if qm == pm {
                rule_p
            } else {
                InputRule::from_probability(qm, sampler)
            };
            let Some((q1, q0)) = realized_logs(rule_q) else {
                return Err(PraxisError::Settings(format!(
                    "The proposal gives input {m} the probability {qm}, so it does not cover p = {pm}"
                )));
            };
            rules.push(rule_q);
            realized.push(rule_q.realized_probability());
            if rule_q == rule_p {
                a.push(0.0);
            } else {
                a.push((p1 - q1) - (p0 - q0));
                c_terms.push(p0 - q0);
            }
        }
        Ok(Self {
            rules,
            realized,
            a,
            c: compensated_sum(c_terms),
        })
    }
}

/// `(ln q, ln(1 - q))` of the probability `q = x/2^64` that a `Sliced64` or `Sparse` rule
/// realizes, from the integers `x` and `2^64 - x`; none for an input that never or always occurs.
fn realized_logs(rule: InputRule) -> Option<(f64, f64)> {
    match rule {
        InputRule::Sliced64(x) | InputRule::Sparse(x) => Some((
            (x as f64).ln() - LN_2_POW_64,
            (x.wrapping_neg() as f64).ln() - LN_2_POW_64,
        )),
        _ => None,
    }
}

/// The refit of the cross-entropy method for the rarer value of every input, from the sums of
/// one or more stages. Returns the new proposal and the effective hits of the rarer value of
/// each input.
pub fn ce_refit(
    p: &[f64],
    q_prev: &[f64],
    sums: &StageSums,
    settings: &CeisSettings,
) -> (Vec<f64>, Vec<f64>) {
    let sw = sums.totals.sum_w;
    let sw2 = sums.totals.sum_w2;
    let q_max = 1.0 - settings.min_probability;
    let mut q = Vec::with_capacity(p.len());
    let mut neff = Vec::with_capacity(p.len());
    for m in 0..p.len() {
        let rare_one = p[m] <= 0.5;
        let (s_r, s_r2, r) = if rare_one {
            (sums.sum_w_x[m], sums.sum_w2_x[m], p[m])
        } else {
            (sw - sums.sum_w_x[m], sw2 - sums.sum_w2_x[m], 1.0 - p[m])
        };
        let n_eff = if s_r2 > 0.0 { s_r * s_r / s_r2 } else { 0.0 };
        let qm = if n_eff < settings.min_effective_hits {
            q_prev[m]
        } else {
            let r_hat = s_r / sw;
            let r_lam = ((n_eff * r_hat + settings.shrinkage * r) / (n_eff + settings.shrinkage))
                .min(settings.max_tilt * r);
            if rare_one {
                r_lam
            } else {
                1.0 - r_lam
            }
        };
        let qm = qm.clamp(settings.min_probability, q_max);
        q.push(if p[m] <= 0.0 || p[m] >= 1.0 { p[m] } else { qm });
        neff.push(n_eff);
    }
    (q, neff)
}

/// The words of a block of `block_words` words for each component of a mixture with the
/// fractions `fracs`: the nearest whole words, with the rest on the largest fraction.
fn allocate_words(fracs: &[f64], block_words: u64) -> Result<Vec<u64>> {
    let mut words: Vec<i64> = fracs
        .iter()
        .map(|f| (f * block_words as f64).round_ties_even() as i64)
        .collect();
    let largest = fracs
        .iter()
        .enumerate()
        .fold(0, |best, (c, f)| if *f > fracs[best] { c } else { best });
    let sum: i64 = words.iter().sum();
    words[largest] += block_words as i64 - sum;
    if words.iter().any(|&w| w < 0) {
        return Err(PraxisError::Logic(format!(
            "The fractions {fracs:?} give no whole words in a block of {block_words}"
        )));
    }
    Ok(words.into_iter().map(|w| w as u64).collect())
}

fn estimate_of(t: &StageTotals) -> f64 {
    if t.samples == 0 {
        f64::NAN
    } else {
        t.sum_w / t.samples as f64
    }
}

/// The relative standard error of `sum(w)/n`.
fn rel_se_of(t: &StageTotals) -> f64 {
    if t.samples < 2 || t.sum_w <= 0.0 {
        return f64::INFINITY;
    }
    let n = t.samples as f64;
    let m = t.sum_w / n;
    let var = (t.sum_w2 / n - m * m).max(0.0) * n / (n - 1.0);
    (var / n).sqrt() / m
}

fn ess_of(t: &StageTotals) -> f64 {
    if t.sum_w2 > 0.0 {
        t.sum_w * t.sum_w / t.sum_w2
    } else {
        0.0
    }
}

/// The largest factor `min(q, 1 - q) / r` over the inputs, with `r` taken as 1 where it is 0.
fn max_inflation(q: &[f64], r: &[f64], zero_r_factor: Option<f64>) -> f64 {
    q.iter()
        .zip(r)
        .map(|(&q, &r)| {
            if r > 0.0 {
                q.min(1.0 - q) / r
            } else {
                zero_r_factor.unwrap_or(q.min(1.0 - q))
            }
        })
        .fold(f64::NEG_INFINITY, f64::max)
}

/// The key of the stream of one stage.
fn stage_key(key: Philox4x32Key, stage: u8) -> Philox4x32Key {
    let r = philox4x32_10(
        [u32::from(stage) + 1, 0x4345_4953, 0x5354_4147, 0x4b45_5953],
        key,
    );
    [r[0], r[1]]
}

/// Neumaier's compensated sum.
fn compensated_sum<I: IntoIterator<Item = f64>>(terms: I) -> f64 {
    let mut sum = 0.0f64;
    let mut carry = 0.0f64;
    for x in terms {
        let t = sum + x;
        if sum.abs() >= x.abs() {
            carry += (sum - t) + x;
        } else {
            carry += (x - t) + sum;
        }
        sum = t;
    }
    sum + carry
}

/// The log-likelihood ratios of the components of a mixture for the visited values.
fn log_weights(components: &[&Proposal], log_alpha: Vec<f64>, visit_zero: &[bool]) -> LogWeights {
    let inputs: Vec<usize> = (0..visit_zero.len())
        .filter(|&m| components.iter().any(|q| q.a[m] != 0.0))
        .collect();
    let constants = components
        .iter()
        .map(|q| {
            compensated_sum(
                std::iter::once(q.c)
                    .chain(inputs.iter().filter(|&&m| visit_zero[m]).map(|&m| q.a[m])),
            )
        })
        .collect();
    let mut terms = Vec::with_capacity(inputs.len() * components.len());
    for &m in &inputs {
        for q in components {
            terms.push(if visit_zero[m] { -q.a[m] } else { q.a[m] });
        }
    }
    LogWeights {
        inputs,
        constants,
        terms,
        log_alpha,
    }
}

/// The sampling plan of a stage: the deterministic mixture of `components` with the fractions
/// `fracs`, in blocks of `block_words` words. A component whose fraction gives no whole word in a
/// block draws nothing and drops out of the weights. With `weighted`, a hit has the weight
/// `f / sum_j alpha_j q_j`; without, the weight 1. With `input_sums`, the stage sums the
/// weights of each input.
pub fn mixture_plan(
    components: &[&Proposal],
    fracs: &[f64],
    block_words: u64,
    weighted: bool,
    input_sums: bool,
) -> Result<MixturePlan> {
    if components.is_empty() || components.len() != fracs.len() {
        return Err(PraxisError::Logic(format!(
            "A mixture of {} components has {} fractions",
            components.len(),
            fracs.len()
        )));
    }
    if fracs.iter().any(|f| !(f.is_finite() && *f >= 0.0)) {
        return Err(PraxisError::Settings(format!(
            "The fractions of a mixture must be finite and at least 0, got {fracs:?}"
        )));
    }
    let n_inputs = components[0].rules.len();
    if components.iter().any(|q| q.rules.len() != n_inputs) {
        return Err(PraxisError::Logic(
            "The components of a mixture differ in their inputs".to_string(),
        ));
    }
    let words = allocate_words(fracs, block_words)?;
    let used: Vec<usize> = (0..words.len()).filter(|&c| words[c] > 0).collect();
    let alpha: Vec<f64> = used
        .iter()
        .map(|&c| words[c] as f64 / block_words as f64)
        .collect();
    let props: Vec<&Proposal> = used.iter().map(|&c| components[c]).collect();
    let visit_zero: Vec<bool> = (0..n_inputs)
        .map(|m| {
            props
                .iter()
                .zip(&alpha)
                .map(|(q, a)| a * q.realized[m])
                .sum::<f64>()
                > 0.5
        })
        .collect();
    let weights =
        weighted.then(|| log_weights(&props, alpha.iter().map(|a| a.ln()).collect(), &visit_zero));
    Ok(MixturePlan {
        rules: props.iter().map(|q| q.rules.clone()).collect(),
        words: used.iter().map(|&c| words[c]).collect(),
        visit_zero,
        weights,
        input_sums,
        target: Vec::new(),
        joints: Vec::new(),
    })
}

/// What a stage draws and when it stops.
struct StageRequest<'a> {
    stage: u8,
    components: &'a [&'a Proposal],
    fracs: &'a [f64],
    max_samples: u64,
    weighted: bool,
    input_sums: bool,
    target: Option<StopRule>,
    /// Whether the stage sums the joints of the events.
    joints: bool,
}

/// The event that a CE-IS run estimates, and events inside it whose probabilities the final
/// stage estimates from the same weighted samples.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CeisEvents {
    /// The event of a hit: every node of the list is true. An empty list takes the root of
    /// the circuit.
    pub target: Vec<SignedNode>,
    /// Joint `j` is the target AND every node of `joints[j]`.
    pub joints: Vec<Vec<SignedNode>>,
    /// Whether Stages 2 and 3 stop only when every joint, as well as the target, meets the
    /// stop rule; otherwise the target alone stops them.
    pub joint_stop: bool,
}

/// A joint of a CE-IS run, from the samples of the final stage.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CeisJoint {
    pub hits: u64,
    /// `sum(w [joint])/n`, the probability of the joint.
    pub estimate: f64,
    pub rel_se: f64,
    /// The normal interval `estimate (1 -+ z rel_se)`, cut at 0; none without hits.
    pub interval: Option<(f64, f64)>,
    /// Whether the joint meets the stop rule: the hits and a relative width of at most the
    /// target width.
    pub target_met: bool,
    /// `sum(w [joint]) / sum(w)`, the probability of the joint given the target.
    pub share: f64,
    /// The relative standard error of the share by the delta method for a ratio of two sums
    /// over the same samples.
    pub share_rel_se: f64,
    /// The normal interval `share (1 -+ z share_rel_se)`, cut to `[0, 1]`; none without hits.
    pub share_interval: Option<(f64, f64)>,
}

impl CeisJoint {
    /// The joint from its totals and the totals of the target over the same samples.
    fn new(joint: &StageTotals, target: &StageTotals, z: f64, rule: &StopRule) -> Self {
        let estimate = estimate_of(joint);
        let rel_se = rel_se_of(joint);
        let interval = (joint.hits > 0 && rel_se.is_finite()).then(|| {
            (
                (estimate * (1.0 - z * rel_se)).max(0.0),
                estimate * (1.0 + z * rel_se),
            )
        });
        let (share, share_rel_se) = share_of(joint, target);
        let share_interval = (joint.hits > 0 && share_rel_se.is_finite()).then(|| {
            (
                (share * (1.0 - z * share_rel_se)).max(0.0),
                (share * (1.0 + z * share_rel_se)).min(1.0),
            )
        });
        Self {
            hits: joint.hits,
            estimate,
            rel_se,
            interval,
            target_met: rule.met(joint),
            share,
            share_rel_se,
            share_interval,
        }
    }
}

/// The share `R = sum(w [joint]) / sum(w)` of a joint in its target, and its relative standard
/// error. With `a_i = w_i [joint]` and `b_i = w_i` over the hits, the delta method gives
/// `Var(R) = sum_i (a_i - R b_i)^2 / (sum_i b_i)^2
///         = ((1 - R)^2 sum(w^2 [joint]) + R^2 sum(w^2 [not joint])) / sum(w)^2`.
fn share_of(joint: &StageTotals, target: &StageTotals) -> (f64, f64) {
    if target.sum_w <= 0.0 {
        return (f64::NAN, f64::INFINITY);
    }
    let r = (joint.sum_w / target.sum_w).clamp(0.0, 1.0);
    if joint.hits == 0 {
        return (0.0, f64::INFINITY);
    }
    let outside = (target.sum_w2 - joint.sum_w2).max(0.0);
    let var =
        ((1.0 - r) * (1.0 - r) * joint.sum_w2 + r * r * outside) / (target.sum_w * target.sum_w);
    (r, var.sqrt() / r)
}

/// Stage 2 or 3 stops at the end of the first block where it has at least `hits` hits and
/// `samples` samples, and a relative standard error of at most `rel_se`; with the joint stop,
/// every joint needs the same hits and relative standard error.
#[derive(Debug, Clone, Copy)]
struct StopRule {
    rel_se: f64,
    hits: u64,
    samples: u64,
}

impl StopRule {
    /// Whether an event with these totals meets the rule.
    fn met(&self, totals: &StageTotals) -> bool {
        totals.hits >= self.hits
            && totals.samples >= self.samples
            && rel_se_of(totals) <= self.rel_se
    }
}

struct Runner<'a, F> {
    circuit: &'a CpuCircuit,
    key: Philox4x32Key,
    threads: usize,
    block_words: u64,
    events: &'a CeisEvents,
    observe: F,
}

impl<F: FnMut(u8, &StageTotals)> Runner<'_, F> {
    fn run(&mut self, request: StageRequest<'_>) -> Result<(StageSums, CeisStage)> {
        let mut plan = mixture_plan(
            request.components,
            request.fracs,
            self.block_words,
            request.weighted,
            request.input_sums,
        )?;
        plan.target = self.events.target.clone();
        if request.joints {
            plan.joints = self.events.joints.clone();
        }
        let joint_stop = request.joints && self.events.joint_stop;
        let block_samples = self.block_words * 64;
        let max_blocks = request.max_samples.div_ceil(block_samples);
        if max_blocks > MAX_STAGE_BLOCKS {
            return Err(PraxisError::Settings(format!(
                "CE-IS: Stage {} asks for {} samples, more than one stream holds",
                request.stage, request.max_samples
            )));
        }

        let t0 = Instant::now();
        let mut trace = Vec::new();
        let stage = request.stage;
        let observe = &mut self.observe;
        let sums = run_mixture_stage_with_joints(
            self.circuit,
            &plan,
            stage_key(self.key, stage),
            self.threads,
            max_blocks,
            |totals, joints| {
                let point = CeisTracePoint {
                    samples: totals.samples,
                    seconds: t0.elapsed().as_secs_f64(),
                    estimate: estimate_of(totals),
                    rel_se: rel_se_of(totals),
                    hits: totals.hits,
                    ess: ess_of(totals),
                };
                observe(stage, totals);
                let stop = request.target.is_some_and(|rule| {
                    rule.met(totals) && (!joint_stop || joints.iter().all(|j| rule.met(j)))
                });
                trace.push(point);
                stop
            },
        )?;
        let t = &sums.totals;
        let report = CeisStage {
            stage,
            components: plan.rules.len(),
            samples: t.samples,
            hits: t.hits,
            estimate: estimate_of(t),
            rel_se: rel_se_of(t),
            ess: ess_of(t),
            width: f64::NAN,
            seconds: t0.elapsed().as_secs_f64(),
            trace,
        };
        Ok((sums, report))
    }
}

/// Runs the CE-IS pipeline on `circuit`, whose inputs have the probabilities `probabilities`
/// and the names `names`, in the order of the inputs. `observe` receives the stage and its
/// totals after each block.
pub fn run_ceis<F>(
    circuit: &CpuCircuit,
    probabilities: &[f64],
    names: &[String],
    key: Philox4x32Key,
    threads: usize,
    settings: &CeisSettings,
    observe: F,
) -> Result<CeisOutcome>
where
    F: FnMut(u8, &StageTotals),
{
    run_ceis_for_events(
        circuit,
        probabilities,
        names,
        key,
        threads,
        settings,
        &CeisEvents::default(),
        observe,
    )
}

/// [`run_ceis`] for the target of `events` in place of the root of the circuit. Every stage
/// fits its proposal to the target; Stages 2 and 3 also sum the weights of each joint, and the
/// outcome gives the joints from the samples of the final stage.
#[allow(clippy::too_many_arguments)]
pub fn run_ceis_for_events<F>(
    circuit: &CpuCircuit,
    probabilities: &[f64],
    names: &[String],
    key: Philox4x32Key,
    threads: usize,
    settings: &CeisSettings,
    events: &CeisEvents,
    observe: F,
) -> Result<CeisOutcome>
where
    F: FnMut(u8, &StageTotals),
{
    settings.validate()?;
    let n = circuit.num_inputs();
    if probabilities.len() != n || names.len() != n {
        return Err(PraxisError::Logic(format!(
            "CE-IS: {} probabilities and {} names for {n} inputs",
            probabilities.len(),
            names.len()
        )));
    }
    let p = probabilities;
    let r: Vec<f64> = p.iter().map(|&p| p.min(1.0 - p)).collect();
    let z = settings.z();
    let target = Some(StopRule {
        rel_se: settings.target_width / (2.0 * z),
        hits: settings.min_hits,
        samples: settings.min_stop_samples,
    });
    let mut runner = Runner {
        circuit,
        key,
        threads,
        block_words: settings.block_samples / 64,
        events,
        observe,
    };
    let mut stages = Vec::new();

    // Stage 0: the pilot without weights, the choice of inputs and, with the screen, the inputs
    // that the later stages may tilt. Without the screen every input is active.
    let mut eligible_inputs = None;
    let mut active_inputs = None;
    let mut chosen_inputs = Vec::new();
    let mut chosen = vec![false; n];
    let mut active = vec![true; n];
    if settings.pilot_samples > 0 {
        let q0 = Proposal::new(
            p,
            &rare_value_tilt(p, settings.pilot_tilt),
            settings.sampler,
        )?;
        let (s0, report) = runner.run(StageRequest {
            stage: 0,
            components: &[&q0],
            fracs: &[1.0],
            max_samples: settings.pilot_samples,
            weighted: false,
            input_sums: true,
            target: None,
            joints: false,
        })?;
        stages.push(report);
        let hits = s0.totals.hits;
        let rare_hits: Vec<u64> = (0..n)
            .map(|m| {
                if p[m] <= 0.5 {
                    s0.hits_x[m]
                } else {
                    hits - s0.hits_x[m]
                }
            })
            .collect();
        // The screen: the z-score of the count of the rarer value against the binomial count
        // that the pilot proposal gives an input on which the hits do not depend.
        let enriched = |m: usize| {
            settings.screen_z.is_none_or(|z_s| {
                let r0 = if p[m] <= 0.5 {
                    q0.realized[m]
                } else {
                    1.0 - q0.realized[m]
                };
                let h = hits as f64;
                let sd = (h * r0 * (1.0 - r0)).sqrt();
                sd > 0.0 && (rare_hits[m] as f64 - h * r0) / sd >= z_s
            })
        };
        // An input that passes the screen stays active whatever its number of hits, so that a cut
        // set which the pilot hits only once or twice keeps its tilt in the base proposal. Only
        // the choice of Stage 1 needs `h_min` hits.
        if settings.screen_z.is_some() {
            active = (0..n).map(enriched).collect();
            active_inputs = Some(active.iter().filter(|&&a| a).count());
        }
        let mut eligible: Vec<usize> = (0..n)
            .filter(|&m| rare_hits[m] >= settings.min_pilot_hits && active[m])
            .collect();
        eligible_inputs = Some(eligible.len());
        eligible.sort_by_key(|&m| (std::cmp::Reverse(rare_hits[m]), m));
        eligible.truncate(settings.chosen_inputs);
        for &m in &eligible {
            chosen[m] = true;
            chosen_inputs.push(names[m].clone());
        }
    }
    // A tilt of the rarer value of the active inputs, and a refit that keeps the others at their
    // probabilities, as the screening method keeps its non-bottleneck parameters nominal.
    let tilt = |c: f64| -> Vec<f64> {
        let t = rare_value_tilt(p, c);
        (0..n)
            .map(|m| if active[m] { t[m] } else { p[m] })
            .collect()
    };
    let keep_inactive = |q: Vec<f64>| -> Vec<f64> {
        q.into_iter()
            .enumerate()
            .map(|(m, q)| if active[m] { q } else { p[m] })
            .collect()
    };
    let r_active: f64 = (0..n).filter(|&m| active[m]).map(|m| r[m]).sum();
    let base_tilt = (settings.target_failures / r_active).clamp(1.0, 50.0);
    let q1 = if settings.pilot_samples > 0 {
        let hi = tilt(settings.chosen_tilt);
        let other = tilt(settings.other_tilt);
        (0..n)
            .map(|m| if chosen[m] { hi[m] } else { other[m] })
            .collect::<Vec<f64>>()
    } else {
        tilt(base_tilt)
    };

    // Stage 1: exploration.
    let prop1 = Proposal::new(p, &q1, settings.sampler)?;
    let (s1, report) = runner.run(StageRequest {
        stage: 1,
        components: &[&prop1],
        fracs: &[1.0],
        max_samples: settings.explore_samples,
        weighted: true,
        input_sums: true,
        target: None,
        joints: false,
    })?;
    stages.push(report);

    // The refit, and Stage 2: the defensive mixture.
    let q2 = keep_inactive(ce_refit(p, &q1, &s1, settings).0);
    let inputs_moved = q2.iter().zip(&q1).filter(|(a, b)| a != b).count();
    let max_infl = max_inflation(&q2, &r, Some(1.0));
    let prop2 = Proposal::new(p, &q2, settings.sampler)?;
    let base = Proposal::new(p, &tilt(base_tilt), settings.sampler)?;
    let fracs = [settings.mixture_weight, 1.0 - settings.mixture_weight];
    let (s2, report) = runner.run(StageRequest {
        stage: 2,
        components: &[&prop2, &base],
        fracs: &fracs,
        max_samples: settings.main_samples,
        weighted: true,
        input_sums: settings.refit_stage,
        target,
        joints: true,
    })?;
    stages.push(report);
    let mut final_sums = s2.totals;
    let mut final_joints = s2.joints.clone();
    let mut final_proposal = prop2.realized.clone();

    // Stage 3: the pooled refit, if Stage 2 missed its target by more than kappa.
    let mut refit_max_inflation = None;
    let width2 = 2.0 * z * rel_se_of(&s2.totals);
    if settings.refit_stage && width2 > settings.refit_factor * settings.target_width {
        let mut pooled = s1.clone();
        pooled.add(&s2);
        let q3 = keep_inactive(ce_refit(p, &q2, &pooled, settings).0);
        let infl3 = max_inflation(&q3, &r, None);
        refit_max_inflation = Some(infl3);
        if infl3 > 1.5 {
            let prop3 = Proposal::new(p, &q3, settings.sampler)?;
            let (s3, report) = runner.run(StageRequest {
                stage: 3,
                components: &[&prop3, &base],
                fracs: &fracs,
                max_samples: settings.refit_samples,
                weighted: true,
                input_sums: false,
                target,
                joints: true,
            })?;
            stages.push(report);
            final_sums = s3.totals;
            final_joints = s3.joints;
            final_proposal = prop3.realized.clone();
        }
    }

    for stage in &mut stages {
        stage.width = 2.0 * z * stage.rel_se;
    }
    let final_stage = stages.last().map(|s| s.stage).unwrap_or(2);
    let estimate = estimate_of(&final_sums);
    let rel_se = rel_se_of(&final_sums);
    let width = 2.0 * z * rel_se;
    let interval = (final_sums.hits > 0 && rel_se.is_finite()).then(|| {
        (
            (estimate * (1.0 - z * rel_se)).max(0.0),
            estimate * (1.0 + z * rel_se),
        )
    });
    let joint_rule = StopRule {
        rel_se: settings.target_width / (2.0 * z),
        hits: settings.min_hits,
        samples: 0,
    };
    let joints = final_joints
        .iter()
        .map(|joint| CeisJoint::new(joint, &final_sums, z, &joint_rule))
        .collect();
    Ok(CeisOutcome {
        method: "CE-IS".to_string(),
        sampler: settings.sampler.name().to_string(),
        settings: settings.clone(),
        inputs: n,
        estimate,
        rel_se,
        width,
        confidence: settings.confidence,
        interval,
        ess: ess_of(&final_sums),
        final_stage,
        target_met: final_sums.hits >= settings.min_hits && width <= settings.target_width,
        samples: stages.iter().map(|s| s.samples).sum(),
        seconds: stages.iter().map(|s| s.seconds).sum(),
        eligible_inputs,
        active_inputs,
        chosen_inputs,
        base_tilt,
        inputs_moved,
        max_inflation: max_infl,
        refit_max_inflation,
        stages,
        peak_rss_mib: None,
        joints,
        proposal: final_proposal,
        base_proposal: base.realized.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The inputs of the frozen references of the Python prototype
    /// (experiments/variance_reduction/results/rust_refs.json, from freeze_refs.py).
    const P: [f64; 10] = [0.01, 1e-4, 0.3, 0.99, 0.5, 0.0, 1.0, 2e-7, 0.999999, 0.45];

    fn assert_close(got: &[f64], want: &[f64], rel: f64) {
        assert_eq!(got.len(), want.len());
        for (m, (g, w)) in got.iter().zip(want).enumerate() {
            let scale = w.abs().max(1e-300);
            assert!(
                (g - w).abs() <= rel * scale,
                "entry {m}: got {g:e}, want {w:e}"
            );
        }
    }

    #[test]
    fn tilt_matches_the_python_prototype() {
        let want_20 = [
            0.2,
            0.002,
            0.5,
            0.7999999999999998,
            0.5,
            0.0,
            1.0,
            4e-06,
            0.9999799999999994,
            0.5,
        ];
        assert_eq!(rare_value_tilt(&P, 20.0), want_20.to_vec());
        let want_2 = [
            0.02,
            0.0002,
            0.5,
            0.98,
            0.5,
            0.0,
            1.0,
            4e-07,
            0.9999979999999999,
            0.5,
        ];
        assert_eq!(rare_value_tilt(&P, 2.0), want_2.to_vec());
        assert_eq!(rare_value_tilt(&P, 1.0), P.to_vec());
        let r_sum: f64 = P.iter().map(|&p| p.min(1.0 - p)).sum();
        let c_auto = (10.0 / r_sum).clamp(1.0, 50.0);
        assert!((c_auto - 7.8733883567703105).abs() < 1e-12);
    }

    fn q1() -> Vec<f64> {
        let hi = rare_value_tilt(&P, 25.0);
        let other = rare_value_tilt(&P, 2.0);
        (0..P.len())
            .map(|m| {
                if [0, 3, 7].contains(&m) {
                    hi[m]
                } else {
                    other[m]
                }
            })
            .collect()
    }

    #[test]
    fn proposal_terms_match_the_python_prototype() {
        let q = q1();
        assert_close(
            &q,
            &[
                0.25,
                0.0002,
                0.5,
                0.7499999999999998,
                0.5,
                0.0,
                1.0,
                4.9999999999999996e-06,
                0.9999979999999999,
                0.5,
            ],
            0.0,
        );
        let prop = Proposal::new(&P, &q, InputSampler::Sliced64).unwrap();
        // The Rust terms use the probabilities that Sliced64 realizes, within 2^-64 of p and q.
        assert_close(
            &prop.a,
            &[
                -3.4965075614664793,
                -0.6932471955622773,
                -0.8472978603872037,
                3.496507561466481,
                0.0,
                0.0,
                0.0,
                -3.218880624880681,
                0.6931481805614457,
                -0.2006706954621511,
            ],
            1e-9,
        );
        assert!((prop.c - -3.2025040373895157).abs() < 1e-12);
        assert_eq!(prop.rules[5], InputRule::Never);
        assert_eq!(prop.rules[6], InputRule::Always);
        // p = 0.5 tilts to 0.5: no term.
        assert_eq!(
            prop.rules[4],
            InputRule::from_probability(0.5, InputSampler::Sliced64)
        );
        // A proposal that excludes a value that p allows is refused.
        let mut bad = q.clone();
        bad[0] = 0.0;
        assert!(Proposal::new(&P, &bad, InputSampler::Sliced64).is_err());
    }

    #[test]
    fn refit_matches_the_python_prototype() {
        let sw = 2.5e-6;
        let sw2 = sw * sw / 1000.0;
        let f = [0.6, 0.001, 0.4, 0.995, 0.5, 0.0, 1.0, 0.3, 0.9999, 0.45];
        let mut sums = StageSums::empty(P.len());
        sums.totals.sum_w = sw;
        sums.totals.sum_w2 = sw2;
        for (m, fm) in f.iter().enumerate() {
            sums.sum_w_x[m] = fm * sw;
            sums.sum_w2_x[m] = fm * sw2;
        }
        let (q, neff) = ce_refit(&P, &q1(), &sums, &CeisSettings::default());
        assert_close(
            &q,
            &[
                0.5,
                0.0002,
                0.39975062344139656,
                0.9941666666666666,
                0.5,
                0.0,
                1.0,
                9.999999999999999e-06,
                0.9999979999999999,
                0.4499999999999999,
            ],
            1e-15,
        );
        assert_close(
            &neff,
            &[
                600.0,
                0.9999999999999999,
                400.0000000000001,
                4.999999999999926,
                500.0,
                0.0,
                0.0,
                300.0,
                0.10000000000005473,
                449.99999999999994,
            ],
            1e-12,
        );
    }

    #[test]
    fn mixture_words_and_width_match_the_python_prototype() {
        let words = allocate_words(&[0.9, 0.1], 2048).unwrap();
        assert_eq!(words, vec![117_952 / 64, 13_120 / 64]);
        let log_alpha: Vec<f64> = words.iter().map(|&w| (w as f64 / 2048.0).ln()).collect();
        assert_close(
            &log_alpha,
            &[-0.10546902848957512, -2.30160900702099],
            1e-15,
        );
        let totals = StageTotals {
            samples: 1 << 20,
            hits: 5000,
            sum_w: 3.1e-3,
            sum_w2: 2.4e-9,
        };
        assert!((estimate_of(&totals) - 2.956390380859375e-09).abs() < 1e-24);
        assert!((rel_se_of(&totals) - 0.015772964758193952).abs() < 1e-15);
        assert!((ess_of(&totals) - 4004.1666666666665).abs() < 1e-9);
        let z = CeisSettings::default().z();
        assert!((z - 2.5758293035489004).abs() < 1e-12);
        assert!((2.0 * z * rel_se_of(&totals) - 0.08125692965600016).abs() < 1e-12);
    }

    #[test]
    fn compensated_sum_keeps_small_terms() {
        assert_eq!(compensated_sum([1e16, 1.0, -1e16]), 1.0);
        assert_eq!(compensated_sum(Vec::<f64>::new()), 0.0);
    }

    #[test]
    fn stage_keys_differ_by_stage() {
        let key = [7, 9];
        let keys: Vec<_> = (0..4).map(|s| stage_key(key, s)).collect();
        for i in 0..4 {
            for j in (i + 1)..4 {
                assert_ne!(keys[i], keys[j]);
            }
        }
        assert_eq!(stage_key(key, 2), stage_key(key, 2));
    }
}
