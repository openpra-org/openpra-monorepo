use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};
use std::time::{SystemTime, UNIX_EPOCH};

/// TOP = (E1 AND E2) OR (E3 AND E4 AND E5), with the exact probability 1e-8 + 1e-9 - 1e-17.
const RARE_MODEL: &str = r#"<?xml version="1.0"?>
<opsa-mef>
  <define-fault-tree name="rare5">
    <define-gate name="TOP">
      <or>
        <gate name="G12"/>
        <gate name="G345"/>
      </or>
    </define-gate>
    <define-gate name="G12">
      <and>
        <basic-event name="E1"/>
        <basic-event name="E2"/>
      </and>
    </define-gate>
    <define-gate name="G345">
      <and>
        <basic-event name="E3"/>
        <basic-event name="E4"/>
        <basic-event name="E5"/>
      </and>
    </define-gate>
    <define-basic-event name="E1"><float value="1e-4"/></define-basic-event>
    <define-basic-event name="E2"><float value="1e-4"/></define-basic-event>
    <define-basic-event name="E3"><float value="1e-3"/></define-basic-event>
    <define-basic-event name="E4"><float value="1e-3"/></define-basic-event>
    <define-basic-event name="E5"><float value="1e-3"/></define-basic-event>
  </define-fault-tree>
</opsa-mef>
"#;

fn scratch(name: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!(
        "praxis-ceis-{}-{unique}-{name}",
        std::process::id()
    ))
}

fn run(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
        .args(args)
        .output()
        .unwrap()
}

/// Runs CE-IS on the rare model with small stages and the flags `extra`, and returns the XML
/// report and the JSON run.
fn run_rare(name: &str, extra: &[&str]) -> (String, serde_json::Value) {
    let model = scratch(&format!("{name}.xml"));
    let report = scratch(&format!("{name}.json"));
    let output = scratch(&format!("{name}-output.xml"));
    fs::write(&model, RARE_MODEL).unwrap();
    let mut args = vec![
        model.to_str().unwrap(),
        "--algorithm",
        "monte-carlo",
        "--vrt",
        "ce-is",
        "--seed",
        "11",
        "--threads",
        "2",
        "--is-stage-samples",
        "2000000,2000000,4000000,0",
        "--is-report",
        report.to_str().unwrap(),
        "--output",
        output.to_str().unwrap(),
    ];
    args.extend_from_slice(extra);
    let result = run(&args);
    let xml = fs::read_to_string(&output);
    let json = fs::read(&report);
    for path in [&model, &report, &output] {
        let _ = fs::remove_file(path);
    }
    assert!(
        result.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&result.stderr)
    );
    (
        xml.unwrap(),
        serde_json::from_slice(&json.unwrap()).unwrap(),
    )
}

