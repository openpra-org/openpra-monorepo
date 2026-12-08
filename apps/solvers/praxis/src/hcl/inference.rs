//! Forward and backward values of every network state from one Monte Carlo run.
//!
//! The circuit of [`build_hcl_inference_circuit`](crate::hcl::build_hcl_inference_circuit)
//! keeps the top event, the base evidence `E` and the indicator of every state `s` of every
//! network node `V` under one root. One stream of samples feeds the counts `[E]`,
//! `[top AND E]`, and for each state `[V = s AND E]` and `[top AND V = s AND E]`; without base
//! evidence `E` is always true and `[E]` is left out. Each count follows the count rule on its
//! own: the sample of its `k`-th occurrence gives its estimate. Then
//!
//! ```text
//! P(top | E)         = [top AND E] / [E]
//! P(V = s | E)       = [V = s AND E] / [E]
//! P(top | V = s, E)  = [top AND V = s AND E] / [V = s AND E]   (forward)
//! P(V = s | top, E)  = [top AND V = s AND E] / [top AND E]     (backward)
//! ```
//!
//! A value whose counts all came to `k` is the ratio `r` of their estimates. Each estimate
//! lies within the relative error `eps` of its probability with confidence `c*(k)`, so the
//! interval `[r b/a, r a/b]` holds the value with confidence at least `1 - 2 (1 - c*(k))` by
//! the union bound (`a = 1/(1 - eps)`, `b = 1/(1 + eps)`). A value with one count holds
//! `[b r, a r]` with `c*(k)`.
//!
//! When the cap ends the run first, a value whose numerator stayed below `k` is the ratio
//! `c_num / c_den` of the hits of the whole run, with `c_den` the number of samples for a value
//! with one count. The run has the fixed length of its cap, the numerator event lies inside
//! the denominator event, and the samples are independent, so given `c_den` the numerator
//! count is binomial with the value as its probability. The Clopper-Pearson interval at
//! `1 - delta` then holds the value exactly, a count of zero included.
//!
//! The forward and backward values of one run are the logic sampling of Henrion (1988) read
//! with the count rule.
//!
//! [`run_hcl_inference_ceis`] estimates the counts that hold the top event with cross-entropy
//! importance sampling ([`crate::mc::ceis`]) in place of the count rule: one CE-IS run fits its
//! proposal to `[top AND E]`, and its final stage sums the weights of every joint
//! `[top AND V = s AND E]` from the same samples. The counts without the top event, `[E]` and
//! `[V = s AND E]`, keep the count rule on a stream of their own. Then the backward value is
//! the share of the joint in the weights of the hits, with the normal interval of the delta
//! method, and a value over a count of the crude stream divides the normal interval of its
//! numerator by the interval of the count, with the confidence of the union bound.

use std::time::Instant;

use serde::Serialize;

use crate::hcl::{HclEvidenceSpec, HclInferenceCircuit};
use crate::mc::ceis::{CeisOutcome, CeisSettings};
use crate::mc::count_rule::CountRule;
use crate::mc::cpu_engine::{EngineSettings, InputSampler};
use crate::mc::dpmc::{CountItem, CountsRunOutcome, DpMonteCarloAnalysis};
use crate::mc::stats::clopper_pearson_interval;
use crate::{PraxisError, Result};

/// Settings of a one-run inference.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HclInferenceSettings {
    /// The count rule of every count.
    pub rule: CountRule,
    /// `1 - delta` is the confidence of the exact interval of a value whose numerator stayed
    /// below `k` when the cap ended the run.
    pub delta: f64,
    pub seed: u64,
    /// The trials of the run, which cap its samples.
    pub cap: u64,
    /// CPU threads; 0 takes every available core.
    pub threads: usize,
    pub sampler: InputSampler,
    /// Show a progress bar.
    pub watch: bool,
}

/// How the run found a value.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HclInferenceBasis {
    /// Every count of the value came to `k`; the interval follows from the count rule.
    CountRule,
    /// The cap ended the run before the numerator came to `k`; the value is the ratio of the
    /// hits of the whole run, with the exact binomial interval.
    FixedN,
    /// No sample satisfied the condition of the value.
    NoSample,
    /// The value comes from the weighted samples of CE-IS: the normal interval of the weighted
    /// estimate, divided by the interval of a count of the crude stream when the value has one.
    ImportanceSampling,
    /// No weighted sample of the final CE-IS stage held the numerator: the estimate is 0, and
    /// the run gives no upper limit.
    NoHits,
}

