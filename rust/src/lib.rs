//! One synchronous computation kernel per plugin load.
//! Host object references and asynchronous side effects never cross the ABI.

mod actors;
mod artifact;
mod beam;
mod bridge;
mod circuit;
mod events;
mod monitor;
mod knowledge;
mod guard;
mod health;
mod insights;
mod layout;
mod markdown;
mod motion;
mod notes;
mod orbit;
mod patrol;
mod radar;
mod runtime;
mod session;
mod settings;
mod status;
mod tasks;
mod vessel;
mod watcher;
mod visual;
