use std::fs;
use std::path::Path;

use praxis::core::fault_tree::FaultTree;
use praxis::hcl::{
    quantify_hcl, run_hcl_inference, run_hcl_inference_ceis, HclCircuitTarget,
    HclInferenceSettings, HclRequest,
};
use praxis::io::serializer::write_fault_tree_model;
use praxis::mc::count_rule::CountRule;
use praxis::mc::cpu_engine::InputSampler;

use crate::cli::args::{Algorithm, Args, Backend, HclCircuit, Sampler, Vrt};
use crate::cli::output::writer_vec;

/// Writes an HCL request and the fault tree as one circuit over independent
/// basic events. Returns `None` when `--export-hcl-circuit` wrote the circuit
/// to a file, so that the run ends there.
pub fn hcl_circuit_from_request(
    cli: &Args,
    fault_tree: FaultTree,
    request_path: &Path,
    target: HclCircuit,
    verbose: bool,
) -> Result<Option<FaultTree>, Box<dyn std::error::Error>> {
    if verbose {
        eprintln!(
            "Loading HCL request for a circuit: {}",
            request_path.display()
        );
    }
    let request = HclRequest::from_json_file(request_path)?;
    let has_evidence = !request.base_evidence.is_empty();
    let target = match target {
        HclCircuit::Top => HclCircuitTarget::Top,
        HclCircuit::Joint => HclCircuitTarget::Joint,
        HclCircuit::Evidence => HclCircuitTarget::Evidence,
        HclCircuit::Inference => {
            return Err("the inference circuit runs through run_hcl_inference_request".into())
        }
    };
    let circuit = request.into_circuit_with_base(&fault_tree, request_path.parent(), target)?;
    if target == HclCircuitTarget::Top && has_evidence {
        eprintln!(
            "Note: the top circuit leaves out the base evidence; P(top | evidence) = P(joint) / P(evidence)"
        );
    }
    if verbose {
        let stats = &circuit.stats;
        eprintln!(
            "HCL circuit '{}': {} gates, {} basic events ({} chain inputs over {} network nodes), {} network gates, {} bound events",
            circuit.fault_tree.top_event(),
            stats.gates,
            stats.basic_events,
            stats.chain_inputs,
            stats.network_nodes,
            stats.network_gates,
            stats.bound_events
        );
    }
    if let Some(path) = cli.export_hcl_circuit.as_deref() {
        let mut writer = writer_vec();
        write_fault_tree_model(&mut writer, &circuit.fault_tree)?;
        let mut xml = writer.into_inner();
        xml.push(b'\n');
        fs::write(path, xml).map_err(|error| {
            format!(
                "Failed to write HCL circuit file '{}': {error}",
                path.display()
            )
        })?;
        if verbose {
            eprintln!("HCL circuit written to: {}", path.display());
        }
        return Ok(None);
    }
    Ok(Some(circuit.fault_tree))
}