/// A probability that the run estimates, with its interval.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclInferenceValue {
    pub value: Option<f64>,
    pub lower: Option<f64>,
    pub upper: Option<f64>,
    pub basis: HclInferenceBasis,
    /// The confidence with which `[lower, upper]` holds the probability.
    pub confidence: f64,
}

/// One count of the run.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclCountReport {
    /// Occurrences over all the samples of the run.
    pub hits: u64,
    /// The sample, counted from 1, of the `k`-th occurrence, if it came.
    pub tau_k: Option<u64>,
    /// `ell*/(tau_k + 1)`, if the `k`-th occurrence came.
    pub estimate: Option<f64>,
    pub lower: Option<f64>,
    pub upper: Option<f64>,
}

/// A probability that the final stage of CE-IS estimates from its weighted samples.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclWeightedReport {
    /// Weighted samples of the final stage that hold the event.
    pub hits: u64,
    /// `sum(w [event])/n`.
    pub estimate: f64,
    pub rel_se: f64,
    /// The normal interval at the confidence of CE-IS; none without hits.
    pub lower: Option<f64>,
    pub upper: Option<f64>,
    /// Whether the estimate meets the stop rule of CE-IS: the hits and the target width.
    pub target_met: bool,
}

/// The values of one state `s` of one network node `V`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclStateInference {
    pub node: String,
    pub state: String,
    /// `P(V = s | E)`.
    pub prior: HclInferenceValue,
    /// `P(top | V = s, E)`: forward inference.
    pub forward: HclInferenceValue,
    /// `P(V = s | top, E)`: backward inference.
    pub backward: HclInferenceValue,
    /// Count `[V = s AND E]`.
    pub state_count: HclCountReport,
    /// Count `[top AND V = s AND E]` of the count rule.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub joint_count: Option<HclCountReport>,
    /// `P(top AND V = s AND E)` from CE-IS.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub joint_weighted: Option<HclWeightedReport>,
}

/// One stage of the CE-IS run of an inference.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclImportanceStage {
    pub stage: u8,
    pub samples: u64,
    pub hits: u64,
    pub estimate: f64,
    pub rel_se: f64,
    pub width: f64,
    pub seconds: f64,
}

/// The CE-IS run of an inference: its settings, its stages and the target `[top AND E]`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclImportanceReport {
    pub sampler: String,
    /// The relative width `(U - L)/p` of the normal interval that stops Stages 2 and 3.
    pub target_width: f64,
    pub confidence: f64,
    /// Whether Stages 2 and 3 waited for every joint as well as the target.
    pub joint_stop: bool,
    pub final_stage: u8,
    /// `P(top AND E)`.
    pub target: HclWeightedReport,
    /// The joints that meet the stop rule, of all the joints.
    pub joints_met: usize,
    pub joints: usize,
    pub samples: u64,
    pub seconds: f64,
    pub ess: f64,
    pub eligible_inputs: Option<usize>,
    pub active_inputs: Option<usize>,
    pub chosen_inputs: usize,
    pub base_tilt: f64,
    pub stages: Vec<HclImportanceStage>,
}

/// Sizes of the circuit that the run sampled.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct HclInferenceCircuitSize {
    /// Basic events, chain inputs included.
    pub inputs: usize,
    pub gates: usize,
    pub network_nodes: usize,
    pub chain_inputs: usize,
}

/// The result of a one-run inference.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HclInferenceResult {
    pub method: String,
    pub sampler: String,
    pub seed: u64,
    pub threads: usize,
    pub epsilon: f64,
    pub delta: f64,
    pub k: u64,
    /// `c*(k)`: the confidence of a value with one count.
    pub count_confidence: f64,
    /// `1 - 2 (1 - c*(k))`: the confidence of a ratio of two counts.
    pub ratio_confidence: f64,
    /// Whether the shifted estimator keeps `c*(k)` for every probability.
    pub guarantee_holds: bool,
    pub cap: u64,
    pub samples: u64,
    /// `every count at k` or `sample cap`.
    pub stopped_by: String,
    pub seconds: f64,
    pub peak_rss_mib: Option<f64>,
    pub circuit: HclInferenceCircuitSize,
    pub base_evidence: Vec<HclEvidenceSpec>,
    /// `P(top | E)`, the probability of the HCL request.
    pub probability: HclInferenceValue,
    /// Count `[top AND E]` of the count rule.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top_count: Option<HclCountReport>,
    /// Count `[E]`, when the base evidence is not empty.
    pub evidence_count: Option<HclCountReport>,
    pub states: Vec<HclStateInference>,
    /// The CE-IS run, when CE-IS estimates the counts that hold the top event.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub importance: Option<HclImportanceReport>,
}

