use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn cli_quantifies_a_versioned_hcl_request_as_json() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let request_path = std::env::temp_dir().join(format!(
        "praxis-hcl-request-{}-{unique}.json",
        std::process::id()
    ));
    let request = serde_json::json!({
        "schema_version": 1,
        "network": {
            "format": "canonical",
            "variables": [
                {
                    "name": "A",
                    "states": ["false", "true"],
                    "probabilities": [0.8, 0.2]
                },
                {
                    "name": "B",
                    "states": ["false", "true"],
                    "parents": ["A"],
                    "probabilities": [0.9, 0.1, 0.2, 0.8]
                }
            ]
        },
        "bindings": [
            { "event": "A", "node": "A", "true_states": ["true"] },
            { "event": "B", "node": "B", "true_states": ["true"] }
        ]
    });
    fs::write(&request_path, serde_json::to_vec_pretty(&request).unwrap()).unwrap();

    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core/and.xml");
    let output = Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
        .arg(fixture)
        .arg("--hcl-request")
        .arg(&request_path)
        .output()
        .unwrap();
    let _ = fs::remove_file(&request_path);

    assert!(
        output.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let probability = result["probability"].as_f64().unwrap();
    assert!((probability - 0.16).abs() < 1e-12);
    assert_eq!(result["junction_tree"]["num_cliques"], 1);
}

fn top_event_probability(report: &str) -> f64 {
    let start = report.find("<top-event-probability>").unwrap() + "<top-event-probability>".len();
    let end = report[start..].find("</top-event-probability>").unwrap() + start;
    report[start..end].trim().parse().unwrap()
}

