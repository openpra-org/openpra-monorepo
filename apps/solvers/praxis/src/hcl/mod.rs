//! Hybrid Causal Logic bridge between PRAXIS BDDs and TensorBayes.
//!
//! Main's original probability API is separate from the existing branch
//! analyses used by the application addon. See README.md for the source boundary.

mod analysis;
pub(crate) use analysis::bridge_delta;
mod api;
mod bayesian;
mod binding;
mod cause_trace;
pub use cause_trace::CauseShift;
pub(crate) use cause_trace::CauseTracer;
mod circuit;
pub use circuit::{
    build_hcl_circuit, build_hcl_inference_circuit, HclCircuit, HclCircuitStats, HclCircuitTarget,
    HclInferenceCircuit, HclStateIndicator, HCL_CIRCUIT_EVIDENCE, HCL_CIRCUIT_INFERENCE_ROOT,
    HCL_CIRCUIT_JOINT,
};
mod context;
mod hazard;
mod hazard_sweep;
pub(crate) mod importance;
pub use importance::{
    EventConditional, EventImportance, MeasureSummary, SampledConditional, SampledEventImportance,
    SampledTarget, TargetConditionals,
};
mod inference;
pub use inference::{
    run_hcl_inference, run_hcl_inference_ceis, HclCountReport, HclImportanceReport,
    HclImportanceStage, HclInferenceBasis, HclInferenceCircuitSize, HclInferenceResult,
    HclInferenceSettings, HclInferenceValue, HclStateInference, HclWeightedReport,
};
mod input;
mod model;
mod numpy_statistics;
mod occurrence_bound;
pub(crate) use occurrence_bound::{occurrence_bounds, OccurrenceBounds};
pub(crate) mod ordering;
mod quantify;
mod request;
mod sample_outputs;
mod uncertainty;

pub use analysis::hcl_sampled_hazard_weights;
pub use analysis::{
    hcl_importance, hcl_importance_batch, hcl_sampled_importance_batch, HclImportance,
    HclSampledImportance, SampledScenarioImportance,
};
pub use analysis::{
    rank_hcl_cut_sets, rank_hcl_cut_sets_batch, FaultTreeRankedCutSets, HclCutSetRanking,
};
pub use analysis::{
    analyze_hcl, quantify_hcl_batch, quantify_hcl_hazard_grid_batch, HclAnalysisResult,
    HclAnalysisSettings, HclBasicEventUncertainty, HclBatchCompilationStats, HclBatchResult,
    HclCptGenerator, HclCptGeneratorSpec, HclCptRowUncertainty, HclFragilityDemand,
    HclCorrelation, HclHazardGridBatchResult, HclPgaBin, HclPgaFrequencyConversion, HclSampler,
    HclUncertaintyAdjustments, HclUncertaintySettings, HclUncertaintySummary, HclZeroContexts,
};
pub use api::quantify_hcl;
pub use bayesian::{
    query_bayesian_network, query_bayesian_network_batch, BayesianBatchResult, BayesianMarginal,
    BayesianStateProbability,
};
pub use binding::{HclBaseEvidence, HclEventBinding, HclEventBindings};
pub use hazard::{ensure_hazard_convolution_supported, sampled_hazard_convolution};
pub(crate) use hazard::{
    conditional_evidence_probabilities_for_network, prepare_hazard_evidence, resolve_evidence,
};
pub use hazard_sweep::{
    generate_hazard_sweep_scenarios, HazardDimension, HazardSweepScenario, HazardSweepSpec,
};
pub use input::{parse_xdsl, CanonicalBayesianNetwork, CanonicalBayesianVariable};
pub use model::{
    HclBindingSpec, HclBridgeStats, HclEvidenceSpec, HclJunctionTreeStats, HclModel, HclResult,
    HclSettings,
};
pub use ordering::source_fault_tree_order;
pub use quantify::HclQuantifier;
pub use request::{HclNetworkInput, HclRequest, HCL_REQUEST_VERSION};
pub use sample_outputs::{
    hazard_exceedance, HclDistributionFit, HclExceedancePoint, HclFitCandidate, HclFitFamily,
    HclHazardExceedancePoint, HclHistogram, HclQuantity, HclRejectedFit,
};
pub use uncertainty::validate_hcl_uncertainty_settings;
pub(crate) use uncertainty::PreparedHclUncertainty;

#[cfg(test)]
mod summary_source_tests;

#[cfg(test)]
mod hazard_source_tests;

#[cfg(test)]
mod exact_enumeration_tests;
