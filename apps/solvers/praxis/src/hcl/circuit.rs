//! Row-form circuit of an HCL model.
//!
//! The builder writes the Bayesian network of an HCL model as logic over
//! independent basic events, so that every PRAXIS algorithm reads the hybrid
//! model as one fault tree. Each row of a conditional probability table with
//! `K` states gets a chain of `K - 1` inputs. Input `u_j` of a row has the
//! probability `q_j = theta_j / (theta_j + ... + theta_{K-1})`, and the row
//! selects state `s` when `u_0 ... u_{s-1}` are false and `u_s` is true (the
//! last state needs no input of its own). The indicator of a state is the OR
//! over the rows of the parent indicators AND that chain condition. A bound
//! basic event becomes the OR of the indicators of its true states.
//!
//! Generated names:
//! - `BN__{node}__r{row}__u{j}`: chain input `j` of a table row;
//! - `NOT__{input}`: the negation of a chain input;
//! - `BN__{node}__is__{state}`: the indicator of a state;
//! - `BN__{node}__is__{state}__r{row}`: one row term of an indicator;
//! - `EV__{event}`: a bound basic event;
//! - `EVIDENCE`: the AND of the base evidence;
//! - `JOINT`: the top event AND `EVIDENCE`;
//! - `INFERENCE`: the root of an inference circuit, the OR of the top event, `EVIDENCE` and
//!   the indicator of every state of every network node.
//!
//! Node and state names keep ASCII letters, digits, `_` and `-`; any other
//! character becomes `_`. A generated name that meets another name is an
//! error.

use std::collections::{HashMap, HashSet};

use crate::core::event::BasicEvent;
use crate::core::fault_tree::FaultTree;
use crate::core::gate::{Formula, Gate};
use crate::hcl::{CanonicalBayesianNetwork, HclBindingSpec, HclEvidenceSpec};
use crate::{PraxisError, Result};

/// Name of the gate that holds the base evidence.
pub const HCL_CIRCUIT_EVIDENCE: &str = "EVIDENCE";
/// Name of the gate that holds the top event AND the base evidence.
pub const HCL_CIRCUIT_JOINT: &str = "JOINT";
/// Name of the root of an inference circuit. Its value is not used: it only keeps the top
/// event, the base evidence and every state indicator in the circuit.
pub const HCL_CIRCUIT_INFERENCE_ROOT: &str = "INFERENCE";

/// The event that the circuit computes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum HclCircuitTarget {
    /// The top event of the fault tree. The base evidence is not applied.
    Top,
    /// The top event AND the base evidence, gate `JOINT`.
    Joint,
    /// The base evidence alone, gate `EVIDENCE`.
    Evidence,
}

/// Sizes of a circuit after it is cut to the elements that its top reaches.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct HclCircuitStats {
    /// Network nodes that have at least one chain input in the circuit.
    pub network_nodes: usize,
    /// Chain inputs in the circuit.
    pub chain_inputs: usize,
    /// Indicator, row-term and negation gates in the circuit.
    pub network_gates: usize,
    /// Bound basic events, each now an `EV__` gate.
    pub bound_events: usize,
    /// All gates in the circuit.
    pub gates: usize,
    /// All basic events in the circuit, chain inputs included.
    pub basic_events: usize,
}

/// A hybrid model written as one fault tree over independent basic events.
#[derive(Clone, Debug)]
pub struct HclCircuit {
    pub fault_tree: FaultTree,
    pub stats: HclCircuitStats,
}

/// The gate of an inference circuit that is true when a network node is in a state.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HclStateIndicator {
    pub node: String,
    pub state: String,
    /// `BN__{node}__is__{state}`; for state 1 of a binary node, the NOT of state 0.
    pub gate: String,
}

/// A hybrid model written as one circuit whose root reaches the top event, the base evidence
/// and the indicator of every state of every network node, so that one Monte Carlo run can
/// count all of them; see [`build_hcl_inference_circuit`].
#[derive(Clone, Debug)]
pub struct HclInferenceCircuit {
    /// The circuit; its top event is the OR root `INFERENCE`, whose value is not used.
    pub circuit: HclCircuit,
    /// The top event of the fault tree in the circuit: a gate, a bound event `EV__...` or a
    /// basic event.
    pub top: String,
    /// Gate `EVIDENCE`, when the base evidence is not empty.
    pub evidence: Option<String>,
    /// The base evidence of the request.
    pub base_evidence: Vec<HclEvidenceSpec>,
    /// Every state of every network node, in the order of the nodes and of their states.
    pub states: Vec<HclStateIndicator>,
}

/// The element at which the construction cuts the circuit.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum CircuitRoot {
    Target(HclCircuitTarget),
    Inference,
}

/// The circuit and the names that an inference reads from it.
struct Assembled {
    circuit: HclCircuit,
    top: String,
    evidence: Option<String>,
    states: Vec<HclStateIndicator>,
}

/// Writes a fault tree, its Bayesian network, the bindings and the base
/// evidence as one circuit over independent basic events.
///
/// The result keeps only the gates, basic events and house events that the
/// target reaches. It keeps the parameters, the mission time and the CCF
/// groups that touch a kept basic event. The probability of the circuit is
/// `P(top)`, `P(top AND evidence)` or `P(evidence)`, by the target, so that
/// `P(top | evidence) = P(JOINT) / P(EVIDENCE)`.
pub fn build_hcl_circuit(
    fault_tree: &FaultTree,
    network: &CanonicalBayesianNetwork,
    bindings: &[HclBindingSpec],
    base_evidence: &[HclEvidenceSpec],
    target: HclCircuitTarget,
) -> Result<HclCircuit> {
    assemble(
        fault_tree,
        network,
        bindings,
        base_evidence,
        CircuitRoot::Target(target),
    )
    .map(|assembled| assembled.circuit)
}

