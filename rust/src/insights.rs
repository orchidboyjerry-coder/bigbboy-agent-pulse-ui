//! Similarity uses exact token ids, not truncated hashes or approximate
//! samples. A pair with a shared high-frequency word counts it exactly once.
use crate::bridge::{text, words};
use std::{
    cmp::Reverse,
    collections::{BinaryHeap, HashSet},
};

fn cjk(c: u16) -> bool {
    matches!(c,0x4e00..=0x9fff|0x3040..=0x30ff|0xac00..=0xd7af)
}
fn latin(c: u16) -> bool {
    matches!(c,97..=122|48..=57|95)
}

#[no_mangle]
pub extern "C" fn tokens(n: usize, title: bool) -> usize {
    text(|s| {
        words(|out| {
            let t = &s[..n];
            let mut found = HashSet::new();
            let mut k = 0;
            let mut emit = |i: usize, j: usize| {
                if found.insert(&t[i..j]) {
                    out[k] = i as u32;
                    out[k + 1] = j as u32;
                    k += 2;
                }
            };
            if title {
                if n == 3 {
                    emit(1, 2)
                } else if n > 3 {
                    for i in 2..n {
                        emit(i - 2, i + 1)
                    }
                }
            } else {
                // Retain insertion order for public tokenizer callers.
                let mut i = 0;
                while i < n {
                    if !latin(t[i]) {
                        i += 1;
                        continue;
                    }
                    let start = i;
                    while i < n && latin(t[i]) {
                        i += 1
                    }
                    if i - start >= 2 {
                        emit(start, i)
                    }
                }
                i = 0;
                while i < n {
                    if !cjk(t[i]) {
                        i += 1;
                        continue;
                    }
                    let start = i;
                    while i < n && cjk(t[i]) {
                        if i > start {
                            emit(i - 1, i + 1)
                        }
                        i += 1;
                    }
                    if i - start == 1 {
                        emit(start, i)
                    }
                }
            }
            k
        })
    })
}

#[no_mangle]
pub extern "C" fn overlap(a: usize, b: usize, both: usize) -> f64 {
    if a + b == 0 {
        0.
    } else {
        both as f64 / (a + b - both) as f64
    }
}

// For ubiquitous tokens, index exceptions instead of expanding the full
// clique. Shared count = dense - missed_by_a - missed_by_b + missed_by_both.
struct Index {
    sizes: Vec<usize>,
    base: Vec<i32>,
    dense: i32,
    lists: Vec<Vec<usize>>,
    postings: Vec<Vec<usize>>,
}
impl Index {
    fn new(n: usize, k: usize) -> Self {
        Self {
            sizes: vec![0; n],
            base: vec![0; n],
            dense: 0,
            lists: vec![Vec::new(); n],
            postings: vec![Vec::new(); k],
        }
    }
    fn add(&mut self, i: usize, ids: &[u32]) {
        self.sizes[i] = ids.len();
        for &key in ids {
            self.postings[key as usize].push(i)
        }
    }
    fn finish(&mut self) {
        let n = self.sizes.len();
        for (k, p) in self.postings.iter_mut().enumerate() {
            if p.len() > n / 2 {
                self.dense += 1;
                let mut cursor = 0;
                *p = (0..n)
                    .filter(|i| {
                        if p.get(cursor) == Some(i) {
                            cursor += 1;
                            false
                        } else {
                            self.base[*i] -= 1;
                            true
                        }
                    })
                    .collect();
            }
            if p.len() > 1 {
                for &i in p.iter() {
                    self.lists[i].push(k)
                }
            }
        }
    }
    fn row(&self, i: usize, out: &mut [i32]) {
        let extra = self.dense + self.base[i];
        for (d, &v) in out[i + 1..].iter_mut().zip(&self.base[i + 1..]) {
            *d = extra + v;
        }
        for &key in &self.lists[i] {
            let list = &self.postings[key];
            for &j in list.iter().rev() {
                if j <= i {
                    break;
                }
                out[j] += 1;
            }
        }
    }
}

fn scale(value: f64) -> u32 {
    (value * 1000. + 0.5).floor() as u32
}
#[no_mangle]
pub extern "C" fn similar(
    n: usize,
    body_keys: usize,
    title_keys: usize,
    threshold: f64,
    limit: usize,
) -> usize {
    if n < 2 || limit == 0 {
        return 0;
    }
    words(|v| {
        let mut a = Index::new(n, body_keys);
        let mut b = Index::new(n, title_keys);
        let mut p = n;
        for i in 0..n {
            let (len, tl) = (v[p] as usize, v[p + 1] as usize);
            p += 2;
            a.add(i, &v[p..p + len]);
            p += len;
            b.add(i, &v[p..p + tl]);
            p += tl;
        }
        a.finish();
        b.finish();
        let mut common = vec![0_i32; n];
        let mut titles = vec![0_i32; n];
        let mut best = BinaryHeap::new();
        for i in 0..n {
            a.row(i, &mut common);
            b.row(i, &mut titles);
            for j in i + 1..n {
                if common[j] == 0 && threshold > 0.3 {
                    continue;
                }
                let body = overlap(a.sizes[i], a.sizes[j], common[j] as usize);
                let title = overlap(b.sizes[i], b.sizes[j], titles[j] as usize);
                let score = scale(body.max(0.3 * title + 0.7 * body));
                if score as f64 / 1000. < threshold {
                    continue;
                }
                let rank = (
                    Reverse(score),
                    v[i].min(v[j]),
                    i,
                    j,
                    scale(title),
                    scale(body),
                );
                if best.len() == limit {
                    if best.peek().is_some_and(|r| r <= &rank) {
                        continue;
                    }
                    best.pop();
                }
                best.push(rank);
            }
        }
        let count = best.len();
        for (p, (Reverse(score), _, i, j, title, body)) in
            v.chunks_exact_mut(5).zip(best.into_sorted_vec())
        {
            p.copy_from_slice(&[i as u32, j as u32, score, title, body]);
        }
        count
    })
}

