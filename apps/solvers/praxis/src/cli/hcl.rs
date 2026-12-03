use std::fs;
use std::path::Path;

use praxis::core::fault_tree::FaultTree;
use praxis::hcl::{quantify_hcl, HclCircuitTarget, HclRequest};
use praxis::io::serializer::write_fault_tree_model;

use crate::cli::args::{Args, HclCircuit};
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