/// Writes a fault tree, its Bayesian network, the bindings and the base evidence as one
/// circuit whose root `INFERENCE` is the OR of the top event, the base evidence (gate
/// `EVIDENCE`, when it is not empty) and the indicator of every state of every network node.
///
/// The root only keeps these events in the circuit, so that one Monte Carlo run of the circuit
/// can count each of them and their conjunctions: with the base evidence `E`,
/// `P(top | V = s, E) = P(top AND V = s AND E) / P(V = s AND E)` and
/// `P(V = s | top, E) = P(top AND V = s AND E) / P(top AND E)`.
pub fn build_hcl_inference_circuit(
    fault_tree: &FaultTree,
    network: &CanonicalBayesianNetwork,
    bindings: &[HclBindingSpec],
    base_evidence: &[HclEvidenceSpec],
) -> Result<HclInferenceCircuit> {
    let assembled = assemble(
        fault_tree,
        network,
        bindings,
        base_evidence,
        CircuitRoot::Inference,
    )?;
    Ok(HclInferenceCircuit {
        circuit: assembled.circuit,
        top: assembled.top,
        evidence: assembled.evidence,
        base_evidence: base_evidence.to_vec(),
        states: assembled.states,
    })
}

fn assemble(
    fault_tree: &FaultTree,
    network: &CanonicalBayesianNetwork,
    bindings: &[HclBindingSpec],
    base_evidence: &[HclEvidenceSpec],
    root: CircuitRoot,
) -> Result<Assembled> {
    let index = NetworkIndex::new(network)?;
    network.clone().into_graph()?;
    let mut names: HashSet<String> = fault_tree
        .gates()
        .keys()
        .chain(fault_tree.basic_events().keys())
        .chain(fault_tree.house_events().keys())
        .cloned()
        .collect();
    let mut builder = Builder::new(&index, &mut names);

    let mut renamed: HashMap<String, String> = HashMap::new();
    for binding in bindings {
        let event = binding.event.as_str();
        if fault_tree.get_basic_event(event).is_none() {
            return Err(circuit_error(format!(
                "bound event '{event}' is not a basic event of the fault tree"
            )));
        }
        if renamed.contains_key(event) {
            return Err(circuit_error(format!("event '{event}' is bound twice")));
        }
        if let Some(group) = fault_tree.ccf_groups().values().find(|group| {
            group.element().id() == event || group.members.iter().any(|member| member == event)
        }) {
            return Err(circuit_error(format!(
                "bound event '{event}' belongs to CCF group '{}'",
                group.element().id()
            )));
        }
        let node = index.node(&binding.node)?;
        if binding.true_states.is_empty() {
            return Err(circuit_error(format!(
                "binding of event '{event}' lists no true states"
            )));
        }
        let mut states = Vec::with_capacity(binding.true_states.len());
        for state in &binding.true_states {
            let state = index.state(node, state)?;
            if states.contains(&state) {
                return Err(circuit_error(format!(
                    "binding of event '{event}' lists state '{}' twice",
                    index.variables[node].states[state]
                )));
            }
            states.push(state);
        }
        let name = format!("EV__{event}");
        builder.reserve(&name)?;
        let mut gate = Gate::new(name.clone(), Formula::Or)?;
        for state in states {
            gate.add_operand(builder.indicator(node, state)?);
        }
        builder.bound_gates.insert(name.clone());
        builder.gates.push(gate);
        renamed.insert(event.to_string(), name);
    }

    let mut evidence = Vec::with_capacity(base_evidence.len());
    let mut evidence_nodes = HashSet::new();
    for item in base_evidence {
        let node = index.node(&item.node)?;
        if !evidence_nodes.insert(node) {
            return Err(circuit_error(format!(
                "base evidence names node '{}' twice",
                item.node
            )));
        }
        evidence.push((node, index.state(node, &item.state)?));
    }

    let original_top = fault_tree.top_event();
    let top = renamed
        .get(original_top)
        .cloned()
        .unwrap_or_else(|| original_top.to_string());
    let mut evidence_gate = None;
    let mut states = Vec::new();
    let target_name = match root {
        CircuitRoot::Target(HclCircuitTarget::Top) => top.clone(),
        CircuitRoot::Target(target) => {
            if evidence.is_empty() {
                return Err(circuit_error(
                    "the joint and evidence circuits need base evidence".to_string(),
                ));
            }
            builder.evidence_gate(&evidence)?;
            if target == HclCircuitTarget::Joint {
                builder.reserve(HCL_CIRCUIT_JOINT)?;
                let mut gate = Gate::new(HCL_CIRCUIT_JOINT.to_string(), Formula::And)?;
                gate.add_operand(top.clone());
                gate.add_operand(HCL_CIRCUIT_EVIDENCE.to_string());
                builder.gates.push(gate);
                HCL_CIRCUIT_JOINT.to_string()
            } else {
                HCL_CIRCUIT_EVIDENCE.to_string()
            }
        }
        CircuitRoot::Inference => {
            let mut operands = vec![top.clone()];
            if !evidence.is_empty() {
                builder.evidence_gate(&evidence)?;
                operands.push(HCL_CIRCUIT_EVIDENCE.to_string());
                evidence_gate = Some(HCL_CIRCUIT_EVIDENCE.to_string());
            }
            for (node, variable) in index.variables.iter().enumerate() {
                for (state, state_name) in variable.states.iter().enumerate() {
                    let gate = builder.indicator(node, state)?;
                    states.push(HclStateIndicator {
                        node: variable.name.clone(),
                        state: state_name.clone(),
                        gate: gate.clone(),
                    });
                    operands.push(gate);
                }
            }
            builder.reserve(HCL_CIRCUIT_INFERENCE_ROOT)?;
            let mut gate = Gate::new(HCL_CIRCUIT_INFERENCE_ROOT.to_string(), Formula::Or)?;
            for operand in operands {
                gate.add_operand(operand);
            }
            builder.gates.push(gate);
            HCL_CIRCUIT_INFERENCE_ROOT.to_string()
        }
    };

    let Builder {
        gates: new_gates,
        inputs,
        input_nodes,
        network_gates,
        bound_gates,
        ..
    } = builder;
    let mut gates: HashMap<String, Gate> = fault_tree
        .gates()
        .iter()
        .map(|(id, gate)| {
            let mut gate = gate.clone();
            for operand in gate.operands_mut() {
                if let Some(name) = renamed.get(operand.as_str()) {
                    operand.clone_from(name);
                }
            }
            (id.clone(), gate)
        })
        .collect();
    for gate in new_gates {
        gates.insert(gate.element().id().to_string(), gate);
    }
    let mut events: HashMap<String, BasicEvent> = fault_tree
        .basic_events()
        .iter()
        .filter(|(id, _)| !renamed.contains_key(id.as_str()))
        .map(|(id, event)| (id.clone(), event.clone()))
        .collect();
    for input in inputs {
        events.insert(input.element().id().to_string(), input);
    }

    let mut circuit = FaultTree::new(fault_tree.element().id(), target_name.clone())?;
    if let Some(name) = fault_tree.element().name() {
        circuit.element_mut().set_name(name.to_string());
    }
    circuit
        .element_mut()
        .set_label(fault_tree.element().label().map(str::to_string));
    for (name, value) in fault_tree.parameters() {
        circuit.set_parameter(name.clone(), value.clone());
    }
    circuit.set_mission_time(fault_tree.mission_time());

    let mut stats = HclCircuitStats::default();
    let mut nodes_used = HashSet::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut stack = vec![target_name];
    while let Some(id) = stack.pop() {
        if !seen.insert(id.clone()) {
            continue;
        }
        if let Some(gate) = gates.remove(&id) {
            stack.extend(gate.operands().iter().rev().cloned());
            if network_gates.contains(&id) {
                stats.network_gates += 1;
            } else if bound_gates.contains(&id) {
                stats.bound_events += 1;
            }
            circuit.add_gate(gate)?;
        } else if let Some(event) = events.remove(&id) {
            if let Some(&node) = input_nodes.get(&id) {
                stats.chain_inputs += 1;
                nodes_used.insert(node);
            }
            circuit.add_basic_event(event)?;
        } else if let Some(house) = fault_tree.get_house_event(&id) {
            circuit.add_house_event(house.clone())?;
        } else {
            return Err(circuit_error(format!(
                "element '{id}' is not a gate, a basic event or a house event of the fault tree"
            )));
        }
    }
    let mut groups: Vec<_> = fault_tree.ccf_groups().values().collect();
    groups.sort_by(|left, right| left.element().id().cmp(right.element().id()));
    for group in groups {
        let touches = std::iter::once(group.element().id())
            .chain(group.members.iter().map(String::as_str))
            .any(|id| circuit.get_basic_event(id).is_some());
        if touches {
            circuit.add_ccf_group(group.clone())?;
        }
    }
    stats.network_nodes = nodes_used.len();
    stats.gates = circuit.gates().len();
    stats.basic_events = circuit.basic_events().len();
    Ok(Assembled {
        circuit: HclCircuit {
            fault_tree: circuit,
            stats,
        },
        top,
        evidence: evidence_gate,
        states,
    })
}

