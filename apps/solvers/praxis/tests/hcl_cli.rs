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