/// Samples the inference circuit once on the CPU and gives `P(top | E)` and, for every state
/// of every network node, `P(V = s | E)`, `P(top | V = s, E)` and `P(V = s | top, E)`.
pub fn run_hcl_inference(
    circuit: &HclInferenceCircuit,
    settings: &HclInferenceSettings,
) -> Result<HclInferenceResult> {
    if !(settings.delta.is_finite() && settings.delta > 0.0 && settings.delta < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The failure probability must lie in (0, 1) (got {})",
            settings.delta
        )));
    }
    let cap = usize::try_from(settings.cap).map_err(|_| {
        PraxisError::Settings(format!("The cap of {} trials is too large", settings.cap))
    })?;

    let given = |mut names: Vec<String>| {
        if let Some(evidence) = &circuit.evidence {
            names.push(evidence.clone());
        }
        names
    };
    let mut counts: Vec<Vec<String>> = Vec::with_capacity(2 + 2 * circuit.states.len());
    if let Some(evidence) = &circuit.evidence {
        counts.push(vec![evidence.clone()]);
    }
    counts.push(given(vec![circuit.top.clone()]));
    for state in &circuit.states {
        counts.push(given(vec![state.gate.clone()]));
        counts.push(given(vec![circuit.top.clone(), state.gate.clone()]));
    }

    let analysis =
        DpMonteCarloAnalysis::new(&circuit.circuit.fault_tree, Some(settings.seed), cap)?
            .with_sampler(settings.sampler)
            .with_threads(settings.threads);
    let start = Instant::now();
    let outcome = analysis.run_cpu_count_rule_many(settings.rule, &counts, settings.watch)?;
    let seconds = start.elapsed().as_secs_f64();

    let values = Values {
        outcome: &outcome,
        delta: settings.delta,
    };
    let mut items = outcome.counts.iter();
    let mut next = || {
        items
            .next()
            .ok_or_else(|| PraxisError::Logic("The run returned too few counts".to_string()))
    };
    let evidence = match circuit.evidence {
        Some(_) => Some(next()?),
        None => None,
    };
    let top = next()?;
    let mut states = Vec::with_capacity(circuit.states.len());
    for state in &circuit.states {
        let state_count = next()?;
        let joint_count = next()?;
        states.push(HclStateInference {
            node: state.node.clone(),
            state: state.state.clone(),
            prior: values.of(state_count, evidence)?,
            forward: values.of(joint_count, Some(state_count))?,
            backward: values.of(joint_count, Some(top))?,
            state_count: report(state_count),
            joint_count: Some(report(joint_count)),
            joint_weighted: None,
        });
    }

    let stats = &circuit.circuit.stats;
    Ok(HclInferenceResult {
        method: "DPMC count rule, one run".to_string(),
        sampler: settings.sampler.name().to_string(),
        seed: settings.seed,
        threads: EngineSettings::with_threads(settings.threads).threads,
        epsilon: settings.rule.epsilon(),
        delta: settings.delta,
        k: settings.rule.k(),
        count_confidence: outcome.confidence,
        ratio_confidence: 1.0 - 2.0 * (1.0 - outcome.confidence),
        guarantee_holds: outcome.guarantee_holds,
        cap: outcome.cap,
        samples: outcome.samples,
        stopped_by: if outcome.every_count_at_k() {
            "every count at k"
        } else {
            "sample cap"
        }
        .to_string(),
        seconds,
        peak_rss_mib: outcome.peak_rss_mib,
        circuit: HclInferenceCircuitSize {
            inputs: stats.basic_events,
            gates: stats.gates,
            network_nodes: stats.network_nodes,
            chain_inputs: stats.chain_inputs,
        },
        base_evidence: circuit.base_evidence.clone(),
        probability: values.of(top, evidence)?,
        top_count: Some(report(top)),
        evidence_count: evidence.map(report),
        states,
        importance: None,
    })
}