/// Read-only view of the network with indices in place of names.
struct NetworkIndex<'a> {
    variables: &'a [crate::hcl::CanonicalBayesianVariable],
    by_name: HashMap<&'a str, usize>,
    parents: Vec<Vec<usize>>,
    rows: Vec<usize>,
    node_tokens: Vec<String>,
    state_tokens: Vec<Vec<String>>,
}

impl<'a> NetworkIndex<'a> {
    fn new(network: &'a CanonicalBayesianNetwork) -> Result<Self> {
        let variables = network.variables.as_slice();
        let mut by_name = HashMap::with_capacity(variables.len());
        for (position, variable) in variables.iter().enumerate() {
            if by_name.insert(variable.name.as_str(), position).is_some() {
                return Err(circuit_error(format!(
                    "network node '{}' is defined twice",
                    variable.name
                )));
            }
            if variable.states.len() < 2 {
                return Err(circuit_error(format!(
                    "network node '{}' has {} state(s); the circuit needs at least 2",
                    variable.name,
                    variable.states.len()
                )));
            }
        }
        let mut parents = Vec::with_capacity(variables.len());
        let mut rows = Vec::with_capacity(variables.len());
        for variable in variables {
            let mut node_parents = Vec::with_capacity(variable.parents.len());
            let mut row_count: usize = 1;
            for parent in &variable.parents {
                let &position = by_name.get(parent.as_str()).ok_or_else(|| {
                    circuit_error(format!(
                        "network node '{}' names an unknown parent '{parent}'",
                        variable.name
                    ))
                })?;
                node_parents.push(position);
                row_count = row_count
                    .checked_mul(variables[position].states.len())
                    .ok_or_else(|| {
                        circuit_error(format!(
                            "the table of network node '{}' is too large",
                            variable.name
                        ))
                    })?;
            }
            if row_count.checked_mul(variable.states.len()) != Some(variable.probabilities.len()) {
                return Err(circuit_error(format!(
                    "network node '{}' has {} probabilities; expected {} rows of {}",
                    variable.name,
                    variable.probabilities.len(),
                    row_count,
                    variable.states.len()
                )));
            }
            parents.push(node_parents);
            rows.push(row_count);
        }
        Ok(Self {
            variables,
            by_name,
            parents,
            rows,
            node_tokens: variables
                .iter()
                .map(|variable| name_token(&variable.name))
                .collect(),
            state_tokens: variables
                .iter()
                .map(|variable| variable.states.iter().map(|s| name_token(s)).collect())
                .collect(),
        })
    }