// Input is an interleaved series of signature and file ordinals. The host
// only interns UTF-16 strings; grouping and admission operate on the series.
#[no_mangle]
pub extern "C" fn recurring(n: usize, threshold: f64) -> usize {
    use std::collections::{BTreeMap, BTreeSet};
    let minimum = (threshold.floor() as usize).max(2);
    words(|v| {
        let mut groups = BTreeMap::new();
        for i in 0..n {
            let (_, hits, files) = groups
                .entry(v[2 * i])
                .or_insert_with(|| (i, 0u32, BTreeSet::new()));
            *hits += 1;
            files.insert(v[2 * i + 1]);
        }
        let mut rows: Vec<_> = groups
            .into_values()
            .filter(|row| row.2.len() >= minimum)
            .collect();
        rows.sort_by_key(|row| Reverse(row.2.len()));
        let mut out = 0;
        for (first, hits, files) in rows {
            v[out] = first as u32;
            v[out + 1] = hits;
            v[out + 2] = files.len() as u32;
            out += 3;
            for path in files {
                v[out] = path;
                out += 1;
            }
        }
        out
    })
}

// A reading session never has more than fifty entries. The host retrieves
// the prior per-pair counts, but the Rust rule chooses the canonical pair
// and increments it once per distinct peer, in session order.
pub(crate) fn read_open(a: &serde_json::Value) -> Option<serde_json::Value> {
    use serde_json::{json, Value};
    let path = a[0].as_str()?;
    let elapsed = a[1].as_f64()?;
    let gap = a[2].as_f64()?;
    let heat = a[3].as_f64()? + 1.;
    let history = a[4].as_array()?;
    let counts = a[5].as_array()?;
    let mut updates = Vec::new();
    let mut seen = HashSet::new();
    let mut session: Vec<&str> = Vec::new();
    if elapsed <= gap {
        for item in history {
            session.push(item.as_str()?);
        }
    }
    if session.last().copied() != Some(path) {
        for (i, &other) in session.iter().enumerate() {
            if other == path || !seen.insert(other) {
                continue;
            }
            let (left, right) = if other.encode_utf16().cmp(path.encode_utf16()).is_lt() {
                (other, path)
            } else {
                (path, other)
            };
            updates.push(json!([left, right, counts.get(i)?.as_u64()? + 1]));
        }
        session.push(path);
        let skip = session.len().saturating_sub(50);
        session.drain(..skip);
    }
    Some(Value::Array(vec![
        json!(heat),
        json!(session),
        Value::Array(updates),
    ]))
}

#[no_mangle]
pub extern "C" fn co_read(n: usize, min_count: f64, limit: i32) -> usize {
    crate::bridge::floats(|v| {
        let mut indices: Vec<_> = (0..n)
            .filter(|&i| v[4 * i] >= min_count.max(1.) && v[4 * i + 2] == 0. && v[4 * i + 3] == 0.)
            .collect();
        // The UI consumes only a short prefix. Preserve the old stable tie
        // order explicitly while partitioning before sorting that prefix.
        let rank = |&a: &usize, &b: &usize| {
            v[4 * b]
                .total_cmp(&v[4 * a])
                .then_with(|| v[4 * a + 1].total_cmp(&v[4 * b + 1]))
                .then_with(|| a.cmp(&b))
        };
        let take = if limit < 0 {
            indices.len().saturating_sub(limit.unsigned_abs() as usize)
        } else {
            limit as usize
        };
        if take == 0 {
            return 0;
        }
        if take < indices.len() {
            indices.select_nth_unstable_by(take, rank);
            indices.truncate(take);
        }
        indices.sort_unstable_by(rank);
        for (i, id) in indices.iter().enumerate() {
            v[i] = *id as f64;
        }
        indices.len()
    })
}

#[cfg(test)]
mod rule_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn repeated_membership() {
        crate::bridge::integers(16);
        words(|v| v[..8].copy_from_slice(&[0, 5, 0, 3, 0, 3, 1, 5]));
        assert_eq!(recurring(4, 1.), 5);
        words(|v| assert_eq!(&v[..5], [0, 3, 2, 3, 5]));
    }
    #[test]
    fn one_pair_per_peer() {
        assert_eq!(
            read_open(&json!(["c", 10, 10, 8, ["d", "b", "d"], [1, 4, 1]])).unwrap(),
            json!([9.0, ["d", "b", "d", "c"], [["c", "d", 2], ["b", "c", 5]]])
        );
        assert_eq!(
            read_open(&json!(["c", 11, 10, 8, ["d", "b", "d"], [1, 4, 1]])).unwrap(),
            json!([9.0, ["c"], []])
        );
    }
}