/// Gives the values of [`run_hcl_inference`] with CE-IS for the counts that hold the top
/// event: one CE-IS run with the settings `ceis` fits its proposal to `[top AND E]` and
/// estimates every joint `[top AND V = s AND E]` from its final stage, and waits for every
/// joint before it stops, within the samples of its stages. The counts `[E]` and
/// `[V = s AND E]` keep the count rule of `settings` on a stream of their own, with the
/// sampler of `settings`; the sampler of CE-IS is that of `ceis`.
///
/// - `P(top | E)` and the forward value `P(top | V = s, E)` divide a weighted estimate by a
///   count: the interval divides the normal interval of the estimate by the interval of the
///   count, and holds with the confidence `1 - (1 - c_IS) - (1 - c_count)` by the union bound,
///   where `c_count` is `c*(k)`, or `1 - delta` for a count that the cap stopped. Without base
///   evidence `P(top)` is the weighted estimate with its normal interval at `c_IS`.
/// - The backward value `P(V = s | top, E)` is the share of the joint in the weights of the
///   hits, with the normal interval of the delta method at `c_IS`.
/// - The prior `P(V = s | E)` is the value of [`run_hcl_inference`].
///
/// The normal intervals of CE-IS hold their confidence as the samples grow; a joint that no
/// weighted sample holds has the estimate 0 and no upper limit.
pub fn run_hcl_inference_ceis(
    circuit: &HclInferenceCircuit,
    settings: &HclInferenceSettings,
    ceis: &CeisSettings,
) -> Result<HclInferenceResult> {
    if !(settings.delta.is_finite() && settings.delta > 0.0 && settings.delta < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The failure probability must lie in (0, 1) (got {})",
            settings.delta
        )));
    }
    let cap = usize::try_from(settings.cap).map_err(|_| {
        PraxisError::Settings(format!("The cap of {} trials is too large", settings.cap))
    })?;

    let given = |mut names: Vec<String>| {
        if let Some(evidence) = &circuit.evidence {
            names.push(evidence.clone());
        }
        names
    };
    let mut counts: Vec<Vec<String>> = Vec::with_capacity(1 + circuit.states.len());
    if let Some(evidence) = &circuit.evidence {
        counts.push(vec![evidence.clone()]);
    }
    for state in &circuit.states {
        counts.push(given(vec![state.gate.clone()]));
    }
    let target = given(vec![circuit.top.clone()]);
    let joints: Vec<Vec<String>> = circuit
        .states
        .iter()
        .map(|state| vec![state.gate.clone()])
        .collect();

    let analysis =
        DpMonteCarloAnalysis::new(&circuit.circuit.fault_tree, Some(settings.seed), cap)?
            .with_sampler(settings.sampler)
            .with_threads(settings.threads);
    let start = Instant::now();
    let crude = if counts.is_empty() {
        None
    } else {
        Some(analysis.run_cpu_count_rule_many(settings.rule, &counts, settings.watch)?)
    };
    let is = analysis.run_cpu_ceis_events(ceis, &target, &joints, true, settings.watch)?;
    let seconds = start.elapsed().as_secs_f64();
    if is.joints.len() != circuit.states.len() {
        return Err(PraxisError::Logic(format!(
            "CE-IS returned {} joints for {} states",
            is.joints.len(),
            circuit.states.len()
        )));
    }

    let rule = settings.rule;
    let count_confidence = rule.confidence()?;
    let empty = CountsRunOutcome {
        rule,
        confidence: count_confidence,
        guarantee_holds: rule.shift_guarantee_holds(),
        cap: settings.cap,
        samples: 0,
        counts: Vec::new(),
        peak_rss_mib: None,
    };
    let outcome = crude.as_ref().unwrap_or(&empty);
    let values = Values {
        outcome,
        delta: settings.delta,
    };
    let mut items = outcome.counts.iter();
    let mut next = || {
        items
            .next()
            .ok_or_else(|| PraxisError::Logic("The run returned too few counts".to_string()))
    };
    let evidence = match circuit.evidence {
        Some(_) => Some(next()?),
        None => None,
    };
    let target_estimate = Weighted {
        hits: is.stages.last().map_or(0, |stage| stage.hits),
        estimate: is.estimate,
        interval: is.interval,
    };
    let probability = match evidence {
        Some(evidence) => values.weighted_over(&target_estimate, evidence, is.confidence)?,
        None => target_estimate.value(is.confidence),
    };
    let mut states = Vec::with_capacity(circuit.states.len());
    for (state, joint) in circuit.states.iter().zip(&is.joints) {
        let state_count = next()?;
        let joint_estimate = Weighted {
            hits: joint.hits,
            estimate: joint.estimate,
            interval: joint.interval,
        };
        let share = Weighted {
            hits: joint.hits,
            estimate: joint.share,
            interval: joint.share_interval,
        };
        states.push(HclStateInference {
            node: state.node.clone(),
            state: state.state.clone(),
            prior: values.of(state_count, evidence)?,
            forward: values.weighted_over(&joint_estimate, state_count, is.confidence)?,
            backward: share.value(is.confidence),
            state_count: report(state_count),
            joint_count: None,
            joint_weighted: Some(HclWeightedReport {
                hits: joint.hits,
                estimate: joint.estimate,
                rel_se: joint.rel_se,
                lower: joint.interval.map(|(lower, _)| lower),
                upper: joint.interval.map(|(_, upper)| upper),
                target_met: joint.target_met,
            }),
        });
    }

    let stats = &circuit.circuit.stats;
    let peak_rss_mib = [outcome.peak_rss_mib, is.peak_rss_mib]
        .into_iter()
        .flatten()
        .reduce(f64::max);
    Ok(HclInferenceResult {
        method: "CE-IS for the top event and its joints, DPMC count rule for the network states"
            .to_string(),
        sampler: settings.sampler.name().to_string(),
        seed: settings.seed,
        threads: EngineSettings::with_threads(settings.threads).threads,
        epsilon: rule.epsilon(),
        delta: settings.delta,
        k: rule.k(),
        count_confidence,
        ratio_confidence: 1.0 - 2.0 * (1.0 - count_confidence),
        guarantee_holds: rule.shift_guarantee_holds(),
        cap: settings.cap,
        samples: outcome.samples,
        stopped_by: if crude.is_none() {
            "no counts"
        } else if outcome.every_count_at_k() {
            "every count at k"
        } else {
            "sample cap"
        }
        .to_string(),
        seconds,
        peak_rss_mib,
        circuit: HclInferenceCircuitSize {
            inputs: stats.basic_events,
            gates: stats.gates,
            network_nodes: stats.network_nodes,
            chain_inputs: stats.chain_inputs,
        },
        base_evidence: circuit.base_evidence.clone(),
        probability,
        top_count: None,
        evidence_count: evidence.map(report),
        states,
        importance: Some(importance_report(&is)),
    })
}