    fn node(&self, name: &str) -> Result<usize> {
        self.by_name
            .get(name)
            .copied()
            .ok_or_else(|| circuit_error(format!("unknown network node '{name}'")))
    }

    fn state(&self, node: usize, state: &str) -> Result<usize> {
        let variable = &self.variables[node];
        variable
            .states
            .iter()
            .position(|candidate| candidate == state)
            .ok_or_else(|| {
                circuit_error(format!(
                    "network node '{}' has no state '{state}'",
                    variable.name
                ))
            })
    }

    /// Parent states of a table row; the last parent varies fastest.
    fn row_states(&self, node: usize, row: usize) -> Vec<usize> {
        let parents = &self.parents[node];
        let mut states = vec![0; parents.len()];
        let mut rest = row;
        for (slot, &parent) in states.iter_mut().zip(parents).rev() {
            let radix = self.variables[parent].states.len();
            *slot = rest % radix;
            rest /= radix;
        }
        states
    }
}

/// Mutable part of the construction; the network itself stays read-only.
struct Builder<'a> {
    index: &'a NetworkIndex<'a>,
    names: &'a mut HashSet<String>,
    gates: Vec<Gate>,
    inputs: Vec<BasicEvent>,
    input_nodes: HashMap<String, usize>,
    network_gates: HashSet<String>,
    bound_gates: HashSet<String>,
    chain_inputs: HashMap<(usize, usize, usize), String>,
    negations: HashMap<String, String>,
    indicators: HashMap<(usize, usize), String>,
    active: HashSet<usize>,
}

impl<'a> Builder<'a> {
    fn new(index: &'a NetworkIndex<'a>, names: &'a mut HashSet<String>) -> Self {
        Self {
            index,
            names,
            gates: Vec::new(),
            inputs: Vec::new(),
            input_nodes: HashMap::new(),
            network_gates: HashSet::new(),
            bound_gates: HashSet::new(),
            chain_inputs: HashMap::new(),
            negations: HashMap::new(),
            indicators: HashMap::new(),
            active: HashSet::new(),
        }
    }

    fn reserve(&mut self, name: &str) -> Result<()> {
        if self.names.insert(name.to_string()) {
            Ok(())
        } else {
            Err(circuit_error(format!(
                "generated name '{name}' is already in use; rename the node, the state or the element"
            )))
        }
    }

    fn add_network_gate(
        &mut self,
        name: String,
        formula: Formula,
        operands: Vec<String>,
    ) -> Result<()> {
        self.reserve(&name)?;
        let mut gate = Gate::new(name.clone(), formula)?;
        for operand in operands {
            gate.add_operand(operand);
        }
        self.network_gates.insert(name);
        self.gates.push(gate);
        Ok(())
    }

    /// Gate `EVIDENCE`: the AND of the indicators of the base evidence.
    fn evidence_gate(&mut self, evidence: &[(usize, usize)]) -> Result<()> {
        self.reserve(HCL_CIRCUIT_EVIDENCE)?;
        let mut gate = Gate::new(HCL_CIRCUIT_EVIDENCE.to_string(), Formula::And)?;
        for &(node, state) in evidence {
            gate.add_operand(self.indicator(node, state)?);
        }
        self.gates.push(gate);
        Ok(())
    }

    /// Gate that is true exactly when `node` is in `state`.
    fn indicator(&mut self, node: usize, state: usize) -> Result<String> {
        if let Some(name) = self.indicators.get(&(node, state)) {
            return Ok(name.clone());
        }
        let index = self.index;
        let name = format!(
            "BN__{}__is__{}",
            index.node_tokens[node], index.state_tokens[node][state]
        );
        let cardinality = index.variables[node].states.len();
        if cardinality == 2 && state == 1 {
            let first = self.indicator(node, 0)?;
            self.add_network_gate(name.clone(), Formula::Not, vec![first])?;
            self.indicators.insert((node, state), name.clone());
            return Ok(name);
        }
        if !self.active.insert(node) {
            return Err(circuit_error(format!(
                "the network has a cycle through node '{}'",
                index.variables[node].name
            )));
        }
        let probabilities = &index.variables[node].probabilities;
        let mut terms = Vec::with_capacity(index.rows[node]);
        for row in 0..index.rows[node] {
            let theta = &probabilities[row * cardinality..(row + 1) * cardinality];
            let parent_states = index.row_states(node, row);
            let mut children = Vec::with_capacity(parent_states.len() + state + 1);
            for (&parent, &parent_state) in index.parents[node].iter().zip(&parent_states) {
                children.push(self.indicator(parent, parent_state)?);
            }
            for j in 0..state {
                let input = self.chain_input(node, row, j, theta)?;
                children.push(self.negation(&input)?);
            }
            if state < cardinality - 1 {
                children.push(self.chain_input(node, row, state, theta)?);
            }
            if children.len() == 1 {
                terms.extend(children);
            } else {
                let term = format!("{name}__r{row}");
                self.add_network_gate(term.clone(), Formula::And, children)?;
                terms.push(term);
            }
        }
        self.active.remove(&node);
        self.add_network_gate(name.clone(), Formula::Or, terms)?;
        self.indicators.insert((node, state), name.clone());
        Ok(name)
    }