#[test]
fn cli_writes_and_quantifies_the_circuit_of_an_hcl_request() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let stem = format!("praxis-hcl-circuit-{}-{unique}", std::process::id());
    let temp = std::env::temp_dir();
    let request_path = temp.join(format!("{stem}.json"));
    let circuit_path = temp.join(format!("{stem}.xml"));
    let report_path = temp.join(format!("{stem}-report.xml"));
    let request = serde_json::json!({
        "schema_version": 1,
        "network": {
            "format": "canonical",
            "variables": [
                {
                    "name": "A",
                    "states": ["false", "true"],
                    "probabilities": [0.8, 0.2]
                },
                {
                    "name": "B",
                    "states": ["false", "true"],
                    "parents": ["A"],
                    "probabilities": [0.9, 0.1, 0.2, 0.8]
                }
            ]
        },
        "bindings": [
            { "event": "A", "node": "A", "true_states": ["true"] },
            { "event": "B", "node": "B", "true_states": ["true"] }
        ],
        "base_evidence": [{ "node": "A", "state": "true" }]
    });
    fs::write(&request_path, serde_json::to_vec_pretty(&request).unwrap()).unwrap();
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core/and.xml");
    let run = |extra: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
            .arg(&fixture)
            .arg("--hcl-request")
            .arg(&request_path)
            .args(extra)
            .output()
            .unwrap()
    };

    let export = run(&[
        "--hcl-circuit",
        "joint",
        "--export-hcl-circuit",
        circuit_path.to_str().unwrap(),
    ]);
    assert!(
        export.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&export.stderr)
    );
    let circuit = fs::read_to_string(&circuit_path).unwrap();
    assert!(circuit.contains(r#"<define-gate name="JOINT">"#));
    assert!(circuit.contains(r#"<define-basic-event name="BN__B__r1__u0">"#));
    assert!(!circuit.contains(r#"<define-basic-event name="C">"#));

    let mut values = Vec::new();
    for target in ["top", "joint", "evidence"] {
        let output = run(&[
            "--hcl-circuit",
            target,
            "--algorithm",
            "bdd",
            "--output",
            report_path.to_str().unwrap(),
        ]);
        assert!(
            output.status.success(),
            "stderr: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        values.push(top_event_probability(
            &fs::read_to_string(&report_path).unwrap(),
        ));
    }
    for path in [&request_path, &circuit_path, &report_path] {
        let _ = fs::remove_file(path);
    }
    assert!((values[0] - 0.16).abs() < 1e-15);
    assert!((values[1] - 0.16).abs() < 1e-15);
    assert!((values[2] - 0.2).abs() < 1e-15);
}

#[test]
fn cli_runs_one_run_inference_of_an_hcl_request() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let stem = format!("praxis-hcl-inference-{}-{unique}", std::process::id());
    let request_path = std::env::temp_dir().join(format!("{stem}.json"));
    let circuit_path = std::env::temp_dir().join(format!("{stem}.xml"));
    let request = serde_json::json!({
        "schema_version": 1,
        "network": {
            "format": "canonical",
            "variables": [
                {
                    "name": "A",
                    "states": ["false", "true"],
                    "probabilities": [0.8, 0.2]
                },
                {
                    "name": "B",
                    "states": ["false", "true"],
                    "parents": ["A"],
                    "probabilities": [0.9, 0.1, 0.2, 0.8]
                }
            ]
        },
        "bindings": [
            { "event": "A", "node": "A", "true_states": ["true"] },
            { "event": "B", "node": "B", "true_states": ["true"] }
        ]
    });
    fs::write(&request_path, serde_json::to_vec_pretty(&request).unwrap()).unwrap();
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core/and.xml");
    let run = |extra: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
            .arg(&fixture)
            .arg("--hcl-request")
            .arg(&request_path)
            .args(["--hcl-circuit", "inference"])
            .args(extra)
            .output()
            .unwrap()
    };

    let export = run(&["--export-hcl-circuit", circuit_path.to_str().unwrap()]);
    assert!(
        export.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&export.stderr)
    );
    let circuit = fs::read_to_string(&circuit_path).unwrap();
    assert!(circuit.contains(r#"<define-gate name="INFERENCE">"#));
    assert!(circuit.contains(r#"<define-gate name="BN__A__is__false">"#));

    let output = run(&[
        "--rel-error",
        "0.1",
        "--num-trials",
        "1000000",
        "--seed",
        "3",
        "--threads",
        "2",
    ]);
    let bdd = run(&["--algorithm", "bdd"]);
    for path in [&request_path, &circuit_path] {
        let _ = fs::remove_file(path);
    }
    assert!(
        output.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(!bdd.status.success());
    assert!(String::from_utf8_lossy(&bdd.stderr).contains("monte-carlo"));

    let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(result["k"], 382);
    // A = false or B = false never meets the top event A AND B, so the cap ends the run.
    assert_eq!(result["stopped_by"], "sample cap");
    assert_eq!(result["samples"], 1_000_000);
    let probability = result["probability"]["value"].as_f64().unwrap();
    assert!((probability - 0.16).abs() < 0.3 * 0.16, "{probability}");
    let states = result["states"].as_array().unwrap();
    assert_eq!(states.len(), 4);
    let state = |node: &str, value: &str| {
        states
            .iter()
            .find(|s| s["node"] == node && s["state"] == value)
            .unwrap()
    };
    // The top event implies A = true and B = true: both counts stop at the same sample.
    assert_eq!(state("A", "true")["backward"]["value"].as_f64(), Some(1.0));
    assert_eq!(state("B", "true")["backward"]["value"].as_f64(), Some(1.0));
    let forward = state("A", "true")["forward"]["value"].as_f64().unwrap();
    assert!((forward - 0.8).abs() < 0.3 * 0.8, "{forward}");
    let zero = &state("A", "false")["forward"];
    assert_eq!(zero["basis"], "fixed_n");
    assert_eq!(zero["value"].as_f64(), Some(0.0));
    assert!(zero["upper"].as_f64().unwrap() > 0.0);
    assert!(result["top_count"].is_object());
    assert!(state("A", "true")["joint_count"].is_object());
    assert!(result.get("importance").is_none());
}

#[test]
fn cli_runs_one_run_inference_with_ce_is_for_the_top_event() {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let request_path = std::env::temp_dir().join(format!(
        "praxis-hcl-inference-ceis-{}-{unique}.json",
        std::process::id()
    ));
    // TOP = A AND B with P(A) = 1e-3, P(B | A) = 1e-3 and P(B | not A) = 1e-4: P(TOP) = 1e-6.
    let request = serde_json::json!({
        "schema_version": 1,
        "network": {
            "format": "canonical",
            "variables": [
                {
                    "name": "A",
                    "states": ["false", "true"],
                    "probabilities": [0.999, 0.001]
                },
                {
                    "name": "B",
                    "states": ["false", "true"],
                    "parents": ["A"],
                    "probabilities": [0.9999, 0.0001, 0.999, 0.001]
                }
            ]
        },
        "bindings": [
            { "event": "A", "node": "A", "true_states": ["true"] },
            { "event": "B", "node": "B", "true_states": ["true"] }
        ]
    });
    fs::write(&request_path, serde_json::to_vec_pretty(&request).unwrap()).unwrap();
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core/and.xml");
    let run = |extra: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
            .arg(&fixture)
            .arg("--hcl-request")
            .arg(&request_path)
            .args(["--hcl-circuit", "inference"])
            .args([
                "--rel-error",
                "0.05",
                "--num-trials",
                "50000000",
                "--seed",
                "7",
                "--threads",
                "2",
            ])
            .args(extra)
            .output()
            .unwrap()
    };
    let output = run(&[
        "--vrt",
        "ce-is",
        "--is-stage-samples",
        "262144,1048576,8388608,0",
    ]);
    let importance = run(&["--vrt", "importance"]);
    let report = run(&["--vrt", "ce-is", "--is-report", "unused.json"]);
    let _ = fs::remove_file(&request_path);
    assert!(
        output.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(!importance.status.success());
    assert!(String::from_utf8_lossy(&importance.stderr).contains("--vrt ce-is only"));
    assert!(!report.status.success());
    assert!(String::from_utf8_lossy(&report.stderr).contains("--is-report"));

    let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert!(result["method"].as_str().unwrap().starts_with("CE-IS"));
    assert_eq!(result["sampler"], "sliced64");
    assert!(result.get("top_count").is_none());
    let is = &result["importance"];
    assert_eq!(is["sampler"], "sparse");
    assert_eq!(is["joints"], 4);
    assert_eq!(is["joint_stop"], true);
    let holds = |value: &serde_json::Value, exact: f64| {
        let lower = value["lower"].as_f64().unwrap();
        let upper = value["upper"].as_f64().unwrap();
        assert!(lower <= exact && exact <= upper, "{value} for {exact}");
    };
    let probability = &result["probability"];
    assert_eq!(probability["basis"], "importance_sampling");
    holds(probability, 1e-6);
    assert!((probability["value"].as_f64().unwrap() - 1e-6).abs() < 0.05 * 1e-6);

    let states = result["states"].as_array().unwrap();
    let state = |node: &str, value: &str| {
        states
            .iter()
            .find(|s| s["node"] == node && s["state"] == value)
            .unwrap()
    };
    // The top event implies A = true and B = true: their shares are 1, and the other states
    // have no hits.
    for node in ["A", "B"] {
        let hit = state(node, "true");
        assert_eq!(hit["backward"]["value"].as_f64(), Some(1.0));
        assert_eq!(hit["backward"]["basis"], "importance_sampling");
        assert!(hit["joint_weighted"]["hits"].as_u64().unwrap() > 0);
        assert!(hit.get("joint_count").is_none());
        let none = state(node, "false");
        assert_eq!(none["backward"]["basis"], "no_hits");
        assert_eq!(none["backward"]["value"].as_f64(), Some(0.0));
        assert!(none["backward"]["upper"].is_null());
        assert_eq!(none["forward"]["basis"], "no_hits");
        assert_eq!(none["joint_weighted"]["hits"], 0);
    }
    // The forward value is the CE-IS joint over the counted prior, and its interval divides the
    // limits crosswise. P(TOP | A) = 1e-3 and P(TOP | B) = 1e-6 / (1e-6 + 0.999e-4); over 40
    // seeds the forward values have a standard deviation of about 2.4 %.
    let number = |value: &serde_json::Value, key: &str| value[key].as_f64().unwrap();
    let close = |a: f64, b: f64| (a - b).abs() <= 1e-12 * b.abs();
    for (node, exact) in [("A", 1e-3), ("B", 1e-6 / (1e-6 + 0.999e-4))] {
        let hit = state(node, "true");
        let (forward, prior, joint) = (&hit["forward"], &hit["prior"], &hit["joint_weighted"]);
        assert_eq!(prior["basis"], "count_rule");
        let value = number(forward, "value");
        assert!(close(
            value,
            number(joint, "estimate") / number(prior, "value")
        ));
        assert!(close(
            number(forward, "lower"),
            number(joint, "lower") / number(prior, "upper")
        ));
        assert!(close(
            number(forward, "upper"),
            number(joint, "upper") / number(prior, "lower")
        ));
        assert!(
            (value - exact).abs() < 0.15 * exact,
            "{forward} for {exact}"
        );
    }
    let confidence = state("A", "true")["forward"]["confidence"]
        .as_f64()
        .unwrap();
    let c_star = result["count_confidence"].as_f64().unwrap();
    assert!((confidence - (c_star - 0.01)).abs() < 1e-12, "{confidence}");
}

#[test]
fn cli_rejects_a_circuit_without_an_hcl_request() {
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/core/and.xml");
    let output = Command::new(env!("CARGO_BIN_EXE_praxis-cli"))
        .arg(fixture)
        .args(["--hcl-circuit", "top"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("--hcl-request"));
}