/// Writes an HCL request and the fault tree as one inference circuit and samples it once with
/// the count rule; see [`praxis::hcl::run_hcl_inference`]. With `--export-hcl-circuit` it
/// writes the circuit and ends there.
pub fn run_hcl_inference_request(
    cli: &Args,
    fault_tree: FaultTree,
    request_path: &Path,
    verbose: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    if verbose {
        eprintln!(
            "Loading HCL request for an inference circuit: {}",
            request_path.display()
        );
    }
    let request = HclRequest::from_json_file(request_path)?;
    let inference = request.into_inference_circuit_with_base(&fault_tree, request_path.parent())?;
    if verbose {
        let stats = &inference.circuit.stats;
        eprintln!(
            "HCL inference circuit: {} gates, {} basic events ({} chain inputs over {} network nodes), {} states, base evidence {}",
            stats.gates,
            stats.basic_events,
            stats.chain_inputs,
            stats.network_nodes,
            inference.states.len(),
            if inference.evidence.is_some() { "yes" } else { "no" }
        );
    }
    if let Some(path) = cli.export_hcl_circuit.as_deref() {
        let mut writer = writer_vec();
        write_fault_tree_model(&mut writer, &inference.circuit.fault_tree)?;
        let mut xml = writer.into_inner();
        xml.push(b'\n');
        fs::write(path, xml).map_err(|error| {
            format!(
                "Failed to write HCL circuit file '{}': {error}",
                path.display()
            )
        })?;
        if verbose {
            eprintln!("HCL inference circuit written to: {}", path.display());
        }
        return Ok(());
    }

    if cli.algorithm != Algorithm::MonteCarlo {
        return Err("--hcl-circuit inference runs with --algorithm monte-carlo only".into());
    }
    if cli.backend.is_some_and(|backend| backend != Backend::Cpu) {
        return Err("--hcl-circuit inference runs on the CPU backend only".into());
    }
    let ceis = match cli.vrt {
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
            None
        }
        Vrt::CeIs => {
            if cli.is_report.is_some() {
                return Err(
                    "--hcl-circuit inference writes its CE-IS run into its own JSON; remove --is-report"
                        .into(),
                );
            }
            Some(cli.ceis_settings()?)
        }
        Vrt::Importance | Vrt::Stratified => {
            return Err("--hcl-circuit inference takes --vrt ce-is only".into());
        }
    };
    if cli.early_stop {
        return Err("--hcl-circuit inference stops by the count rule; remove --early-stop".into());
    }
    if cli.optimize
        || cli.iterations.is_some()
        || cli.batches.is_some()
        || cli.bitpacks_per_batch.is_some()
    {
        return Err(
            "--hcl-circuit inference takes its cap from --num-trials; remove --optimize, --iterations, --batches and --bitpacks-per-batch"
                .into(),
        );
    }
    // With --vrt ce-is, --sampler chooses the rule of CE-IS, and the counts of the network
    // states draw with sliced64.
    let sampler = match (cli.sampler, ceis.is_some()) {
        (_, true) => InputSampler::Sliced64,
        (Sampler::Threshold32, false) => InputSampler::Threshold32,
        (Sampler::Sliced64 | Sampler::Auto, false) => InputSampler::Sliced64,
        (Sampler::Sparse, false) => {
            return Err("--sampler sparse applies to --vrt ce-is only".into());
        }
    };
    let epsilon = cli.rel_error.unwrap_or(0.1);
    let delta = cli.fail_prob.unwrap_or(0.05);
    let rule = match cli.stop_count {
        Some(k) => CountRule::new(k, epsilon)?,
        None => CountRule::from_requirement(epsilon, delta)?,
    };
    let settings = HclInferenceSettings {
        rule,
        delta,
        seed: cli.seed,
        cap: cli.num_trials,
        threads: cli.threads,
        sampler,
        watch: cli.watch,
    };
    if verbose {
        eprintln!(
            "Running one-run inference: k = {}, epsilon = {epsilon}, delta = {delta}, cap {} trials, sampler {}{}",
            rule.k(),
            cli.num_trials,
            sampler.name(),
            ceis.as_ref().map_or(String::new(), |ceis| format!(
                ", CE-IS for the top event and its joints with the {} sampler at width {} and confidence {}",
                ceis.sampler.name(),
                ceis.target_width,
                ceis.confidence
            ))
        );
    }
    let result = match &ceis {
        None => run_hcl_inference(&inference, &settings)?,
        Some(ceis) => run_hcl_inference_ceis(&inference, &settings, ceis)?,
    };
    if verbose {
        eprintln!(
            "Inference: {} samples in {:.3} s, stopped by {}",
            result.samples, result.seconds, result.stopped_by
        );
        if let Some(is) = &result.importance {
            eprintln!(
                "CE-IS: {} samples in {:.3} s, final stage {}, target met {}, joints met {} of {}",
                is.samples,
                is.seconds,
                is.final_stage,
                is.target.target_met,
                is.joints_met,
                is.joints
            );
        }
    }
    let json = serde_json::to_string_pretty(&result)?;
    if let Some(output_path) = &cli.output_file {
        fs::write(output_path, format!("{json}\n")).map_err(|error| {
            format!(
                "Failed to write HCL inference file '{}': {error}",
                output_path.display()
            )
        })?;
        if verbose {
            eprintln!("HCL inference written to: {}", output_path.display());
        }
    }
    if cli.output_file.is_none() || cli.print {
        println!("{json}");
    }
    Ok(())
}

pub fn run_hcl_request(
    cli: &Args,
    fault_tree: FaultTree,
    request_path: &Path,
    verbose: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    if verbose {
        eprintln!("Loading HCL request: {}", request_path.display());
    }
    let request = HclRequest::from_json_file(request_path)?;
    let base_directory = request_path.parent();
    let (model, settings) = request.into_model_with_base(fault_tree, base_directory)?;
    let result = quantify_hcl(&model, &settings)?;
    let json = result.to_json_pretty()?;

    if let Some(output_path) = &cli.output_file {
        fs::write(output_path, format!("{json}\n")).map_err(|error| {
            format!(
                "Failed to write HCL output file '{}': {error}",
                output_path.display()
            )
        })?;
        if verbose {
            eprintln!("HCL results written to: {}", output_path.display());
        }
    }
    if cli.output_file.is_none() || cli.print {
        println!("{json}");
    }
    Ok(())
}