    /// Input `j` of a table row: true with `theta_j / (theta_j + ... + theta_{K-1})`.
    fn chain_input(&mut self, node: usize, row: usize, j: usize, theta: &[f64]) -> Result<String> {
        if let Some(name) = self.chain_inputs.get(&(node, row, j)) {
            return Ok(name.clone());
        }
        let name = format!("BN__{}__r{row}__u{j}", self.index.node_tokens[node]);
        self.reserve(&name)?;
        self.inputs
            .push(BasicEvent::new(name.clone(), chain_probability(theta, j))?);
        self.input_nodes.insert(name.clone(), node);
        self.chain_inputs.insert((node, row, j), name.clone());
        Ok(name)
    }

    fn negation(&mut self, input: &str) -> Result<String> {
        if let Some(name) = self.negations.get(input) {
            return Ok(name.clone());
        }
        let name = format!("NOT__{input}");
        self.add_network_gate(name.clone(), Formula::Not, vec![input.to_string()])?;
        self.negations.insert(input.to_string(), name.clone());
        Ok(name)
    }
}

/// `theta_j / (theta_j + ... + theta_{K-1})` in [0, 1], and 0 when the rest
/// of the row is 0. The exact sum keeps `q_j = 1` when every later state has
/// probability 0.
fn chain_probability(theta: &[f64], j: usize) -> f64 {
    let rest = exact_sum(&theta[j..]);
    if rest > 0.0 {
        (theta[j] / rest).clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Correctly rounded sum of finite values (Shewchuk's partials, as in
/// CPython's `math.fsum`, with its half-even correction).
fn exact_sum(values: &[f64]) -> f64 {
    if values.iter().any(|value| !value.is_finite()) {
        return values.iter().sum();
    }
    let mut partials: Vec<f64> = Vec::new();
    for &value in values {
        let mut x = value;
        let mut kept = 0;
        for position in 0..partials.len() {
            let mut y = partials[position];
            if x.abs() < y.abs() {
                std::mem::swap(&mut x, &mut y);
            }
            let hi = x + y;
            let lo = y - (hi - x);
            if lo != 0.0 {
                partials[kept] = lo;
                kept += 1;
            }
            x = hi;
        }
        partials.truncate(kept);
        if x != 0.0 {
            partials.push(x);
        }
    }
    let Some(mut n) = partials.len().checked_sub(1) else {
        return 0.0;
    };
    let mut hi = partials[n];
    let mut lo = 0.0;
    while n > 0 {
        let x = hi;
        n -= 1;
        let y = partials[n];
        hi = x + y;
        lo = y - (hi - x);
        if lo != 0.0 {
            break;
        }
    }
    if n > 0 && ((lo < 0.0 && partials[n - 1] < 0.0) || (lo > 0.0 && partials[n - 1] > 0.0)) {
        let y = lo * 2.0;
        let x = hi + y;
        if y == x - hi {
            hi = x;
        }
    }
    hi
}

fn name_token(name: &str) -> String {
    name.chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '_' || character == '-' {
                character
            } else {
                '_'
            }
        })
        .collect()
}

fn circuit_error(message: String) -> PraxisError {
    PraxisError::Hcl(format!("HCL circuit: {message}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::algorithms::build::{build_bdd, BuildOptions};
    use crate::core::event::HouseEvent;
    use crate::expression::Expr;
    use crate::hcl::{
        quantify_hcl, query_bayesian_network, CanonicalBayesianVariable, HclModel, HclSettings,
    };
    use crate::io::parser::{parse_any_mef, ParsedInput};
    use crate::io::serializer::write_fault_tree_model;

    fn exact(tree: &FaultTree) -> f64 {
        let build = build_bdd(tree, BuildOptions::default()).unwrap();
        build.bdd.probability(build.root)
    }

    fn variable(
        name: &str,
        states: &[&str],
        parents: &[&str],
        table: &[f64],
    ) -> CanonicalBayesianVariable {
        CanonicalBayesianVariable {
            name: name.to_string(),
            states: states.iter().map(|state| state.to_string()).collect(),
            parents: parents.iter().map(|parent| parent.to_string()).collect(),
            probabilities: table.to_vec(),
        }
    }

    fn binding(event: &str, node: &str, states: &[&str]) -> HclBindingSpec {
        HclBindingSpec {
            event: event.to_string(),
            node: node.to_string(),
            true_states: states.iter().map(|state| state.to_string()).collect(),
        }
    }

    fn evidence(node: &str, state: &str) -> HclEvidenceSpec {
        HclEvidenceSpec {
            node: node.to_string(),
            state: state.to_string(),
        }
    }

    fn and_tree() -> FaultTree {
        let mut tree = FaultTree::new("FT", "TOP").unwrap();
        let mut gate = Gate::new("TOP".to_string(), Formula::And).unwrap();
        gate.add_operand("A".to_string());
        gate.add_operand("B".to_string());
        tree.add_gate(gate).unwrap();
        for (name, probability) in [("A", 0.5), ("B", 0.25), ("C", 0.3)] {
            tree.add_basic_event(BasicEvent::new(name.to_string(), probability).unwrap())
                .unwrap();
        }
        tree
    }

    fn two_nodes() -> CanonicalBayesianNetwork {
        CanonicalBayesianNetwork {
            id: None,
            variables: vec![
                variable("A", &["false", "true"], &[], &[0.8, 0.2]),
                variable("B", &["false", "true"], &["A"], &[0.9, 0.1, 0.2, 0.8]),
            ],
        }
    }

    /// PGA with 3 states, a binary DG under PGA, and a 4-state W under PGA
    /// whose first row has a zero entry, so that one input has q = 1.
    fn seismic() -> (FaultTree, CanonicalBayesianNetwork, Vec<HclBindingSpec>) {
        let mut tree = FaultTree::new("SEISMIC", "TOP").unwrap();
        let mut top = Gate::new("TOP".to_string(), Formula::Or).unwrap();
        top.add_operand("G1".to_string());
        top.add_operand("PUMP".to_string());
        tree.add_gate(top).unwrap();
        let mut g1 = Gate::new("G1".to_string(), Formula::And).unwrap();
        for operand in ["DG", "WAVE", "VALVE"] {
            g1.add_operand(operand.to_string());
        }
        tree.add_gate(g1).unwrap();
        for (name, probability) in [("DG", 0.1), ("WAVE", 0.1), ("VALVE", 0.3), ("PUMP", 0.002)] {
            tree.add_basic_event(BasicEvent::new(name.to_string(), probability).unwrap())
                .unwrap();
        }
        let network = CanonicalBayesianNetwork {
            id: None,
            variables: vec![
                variable("PGA", &["None", "PGA_1", "PGA_2"], &[], &[0.7, 0.2, 0.1]),
                variable(
                    "DG",
                    &["False", "True"],
                    &["PGA"],
                    &[0.99, 0.01, 0.6, 0.4, 0.2, 0.8],
                ),
                variable(
                    "W",
                    &["W0", "W1", "W2", "W3"],
                    &["PGA"],
                    &[
                        0.9, 0.1, 0.0, 0.0, //
                        0.5, 0.2, 0.2, 0.1, //
                        0.1, 0.2, 0.3, 0.4,
                    ],
                ),
            ],
        };
        let bindings = vec![
            binding("DG", "DG", &["True"]),
            binding("WAVE", "W", &["W2", "W3"]),
        ];
        (tree, network, bindings)
    }

    fn hcl(
        tree: &FaultTree,
        network: &CanonicalBayesianNetwork,
        bindings: &[HclBindingSpec],
        base_evidence: &[HclEvidenceSpec],
    ) -> f64 {
        let model = HclModel::new(tree.clone(), network.clone().into_graph().unwrap())
            .unwrap()
            .with_bindings(bindings.to_vec())
            .with_base_evidence(base_evidence.to_vec());
        quantify_hcl(&model, &HclSettings::default())
            .unwrap()
            .probability
    }

    #[test]
    fn exact_sum_matches_correctly_rounded_sums() {
        assert_eq!(exact_sum(&[]), 0.0);
        assert_eq!(exact_sum(&[0.1, 0.2, 0.3]), 0.6);
        assert_eq!(exact_sum(&[1e-16, 1.0, 1e16]), 10000000000000002.0);
        assert_eq!(exact_sum(&[1.0, 1e100, 1.0, -1e100]), 2.0);
        assert_eq!(exact_sum(&[0.1; 10]), 1.0);
    }

    #[test]
    fn chain_probability_keeps_one_when_later_states_are_zero() {
        assert_eq!(chain_probability(&[0.0, 0.3, 0.0], 1), 1.0);
        assert_eq!(chain_probability(&[0.5, 0.0, 0.0], 1), 0.0);
        assert_eq!(
            chain_probability(&[0.92, 0.04, 0.02, 0.015, 0.005], 3),
            0.75
        );
        assert_eq!(chain_probability(&[0.2, 0.3, 0.5], 0), 0.2);
    }

    #[test]
    fn two_node_network_gives_the_hcl_value() {
        let tree = and_tree();
        let network = two_nodes();
        let bindings = [binding("A", "A", &["true"]), binding("B", "B", &["true"])];
        let circuit =
            build_hcl_circuit(&tree, &network, &bindings, &[], HclCircuitTarget::Top).unwrap();
        assert!((exact(&circuit.fault_tree) - 0.16).abs() < 1e-15);
        assert!(circuit.fault_tree.get_basic_event("C").is_none());
        assert!(circuit.fault_tree.get_basic_event("A").is_none());
        assert_eq!(
            circuit.fault_tree.get_gate("TOP").unwrap().operands(),
            ["EV__A", "EV__B"]
        );
        assert_eq!(
            circuit.stats,
            HclCircuitStats {
                network_nodes: 2,
                chain_inputs: 3,
                network_gates: 6,
                bound_events: 2,
                gates: 9,
                basic_events: 3,
            }
        );
    }

    #[test]
    fn multi_state_circuits_match_hcl_and_the_network() {
        let (tree, network, bindings) = seismic();
        let given = [evidence("PGA", "PGA_2")];
        let top =
            build_hcl_circuit(&tree, &network, &bindings, &given, HclCircuitTarget::Top).unwrap();
        let joint =
            build_hcl_circuit(&tree, &network, &bindings, &given, HclCircuitTarget::Joint).unwrap();
        let evidence_circuit = build_hcl_circuit(
            &tree,
            &network,
            &bindings,
            &given,
            HclCircuitTarget::Evidence,
        )
        .unwrap();
        assert_eq!(joint.fault_tree.top_event(), HCL_CIRCUIT_JOINT);
        assert_eq!(
            evidence_circuit.fault_tree.top_event(),
            HCL_CIRCUIT_EVIDENCE
        );

        let p_top = exact(&top.fault_tree);
        let p_joint = exact(&joint.fault_tree);
        let p_evidence = exact(&evidence_circuit.fault_tree);
        assert!((p_top - hcl(&tree, &network, &bindings, &[])).abs() < 1e-14);
        assert!((p_joint / p_evidence - hcl(&tree, &network, &bindings, &given)).abs() < 1e-14);
        let marginals = query_bayesian_network(network.clone(), &[], &["PGA".to_string()]).unwrap();
        let p_pga2 = marginals[0]
            .values
            .iter()
            .find(|state| state.state == "PGA_2")
            .unwrap()
            .probability;
        assert!((p_evidence - p_pga2).abs() < 1e-15);

        let q_one = top.fault_tree.get_basic_event("BN__W__r0__u1").unwrap();
        assert_eq!(q_one.probability(), 1.0);
        assert!(top.fault_tree.get_gate("NOT__BN__W__r0__u0").is_some());
        assert!(top.fault_tree.get_gate("BN__DG__is__True").is_some());
        assert!(top.fault_tree.get_basic_event("BN__W__r0__u2").is_some());
    }

    #[test]
    fn house_events_and_parameters_are_kept_and_unreached_elements_are_cut() {
        let mut tree = and_tree();
        let mut gate = Gate::new("SPARE".to_string(), Formula::Or).unwrap();
        gate.add_operand("C".to_string());
        tree.add_gate(gate).unwrap();
        tree.get_gate_mut("TOP")
            .unwrap()
            .add_operand("H".to_string());
        tree.add_house_event(HouseEvent::new("H".to_string(), true).unwrap())
            .unwrap();
        tree.set_mission_time(24.0);
        tree.set_parameter("lambda".to_string(), Expr::Constant(1e-3));
        let network = two_nodes();
        let bindings = [binding("A", "A", &["true"])];
        let circuit =
            build_hcl_circuit(&tree, &network, &bindings, &[], HclCircuitTarget::Top).unwrap();
        assert!(circuit.fault_tree.get_house_event("H").is_some());
        assert!(circuit.fault_tree.get_gate("SPARE").is_none());
        assert!(circuit.fault_tree.get_basic_event("C").is_none());
        assert_eq!(circuit.fault_tree.mission_time(), 24.0);
        assert!(circuit.fault_tree.parameters().contains_key("lambda"));
        assert!((exact(&circuit.fault_tree) - 0.2 * 0.25).abs() < 1e-15);
    }

    #[test]
    fn a_bound_top_event_becomes_its_gate() {
        let mut tree = FaultTree::new("FT", "A").unwrap();
        tree.add_basic_event(BasicEvent::new("A".to_string(), 0.5).unwrap())
            .unwrap();
        let circuit = build_hcl_circuit(
            &tree,
            &two_nodes(),
            &[binding("A", "A", &["true"])],
            &[],
            HclCircuitTarget::Top,
        )
        .unwrap();
        assert_eq!(circuit.fault_tree.top_event(), "EV__A");
    }

    #[test]
    fn invalid_requests_are_errors() {
        let tree = and_tree();
        let network = two_nodes();
        let build = |bindings: &[HclBindingSpec], given: &[HclEvidenceSpec], target| {
            build_hcl_circuit(&tree, &network, bindings, given, target)
                .unwrap_err()
                .to_string()
        };
        let top = HclCircuitTarget::Top;
        assert!(build(&[binding("Z", "A", &["true"])], &[], top).contains("not a basic event"));
        assert!(build(&[binding("A", "Q", &["true"])], &[], top).contains("unknown network node"));
        assert!(build(&[binding("A", "A", &["maybe"])], &[], top).contains("no state"));
        assert!(build(&[binding("A", "A", &[])], &[], top).contains("no true states"));
        assert!(build(&[binding("A", "A", &["true", "true"])], &[], top).contains("twice"));
        assert!(build(
            &[binding("A", "A", &["true"]), binding("A", "B", &["true"])],
            &[],
            top
        )
        .contains("bound twice"));
        assert!(build(&[], &[], HclCircuitTarget::Joint).contains("need base evidence"));
        assert!(
            build(&[], &[evidence("A", "true"), evidence("A", "false")], top).contains("twice")
        );
        assert!(build(&[], &[evidence("A", "never")], top).contains("no state"));

        let mut clash = and_tree();
        clash
            .add_basic_event(BasicEvent::new("EV__A".to_string(), 0.1).unwrap())
            .unwrap();
        let error = build_hcl_circuit(&clash, &network, &[binding("A", "A", &["true"])], &[], top)
            .unwrap_err()
            .to_string();
        assert!(error.contains("already in use"), "{error}");

        let single = CanonicalBayesianNetwork {
            id: None,
            variables: vec![variable("A", &["only"], &[], &[1.0])],
        };
        let error = build_hcl_circuit(&tree, &single, &[], &[], top)
            .unwrap_err()
            .to_string();
        assert!(error.contains("at least 2"), "{error}");
    }

    #[test]
    fn written_circuit_reads_back_with_the_same_value() {
        let (tree, network, bindings) = seismic();
        let given = [evidence("PGA", "PGA_1")];
        let circuit =
            build_hcl_circuit(&tree, &network, &bindings, &given, HclCircuitTarget::Joint).unwrap();
        let mut writer = quick_xml::Writer::new_with_indent(Vec::new(), b' ', 2);
        write_fault_tree_model(&mut writer, &circuit.fault_tree).unwrap();
        let xml = String::from_utf8(writer.into_inner()).unwrap();
        let ParsedInput::FaultTree(read) = parse_any_mef(&xml).unwrap() else {
            panic!("the written circuit is not a fault tree");
        };
        assert_eq!(read.top_event(), HCL_CIRCUIT_JOINT);
        assert_eq!(read.gates().len(), circuit.fault_tree.gates().len());
        assert_eq!(
            read.basic_events().len(),
            circuit.fault_tree.basic_events().len()
        );
        for (id, event) in circuit.fault_tree.basic_events() {
            assert_eq!(
                read.get_basic_event(id).unwrap().probability(),
                event.probability()
            );
        }
        assert!((exact(&read) - exact(&circuit.fault_tree)).abs() < 1e-15);
    }

    #[test]
    fn names_keep_only_safe_characters() {
        assert_eq!(name_token("PGA.bin 1"), "PGA_bin_1");
        assert_eq!(name_token("a-b_C9"), "a-b_C9");
    }

    #[test]
    fn inference_circuit_keeps_every_state_under_one_root() {
        let (tree, network, bindings) = seismic();
        let given = [evidence("PGA", "PGA_1")];
        let inference = build_hcl_inference_circuit(&tree, &network, &bindings, &given).unwrap();
        let fault_tree = &inference.circuit.fault_tree;
        assert_eq!(fault_tree.top_event(), HCL_CIRCUIT_INFERENCE_ROOT);
        assert_eq!(inference.top, "TOP");
        assert_eq!(inference.evidence.as_deref(), Some(HCL_CIRCUIT_EVIDENCE));
        assert_eq!(inference.base_evidence, given);
        let names: Vec<_> = inference
            .states
            .iter()
            .map(|s| (s.node.as_str(), s.state.as_str(), s.gate.as_str()))
            .collect();
        assert_eq!(names.len(), 9);
        assert_eq!(names[0], ("PGA", "None", "BN__PGA__is__None"));
        assert_eq!(names[4], ("DG", "True", "BN__DG__is__True"));
        assert_eq!(names[8], ("W", "W3", "BN__W__is__W3"));
        let root = fault_tree.get_gate(HCL_CIRCUIT_INFERENCE_ROOT).unwrap();
        assert_eq!(root.operands().len(), 2 + 9);
        for state in &inference.states {
            assert!(fault_tree.get_gate(&state.gate).is_some(), "{}", state.gate);
        }
        // The inference circuit holds the top circuit: the same value with the same root.
        let top =
            build_hcl_circuit(&tree, &network, &bindings, &[], HclCircuitTarget::Top).unwrap();
        let mut as_top = FaultTree::new("AS_TOP", "TOP").unwrap();
        for (id, gate) in fault_tree.gates() {
            if id != HCL_CIRCUIT_INFERENCE_ROOT {
                as_top.add_gate(gate.clone()).unwrap();
            }
        }
        for event in fault_tree.basic_events().values() {
            as_top.add_basic_event(event.clone()).unwrap();
        }
        assert!((exact(&as_top) - exact(&top.fault_tree)).abs() < 1e-15);

        let plain = build_hcl_inference_circuit(&tree, &network, &bindings, &[]).unwrap();
        assert!(plain.evidence.is_none());
        assert!(plain
            .circuit
            .fault_tree
            .get_gate(HCL_CIRCUIT_EVIDENCE)
            .is_none());
    }

    #[test]
    fn one_run_inference_matches_hcl_on_the_seismic_model() {
        use crate::hcl::{run_hcl_inference, HclInferenceBasis, HclInferenceSettings};
        use crate::mc::count_rule::CountRule;
        use crate::mc::cpu_engine::InputSampler;

        let (tree, network, bindings) = seismic();
        let inference = build_hcl_inference_circuit(&tree, &network, &bindings, &[]).unwrap();
        let settings = |threads| HclInferenceSettings {
            rule: CountRule::from_requirement(0.1, 0.05).unwrap(),
            delta: 0.05,
            seed: 11,
            cap: 20_000_000,
            threads,
            sampler: InputSampler::Sliced64,
            watch: false,
        };
        let result = run_hcl_inference(&inference, &settings(1)).unwrap();
        let again = run_hcl_inference(&inference, &settings(4)).unwrap();
        assert_eq!(result.states, again.states);
        assert_eq!(result.probability, again.probability);
        assert_eq!(result.stopped_by, "every count at k");

        let top = hcl(&tree, &network, &bindings, &[]);
        let close = |value: Option<f64>, exact: f64| {
            let value = value.unwrap();
            (value - exact).abs() <= 0.3 * exact
        };
        assert!(close(result.probability.value, top));
        let names: Vec<String> = network.variables.iter().map(|v| v.name.clone()).collect();
        let marginals = query_bayesian_network(network.clone(), &[], &names).unwrap();
        for state in &result.states {
            assert_eq!(state.forward.basis, HclInferenceBasis::CountRule);
            let prior = marginals
                .iter()
                .find(|m| m.node == state.node)
                .unwrap()
                .values
                .iter()
                .find(|v| v.state == state.state)
                .unwrap()
                .probability;
            let forward = hcl(
                &tree,
                &network,
                &bindings,
                &[evidence(&state.node, &state.state)],
            );
            assert!(close(state.prior.value, prior), "{state:?}");
            assert!(close(state.forward.value, forward), "{state:?}");
            assert!(
                close(state.backward.value, forward * prior / top),
                "{state:?}"
            );
        }
    }
}
