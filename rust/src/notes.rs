//! Metadata links and UTF-16 text. Never interpret an editor offset as a byte.
use crate::bridge::{floats, text, words};
use std::collections::{HashMap, VecDeque};

#[no_mangle]
pub extern "C" fn box_hits(n: usize, x: f64, y: f64, u: f64, v: f64, w: f64, h: f64) -> usize {
    if [x, y, u, v, w, h].iter().any(|p| p.is_nan()) {
        return 0;
    }
    let (l, r, t, b) = (
        x.min(u).max(0.),
        x.max(u).min(w),
        y.min(v).max(0.),
        y.max(v).min(h),
    );
    floats(|p| {
        let mut count = 0;
        for i in 0..n.min(p.len() / 2) {
            let (x, y) = (p[2 * i], p[2 * i + 1]);
            if x >= l && x <= r && y >= t && y <= b {
                p[count] = i as f64;
                count += 1;
            }
        }
        count
    })
}

/// Undirected shortest path with insertion-order tie breaking. Edge direction
/// stays in the metadata cache. Each vertex is enqueued at most once.
fn route(nodes: usize, edges: &[u32], start: u32, end: u32, result: &mut Vec<u32>) {
    if nodes == 0 || start == end || start.max(end) as usize >= nodes {
        return;
    }
    let mut head = vec![0usize; nodes + 1];
    for &v in edges {
        if v as usize >= nodes {
            return;
        }
        head[v as usize + 1] += 1;
    }
    for v in 1..=nodes {
        head[v] += head[v - 1]
    }
    let mut next = head[..nodes].to_vec();
    let mut arcs = vec![0u32; edges.len()];
    for pair in edges.chunks_exact(2) {
        let (a, b) = (pair[0] as usize, pair[1] as usize);
        arcs[next[a]] = b as u32;
        next[a] += 1;
        arcs[next[b]] = a as u32;
        next[b] += 1;
    }
    let mut queue = VecDeque::from([start]);
    let mut parent = vec![u32::MAX; nodes];
    parent[start as usize] = start;
    while let Some(from) = queue.pop_front() {
        for &edge in &arcs[head[from as usize]..head[from as usize + 1]] {
            let to = edge;
            if parent[to as usize] != u32::MAX {
                continue;
            }
            parent[to as usize] = from;
            if to == end {
                let mut q = end;
                while q != start {
                    result.push(q);
                    q = parent[q as usize];
                }
                result.push(start);
                result.reverse();
                return;
            }
            queue.push_back(to);
        }
    }
}

fn digits(row: &[u16], index: &mut usize, limit: usize) -> Option<u32> {
    let start = *index;
    let mut n = 0;
    while *index - start < limit && matches!(row.get(*index), Some(48..=57)) {
        n = n * 10 + (row[*index] - 48) as u32;
        *index += 1;
    }
    (*index > start).then_some(n)
}

pub(crate) fn reference(s: &[u16], i: usize) -> Option<[u32; 6]> {
    if s.get(i) != Some(&0x3010) || s.get(i + 1) != Some(&83) {
        return None;
    }
    let mut k = i + 2;
    let source = digits(s, &mut k, 4)?;
    let mut line = 0;
    if s.get(k) == Some(&58) {
        k += 1;
        if s.get(k) == Some(&76) {
            k += 1
        }
        line = digits(s, &mut k, 7)?;
    }
    // An escaped separator in a Markdown table denotes the same citation.
    if s.get(k..k + 2) == Some(&[92, 124]) {
        k += 1;
    }
    let mut first = k;
    if matches!(s.get(k), Some(124 | 0xff5c)) {
        k += 1;
        first = k;
        while k - first < 240 && k < s.len() && !matches!(s[k], 0x3011 | 10) {
            k += 1
        }
        if k == first {
            return None;
        }
    }
    if s.get(k) != Some(&0x3011) {
        return None;
    }
    Some([
        i as u32,
        (k + 1) as u32,
        source,
        line,
        first as u32,
        k as u32,
    ])
}

