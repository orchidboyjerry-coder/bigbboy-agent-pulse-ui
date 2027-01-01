//! No secrets or note contents cross this boundary. Host handles network and
//! storage. Terminal results must be proven by a task-bound callback.

#[no_mangle]
pub extern "C" fn monitor_ttl(expiry: f64, stalled: f64, explicit: u32) -> f64 {
    if explicit != 0 || !stalled.is_finite() {
        expiry
    } else {
        expiry.max((stalled.clamp(15., 86400.) + 30.) * 1000.)
    }
}
// Keep the initial scan, the incremental watcher and metadata-only rebuilds
// on the same thresholds. The host supplies counters, never note contents.
#[no_mangle]
pub extern "C" fn telemetry_flags(
    words: f64, previous: f64, age: f64, exempt: bool,
    stub: f64, bloat: f64, days: f64, removal_pct: f64,
) -> u32 {
    if exempt { return 0; }
    let mut flags = 0;
    if words < stub.max(1.) { flags |= 1; }
    if words >= bloat.max(500.) { flags |= 2; }
    if age > days.max(1.) * 86_400_000. { flags |= 4; }
    if previous >= 30. && (previous - words) * 100. >= previous * removal_pct.clamp(10., 95.) {
        flags |= 8;
    }
    flags
}

// One notification per observation. Prioritise data protection over routine
// activity so an ordinary task-completed pulse cannot hide a deletion.
#[no_mangle]
pub extern "C" fn telemetry_alert(
    risk: bool, protected: bool, conflict: bool, removed: bool,
    edits: u32, threshold: u32, done: bool, status: bool, broken: bool,
    external: bool, diff: bool,
) -> usize {
    [risk, protected, conflict, removed, edits >= threshold.max(2),
        done, status, broken, external, diff]
        .iter().position(|&active| active).map_or(0, |i| i + 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn telemetry_settings_and_warning_priority() {
        let flags = |old, exempt| telemetry_flags(12., old, 14. * 86_400_000., exempt, 15., 3000., 7., 60.);
        assert_eq!(flags(30., false), 1 | 4 | 8);
        assert_eq!(flags(29., false), 1 | 4);
        assert_eq!(flags(30., true), 0);
        assert_eq!(telemetry_alert(false, false, false, true, 9, 4, true, false, true, true, true), 4);
        assert_eq!(telemetry_alert(false, false, false, false, 1, 1, false, false, true, true, true), 8);
    }
    #[test]
    fn ordinary_sessions_can_warn_before_eviction() {
        assert_eq!(monitor_ttl(60000.,90.,0),120000.);
        assert_eq!(monitor_ttl(3000.,90.,1),3000.);
    }
}