/// The summary of a CE-IS run for the inference report.
fn importance_report(is: &CeisOutcome) -> HclImportanceReport {
    HclImportanceReport {
        sampler: is.sampler.clone(),
        target_width: is.settings.target_width,
        confidence: is.confidence,
        joint_stop: true,
        final_stage: is.final_stage,
        target: HclWeightedReport {
            hits: is.stages.last().map_or(0, |stage| stage.hits),
            estimate: is.estimate,
            rel_se: is.rel_se,
            lower: is.interval.map(|(lower, _)| lower),
            upper: is.interval.map(|(_, upper)| upper),
            target_met: is.target_met,
        },
        joints_met: is.joints.iter().filter(|joint| joint.target_met).count(),
        joints: is.joints.len(),
        samples: is.samples,
        seconds: is.seconds,
        ess: is.ess,
        eligible_inputs: is.eligible_inputs,
        active_inputs: is.active_inputs,
        chosen_inputs: is.chosen_inputs.len(),
        base_tilt: is.base_tilt,
        stages: is
            .stages
            .iter()
            .map(|stage| HclImportanceStage {
                stage: stage.stage,
                samples: stage.samples,
                hits: stage.hits,
                estimate: stage.estimate,
                rel_se: stage.rel_se,
                width: stage.width,
                seconds: stage.seconds,
            })
            .collect(),
    }
}

/// A weighted estimate of the final CE-IS stage with its normal interval.
struct Weighted {
    hits: u64,
    estimate: f64,
    interval: Option<(f64, f64)>,
}

impl Weighted {
    /// The estimate as a value, with its normal interval at the confidence of CE-IS.
    fn value(&self, confidence: f64) -> HclInferenceValue {
        match (self.hits, self.interval) {
            (0, _) | (_, None) => no_hits(confidence),
            (_, Some((lower, upper))) => HclInferenceValue {
                value: Some(self.estimate),
                lower: Some(lower),
                upper: Some(upper),
                basis: HclInferenceBasis::ImportanceSampling,
                confidence,
            },
        }
    }
}

/// The value of a numerator that no weighted sample held.
fn no_hits(confidence: f64) -> HclInferenceValue {
    HclInferenceValue {
        value: Some(0.0),
        lower: Some(0.0),
        upper: None,
        basis: HclInferenceBasis::NoHits,
        confidence,
    }
}

