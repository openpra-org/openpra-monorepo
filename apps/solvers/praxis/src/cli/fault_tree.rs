use crate::cli::args::{
    Algorithm, Analysis, Approximation, Args, Backend, Sampler as CliSampler, Vrt as CliVrt,
};
use crate::cli::metadata::{
    display_zbdd_metadata, prompt_for_limits_with_defaults, ZbddSequenceMetadata,
};
use crate::cli::optimize::{
    estimate_fault_tree_nodes, optimize_run_params_for_cpu, optimize_run_params_for_cuda,
};
use praxis::algorithms::bdd_engine::Bdd as BddEngine;
use praxis::algorithms::build::{BuildOptions, VariableOrder};
use praxis::algorithms::direct_zbdd::{
    build_zbdd_direct_from_pdag_with_order, enumerate_named_cut_sets,
};
use praxis::algorithms::mocus::{CutSet, Mocus};
use praxis::algorithms::noncoherent_mocus::NonCoherentMocus;
use praxis::algorithms::pdag::{NodeIndex, Pdag};
use praxis::algorithms::zbdd_engine::ZbddEngine;
use praxis::mc::ceis::CeisOutcome;
use praxis::mc::core::{ConvergenceSettings, CountRuleReport, SamplerReport, VrtMode, VrtSettings};
use praxis::mc::count_rule::CountRule;
use praxis::mc::cpu_engine::InputSampler;
use praxis::mc::plan::{choose_run_params_for_num_trials, RunParams};
use praxis::mc::DpMonteCarloAnalysis;

#[cfg(feature = "cuda")]
use cubecl_cuda::CudaRuntime;

#[cfg(feature = "wgpu")]
use cubecl_wgpu::WgpuRuntime;

pub struct FaultTreePreState {
    pub fault_tree: praxis::core::fault_tree::FaultTree,
    pub result: praxis::analysis::fault_tree::AnalysisResult,
    pub computed_cut_sets: Option<Vec<CutSet>>,
}

pub struct FaultTreeOutputs {
    pub fault_tree: praxis::core::fault_tree::FaultTree,
    pub result: praxis::analysis::fault_tree::AnalysisResult,
    pub computed_cut_sets: Option<Vec<CutSet>>,
    pub computed_monte_carlo: Option<praxis::mc::core::MonteCarloResult>,
    pub computed_monte_carlo_config: Option<praxis::mc::core::MonteCarloRunConfig>,
}

pub enum FaultTreePreOutcome {
    ExitOk,
    Continue(Box<FaultTreePreState>),
}

fn cli_build_options(cli: &Args) -> BuildOptions {
    BuildOptions {
        fold_constants: cli.simplify_house_events,
        splice_null_gates: cli.simplify_house_events,
        reorder: None,
        reorder_budget: cli.reorder_budget(),
    }
}

type BuiltPdagAndBdd = (
    Pdag,
    Vec<NodeIndex>,
    BddEngine,
    praxis::algorithms::bdd_engine::BddRef,
);

fn build_pdag_and_bdd(
    fault_tree: &praxis::core::fault_tree::FaultTree,
    opts: BuildOptions,
    variable_order: VariableOrder,
) -> Result<BuiltPdagAndBdd, Box<dyn std::error::Error>> {
    let built =
        praxis::algorithms::build::build_bdd_with_variable_order(fault_tree, opts, variable_order)?;
    Ok((built.pdag, built.order, built.bdd, built.root))
}

fn enumerate_cut_sets(
    zbdd: &ZbddEngine,
    root: praxis::algorithms::zbdd_engine::ZbddRef,
    pdag: &Pdag,
    order: &[NodeIndex],
) -> Vec<CutSet> {
    praxis::algorithms::build::enumerate_event_names(zbdd, root, pdag, order)
        .into_iter()
        .map(CutSet::new)
        .collect()
}

fn diagram_cut_set_count(zbdd: &ZbddEngine, root: praxis::algorithms::zbdd_engine::ZbddRef) -> u64 {
    zbdd.stats_by_order(root)
        .values()
        .fold(0u64, |total, (count, _, _)| total.saturating_add(*count))
}

fn choose_zbdd_filters_interactively(
    cli: &Args,
    zbdd: &mut ZbddEngine,
    root: praxis::algorithms::zbdd_engine::ZbddRef,
) -> praxis::algorithms::zbdd_engine::ZbddRef {
    let mut default_order = cli.limit_order.map(|value| value as usize);
    let mut default_cut_off = cli.cut_off;

    loop {
        let (limit_order, cut_off) =
            prompt_for_limits_with_defaults(default_order, default_cut_off);
        let filtered_root = apply_zbdd_filters(zbdd, root, limit_order, cut_off);
        let retained = diagram_cut_set_count(zbdd, filtered_root);

        println!("  Selected filters retain {retained} cut sets.");
        if retained == 0 {
            println!("  No cut sets remain; choose less restrictive limits.\n");
        } else {
            return filtered_root;
        }

        default_order = limit_order;
        default_cut_off = cut_off;
    }
}

fn print_cut_sets_summary(label: &str, ft_id: &str, cut_sets: &[CutSet], verbosity_level: u32) {
    println!("\n=== {} Minimal Cut Sets ===", label);
    println!("Fault Tree: {}", ft_id);
    println!("Total cut sets: {}", cut_sets.len());
    println!();

    let mut order_counts: std::collections::HashMap<usize, usize> =
        std::collections::HashMap::new();
    for cs in cut_sets {
        *order_counts.entry(cs.order()).or_insert(0) += 1;
    }
    let mut orders: Vec<_> = order_counts.keys().cloned().collect();
    orders.sort();
    println!("{:<10} {:<15}", "Order", "Count");
    println!("{}", "-".repeat(25));
    for order in orders {
        println!("{:<10} {:<15}", order, order_counts[&order]);
    }

    if verbosity_level >= 2 {
        println!("\nCut Sets:");
        for (i, cs) in cut_sets.iter().enumerate() {
            let events: Vec<_> = cs.events.iter().cloned().collect();
            println!("  {}: {{ {} }}", i + 1, events.join(", "));
        }
    }
    println!("==============================\n");
}

fn zbdd_wf1_no_approx_no_limits(
    cli: &Args,
    fault_tree: &praxis::core::fault_tree::FaultTree,
    pdag: &Pdag,
    order: &[NodeIndex],
    bdd: &mut BddEngine,
    bdd_root: praxis::algorithms::bdd_engine::BddRef,
    verbosity_level: u32,
) -> Result<(Vec<CutSet>, f64), Box<dyn std::error::Error>> {
    let exact_prob = bdd.probability(bdd_root);
    bdd.freeze();

    let (mut zbdd, zbdd_root) = ZbddEngine::build_from_bdd(bdd, bdd_root, false);

    let raw_stats = zbdd.stats_by_order(zbdd_root);
    let meta = vec![ZbddSequenceMetadata::from_stats(
        fault_tree.element().id().to_string(),
        exact_prob,
        raw_stats,
        1.0,
    )];
    display_zbdd_metadata(&meta);

    let filtered_root = choose_zbdd_filters_interactively(cli, &mut zbdd, zbdd_root);

    let cut_sets = enumerate_cut_sets(&zbdd, filtered_root, pdag, order);

    if cli.print || verbosity_level > 0 {
        print_cut_sets_summary(
            "ZBDD",
            fault_tree.element().id(),
            &cut_sets,
            verbosity_level,
        );
    }

    Ok((cut_sets, exact_prob))
}

