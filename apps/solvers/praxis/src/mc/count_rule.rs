//! Sampling to a fixed count of occurrences, with a guaranteed relative error.
//!
//! A run stops at the sample `tau_k` at which the event of interest occurs for the `k`-th
//! time. With `a = 1/(1 - eps)`, `b = 1/(1 + eps)` and `rho = a/b`, the estimate is
//! `ell*/(tau_k + 1)` with `ell* = k ln(rho)/(a - b)`, and it lies within the relative error
//! `eps` of the probability with at least the confidence
//!
//! ```text
//! c*(k) = gamma(k, k rho ln(rho)/(rho - 1)) - gamma(k, k ln(rho)/(rho - 1)),
//! ```
//!
//! where `gamma` is the regularized lower incomplete gamma function, whenever
//! `rho ln(rho)/(rho - 1) >= (k + sqrt(k) + 1)/k` and `k >= 5`. The interval
//! `[b mu_hat, a mu_hat]` holds the probability exactly when the estimate is within `eps`,
//! so that it carries the same confidence. The smallest count with `c*(k) >= 1 - delta` is
//! `k(eps, delta)`. The rule is inverse binomial sampling; the optimum confidence and the
//! shifted estimator follow Mendo and Hernando (2010), Bernoulli 16(2), 493-513, and the
//! Gamma law of the scaled waiting time follows Huber (2017).

use crate::{PraxisError, Result};
use statrs::function::gamma::checked_gamma_lr;

/// Counts up to this value are searched one by one for `k(eps, delta)`; larger counts are
/// found by bisection, since `c*(k)` rises with `k` once the window holds most of the
/// Gamma(k, 1) mass.
const LINEAR_SEARCH_LIMIT: u64 = 20_000;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CountRule {
    k: u64,
    epsilon: f64,
}

impl CountRule {
    /// A rule that stops at the `k`-th occurrence and estimates with the relative error `epsilon`.
    pub fn new(k: u64, epsilon: f64) -> Result<Self> {
        if k == 0 {
            return Err(PraxisError::Settings(
                "The stopping count must be at least 1".to_string(),
            ));
        }
        if !(epsilon.is_finite() && epsilon > 0.0 && epsilon < 1.0) {
            return Err(PraxisError::Settings(format!(
                "The relative error must lie in (0, 1) (got {epsilon})"
            )));
        }
        Ok(Self { k, epsilon })
    }

    /// The rule with the smallest count that meets the relative error `epsilon` with
    /// probability at least `1 - delta`.
    pub fn from_requirement(epsilon: f64, delta: f64) -> Result<Self> {
        let k = smallest_count(epsilon, delta)?;
        Self::new(k, epsilon)
    }

    pub fn k(&self) -> u64 {
        self.k
    }

    pub fn epsilon(&self) -> f64 {
        self.epsilon
    }

    pub fn a(&self) -> f64 {
        1.0 / (1.0 - self.epsilon)
    }

    pub fn b(&self) -> f64 {
        1.0 / (1.0 + self.epsilon)
    }

    pub fn rho(&self) -> f64 {
        self.a() / self.b()
    }

    /// The constant `ell* = k ln(rho)/(a - b)` that maximizes the confidence of `ell/W`.
    pub fn ell_star(&self) -> f64 {
        (self.k as f64) * self.rho().ln() / (self.a() - self.b())
    }

    /// The confidence `c*(k)` of the rule.
    pub fn confidence(&self) -> Result<f64> {
        confidence(self.k, self.epsilon)
    }

    /// Whether the shifted estimator `ell*/(tau_k + 1)` keeps the confidence `c*(k)` for every
    /// probability: `rho ln(rho)/(rho - 1) >= (k + sqrt(k) + 1)/k` and `k >= 5`.
    pub fn shift_guarantee_holds(&self) -> bool {
        let rho = self.rho();
        let k = self.k as f64;
        self.k >= 5 && rho * rho.ln() / (rho - 1.0) >= (k + k.sqrt() + 1.0) / k
    }

    /// The estimate `ell*/(tau_k + 1)` from the sample at which the `k`-th occurrence came.
    pub fn estimate(&self, tau_k: u64) -> f64 {
        self.ell_star() / ((tau_k as f64) + 1.0)
    }

    /// The interval `[b mu_hat, a mu_hat]`, which holds the probability exactly when the
    /// estimate lies within the relative error of the rule.
    pub fn interval(&self, estimate: f64) -> (f64, f64) {
        (self.b() * estimate, self.a() * estimate)
    }
}