#[no_mangle]
pub extern "C" fn citations(n: usize) -> usize {
    text(|s| {
        words(|v| {
            let mut k = 0;
            let mut p = 0;
            while p < n && k < 128 {
                if s[p] == 0x3010 {
                    if let Some(item) = reference(&s[..n], p) {
                        v[k * 6..k * 6 + 6].copy_from_slice(&item);
                        p = item[1] as usize;
                        k += 1;
                        continue;
                    }
                }
                p += 1;
            }
            k
        })
    })
}

#[no_mangle]
pub extern "C" fn source_state(identity: bool, session: bool, size: f64) -> u32 {
    if !identity {
        if session {
            3
        } else {
            4
        }
    } else if size > 4194304. {
        5
    } else {
        0
    }
}
#[cfg(test)]
mod references {
    use super::*;
    #[test]
    fn offsets() {
        let v: Vec<_> = "🌒【S2:L23｜真值 🗺️】".encode_utf16().collect();
        let p = reference(&v, 2).unwrap();
        assert_eq!(p[2..4], [2, 23]);
        assert_eq!(p[1] as usize, v.len());
        assert_eq!(
            String::from_utf16(&v[p[4] as usize..p[5] as usize]).unwrap(),
            "真值 🗺️"
        );
    }
}

#[no_mangle]
pub extern "C" fn link_path(nodes: usize, len: usize, start: u32, end: u32) -> usize {
    words(|data| {
        if len > data.len() || len % 2 != 0 || nodes > data.len() {
            return 0;
        }
        let mut ids = Vec::new();
        route(nodes, &data[..len], start, end, &mut ids);
        data[..ids.len()].copy_from_slice(&ids);
        ids.len()
    })
}

#[inline]
pub(crate) fn space(u: u16) -> bool {
    matches!(u,9..=13|32|160|0x1680|0x2000..=0x200a|0x2028|0x2029|0x202f|0x205f|0x3000|0xfeff)
}

fn task(s: &[u16]) -> bool {
    if !matches!(s.first(), Some(45 | 42 | 43)) || s.len() < 5 || !space(s[1]) {
        return false;
    }
    let mut i = 2;
    while i < s.len() && space(s[i]) {
        i += 1;
    }
    matches!(s.get(i..i + 3), Some([91, 32 | 120 | 88, 93]))
}

fn rows<'a>(s: &'a [u16], f: &mut impl FnMut(usize, &'a [u16], bool)) {
    let mut at = 0;
    for line in s.split(|&u| u == 10) {
        let len = line.len();
        let length = if at + len < s.len() && line.last() == Some(&13) {
            len - 1
        } else {
            len
        };
        let raw = &line[..length];
        if let Some(idx) = raw.iter().position(|&u| !space(u)) {
            f(at, raw, task(&raw[idx..]));
        }
        at += len + 1;
    }
}