fn zbdd_wf2_approx_no_limits(
    cli: &Args,
    fault_tree: &praxis::core::fault_tree::FaultTree,
    pdag: &Pdag,
    order: &[NodeIndex],
    bdd: &mut BddEngine,
    bdd_root: praxis::algorithms::bdd_engine::BddRef,
    verbosity_level: u32,
) -> Result<(Vec<CutSet>, f64), Box<dyn std::error::Error>> {
    bdd.freeze();
    let (mut zbdd, zbdd_root) = ZbddEngine::build_from_bdd(bdd, bdd_root, false);

    let approx_prob = compute_approx(&zbdd, zbdd_root, cli.approximation);

    let raw_stats = zbdd.stats_by_order(zbdd_root);
    let meta = vec![ZbddSequenceMetadata::from_stats(
        fault_tree.element().id().to_string(),
        approx_prob,
        raw_stats,
        1.0,
    )];
    display_zbdd_metadata(&meta);

    let filtered_root = choose_zbdd_filters_interactively(cli, &mut zbdd, zbdd_root);

    let final_prob = if filtered_root != zbdd_root {
        compute_approx(&zbdd, filtered_root, cli.approximation)
    } else {
        approx_prob
    };

    let cut_sets = enumerate_cut_sets(&zbdd, filtered_root, pdag, order);

    if cli.print || verbosity_level > 0 {
        print_cut_sets_summary(
            "ZBDD",
            fault_tree.element().id(),
            &cut_sets,
            verbosity_level,
        );
    }

    Ok((cut_sets, final_prob))
}

fn zbdd_wf3_no_approx_limits(
    cli: &Args,
    fault_tree: &praxis::core::fault_tree::FaultTree,
    pdag: &Pdag,
    order: &[NodeIndex],
    bdd: &mut BddEngine,
    bdd_root: praxis::algorithms::bdd_engine::BddRef,
    verbosity_level: u32,
) -> Result<(Vec<CutSet>, f64), Box<dyn std::error::Error>> {
    let exact_prob = bdd.probability(bdd_root);
    bdd.freeze();

    let limit_order = cli.limit_order.map(|n| n as usize);
    let cut_off = cli.cut_off;

    let (zbdd, zbdd_root) =
        ZbddEngine::build_from_bdd_with_limits(bdd, bdd_root, false, limit_order, cut_off, 1.0);

    let cut_sets = enumerate_cut_sets(&zbdd, zbdd_root, pdag, order);

    if cli.print || verbosity_level > 0 {
        print_cut_sets_summary(
            "ZBDD",
            fault_tree.element().id(),
            &cut_sets,
            verbosity_level,
        );
    }

    Ok((cut_sets, exact_prob))
}

fn zbdd_wf4_approx_limits(
    cli: &Args,
    fault_tree: &praxis::core::fault_tree::FaultTree,
    pdag: &Pdag,
    order: &[NodeIndex],
    bdd: &mut BddEngine,
    bdd_root: praxis::algorithms::bdd_engine::BddRef,
    verbosity_level: u32,
) -> Result<(Vec<CutSet>, f64), Box<dyn std::error::Error>> {
    bdd.freeze();

    let limit_order = cli.limit_order.map(|n| n as usize);
    let cut_off = cli.cut_off;

    let (zbdd, zbdd_root) =
        ZbddEngine::build_from_bdd_with_limits(bdd, bdd_root, false, limit_order, cut_off, 1.0);

    let approx_prob = compute_approx(&zbdd, zbdd_root, cli.approximation);

    let cut_sets = enumerate_cut_sets(&zbdd, zbdd_root, pdag, order);

    if cli.print || verbosity_level > 0 {
        print_cut_sets_summary(
            "ZBDD",
            fault_tree.element().id(),
            &cut_sets,
            verbosity_level,
        );
    }

    Ok((cut_sets, approx_prob))
}

fn apply_zbdd_filters(
    zbdd: &mut ZbddEngine,
    root: praxis::algorithms::zbdd_engine::ZbddRef,
    limit_order: Option<usize>,
    cut_off: Option<f64>,
) -> praxis::algorithms::zbdd_engine::ZbddRef {
    let mut r = root;
    if let Some(n) = limit_order {
        r = zbdd.limit_order(r, n);
    }
    if let Some(p) = cut_off {
        r = zbdd.prune_below_probability(r, p);
    }
    r
}

fn compute_approx(
    zbdd: &ZbddEngine,
    root: praxis::algorithms::zbdd_engine::ZbddRef,
    approximation: Option<Approximation>,
) -> f64 {
    match approximation {
        Some(Approximation::RareEvent) => zbdd.rare_event_probability(root),
        Some(Approximation::Mcub) => zbdd.min_cut_upper_bound_graph(root),
        None => f64::NAN,
    }
}

