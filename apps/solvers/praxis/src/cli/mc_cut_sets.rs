//! `--algorithm monte-carlo --analysis cutsets-only`: minimal cut sets by Monte Carlo
//! ([`praxis::mc::cut_sets`]), of a fault tree or of the circuit of an HCL request
//! (`--hcl-request` with `--hcl-circuit top`).

use std::collections::HashMap;
use std::fs;

use praxis::core::fault_tree::FaultTree;
use praxis::hcl::{HclCircuitTarget, HclRequest};
use praxis::mc::count_rule::CountRule;
use praxis::mc::cpu_engine::InputSampler;
use praxis::mc::cut_sets::{find_cut_sets, CutSetEstimation, McCutSetModel, McCutSetSettings};

use crate::cli::args::{Args, Backend, HclCircuit, Sampler, Vrt};

pub fn run_mc_cut_sets(
    cli: &Args,
    fault_tree: FaultTree,
    verbose: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    if cli.backend.is_some_and(|backend| backend != Backend::Cpu) {
        return Err("Monte Carlo cut sets run on the CPU backend only".into());
    }
    if cli.early_stop {
        return Err("Monte Carlo cut sets stop by the count rule; remove --early-stop".into());
    }
    if cli.optimize
        || cli.iterations.is_some()
        || cli.batches.is_some()
        || cli.bitpacks_per_batch.is_some()
    {
        return Err(
            "Monte Carlo cut sets take the cap of their estimation from --num-trials; remove --optimize, --iterations, --batches and --bitpacks-per-batch"
                .into(),
        );
    }
    let cut_off = cli.cut_off.ok_or(
        "Monte Carlo cut sets need --cut-off, the limit on the probability of a listed cut set",
    )?;
    let delta = cli.fail_prob.unwrap_or(0.05);
    let epsilon = cli.rel_error.unwrap_or(0.1);
    let estimation = match cli.vrt {
        Vrt::None => {
            if cli.is_stage_samples.is_some()
                || cli.is_min_samples.is_some()
                || cli.is_screen.is_some()
                || cli.is_report.is_some()
            {
                return Err(
                    "--is-stage-samples, --is-min-samples, --is-screen and --is-report apply to --vrt ce-is only"
                        .into(),
                );
            }
            let rule = match cli.stop_count {
                Some(k) => CountRule::new(k, epsilon)?,
                None => CountRule::from_requirement(epsilon, delta)?,
            };
            CutSetEstimation::Crude {
                rule,
                delta,
                cap: cli.num_trials,
            }
        }
        Vrt::CeIs => {
            if cli.is_report.is_some() {
                return Err(
                    "Monte Carlo cut sets write their CE-IS runs into their own JSON; remove --is-report"
                        .into(),
                );
            }
            CutSetEstimation::Ceis(cli.ceis_settings()?)
        }
        Vrt::Importance | Vrt::Stratified => {
            return Err("Monte Carlo cut sets take --vrt ce-is or no --vrt".into());
        }
    };
    // The crude circuits of discovery and estimation; under --vrt ce-is, --sampler chooses the
    // rule of CE-IS, and discovery draws with sliced64.
    let sampler = match (cli.sampler, cli.vrt) {
        (Sampler::Threshold32, Vrt::None) => InputSampler::Threshold32,
        (Sampler::Sparse, Vrt::None) => {
            return Err("--sampler sparse applies to --vrt ce-is only".into());
        }
        _ => InputSampler::Sliced64,
    };

    // The model: the circuit of an HCL request over the fault tree, or the fault tree alone.
    let (sampling, event_nodes) = match (cli.hcl_request.as_deref(), cli.hcl_circuit) {
        (Some(request_path), Some(HclCircuit::Top)) => {
            if cli.export_hcl_circuit.is_some() {
                return Err(
                    "--export-hcl-circuit writes the circuit only; remove --analysis cutsets-only"
                        .into(),
                );
            }
            let request = HclRequest::from_json_file(request_path)?;
            if !request.base_evidence.is_empty() {
                eprintln!(
                    "Note: the top circuit leaves out the base evidence; the cut sets and their probabilities hold without it"
                );
            }
            let circuit = request.into_circuit_with_base(
                &fault_tree,
                request_path.parent(),
                HclCircuitTarget::Top,
            )?;
            let mut nodes = HashMap::new();
            for name in fault_tree.basic_events().keys() {
                let gate = format!("EV__{name}");
                if circuit.fault_tree.gates().contains_key(&gate) {
                    nodes.insert(name.clone(), gate);
                }
            }
            if verbose {
                let stats = &circuit.stats;
                eprintln!(
                    "HCL circuit: {} gates, {} basic events ({} chain inputs over {} network nodes), {} bound events",
                    stats.gates,
                    stats.basic_events,
                    stats.chain_inputs,
                    stats.network_nodes,
                    stats.bound_events
                );
            }
            (circuit.fault_tree, nodes)
        }
        (Some(_), _) => {
            return Err(
                "Monte Carlo cut sets of an HCL request run on its top circuit: give --hcl-circuit top"
                    .into(),
            );
        }
        (None, _) => (fault_tree.clone(), HashMap::new()),
    };

    let settings = McCutSetSettings {
        cut_off,
        miss: delta,
        discovery_samples: cli.mcs_discovery_samples,
        max_sets: cli.mcs_max_sets,
        max_order: cli.limit_order.map(|order| order as usize),
        seed: cli.seed,
        threads: cli.threads,
        sampler,
        estimation,
        watch: cli.watch,
    };
    if verbose {
        eprintln!(
            "Running Monte Carlo cut sets: cut-off {cut_off}, delta {delta}, {}",
            match &settings.estimation {
                CutSetEstimation::Crude { rule, cap, .. } => format!(
                    "crude estimation with k = {} (epsilon {}) and a cap of {cap} samples",
                    rule.k(),
                    rule.epsilon()
                ),
                CutSetEstimation::Ceis(ceis) => format!(
                    "CE-IS with the {} sampler at width {} and confidence {}",
                    ceis.sampler.name(),
                    ceis.target_width,
                    ceis.confidence
                ),
            }
        );
    }
    let model = McCutSetModel {
        sampling: &sampling,
        logic: &fault_tree,
        event_nodes: &event_nodes,
    };
    let result = find_cut_sets(model, &settings)?;
    if verbose {
        let d = &result.discovery;
        eprintln!(
            "Discovery ({}): {} samples, {} failures, {} uncovered, {} masked, {} reduced, {} cut sets, stopped by {} ({:.3} s)",
            d.proposal,
            d.samples,
            d.failures,
            d.uncovered_failures,
            d.masked_failures,
            d.reduced,
            d.sets_found,
            d.stopped_by,
            d.seconds
        );
        eprintln!(
            "Estimation: {} samples ({:.3} s); top {:.6e}, union {:.6e}, residual {:.6e}; {} of {} cut sets at or above the cut-off",
            result.estimation_samples,
            result.estimation_seconds,
            result.top.estimate,
            result.union.estimate,
            result.residual.estimate,
            result.sets_above_cut_off,
            result.sets_estimated
        );
    }
    let json = serde_json::to_string_pretty(&result)?;
    if let Some(output_path) = &cli.output_file {
        fs::write(output_path, format!("{json}\n")).map_err(|error| {
            format!(
                "Failed to write the cut set file '{}': {error}",
                output_path.display()
            )
        })?;
        if verbose {
            eprintln!("Cut sets written to: {}", output_path.display());
        }
    }
    if cli.output_file.is_none() || cli.print {
        println!("{json}");
    }
    Ok(())
}