// Track only counts of left-hand rows. Mark the first matching copies in order.
fn compare_rows<'a>(a: &'a [u16], b: &'a [u16], out: &mut [u32]) -> (usize, usize) {
    let mut left: HashMap<&[u16], (usize, usize)> = HashMap::new();
    let mut at = 0;
    let mut push = |pos: usize, s: &'a [u16], flags: u32| {
        out[at] = pos as u32;
        out[at + 1] = s.len() as u32;
        out[at + 2] = flags;
        at += 3;
    };
    rows(a, &mut |pos, s, todo| {
        left.entry(s).or_default().0 += 1;
        push(pos, s, (todo as u32) << 1);
    });
    let split = left.values().map(|v| v.0).sum::<usize>() * 3;
    rows(b, &mut |pos, s, todo| {
        let mut matched = 0;
        if let Some(count) = left.get_mut(s) {
            if count.1 < count.0 {
                count.1 += 1;
                matched = 1
            }
        }
        push(pos, s, (todo as u32) << 1 | matched);
    });
    for row in out[..split].chunks_exact_mut(3) {
        let key = &a[row[0] as usize..(row[0] + row[1]) as usize];
        if let Some(v) = left.get_mut(key) {
            if v.1 > 0 {
                v.1 -= 1;
                row[2] |= 1
            }
        }
    }
    (split, at)
}
#[no_mangle]
pub extern "C" fn compare(split: usize, len: usize) -> usize {
    text(|s| {
        // A long paragraph should not retain a three-word record for
        // every other character. Count actual boundaries in large notes.
        let count = if len > 4096 {
            s[..len]
                .iter()
                .filter(|&&unit| unit == 10)
                .count()
                .min(len / 2)
        } else {
            len / 2
        };
        crate::bridge::integers(1 + 3 * (2 + count));
        words(|out| {
            let (a, b) = s[..len].split_at(split);
            let (mid, n) = compare_rows(a, b, &mut out[1..]);
            out[0] = mid as u32;
            n
        })
    })
}

fn anchor(s: &[u16]) -> u32 {
    s.iter()
        .take(16)
        .fold(0u32, |n, &u| n.wrapping_mul(31).wrapping_add(u as u32))
}
#[no_mangle]
pub extern "C" fn excerpt_anchor(len: usize) -> u32 {
    text(|s| anchor(&s[..len]))
}

/// The rolling value only finds candidates. The host confirms every candidate
/// with its native SHA-256 digest before trusting any offset, including the old one.
#[no_mangle]
pub extern "C" fn excerpt_offsets(total: usize, width: usize, needle: u32, limit: usize) -> i32 {
    text(|v| {
        words(|positions| {
            if width == 0 || width > total || total > v.len() {
                return 0;
            }
            let n = width.min(16);
            let scale = 31u32.wrapping_pow((n - 1) as u32);
            let mut h = anchor(&v[..n]);
            let mut count = 0;
            for i in 0..=total - width {
                if i > 0 {
                    h = h
                        .wrapping_sub((v[i - 1] as u32).wrapping_mul(scale))
                        .wrapping_mul(31)
                        .wrapping_add(v[i + n - 1] as u32);
                }
                if h == needle {
                    if count >= limit.min(positions.len()) {
                        return -1;
                    }
                    positions[count] = i as u32;
                    count += 1;
                }
            }
            count as i32
        })
    })
}

#[no_mangle]
pub extern "C" fn verify_quote(total: usize, width: usize, line: usize) -> i32 {
    text(|v| {
        if width < 3 || line == 0 {
            return -2;
        }
        let (source, quote) = v[..total + width].split_at(total);
        if quote
            .iter()
            .all(|u| matches!(u, 48..=57 | 46 | 44 | 32 | 37))
        {
            return -2;
        }
        let mut hits = source
            .windows(width)
            .enumerate()
            .filter(|(_, s)| *s == quote);
        let Some((idx, _)) = hits.next() else {
            return -1;
        };
        if 1 + source[..idx].iter().filter(|u| **u == 10).count() != line {
            return -1;
        }
        if hits.next().is_some() {
            -2
        } else {
            idx as i32
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn directional_bfs() {
        let mut p = Vec::new();
        route(5, &[0, 1, 2, 1, 1, 0, 3, 1, 2, 4, 3, 4], 0, 4, &mut p);
        assert_eq!(p, [0, 1, 2, 4]);
    }
    #[test]
    fn multiset() {
        let a: Vec<_> = "😀\r\n- [x] 甲\n- [x] 甲\n".encode_utf16().collect();
        let b: Vec<_> = "- [x] 甲\n".encode_utf16().collect();
        let mut dst = [0; 16];
        assert_eq!(compare_rows(&a, &b, &mut dst), (9, 12));
        assert_eq!(
            (&dst[0..3], dst[5], dst[8], dst[11]),
            (&[0, 2, 0][..], 3, 2, 3)
        );
    }
}