fn run_pre_event_tree_impl(
    cli: &Args,
    mut fault_tree: praxis::core::fault_tree::FaultTree,
    verbose: bool,
    verbosity_level: u32,
) -> Result<FaultTreePreOutcome, Box<dyn std::error::Error>> {
    if verbose {
        eprintln!("Parsed fault tree: {}", fault_tree.element().id());
        eprintln!("Top event: {}", fault_tree.top_event());
        eprintln!("Gates: {}", fault_tree.gates().len());
        eprintln!("Basic events: {}", fault_tree.basic_events().len());
        if !fault_tree.ccf_groups().is_empty() {
            eprintln!("CCF groups: {}", fault_tree.ccf_groups().len());
        }
    }

    if let Some(mission_time) = cli.mission_time {
        fault_tree.set_mission_time(mission_time);
        fault_tree
            .reevaluate_basic_event_probabilities()
            .map_err(|e| format!("Failed to apply mission time: {}", e))?;
        if verbose {
            eprintln!(
                "Applied mission time {} (re-evaluated time-dependent basic events)",
                mission_time
            );
        }
    }

    if cli.analysis == Analysis::Ccf && !fault_tree.ccf_groups().is_empty() {
        if verbose {
            eprintln!("Expanding CCF groups...");
        }

        fault_tree
            .expand_ccf_groups()
            .map_err(|e| format!("Failed to expand CCF groups: {}", e))?;

        if verbose {
            eprintln!("CCF groups expanded successfully");
            eprintln!(
                "Basic events after expansion: {}",
                fault_tree.basic_events().len()
            );
        }
    }

    if cli.validate {
        if verbose {
            eprintln!("Validation successful - input file is valid OpenPSA MEF format");
        }
        return Ok(FaultTreePreOutcome::ExitOk);
    }

    if verbose {
        eprintln!("Using algorithm: {:?}", cli.algorithm);
        if let Some(approx) = cli.approximation {
            let approx_name = match approx {
                Approximation::RareEvent => "rare-event",
                Approximation::Mcub => "mcub",
            };
            eprintln!("Using approximation: {}", approx_name);
        }
    }

    let mut result: praxis::analysis::fault_tree::AnalysisResult =
        praxis::analysis::fault_tree::AnalysisResult {
            top_event_probability: f64::NAN,
            gates_analyzed: fault_tree.gates().len(),
            basic_events_count: fault_tree.basic_events().len(),
        };

    if cli.algorithm == Algorithm::Bdd {
        if verbose {
            eprintln!("Computing top event probability using BDD...");
        }
        let p = if cli.limit_order.is_some() || cli.cut_off.is_some() {
            let (_pdag, _order, mut bdd_engine, root) = build_pdag_and_bdd(
                &fault_tree,
                cli_build_options(cli),
                cli.effective_variable_order(),
            )?;
            let limited = bdd_engine.probability_with_limits(
                root,
                cli.limit_order.map(|n| n as usize),
                cli.cut_off,
            );
            bdd_engine.freeze();
            limited
        } else {
            let built = praxis::algorithms::build::build_merged_bdd_with_variable_order(
                &fault_tree,
                cli_build_options(cli),
                cli.effective_variable_order(),
            )?;
            built.bdd.probability(built.root)
        };
        result.top_event_probability = p;
        if verbose {
            eprintln!("BDD analysis complete!");
            eprintln!("Top event probability: {}", result.top_event_probability);
        }
    }

    if cli.algorithm == Algorithm::MocusPi {
        if verbose {
            eprintln!("Computing prime implicants via non-coherent MOCUS (consensus)...");
        }
        let pdag = Pdag::from_fault_tree(&fault_tree)?;
        let mut engine = NonCoherentMocus::new(&pdag, &fault_tree)?;
        let primes = engine.analyze_primes();
        let probs: Vec<f64> = primes
            .iter()
            .map(|cs| engine.cut_set_probability(cs))
            .collect();
        let p = match cli.approximation {
            Some(Approximation::RareEvent) => praxis::analysis::approximations::rare_event(&probs),
            _ => praxis::analysis::approximations::mcub(&probs),
        };
        result.top_event_probability = p;
        if verbose {
            eprintln!(
                "Non-coherent MOCUS complete: {} prime implicants",
                primes.len()
            );
            eprintln!("Top event probability: {}", result.top_event_probability);
        }
    }

    if cli.visualize {
        if verbose {
            eprintln!("Generating fault tree visualization...");
        }
        let dot_content = praxis::analysis::visualize::generate_dot_from_fault_tree(&fault_tree);
        crate::cli::visualization::save_outputs(
            cli,
            &dot_content,
            fault_tree.element().id(),
            "fault-tree visualization",
            verbose,
            praxis::analysis::visualize::graphviz_available(),
        );
    }

    let mut computed_cut_sets: Option<Vec<CutSet>> = None;

    let needs_mocus_cut_sets = cli.approximation.is_some()
        || matches!(
            cli.analysis,
            Analysis::CutsetsOnly | Analysis::CutsetsAndProbability
        )
        || cli.algorithm == Algorithm::Mocus;

    if needs_mocus_cut_sets && cli.algorithm == Algorithm::Mocus {
        if verbose {
            eprintln!("\nPerforming MOCUS qualitative analysis...");
        }

        let mut mocus = Mocus::new(&fault_tree);

        if let Some(max_order) = cli.limit_order {
            mocus = mocus.with_max_order(max_order as usize);
        }

        let cut_sets_result = mocus
            .analyze()
            .map_err(|e| format!("MOCUS analysis failed: {}", e))?;
        let mut cut_sets = cut_sets_result.to_vec();

        if let Some(cutoff) = cli.cut_off {
            if verbose {
                eprintln!("Applying probability cut-off: {}", cutoff);
            }

            let mut event_probs: std::collections::HashMap<String, f64> =
                std::collections::HashMap::new();
            for (event_id, event) in fault_tree.basic_events() {
                event_probs.insert(event_id.clone(), event.probability());
            }

            let original_count = cut_sets.len();
            cut_sets =
                praxis::analysis::fault_tree::filter_by_probability(cut_sets, &event_probs, cutoff);

            if verbose {
                eprintln!(
                    "Filtered {} cut sets below {:.6e} (kept {})",
                    original_count - cut_sets.len(),
                    cutoff,
                    cut_sets.len()
                );
            }
        }

        if verbose {
            eprintln!("MOCUS analysis complete!");
            eprintln!("Minimal cut sets found: {}", cut_sets.len());
        }

        computed_cut_sets = Some(cut_sets.to_vec());

        if cli.print || verbose {
            println!("\n=== MOCUS Minimal Cut Sets ===");
            println!("Fault Tree: {}", fault_tree.element().id());
            println!("Total cut sets: {}", cut_sets.len());
            println!();

            let mut order_counts: std::collections::HashMap<usize, usize> =
                std::collections::HashMap::new();
            for cs in &cut_sets {
                *order_counts.entry(cs.order()).or_insert(0) += 1;
            }

            let mut orders: Vec<_> = order_counts.keys().cloned().collect();
            orders.sort();

            println!("{:<10} {:<15}", "Order", "Count");
            println!("{}", "-".repeat(25));
            for order in orders {
                println!("{:<10} {:<15}", order, order_counts[&order]);
            }

            if verbosity_level >= 2 {
                println!("\nCut Sets:");
                for (i, cs) in cut_sets.iter().enumerate() {
                    let events: Vec<_> = cs.events.iter().cloned().collect();
                    println!("  {}: {{ {} }}", i + 1, events.join(", "));
                }
            }
            println!("==============================\n");
        }
    }

    if cli.algorithm == Algorithm::Zbdd {
        if verbose {
            eprintln!("\nRunning ZBDD analysis...");
        }

        let (pdag, order, mut bdd, bdd_root) = build_pdag_and_bdd(
            &fault_tree,
            cli_build_options(cli),
            cli.effective_variable_order(),
        )?;

        if cli.cut_set_stats_only {
            let exact_probability = bdd.probability(bdd_root);
            bdd.freeze();
            let (zbdd, zbdd_root) = ZbddEngine::build_from_bdd_with_limits(
                &bdd,
                bdd_root,
                false,
                cli.limit_order.map(|value| value as usize),
                cli.cut_off,
                1.0,
            );
            let metadata = vec![ZbddSequenceMetadata::from_stats(
                fault_tree.element().id().to_string(),
                exact_probability,
                zbdd.stats_by_order(zbdd_root),
                1.0,
            )];
            display_zbdd_metadata(&metadata);
            println!("No cut sets were materialized.");
            return Ok(FaultTreePreOutcome::ExitOk);
        }

        let has_approx = cli.approximation.is_some();

        let (cut_sets, probability) = match (has_approx, cli.interactive_truncation) {
            (false, true) => zbdd_wf1_no_approx_no_limits(
                cli,
                &fault_tree,
                &pdag,
                &order,
                &mut bdd,
                bdd_root,
                verbosity_level,
            )?,
            (true, true) => zbdd_wf2_approx_no_limits(
                cli,
                &fault_tree,
                &pdag,
                &order,
                &mut bdd,
                bdd_root,
                verbosity_level,
            )?,
            (false, false) => zbdd_wf3_no_approx_limits(
                cli,
                &fault_tree,
                &pdag,
                &order,
                &mut bdd,
                bdd_root,
                verbosity_level,
            )?,
            (true, false) => zbdd_wf4_approx_limits(
                cli,
                &fault_tree,
                &pdag,
                &order,
                &mut bdd,
                bdd_root,
                verbosity_level,
            )?,
        };

        computed_cut_sets = Some(cut_sets);
        result.top_event_probability = probability;

        if verbose {
            eprintln!("ZBDD analysis complete!");
            if let Some(ref cs) = computed_cut_sets {
                eprintln!("Minimal cut sets found: {}", cs.len());
            }
            eprintln!("Top event probability: {}", result.top_event_probability);
        }
        let _ = (pdag, order);
    }

    if cli.algorithm == Algorithm::ZbddDirect {
        if verbose {
            eprintln!("\nRunning direct ZBDD analysis...");
        }

        let pdag = Pdag::from_fault_tree(&fault_tree)?;
        let build_limit_order = if cli.interactive_truncation {
            None
        } else {
            cli.limit_order.map(|value| value as usize)
        };
        let build_cut_off = if cli.interactive_truncation {
            None
        } else {
            cli.cut_off
        };
        let (mut zbdd, direct_root, event_names) = build_zbdd_direct_from_pdag_with_order(
            &pdag,
            &fault_tree,
            build_cut_off,
            build_limit_order,
            cli.effective_variable_order(),
            cli.reorder_budget(),
        )?;
        let approximation = cli.approximation.unwrap_or(Approximation::Mcub);
        let direct_probability =
            |engine: &ZbddEngine, root: praxis::algorithms::zbdd_engine::ZbddRef| {
                compute_approx(engine, root, Some(approximation))
            };

        if cli.cut_set_stats_only {
            let metadata = vec![ZbddSequenceMetadata::from_stats(
                fault_tree.element().id().to_string(),
                direct_probability(&zbdd, direct_root),
                zbdd.stats_by_order(direct_root),
                1.0,
            )];
            display_zbdd_metadata(&metadata);
            println!("No cut sets were materialized.");
            return Ok(FaultTreePreOutcome::ExitOk);
        }

        let direct_root = if cli.interactive_truncation {
            let metadata = vec![ZbddSequenceMetadata::from_stats(
                fault_tree.element().id().to_string(),
                direct_probability(&zbdd, direct_root),
                zbdd.stats_by_order(direct_root),
                1.0,
            )];
            display_zbdd_metadata(&metadata);
            choose_zbdd_filters_interactively(cli, &mut zbdd, direct_root)
        } else {
            direct_root
        };

        result.top_event_probability = direct_probability(&zbdd, direct_root);
        let cut_sets: Vec<CutSet> = enumerate_named_cut_sets(&zbdd, direct_root, &event_names)
            .into_iter()
            .map(CutSet::new)
            .collect();

        if cli.print || verbosity_level > 0 {
            print_cut_sets_summary(
                "Direct ZBDD",
                fault_tree.element().id(),
                &cut_sets,
                verbosity_level,
            );
        }
        if verbose {
            eprintln!("Direct ZBDD analysis complete!");
            eprintln!("Minimal cut sets found: {}", cut_sets.len());
            eprintln!("Top event probability: {}", result.top_event_probability);
        }
        computed_cut_sets = Some(cut_sets);
    }

    if cli.algorithm == Algorithm::ZbddDelterm {
        if verbose {
            eprintln!("\nRunning delete-term ZBDD analysis (non-coherent cut sets)...");
        }
        let settings = praxis::analysis::quantify::Settings {
            engine: praxis::analysis::quantify::Engine::ZbddDelterm,
            approximation: Some(match cli.approximation {
                Some(Approximation::RareEvent) => {
                    praxis::analysis::quantify::Approximation::RareEvent
                }
                _ => praxis::analysis::quantify::Approximation::Mcub,
            }),
            limit_order: cli.limit_order.map(|n| n as usize),
            cut_off: cli.cut_off,
            variable_order: cli.effective_variable_order(),
            reorder_budget: cli.reorder_budget(),
            ..Default::default()
        };
        let quant = praxis::analysis::quantify::quantify(&fault_tree, &settings)?;
        if let Some(prob) = quant.probability {
            result.top_event_probability = prob.value;
        }
        if let Some(sets) = quant.cut_sets {
            let cut_sets: Vec<CutSet> = sets
                .list
                .into_iter()
                .map(|c| {
                    CutSet::new(
                        c.literals
                            .into_iter()
                            .map(
                                |(name, negated)| {
                                    if negated {
                                        format!("~{}", name)
                                    } else {
                                        name
                                    }
                                },
                            )
                            .collect(),
                    )
                })
                .collect();
            if verbose {
                eprintln!("Delete-term cut sets found: {}", cut_sets.len());
            }
            if cli.print || verbosity_level > 0 {
                print_cut_sets_summary(
                    "Delete-term ZBDD",
                    fault_tree.element().id(),
                    &cut_sets,
                    verbosity_level,
                );
            }
            computed_cut_sets = Some(cut_sets);
        }
        if verbose {
            eprintln!("Top event probability: {}", result.top_event_probability);
        }
    }

    if matches!(
        cli.algorithm,
        Algorithm::Mocus | Algorithm::Zbdd | Algorithm::ZbddDirect
    ) {
        if let Some(approximation) = cli.approximation {
            if cli.algorithm == Algorithm::Mocus {
                if let Some(ref cut_sets) = computed_cut_sets {
                    let event_probs: std::collections::HashMap<String, f64> = fault_tree
                        .basic_events()
                        .iter()
                        .map(|(id, event)| (id.clone(), event.probability()))
                        .collect();
                    let probs: Vec<f64> = cut_sets
                        .iter()
                        .map(|cs| {
                            cs.events
                                .iter()
                                .map(|event_id| event_probs.get(event_id).copied().unwrap_or(0.0))
                                .product()
                        })
                        .collect();
                    result.top_event_probability = match approximation {
                        Approximation::RareEvent => {
                            praxis::analysis::approximations::rare_event(&probs)
                        }
                        Approximation::Mcub => praxis::analysis::approximations::mcub(&probs),
                    };
                } else if verbose {
                    eprintln!("Warning: --approximation requires cut sets (use --algorithm mocus or --algorithm zbdd)");
                }
            }

            let value = result.top_event_probability;
            if cli.print || verbose {
                match approximation {
                    Approximation::RareEvent => {
                        println!("\n=== Rare Event Approximation ===");
                        println!("REA Approximation:       {:.6e}", value);
                        println!();
                        println!("Note: REA sums cut set probabilities (assumes disjoint sets)");
                        println!("      Works well when cut set probabilities are << 1");
                        println!("================================\n");
                    }
                    Approximation::Mcub => {
                        println!("\n=== MCUB Approximation ===");
                        println!("MCUB Approximation:      {:.6e}", value);
                        println!();
                        println!("Note: MCUB uses 1 - ∏(1 - P_cs) formula");
                        println!("      Provides upper bound on probability");
                        println!("==========================\n");
                    }
                }
            }
        }
    }

    Ok(FaultTreePreOutcome::Continue(Box::new(FaultTreePreState {
        fault_tree,
        result,
        computed_cut_sets,
    })))
}