#[test]
fn cli_runs_ce_is_and_reports_every_stage() {
    let (xml, outcome) = run_rare("model", &[]);
    assert!(xml.contains(r#"<importance-sampling method="CE-IS" sampler="sparse""#));
    assert_eq!(outcome["sampler"], "sparse");
    assert_eq!(outcome["settings"]["sampler"], "sparse");
    assert!(xml.contains(r#"final-stage="2""#));
    assert_eq!(xml.matches("<stage number=").count(), 3);

    assert_eq!(outcome["method"], "CE-IS");
    assert_eq!(outcome["settings"]["refit_stage"], false);
    assert_eq!(outcome["stages"].as_array().unwrap().len(), 3);
    let stages: u64 = outcome["stages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["samples"].as_u64().unwrap())
        .sum();
    assert_eq!(outcome["samples"].as_u64().unwrap(), stages);
    let exact = 1e-8 + 1e-9 - 1e-17;
    let estimate = outcome["estimate"].as_f64().unwrap();
    let se = outcome["rel_se"].as_f64().unwrap() * estimate;
    assert!(
        (estimate - exact).abs() < 5.0 * se,
        "estimate {estimate}, exact {exact}, se {se}"
    );
    let estimate_xml = format!("<probability-estimate>{estimate}</probability-estimate>");
    assert!(
        xml.contains(&estimate_xml),
        "{estimate_xml} not in the report"
    );
}

#[test]
fn cli_screens_the_pilot_by_default_and_off_restores_the_rule_of_the_study() {
    let (xml, screened) = run_rare("screen", &[]);
    let (xml_off, study) = run_rare("screen-off", &["--is-screen", "off"]);
    assert_eq!(screened["settings"]["screen_z"], 4.0);
    assert!(xml.contains(r#"screen-z="4""#));
    assert!(study["settings"]["screen_z"].is_null());
    assert!(!xml_off.contains("screen-z="));
    assert_eq!(screened["active_inputs"], 5);
    assert!(xml.contains(r#"active-inputs="5""#));
    assert!(study["active_inputs"].is_null());
    assert!(!xml_off.contains("active-inputs="));
    // Every input of this tree passes the screen, so the screen keeps every proposal of the
    // rule of the study, and the two runs give the same estimate.
    assert_eq!(screened["eligible_inputs"], 5);
    assert_eq!(study["eligible_inputs"], 5);
    assert_eq!(screened["base_tilt"], study["base_tilt"]);
    assert_eq!(screened["estimate"], study["estimate"]);
}

#[test]
fn cli_draws_ce_is_with_the_sparse_sampler_by_default_and_with_sliced64_on_request() {
    let (_, default) = run_rare("default", &[]);
    let (_, sparse) = run_rare("sparse", &["--sampler", "sparse"]);
    assert_eq!(sparse["sampler"], "sparse");
    for key in ["estimate", "rel_se", "samples", "final_stage"] {
        assert_eq!(default[key], sparse[key], "{key}");
    }
    let (xml, outcome) = run_rare("sliced64", &["--sampler", "sliced64"]);
    assert!(xml.contains(r#"<importance-sampling method="CE-IS" sampler="sliced64""#));
    assert_eq!(outcome["sampler"], "sliced64");
    assert_eq!(outcome["settings"]["sampler"], "sliced64");
    assert_ne!(outcome["estimate"], default["estimate"]);
    let exact = 1e-8 + 1e-9 - 1e-17;
    let estimate = outcome["estimate"].as_f64().unwrap();
    let se = outcome["rel_se"].as_f64().unwrap() * estimate;
    assert!(
        (estimate - exact).abs() < 5.0 * se,
        "estimate {estimate}, exact {exact}, se {se}"
    );
}

#[test]
fn cli_refuses_ce_is_with_the_count_rule_and_its_flags_without_it() {
    let model = scratch("refuse.xml");
    fs::write(&model, RARE_MODEL).unwrap();
    let path = model.to_str().unwrap();
    let with_count = run(&[
        path,
        "--algorithm",
        "monte-carlo",
        "--vrt",
        "ce-is",
        "--stop-count",
        "10",
    ]);
    let without_vrt = run(&[
        path,
        "--algorithm",
        "monte-carlo",
        "--is-stage-samples",
        "1,2,3,4",
    ]);
    let three_counts = run(&[
        path,
        "--algorithm",
        "monte-carlo",
        "--vrt",
        "ce-is",
        "--is-stage-samples",
        "1,2,3",
    ]);
    let min_without_vrt = run(&[
        path,
        "--algorithm",
        "monte-carlo",
        "--is-min-samples",
        "1000000",
    ]);
    let screen_without_vrt = run(&[path, "--algorithm", "monte-carlo", "--is-screen", "4"]);
    let off_without_vrt = run(&[path, "--algorithm", "monte-carlo", "--is-screen", "off"]);
    let screen = |value| {
        run(&[
            path,
            "--algorithm",
            "monte-carlo",
            "--vrt",
            "ce-is",
            "--is-screen",
            value,
        ])
    };
    let (word, infinite) = (screen("none"), screen("inf"));
    let sparse_without_vrt = run(&[path, "--algorithm", "monte-carlo", "--sampler", "sparse"]);
    let threshold_with_vrt = run(&[
        path,
        "--algorithm",
        "monte-carlo",
        "--vrt",
        "ce-is",
        "--sampler",
        "threshold32",
    ]);
    let _ = fs::remove_file(&model);
    for (label, output) in [
        ("count rule", with_count),
        ("no --vrt ce-is", without_vrt),
        ("three counts", three_counts),
        ("--is-min-samples without --vrt ce-is", min_without_vrt),
        ("--is-screen without --vrt ce-is", screen_without_vrt),
        ("--is-screen off without --vrt ce-is", off_without_vrt),
        ("--is-screen none", word),
        ("--is-screen inf", infinite),
        ("--sampler sparse without --vrt ce-is", sparse_without_vrt),
        ("--sampler threshold32 with --vrt ce-is", threshold_with_vrt),
    ] {
        assert!(!output.status.success(), "{label}: the run did not fail");
    }
}