/// The values of one run.
struct Values<'a> {
    outcome: &'a CountsRunOutcome,
    delta: f64,
}

impl Values<'_> {
    /// `P(num | den)`, or `P(num)` over all samples when `den` is `None`. The numerator event
    /// lies inside the denominator event.
    fn of(&self, num: &CountItem, den: Option<&CountItem>) -> Result<HclInferenceValue> {
        let rule = self.outcome.rule;
        let c_star = self.outcome.confidence;
        let estimates = match den {
            None => num.estimate.map(|e| (e, 1.0)),
            Some(den) => num.estimate.zip(den.estimate),
        };
        if let Some((e_num, e_den)) = estimates {
            let r = e_num / e_den;
            let (lower, upper, confidence) = match den {
                None => (rule.b() * r, rule.a() * r, c_star),
                Some(_) => (
                    r * rule.b() / rule.a(),
                    r * rule.a() / rule.b(),
                    1.0 - 2.0 * (1.0 - c_star),
                ),
            };
            return Ok(HclInferenceValue {
                value: Some(r),
                lower: Some(lower),
                upper: Some(upper),
                basis: HclInferenceBasis::CountRule,
                confidence,
            });
        }
        if self.outcome.every_count_at_k() {
            return Err(PraxisError::Logic(
                "A count without its k-th occurrence in a run that every count finished"
                    .to_string(),
            ));
        }
        let trials = den.map_or(self.outcome.samples, |den| den.hits);
        if trials == 0 {
            return Ok(HclInferenceValue {
                value: None,
                lower: None,
                upper: None,
                basis: HclInferenceBasis::NoSample,
                confidence: 1.0 - self.delta,
            });
        }
        let (lower, upper) = clopper_pearson_interval(num.hits, trials, 1.0 - self.delta)
            .ok_or_else(|| {
                PraxisError::Logic(format!(
                    "No exact interval for {} hits in {trials} trials",
                    num.hits
                ))
            })?;
        Ok(HclInferenceValue {
            value: Some(num.hits as f64 / trials as f64),
            lower: Some(lower),
            upper: Some(upper),
            basis: HclInferenceBasis::FixedN,
            confidence: 1.0 - self.delta,
        })
    }

    /// `P(num) / P(den)` for the weighted estimate `num` of CE-IS, whose normal interval holds
    /// with `c_is`, and the count `den` of the crude stream. The interval divides the limits of
    /// `num` by those of `den`, so it holds with the confidence of the union bound.
    fn weighted_over(
        &self,
        num: &Weighted,
        den: &CountItem,
        c_is: f64,
    ) -> Result<HclInferenceValue> {
        let rule = self.outcome.rule;
        let (e_den, l_den, u_den, c_den) = match den.estimate {
            Some(e) => (e, rule.b() * e, rule.a() * e, self.outcome.confidence),
            None => {
                if self.outcome.every_count_at_k() {
                    return Err(PraxisError::Logic(
                        "A count without its k-th occurrence in a run that every count finished"
                            .to_string(),
                    ));
                }
                let trials = self.outcome.samples;
                if den.hits == 0 || trials == 0 {
                    return Ok(HclInferenceValue {
                        value: None,
                        lower: None,
                        upper: None,
                        basis: HclInferenceBasis::NoSample,
                        confidence: 1.0 - self.delta,
                    });
                }
                let (lower, upper) = clopper_pearson_interval(den.hits, trials, 1.0 - self.delta)
                    .ok_or_else(|| {
                    PraxisError::Logic(format!(
                        "No exact interval for {} hits in {trials} trials",
                        den.hits
                    ))
                })?;
                (
                    den.hits as f64 / trials as f64,
                    lower,
                    upper,
                    1.0 - self.delta,
                )
            }
        };
        let confidence = 1.0 - (1.0 - c_is) - (1.0 - c_den);
        Ok(match (num.hits, num.interval) {
            (0, _) | (_, None) => no_hits(confidence),
            (_, Some((lower, upper))) => HclInferenceValue {
                value: Some(num.estimate / e_den),
                lower: Some(lower / u_den),
                upper: (l_den > 0.0).then(|| upper / l_den),
                basis: HclInferenceBasis::ImportanceSampling,
                confidence,
            },
        })
    }
}

fn report(item: &CountItem) -> HclCountReport {
    HclCountReport {
        hits: item.hits,
        tau_k: item.tau_k,
        estimate: item.estimate,
        lower: item.interval.map(|(lower, _)| lower),
        upper: item.interval.map(|(_, upper)| upper),
    }
}