pub fn run_pre_event_tree_parsed(
    cli: &Args,
    fault_tree: praxis::core::fault_tree::FaultTree,
    verbose: bool,
    verbosity_level: u32,
) -> Result<FaultTreePreOutcome, Box<dyn std::error::Error>> {
    run_pre_event_tree_impl(cli, fault_tree, verbose, verbosity_level)
}

pub fn run_post_event_tree(
    cli: &Args,
    pre: FaultTreePreState,
    verbose: bool,
    verbosity_level: u32,
) -> Result<FaultTreeOutputs, Box<dyn std::error::Error>> {
    let FaultTreePreState {
        fault_tree,
        mut result,
        computed_cut_sets,
    } = pre;

    let mut computed_monte_carlo: Option<praxis::mc::core::MonteCarloResult> = None;
    let mut computed_monte_carlo_config: Option<praxis::mc::core::MonteCarloRunConfig> = None;

    if cli.algorithm == Algorithm::MonteCarlo {
        if verbose {
            eprintln!("\nRunning Monte Carlo simulation...");
            eprintln!("Trials: {}", cli.num_trials);
            eprintln!("Seed: {}", cli.seed);
        }

        let backend = cli.backend.unwrap_or(Backend::Cpu);
        let auto_cuda_num_trials = !cli.optimize
            && matches!(
                (cli.iterations, cli.batches, cli.bitpacks_per_batch),
                (None, None, None)
            )
            && matches!(backend, Backend::Cuda);

        let explicit_params: Option<RunParams> = if cli.optimize || auto_cuda_num_trials {
            let node_count = estimate_fault_tree_nodes(&fault_tree);
            Some(match backend {
                Backend::Cpu => optimize_run_params_for_cpu(node_count, cli.seed)?,
                Backend::Cuda => {
                    optimize_run_params_for_cuda(cli.num_trials as usize, node_count, cli.seed)?
                }
                Backend::Wgpu => {
                    return Err(anyhow::anyhow!(
                        "--optimize is currently supported for '--backend cpu' and '--backend cuda' only"
                    )
                    .into());
                }
            })
        } else {
            match (cli.iterations, cli.batches, cli.bitpacks_per_batch) {
                (None, None, None) => None,
                (Some(t), Some(b), Some(p)) => {
                    let t = t as usize;
                    let b = b as usize;
                    let p = p as usize;
                    if t == 0 || b == 0 || p == 0 {
                        return Err(anyhow::anyhow!(
                            "iterations, batches, and bitpacks-per-batch must all be > 0"
                        )
                        .into());
                    }
                    Some(RunParams::new(t, b, p, RunParams::DEFAULT_OMEGA, cli.seed))
                }
                _ => {
                    return Err(anyhow::anyhow!(
                        "If setting any of iterations/batches/bitpacks-per-batch, you must set all three"
                    )
                    .into());
                }
            }
        };

        let effective_trials: usize = if let Some(params) = explicit_params {
            params.total_trials_covered()
        } else {
            cli.num_trials as usize
        };

        if verbose {
            if let Some(params) = explicit_params {
                eprintln!(
                    "Using explicit DPMC params: T={}, B={}, P={}, omega={} (total trials={})",
                    params.t, params.b, params.p, params.omega, effective_trials
                );
                if cli.optimize {
                    let backend_name = match backend {
                        Backend::Cpu => "CPU",
                        Backend::Cuda => "CUDA",
                        Backend::Wgpu => "WGPU",
                    };
                    eprintln!(
                        "{} optimize enabled: auto-sized (T,B,P) from memory budgets",
                        backend_name
                    );
                } else if auto_cuda_num_trials {
                    eprintln!(
                        "CUDA num-trials auto-optimized: auto-sized (T,B,P) from memory budgets"
                    );
                }
            }
        }

        let is_max_events = cli
            .is_max_events
            .map_or(usize::MAX, |events| events as usize);
        let vrt = match cli.vrt {
            CliVrt::None => VrtSettings::none(),
            CliVrt::Importance => VrtSettings {
                mode: VrtMode::ImportanceSampling,
                is_bias_factor: cli.is_bias_factor,
                is_max_events,
                is_q_min: cli.is_q_min,
                stratify_events: cli.stratify_events as usize,
            },
            CliVrt::Stratified => VrtSettings {
                mode: VrtMode::StratifiedSampling,
                is_bias_factor: cli.is_bias_factor,
                is_max_events,
                is_q_min: cli.is_q_min,
                stratify_events: cli.stratify_events as usize,
            },
            CliVrt::CeIs => VrtSettings::none(),
        };

        let ceis = if cli.vrt == CliVrt::CeIs {
            if backend != Backend::Cpu {
                return Err(anyhow::anyhow!("--vrt ce-is runs on the CPU backend only").into());
            }
            Some(
                cli.ceis_settings()
                    .map_err(|error| anyhow::anyhow!(error))?,
            )
        } else {
            if cli.is_stage_samples.is_some()
                || cli.is_min_samples.is_some()
                || cli.is_screen.is_some()
                || cli.is_report.is_some()
            {
                return Err(anyhow::anyhow!(
                    "--is-stage-samples, --is-min-samples, --is-screen and --is-report apply to --vrt ce-is only"
                )
                .into());
            }
            None
        };

        let sampler = match (cli.sampler, backend) {
            (CliSampler::Sliced64, Backend::Cuda | Backend::Wgpu) => {
                return Err(anyhow::anyhow!(
                    "--sampler sliced64 runs on the CPU backend only; the GPU kernels use threshold32"
                )
                .into());
            }
            _ if ceis.is_some() => ceis
                .as_ref()
                .map_or(InputSampler::Sliced64, |settings| settings.sampler),
            (CliSampler::Sparse, _) => {
                return Err(anyhow::anyhow!("--sampler sparse applies to --vrt ce-is only").into());
            }
            _ if vrt.mode != VrtMode::None => InputSampler::Threshold32,
            (CliSampler::Threshold32, _) => InputSampler::Threshold32,
            (CliSampler::Sliced64, Backend::Cpu) | (CliSampler::Auto, Backend::Cpu) => {
                InputSampler::Sliced64
            }
            (CliSampler::Auto, _) => InputSampler::Threshold32,
        };

        let count_rule = if cli.uses_count_rule() {
            if backend != Backend::Cpu {
                return Err(anyhow::anyhow!(
                    "--stop-count, --rel-error and --fail-prob run on the CPU backend only"
                )
                .into());
            }
            if vrt.mode != VrtMode::None || ceis.is_some() {
                return Err(anyhow::anyhow!("The count rule cannot be combined with --vrt").into());
            }
            if cli.early_stop {
                return Err(anyhow::anyhow!(
                    "The count rule replaces --early-stop; give one of them"
                )
                .into());
            }
            let epsilon = cli.rel_error.unwrap_or(0.1);
            Some(match cli.stop_count {
                Some(k) => CountRule::new(k, epsilon)?,
                None => CountRule::from_requirement(epsilon, cli.fail_prob.unwrap_or(0.05))?,
            })
        } else {
            None
        };

        let mc_analysis = if let Some(params) = explicit_params {
            DpMonteCarloAnalysis::with_run_params(&fault_tree, params)?
        } else {
            DpMonteCarloAnalysis::new(&fault_tree, Some(cli.seed), cli.num_trials as usize)?
        }
        .with_sampler(sampler)
        .with_threads(cli.threads);

        let resolution = mc_analysis.resolution()?;
        let sampler_report = SamplerReport {
            name: sampler.name().to_string(),
            omega_bits: resolution.omega_bits,
            inputs: resolution.inputs,
            smallest_input: resolution.smallest_input,
            resolution_bound: resolution.relative_bound,
            inputs_never_realized: resolution.inputs_never_realized,
        };

        let backend_requested = match backend {
            Backend::Cpu => "cpu",
            Backend::Cuda => "cuda",
            Backend::Wgpu => "wgpu",
        }
        .to_string();

        let convergence = ConvergenceSettings {
            enabled: cli.early_stop,
            delta: cli.delta,
            confidence: cli.confidence,
            burn_in: cli.burn_in,
        };

        let mut count_report: Option<CountRuleReport> = None;
        let mut ceis_report: Option<CeisOutcome> = None;

        let (backend_used, mc_result) = match backend {
            Backend::Cpu => {
                if verbose {
                    eprintln!(
                        "Running Monte Carlo simulation on CPU (sampler {})...",
                        sampler.name()
                    );
                }
                let start = std::time::Instant::now();
                let result = if let Some(rule) = count_rule {
                    let outcome = mc_analysis.run_cpu_count_rule(rule, cli.watch)?;
                    count_report = Some(CountRuleReport {
                        k: outcome.rule.k(),
                        epsilon: outcome.rule.epsilon(),
                        confidence: outcome.confidence,
                        guarantee_holds: outcome.guarantee_holds,
                        tau_k: outcome.tau_k,
                        hits: outcome.hits,
                        samples: outcome.samples,
                    });
                    count_outcome_result(&outcome)
                } else if let Some(settings) = &ceis {
                    let outcome = mc_analysis.run_cpu_ceis(settings, cli.watch)?;
                    if let Some(path) = &cli.is_report {
                        write_ceis_report(path, &outcome)?;
                    }
                    let result = ceis_outcome_result(&outcome);
                    ceis_report = Some(outcome);
                    result
                } else if vrt.mode == VrtMode::None {
                    mc_analysis.run_cpu_with_watch_and_convergence(cli.watch, convergence)?
                } else {
                    mc_analysis.run_cpu_with_watch_convergence_and_vrt(
                        cli.watch,
                        convergence,
                        vrt,
                    )?
                };
                if verbose {
                    eprintln!("CPU execution time: {:.3}s", start.elapsed().as_secs_f64());
                }
                ("cpu".to_string(), result)
            }
            Backend::Cuda => {
                #[cfg(feature = "cuda")]
                {
                    if verbose {
                        eprintln!("Running Monte Carlo simulation on GPU (CUDA)...");
                    }
                    let start = std::time::Instant::now();
                    let device = Default::default();

                    let result = if let Some(params) = explicit_params {
                        if vrt.mode != VrtMode::None {
                            return Err(anyhow::anyhow!(
                                "VRT requires --num-trials (explicit RunParams are not supported)"
                            )
                            .into());
                        }
                        mc_analysis
                            .run_gpu_with_run_params_with_watch_and_convergence::<CudaRuntime>(
                                &device,
                                params,
                                cli.watch,
                                convergence,
                            )?
                    } else {
                        if vrt.mode == VrtMode::None {
                            mc_analysis.run_gpu_with_watch_and_convergence::<CudaRuntime>(
                                &device,
                                cli.watch,
                                convergence,
                            )?
                        } else {
                            mc_analysis.run_gpu_with_watch_convergence_and_vrt::<CudaRuntime>(
                                &device,
                                cli.watch,
                                convergence,
                                vrt,
                            )?
                        }
                    };

                    if verbose {
                        eprintln!("GPU execution time: {:.3}s", start.elapsed().as_secs_f64());
                    }
                    ("cuda".to_string(), result)
                }

                #[cfg(not(feature = "cuda"))]
                {
                    return Err(anyhow::anyhow!(
                        "CUDA backend requested but this build was not compiled with CUDA support"
                    )
                    .into());
                }
            }

            Backend::Wgpu => {
                #[cfg(feature = "wgpu")]
                {
                    if verbose {
                        eprintln!("Running Monte Carlo simulation on GPU (WGPU)...");
                    }
                    let start = std::time::Instant::now();
                    let device = Default::default();

                    let result = if let Some(params) = explicit_params {
                        if vrt.mode != VrtMode::None {
                            return Err(anyhow::anyhow!(
                                "VRT requires --num-trials (explicit RunParams are not supported)"
                            )
                            .into());
                        }
                        mc_analysis
                            .run_gpu_with_run_params_with_watch_and_convergence::<WgpuRuntime>(
                                &device,
                                params,
                                cli.watch,
                                convergence,
                            )?
                    } else {
                        if vrt.mode == VrtMode::None {
                            mc_analysis.run_gpu_with_watch_and_convergence::<WgpuRuntime>(
                                &device,
                                cli.watch,
                                convergence,
                            )?
                        } else {
                            mc_analysis.run_gpu_with_watch_convergence_and_vrt::<WgpuRuntime>(
                                &device,
                                cli.watch,
                                convergence,
                                vrt,
                            )?
                        }
                    };

                    if verbose {
                        eprintln!("GPU execution time: {:.3}s", start.elapsed().as_secs_f64());
                    }
                    ("wgpu".to_string(), result)
                }

                #[cfg(not(feature = "wgpu"))]
                {
                    return Err(anyhow::anyhow!(
                        "WGPU backend requested but this build was not compiled with WGPU support"
                    )
                    .into());
                }
            }
        };

        computed_monte_carlo = Some(mc_result.clone());

        let run_params_for_report = if ceis.is_some() {
            None
        } else if let Some(params) = explicit_params {
            Some(params)
        } else {
            choose_run_params_for_num_trials(cli.num_trials as usize, cli.seed)
                .ok()
                .map(|layout| layout.params)
        };
        // CE-IS sets its own samples: the sum of the stage caps, before the rounding to blocks.
        let num_trials_requested = match &ceis {
            Some(settings) => {
                let refit = if settings.refit_stage {
                    settings.refit_samples
                } else {
                    0
                };
                let caps = settings.pilot_samples
                    + settings.explore_samples
                    + settings.main_samples
                    + refit;
                usize::try_from(caps).unwrap_or(usize::MAX)
            }
            None => effective_trials,
        };

        computed_monte_carlo_config = Some(praxis::mc::core::MonteCarloRunConfig {
            engine: "dpmc".to_string(),
            target: "fault-tree".to_string(),
            backend_requested,
            backend_used,
            seed: cli.seed,
            num_trials_requested,
            run_params: run_params_for_report,
            early_stop: cli.early_stop.then_some(true),
            delta: cli.early_stop.then_some(cli.delta),
            burn_in: cli.early_stop.then_some(cli.burn_in),
            confidence: cli.early_stop.then_some(cli.confidence),
            policy: cli.early_stop.then_some("wald-linear+log10".to_string()),
            sampler: Some(sampler_report.clone()),
            count_rule: count_report.clone(),
            importance_sampling: ceis_report,
        });

        if verbose {
            eprintln!("Monte Carlo simulation complete!");
            eprintln!(
                "Estimated probability: {:e}",
                mc_result.probability_estimate
            );
            eprintln!("Standard deviation: {:e}", mc_result.std_dev);
            eprintln!(
                "Interval: [{:e}, {:e}]",
                mc_result.confidence_interval_lower, mc_result.confidence_interval_upper
            );
            eprintln!(
                "Successes: {} / {}",
                mc_result.successes, mc_result.num_trials
            );
        }

        result.top_event_probability = mc_result.probability_estimate;

        if cli.print {
            println!("\n=== Monte Carlo Simulation Results ===");
            println!("MC Engine: DPMC");
            println!(
                "Sampler: {} ({} bits; resolution bound {:.3e} over {} inputs, smallest input {:.3e})",
                sampler_report.name,
                sampler_report.omega_bits,
                sampler_report.resolution_bound,
                sampler_report.inputs,
                sampler_report.smallest_input
            );
            if sampler_report.inputs_never_realized > 0 {
                println!(
                    "Warning: {} inputs with a positive probability below 2^-{} never occur with this sampler",
                    sampler_report.inputs_never_realized, sampler_report.omega_bits
                );
            }
            if let Some(rule) = &count_report {
                println!(
                    "Count Rule: stop at occurrence {} with relative error {} and confidence c* = {:.6}",
                    rule.k, rule.epsilon, rule.confidence
                );
                if !rule.guarantee_holds {
                    println!(
                        "Warning: the estimate ell*/(tau_k + 1) keeps c* for every probability only when k >= 5 and rho ln(rho)/(rho - 1) >= (k + sqrt(k) + 1)/k"
                    );
                }
                match rule.tau_k {
                    Some(tau) => println!("Occurrence {} at Sample: {}", rule.k, tau),
                    None => println!(
                        "CUT: {} occurrences in {} samples; the cap came before occurrence {}, so the run delivers no guaranteed estimate",
                        rule.hits, rule.samples, rule.k
                    ),
                }
            }
            println!(
                "Estimated Probability: {:.6e}",
                mc_result.probability_estimate
            );
            println!("Standard Deviation: {:.6e}", mc_result.std_dev);
            match &count_report {
                Some(rule) if rule.tau_k.is_some() => println!(
                    "Interval with confidence {:.6}: [{:.6e}, {:.6e}]",
                    rule.confidence,
                    mc_result.confidence_interval_lower,
                    mc_result.confidence_interval_upper
                ),
                _ => println!(
                    "95% Confidence Interval: [{:.6e}, {:.6e}]",
                    mc_result.confidence_interval_lower, mc_result.confidence_interval_upper
                ),
            }
            println!("Number of Trials: {}", mc_result.num_trials);
            println!("Successes: {}", mc_result.successes);
            println!("======================================\n");
        }
    }

    if cli.analysis == Analysis::Uncertainty {
        if verbose {
            eprintln!("Performing uncertainty quantification analysis...");
        }

        let has_distributions = fault_tree
            .basic_events()
            .values()
            .any(|event| event.value().is_some());

        if !has_distributions {
            eprintln!("\nWarning: No probability distributions defined for basic events; every sample returns the point estimate.");
            eprintln!("Give a basic event a law inside 0 to 1, or a formula over uncertain parameters, for example:");
            eprintln!("  <define-basic-event name=\"E1\"><beta-deviate><float value=\"0.5\"/><float value=\"499.5\"/></beta-deviate></define-basic-event>");
            eprintln!("  <define-parameter name=\"lambda\"><lognormal-deviate><float value=\"1e-5\"/><float value=\"3\"/><float value=\"0.95\"/></lognormal-deviate></define-parameter>
");
        }

        let plan = praxis::core::distribution_sampling::SamplingPlan {
            method: praxis::core::distribution_sampling::SamplingMethod::MonteCarlo,
            trials: cli.num_trials as usize,
            seed: cli.seed,
        };
        match praxis::analysis::uncertainty::propagate_uncertainty(&fault_tree, &plan) {
            Ok(uncertainty_result) => {
                if cli.print || verbose {
                    println!("
=== Uncertainty Quantification Results ===");
                    println!("Monte Carlo trials: {}", cli.num_trials);
                    println!("Random seed: {}", cli.seed);
                    println!();
                    println!("Top Event Probability Distribution:");
                    println!("  Mean:                     {:.6e}", uncertainty_result.mean());
                    println!(
                        "  Standard deviation:       {:.6e}",
                        uncertainty_result.standard_deviation()
                    );
                    println!(
                        "  Standard error of mean:   {:.6e}",
                        uncertainty_result.standard_error()
                    );
                    println!();
                    println!("Quantiles:");
                    for quantile in uncertainty_result.quantiles() {
                        println!("  {:.1}%: {:.6e}", quantile.probability * 100.0, quantile.value);
                    }
                    println!("=========================================
");
                }

                if verbose {
                    eprintln!("Uncertainty quantification completed successfully");
                }
            }
            Err(e) => {
                eprintln!("Error performing uncertainty analysis: {}", e);
                if verbose {
                    eprintln!("Uncertainty quantification failed");
                }
            }
        }
    }

    if cli.analysis == Analysis::Importance {
        if verbose {
            eprintln!("Computing importance measures...");
        }

        let nominal = praxis::analysis::fault_tree::FaultTreeAnalysis::new(&fault_tree)
            .and_then(|fta| fta.analyze())
            .map(|r| r.top_event_probability)
            .map_err(|e| {
                format!(
                    "Importance analysis could not compute the baseline probability: {}",
                    e
                )
            })?;

        let records = praxis::analysis::importance::ImportanceAnalysis::new(&fault_tree, nominal)
            .and_then(|ia| ia.analyze())
            .map_err(|e| format!("Importance analysis failed: {}", e))?;

        result.top_event_probability = nominal;

        if cli.print || verbose {
            println!("\n=== Importance Measures ===");
            println!("Top event probability: {:.6e}", nominal);
            println!(
                "Basic events ranked by Birnbaum importance: {}",
                records.len()
            );
            println!();
            println!(
                "{:<24} {:>13} {:>13} {:>13} {:>10} {:>10}",
                "Event", "Birnbaum", "Criticality", "Fussell-Ves", "RAW", "RRW"
            );
            println!("{}", "-".repeat(87));
            for record in &records {
                println!(
                    "{:<24} {:>13.4e} {:>13.4e} {:>13.4e} {:>10.4} {:>10.4}",
                    record.event_id,
                    record.factors.mif,
                    record.factors.cif,
                    record.factors.dif,
                    record.factors.raw,
                    record.factors.rrw
                );
            }
            println!();
            println!("Birnbaum: dQ/dq (marginal). Criticality: contribution to current risk.");
            println!("Fussell-Vesely: fraction of risk involving the event. RAW/RRW: achievement/reduction worth.");
            println!("===========================\n");
        }

        if verbose {
            eprintln!("Importance measures computed successfully");
        }
    }

    if cli.analysis == Analysis::Sil {
        if verbose {
            eprintln!("Computing SIL metrics...");
        }

        let sil = if let Some(step) = cli.time_step {
            let mission_end = fault_tree.mission_time();
            let times = praxis::analysis::time_resolved::time_grid(mission_end, step)
                .map_err(|e| format!("Failed to build the time grid: {}", e))?;
            let series = praxis::analysis::time_resolved::quantify_over_time(&fault_tree, &times)
                .map_err(|e| format!("Time-resolved quantification failed: {}", e))?;

            if cli.print || verbose {
                println!("\n=== Time-Resolved Probability ===");
                println!(
                    "Mission time: {:.6e}   Step: {:.6e}   Points: {}",
                    mission_end,
                    step,
                    series.len()
                );
                println!();
                println!("{:>16}  {:>16}", "time", "P(top)");
                println!("{}", "-".repeat(34));
                for (probability, t) in &series {
                    println!("{:>16.6e}  {:>16.6e}", t, probability);
                }
                println!("=================================\n");
            }

            praxis::analysis::sil::Sil::from_time_series(&series)
        } else {
            praxis::analysis::sil::Sil::from_probability(result.top_event_probability)
        };

        if cli.print || verbose {
            println!("\n=== Safety Integrity Level (SIL) Metrics ===");
            println!();
            println!(
                "Average Probability of Failure on Demand (PFD): {:.6e}",
                sil.pfd_avg
            );
            println!(
                "Average Probability of Failure per Hour (PFH): {:.6e}",
                sil.pfh_avg
            );
            println!();
            println!("SIL Classification (IEC 61508):");
            println!("  SIL 4: PFD [1e-5, 1e-4)   | PFH [1e-9, 1e-8)");
            println!("  SIL 3: PFD [1e-4, 1e-3)   | PFH [1e-8, 1e-7)");
            println!("  SIL 2: PFD [1e-3, 1e-2)   | PFH [1e-7, 1e-6)");
            println!("  SIL 1: PFD [1e-2, 1e-1)   | PFH [1e-6, 1e-5)");
            println!("  None:  PFD >= 1e-1        | PFH >= 1e-5");
            println!();
            println!("Assessed SIL Level (by PFD): {}", sil.sil_level());
            if sil.pfh_avg > 0.0 {
                println!("Assessed SIL Level (by PFH): {}", sil.sil_level_pfh());
            }

            if cli.time_step.is_some() {
                let (sil4, sil3, sil2, sil1, none) = sil.pfd_fractions_by_level();
                println!();
                println!("Fraction of mission time in each PFD band:");
                println!("  SIL 4: {:.2}%", sil4 * 100.0);
                println!("  SIL 3: {:.2}%", sil3 * 100.0);
                println!("  SIL 2: {:.2}%", sil2 * 100.0);
                println!("  SIL 1: {:.2}%", sil1 * 100.0);
                println!("  None:  {:.2}%", none * 100.0);
            }
            println!("==========================================\n");
        }

        if verbose {
            eprintln!("SIL metrics computed successfully");
        }
    }

    if cli.analysis == Analysis::Ccf
        && !fault_tree.ccf_groups().is_empty()
        && (cli.print || verbose)
    {
        println!("\n=== Common Cause Failure (CCF) Groups ===");
        println!("Total CCF groups: {}", fault_tree.ccf_groups().len());
        println!();

        for (id, ccf_group) in fault_tree.ccf_groups() {
            println!("CCF Group: {}", id);
            println!("  Model: {:?}", ccf_group.model);
            println!("  Members: {}", ccf_group.members.join(", "));
            println!("  Total: {:?}", ccf_group.total);

            if verbosity_level >= 2 {
                let ccf_prefix = format!("{}-", id);
                let expanded_events: Vec<_> = fault_tree
                    .basic_events()
                    .iter()
                    .filter(|(event_id, _)| event_id.starts_with(&ccf_prefix))
                    .collect();

                if !expanded_events.is_empty() {
                    println!("  Expanded events: {}", expanded_events.len());
                    if verbosity_level >= 3 {
                        for (event_id, event) in expanded_events.iter().take(10) {
                            println!("    {} (p={:.6e})", event_id, event.probability());
                        }
                        if expanded_events.len() > 10 {
                            println!("    ... and {} more", expanded_events.len() - 10);
                        }
                    }
                }
            }
            println!();
        }
        println!("=========================================\n");
    }

    if cli.print {
        println!("\n=== Fault Tree Analysis Results ===");
        println!("Fault Tree: {}", fault_tree.element().id());
        println!("Top Event: {}", fault_tree.top_event());
        let p = result.top_event_probability;
        if p == 0.0 || p >= 1.0e-3 {
            println!("Top Event Probability: {:.6}", p);
        } else {
            println!("Top Event Probability: {:.15e}", p);
        }
        println!("Gates Analyzed: {}", result.gates_analyzed);
        println!("Basic Events: {}", result.basic_events_count);
        println!("===================================\n");
    }

    Ok(FaultTreeOutputs {
        fault_tree,
        result,
        computed_cut_sets,
        computed_monte_carlo,
        computed_monte_carlo_config,
    })
}

/// The Monte Carlo result of a CE-IS run: the estimate of the final stage with its normal
/// interval at the CE-IS confidence, the samples and the hits of the final stage, and the
/// standard deviation of one weight in that stage. A final stage without hits has the interval
/// `[0, inf)`. The `importance-sampling` element of the report counts the samples of every stage.
fn ceis_outcome_result(outcome: &CeisOutcome) -> praxis::mc::core::MonteCarloResult {
    let (samples, hits) = outcome
        .stages
        .last()
        .map_or((0, 0), |s| (s.samples, s.hits));
    let std_dev = if hits == 0 {
        0.0
    } else {
        outcome.rel_se * outcome.estimate * (samples as f64).sqrt()
    };
    let (lower, upper) = outcome.interval.unwrap_or((0.0, f64::INFINITY));
    praxis::mc::core::MonteCarloResult {
        probability_estimate: outcome.estimate,
        num_trials: usize::try_from(samples).unwrap_or(usize::MAX),
        std_dev,
        confidence_interval_lower: lower,
        confidence_interval_upper: upper,
        successes: usize::try_from(hits).unwrap_or(usize::MAX),
        peak_rss_mib: outcome.peak_rss_mib,
        peak_vram_mib: None,
    }
}

/// Writes a CE-IS run as JSON.
fn write_ceis_report(path: &std::path::Path, outcome: &CeisOutcome) -> std::io::Result<()> {
    use std::io::Write;
    let mut out = std::io::BufWriter::new(std::fs::File::create(path)?);
    serde_json::to_writer_pretty(&mut out, outcome)?;
    out.write_all(b"\n")?;
    out.flush()
}

/// The Monte Carlo result of a count-rule run: the estimate `ell*/(tau_k + 1)` with the interval
/// `[b, a]` times it, and the approximate standard deviation `estimate/sqrt(k)`. A run cut by its
/// cap gives the plain share of occurrences with the Wald interval and no guarantee.
fn count_outcome_result(
    outcome: &praxis::mc::dpmc::CountRunOutcome,
) -> praxis::mc::core::MonteCarloResult {
    match (outcome.estimate, outcome.interval) {
        (Some(estimate), Some((lower, upper))) => praxis::mc::core::MonteCarloResult {
            probability_estimate: estimate,
            num_trials: usize::try_from(outcome.samples).unwrap_or(usize::MAX),
            std_dev: estimate / (outcome.rule.k() as f64).sqrt(),
            confidence_interval_lower: lower,
            confidence_interval_upper: upper,
            successes: usize::try_from(outcome.hits).unwrap_or(usize::MAX),
            peak_rss_mib: outcome.peak_rss_mib,
            peak_vram_mib: None,
        },
        _ => {
            let n = outcome.samples.max(1) as f64;
            let m = (outcome.hits as f64) / n;
            let std_dev = if outcome.samples <= 1 {
                0.0
            } else {
                ((n * m * (1.0 - m)) / (n - 1.0)).sqrt()
            };
            let (lower, upper) = praxis::mc::stats::ci_wald(m, outcome.samples);
            praxis::mc::core::MonteCarloResult {
                probability_estimate: m,
                num_trials: usize::try_from(outcome.samples).unwrap_or(usize::MAX),
                std_dev,
                confidence_interval_lower: lower,
                confidence_interval_upper: upper,
                successes: usize::try_from(outcome.hits).unwrap_or(usize::MAX),
                peak_rss_mib: outcome.peak_rss_mib,
                peak_vram_mib: None,
            }
        }
    }
}