/// `c*(k) = gamma(k, k rho ln(rho)/(rho - 1)) - gamma(k, k ln(rho)/(rho - 1))`.
pub fn confidence(k: u64, epsilon: f64) -> Result<f64> {
    if k == 0 {
        return Ok(0.0);
    }
    let a = 1.0 / (1.0 - epsilon);
    let b = 1.0 / (1.0 + epsilon);
    let rho = a / b;
    let kf = k as f64;
    let upper = kf * rho * rho.ln() / (rho - 1.0);
    let lower = kf * rho.ln() / (rho - 1.0);
    let gamma = |x: f64| {
        checked_gamma_lr(kf, x).map_err(|e| {
            PraxisError::Logic(format!("Incomplete gamma at k={k}, x={x} failed: {e}"))
        })
    };
    Ok(gamma(upper)? - gamma(lower)?)
}

/// The smallest count `k` with `c*(k) >= 1 - delta`.
pub fn smallest_count(epsilon: f64, delta: f64) -> Result<u64> {
    if !(epsilon.is_finite() && epsilon > 0.0 && epsilon < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The relative error must lie in (0, 1) (got {epsilon})"
        )));
    }
    if !(delta.is_finite() && delta > 0.0 && delta < 1.0) {
        return Err(PraxisError::Settings(format!(
            "The failure probability must lie in (0, 1) (got {delta})"
        )));
    }
    let target = 1.0 - delta;
    let meets = |k: u64| -> Result<bool> { Ok(confidence(k, epsilon)? >= target) };

    for k in 1..=LINEAR_SEARCH_LIMIT {
        if meets(k)? {
            return Ok(k);
        }
    }

    let mut low = LINEAR_SEARCH_LIMIT;
    let mut high = LINEAR_SEARCH_LIMIT.saturating_mul(2);
    while !meets(high)? {
        low = high;
        high = high.checked_mul(2).ok_or_else(|| {
            PraxisError::Settings(format!(
                "No count up to 2^64 meets epsilon={epsilon}, delta={delta}"
            ))
        })?;
    }
    while high - low > 1 {
        let mid = low + (high - low) / 2;
        if meets(mid)? {
            high = mid;
        } else {
            low = mid;
        }
    }
    Ok(high)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smallest_counts_match_the_table_of_the_count_step() {
        assert_eq!(smallest_count(0.5, 0.05).unwrap(), 14);
        assert_eq!(smallest_count(0.2, 0.05).unwrap(), 94);
        assert_eq!(smallest_count(0.1, 0.05).unwrap(), 382);
        assert_eq!(smallest_count(0.1, 0.01).unwrap(), 660);
        assert_eq!(smallest_count(0.1, 1.0e-3).unwrap(), 1_077);
        assert_eq!(smallest_count(0.05, 0.05).unwrap(), 1_535);
    }

    #[test]
    fn confidence_at_the_worked_example() {
        let c = confidence(382, 0.1).unwrap();
        assert!((c - 0.95001).abs() < 5.0e-6, "c*(382) = {c}");
        assert!(confidence(381, 0.1).unwrap() < 0.95);
    }

    #[test]
    fn ell_star_and_window_at_the_worked_example() {
        let rule = CountRule::new(382, 0.1).unwrap();
        assert!((rule.ell_star() - 379.45).abs() < 0.01);
        assert!((rule.ell_star() * rule.b() - 344.95).abs() < 0.01);
        assert!((rule.ell_star() * rule.a() - 421.61).abs() < 0.01);
    }

    #[test]
    fn shift_guarantee_starts_at_count_112_for_ten_percent() {
        assert!(!CountRule::new(111, 0.1).unwrap().shift_guarantee_holds());
        assert!(CountRule::new(112, 0.1).unwrap().shift_guarantee_holds());
        assert!(CountRule::new(382, 0.1).unwrap().shift_guarantee_holds());
    }

    #[test]
    fn interval_has_the_ratio_rho() {
        let rule = CountRule::new(382, 0.1).unwrap();
        let (low, high) = rule.interval(2.0e-8);
        assert!((high / low - rule.rho()).abs() < 1.0e-12);
        assert!(low < 2.0e-8 && 2.0e-8 < high);
    }

    #[test]
    fn invalid_settings_are_rejected() {
        assert!(CountRule::new(0, 0.1).is_err());
        assert!(CountRule::new(10, 0.0).is_err());
        assert!(CountRule::new(10, 1.0).is_err());
        assert!(smallest_count(0.1, 0.0).is_err());
        assert!(smallest_count(0.1, 1.0).is_err());
    }
}
