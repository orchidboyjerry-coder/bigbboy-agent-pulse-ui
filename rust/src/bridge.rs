//! Views are borrowed synchronously by the host. No pointers supplied by JS
//! are dereferenced. Each exported buffer is aligned for its element type.
use serde_json::{json, Value};
use std::cell::RefCell;

thread_local! {
    static NUMBERS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static WORDS: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static TEXT: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) };
    static WIRE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

macro_rules! buffer {
    ($fun:ident, $var:ident, $t:ty, $access:ident) => {
        #[no_mangle]
        pub extern "C" fn $fun(len: usize) -> *mut $t {
            $var.with_borrow_mut(|v| {
                if v.len() < len {
                    if len > 65536 && len > v.capacity() {
                        let extra = len - v.len();
                        v.reserve_exact(extra);
                    }
                    v.resize(len, <$t>::default());
                }
                v.as_mut_ptr()
            })
        }
        pub(crate) fn $access<R>(f: impl FnOnce(&mut [$t]) -> R) -> R {
            $var.with_borrow_mut(|v| f(v))
        }
    };
}
buffer!(numbers, NUMBERS, f64, floats);
buffer!(integers, WORDS, u32, words);
buffer!(units, TEXT, u16, text);
buffer!(bytes, WIRE, u8, bytes_mut);

pub(crate) fn request(op: &str, args: Value) -> Option<Value> {
    match op {
        op if op.starts_with("trace-") => crate::trace::plan(op, &args),
        "host-list" | "host-facts" | "openai-owner" => crate::discovery::plan(op, &args),
        "hand-event" => crate::hand::event(&args),
        "abi" => Some(Value::from(7)),
        "policies" => Some(crate::guard::policies()),
        "destination" => crate::artifact::destination_request(&args),
        "read-open" => crate::insights::read_open(&args),
        "alerts" => crate::status::alerts(&args),
        "repair-catalog" => crate::health::catalog(&args),
        "health-folders" => Some(json!(crate::health::template_roots(args.as_str()?))),
        "toolbar-viewport" => Some(crate::toolbar::visible_frame(&args)),
        "toolbar-shortcuts" => Some(crate::toolbar::shortcuts(&args)),
        "toolbar-popover" => Some(crate::toolbar::popover(&args)),
        "toolbar-position" => Some(json!(crate::toolbar::saved_position(
            args[0].as_str().unwrap_or(""),
            args[1].as_f64().unwrap_or(-1.),
        ))),
        "repair" => Some(crate::markdown::repair(
            args[0].as_str()?,
            args[1].as_array()?,
        )),
        "undo" => Some(json!(crate::markdown::undo(&args))),
        "yaml" => Some(json!(crate::markdown::yaml(args.as_str()?))),
        "header" => {
            let raw = args.as_str()?;
            Some(json!(crate::markdown::header(raw).map(|h| (
                raw[..h.body.start].encode_utf16().count(),
                raw[..h.body.end].encode_utf16().count(),
                h.closed,
                h.tab_lines
            ))))
        }
        "route" | "bot-state" | "normalize" | "ingest" => crate::events::plan(op, &args),
        "locale" | "graph-keys" => crate::settings::plan(op, &args),
        "ports" | "tests" | "github" | "channels" => crate::radar::plan(op, &args),
        "feedback" | "capsule" | "report-link" => crate::session::plan(op, &args),
        _ => crate::tasks::plan(op, &args),
    }
}

#[no_mangle]
pub extern "C" fn compute(size: usize) -> usize {
    let input = bytes_mut(|v| {
        let raw = v.get_mut(..size)?;
        let pair = serde_json::from_slice::<(String, Value)>(raw).ok();
        raw.fill(0);
        pair
    });
    let Some((name, args)) = input else {
        return 0;
    };
    let Some(value) = request(&name, args) else {
        return 0;
    };
    write_result(&value)
}

pub(crate) fn write_result(value: &Value) -> usize {
    RESULT.with_borrow_mut(|out| {
        out.clear();
        if serde_json::to_writer(&mut *out, value).is_ok() {
            out.len()
        } else {
            0
        }
    })
}

#[no_mangle]
pub extern "C" fn result() -> *const u8 {
    RESULT.with_borrow(|v| v.as_ptr())
}
