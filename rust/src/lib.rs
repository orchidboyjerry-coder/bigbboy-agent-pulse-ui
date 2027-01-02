//! One synchronous computation kernel per plugin load.
//! Host object references and asynchronous side effects never cross the ABI.

mod actors;
mod artifact;
mod beam;
mod bridge;
mod circuit;
mod events;
mod monitor;
mod guard;
mod grok_roster;
mod health;
mod discovery;
mod hand;
mod insights;
mod layout;
mod markdown;
mod motion;
mod notes;
mod orbit;
mod patrol;
mod radar;
mod session;
mod settings;
mod status;
mod tasks;
mod toolbar;
mod vessel;
mod watcher;
mod visual;

mod trace;
mod trace_content;
mod trace_dashboard;
mod trace_rail;
mod trace_files;
mod trace_hosts;
mod trace_history;
mod trace_ledger;
mod trace_sessions;
mod trace_stream;
mod trace_metrics;
mod trace_roster;
mod trace_otel;
mod trace_policy;
mod trace_report;
mod peers;
