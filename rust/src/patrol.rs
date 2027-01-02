//! Four-tier patrol with deterministic ordering and starvation protection.
use crate::bridge::floats;
use std::{collections::HashSet, f64::consts::PI};

#[no_mangle]
pub extern "C" fn hot(
    mtime: f64,
    bot: f64,
    last: f64,
    checked: f64,
    now: f64,
    recent: f64,
) -> bool {
    if last > 0. {
        mtime > checked || bot > last
    } else {
        mtime > 0. && now - mtime <= recent || bot > 0. && now - bot <= recent
    }
}

#[no_mangle]
pub extern "C" fn patrol(n: usize, m: usize, now: f64, recent: f64, limit: usize) -> usize {
    floats(|v| {
        if n == 0 {
            return 0;
        }
        // Row: edit, bot touch, last patrol, checked mtime, status, folder,
        // path order, x, y, start/end tag list indices.
        let row = |i: usize| &v[i * 11..i * 11 + 11];
        let mut edges = vec![Vec::new(); n];
        let mut seen = HashSet::with_capacity(m);
        for e in v[n * 11..n * 11 + m * 2].chunks_exact(2) {
            let (i, j) = (e[0] as usize, e[1] as usize);
            if i != j && i < n && j < n && seen.insert((i.min(j), i.max(j))) {
                edges[i].push(j);
                edges[j].push(i);
            }
        }
        let oldest = |&i: &usize, &j: &usize| {
            row(i)[2]
                .total_cmp(&row(j)[2])
                .then_with(|| row(i)[6].total_cmp(&row(j)[6]))
        };
        let fresh = |i| row(i)[0].max(row(i)[1]);
        let changed = (0..n)
            .filter(|&i| {
                let a = row(i);
                hot(a[0], a[1], a[2], a[3], now, recent)
            })
            .min_by(|a, b| fresh(*b).total_cmp(&fresh(*a)).then_with(|| oldest(a, b)));
        let mut tier = 1;
        let mut family = false;
        let p = changed.unwrap_or_else(|| {
            tier = 2;
            let mut times: Vec<_> = (0..n).map(|i| row(i)[2]).collect();
            let median = *times.select_nth_unstable_by(n / 2, f64::total_cmp).1;
            let priority = |i| {
                let a = row(i);
                if a[2] <= median && a[4] == 2. {
                    0
                } else if a[2] <= median && a[4] == 1. {
                    1
                } else if a[2] == 0. {
                    2
                } else {
                    3
                }
            };
            let next = (0..n)
                .min_by(|i, j| priority(*i).cmp(&priority(*j)).then_with(|| oldest(i, j)))
                .unwrap();
            if priority(next) < 3 {
                return next;
            }
            tier = 3;
            if let Some(hub) = (0..n).filter(|&i| edges[i].len() >= 2).min_by(oldest) {
                if row(hub)[2] <= row(next)[2] {
                    return hub;
                }
            }
            family = (0..n).any(|i| i != next && row(i)[5] == row(next)[5]);
            if !family {
                tier = 4;
            }
            next
        });
        let mut chosen = vec![(p, 0)];
        let mut picked = vec![false; n];
        picked[p] = true;
        let size = limit.clamp(1, n);
        let mut add = |mut ids: Vec<usize>, bucket: u32| {
            ids.sort_unstable_by(oldest);
            for i in ids {
                if chosen.len() >= size {
                    break;
                }
                if !picked[i] {
                    chosen.push((i, bucket));
                    picked[i] = true;
                }
            }
        };
        let siblings: Vec<_> = (0..n).filter(|&i| row(i)[5] == row(p)[5]).collect();
        if tier == 2 && row(p)[4] > 0. {
            add(siblings, 2);
            let tags = |i| &v[row(i)[9] as usize..row(i)[10] as usize];
            let ours = tags(p);
            if !ours.is_empty() {
                add(
                    (0..n)
                        .filter(|&i| tags(i).iter().any(|t| ours.contains(t)))
                        .collect(),
                    2,
                );
            }
            add(std::mem::take(&mut edges[p]), 1);
        } else if family {
            add(siblings, 1);
        } else {
            add(std::mem::take(&mut edges[p]), 1);
            add(siblings, 2);
        }
        if chosen.len() < size {
            let mut rest: Vec<_> = (0..n).filter(|&i| !picked[i]).collect();
            let spatial = row(p)[7].is_finite() && rest.iter().all(|&i| row(i)[7].is_finite());
            let distance = |i| (row(i)[7] - row(p)[7]).hypot(row(i)[8] - row(p)[8]);
            rest.sort_by(|a, b| {
                row(*a)[2]
                    .total_cmp(&row(*b)[2])
                    .then_with(|| {
                        if spatial {
                            distance(*a).total_cmp(&distance(*b))
                        } else {
                            std::cmp::Ordering::Equal
                        }
                    })
                    .then_with(|| oldest(a, b))
            });
            chosen.extend(rest.into_iter().take(size - chosen.len()).map(|i| (i, 3)));
        }
        v[0] = tier as f64;
        for (j, &(i, bucket)) in chosen.iter().enumerate() {
            v[1 + 2 * j] = i as f64;
            v[2 + 2 * j] = bucket as f64;
        }
        chosen.len()
    })
}

#[no_mangle]
pub extern "C" fn reveals(n: usize, gap: f64) {
    floats(|v| {
        for i in 1..n {
            v[i] = v[i].max(v[i - 1] + gap);
        }
    })
}
#[no_mangle]
pub extern "C" fn edge_order(n: usize) -> usize {
    use crate::bridge::words;
    words(|v| {
        let mut seen = HashSet::new();
        let mut k = 0;
        for i in 0..n {
            let (a, b) = (v[i * 2], v[i * 2 + 1]);
            if a == b || a.max(b) == u32::MAX || !seen.insert((a.min(b), a.max(b))) {
                continue;
            }
            v[k * 2] = i as u32;
            v[k * 2 + 1] = a.max(b);
            k += 1;
        }
        k
    })
}
#[no_mangle]
pub extern "C" fn patrol_station(
    n: usize,
    extra: usize,
    radius: f64,
    clear: f64,
    w: f64,
    h: f64,
    unbounded: bool,
    ox: f64,
    oy: f64,
) {
    floats(|v| {
        let targets = &v[..3 * n];
        let others = &v[3 * n..3 * (n + extra)];
        let radius = radius.max(4.);
        let mut cx = 0.;
        let mut cy = 0.;
        for p in targets.chunks_exact(3) {
            cx += p[0];
            cy += p[1];
        }
        cx /= n as f64;
        cy /= n as f64;
        let mut envelope = 0_f64;
        let mut largest = 0_f64;
        for p in targets.chunks_exact(3) {
            envelope = envelope.max((p[0] - cx).hypot(p[1] - cy) + p[2]);
            largest = largest.max(p[2]);
        }
        let required = radius + clear.max(largest + 28.);
        let margin = radius + 32.;
        let (right, bottom) = (w - margin, h - margin);
        let inside =
            |x: f64, y: f64| unbounded || x >= margin && x <= right && y >= margin && y <= bottom;
        let eval = |x: f64, y: f64| {
            let d = (x - cx).hypot(y - cy);
            let mut gap = f64::INFINITY;
            let mut other = f64::INFINITY;
            for t in targets.chunks_exact(3) {
                gap = gap.min((t[0] - x).hypot(t[1] - y));
            }
            for p in others.chunks_exact(3) {
                if !p[0].is_finite() || !p[1].is_finite() {
                    continue;
                }
                if (p[0] - x).abs().max((p[1] - y).abs()) - p[2] >= other {
                    continue;
                }
                other = other.min((p[0] - x).hypot(p[1] - y) - p[2]);
            }
            let cap = other.min(radius + 40.);
            let score = if gap >= required {
                1e6 + cap + gap.min(required * 1.6) * 0.1 - d * 0.12
            } else {
                gap * 10. + cap * 0.2 - d * 0.02
            };
            (score, [x, y, gap, other, required, 0., x - cx, y - cy], d)
        };
        if ox.is_finite() && oy.is_finite() && inside(cx + ox, cy + oy) {
            let (_, mut p, d) = eval(cx + ox, cy + oy);
            if p[2] >= required
                && d <= (envelope * 1.75).max(required) + radius * 1.5 + 40.
                && p[3] >= radius * 0.6
            {
                p[5..].copy_from_slice(&[1., ox, oy]);
                v[..8].copy_from_slice(&p);
                return;
            }
        }
        let base = envelope.max(1.);
        let mut best = (f64::NEG_INFINITY, [0.; 8], 0.);
        for rad in [
            1.15 * base,
            1.3 * base,
            1.45 * base,
            1.6 * base,
            1.75 * base,
            envelope + required,
            envelope + required * 1.25,
            envelope + required * 1.5,
        ] {
            for i in 0..24 {
                let a = i as f64 / 24. * PI * 2. - PI / 2.;
                let (mut x, mut y) = (cx + a.cos() * rad, cy + a.sin() * rad);
                if !inside(x, y) {
                    x = x.min(right.max(margin)).max(right.min(margin));
                    y = y.min(bottom.max(margin)).max(bottom.min(margin));
                }
                let candidate = eval(x, y);
                if candidate.0 > best.0 + 1e-9 {
                    best = candidate;
                }
            }
        }
        v[..8].copy_from_slice(&best.1);
    });
}

/// The host supplies observed facts only. A failed read is never marked healthy.
#[no_mangle]
pub extern "C" fn patrol_status(read: bool, unresolved: bool, blocked: bool, orphan: bool, issue: bool) -> u32 {
    if unresolved || blocked {
        1
    } else if !read {
        0
    } else if orphan {
        2
    } else if issue {
        0
    } else {
        3
    }
}

/// A finite pass keeps three to five targets per group where possible.
/// Leave at least three pending rather than stranding one or two at the end.
#[no_mangle]
pub extern "C" fn demo_batch_size(remaining: usize, requested: usize) -> usize {
    if remaining <= 5 {
        remaining
    } else {
        requested.clamp(3, 5).min(remaining - 3)
    }
}

// A display-only sample. The host supplies fresh entropy once per visible
// node. No Vault text, graph traversal or adjacency is needed for a demo.
// Row: screen x/y, collision cost (panel/beam/previous draw), random [0,1).
fn sample_visible(rows: &mut [f64], requested: usize, gap: f64) -> usize {
    let mut chosen = [0usize; 16];
    let count = requested.min(chosen.len()).min(rows.len() / 4);
    for k in 0..count {
        let mut best = f64::NEG_INFINITY;
        for (i, row) in rows.chunks_exact(4).enumerate() {
            if chosen[..k].contains(&i) { continue; }
            let mut spread: f64 = 1.0;
            for &j in &chosen[..k] {
                let x = row[0] - rows[4*j];
                let y = row[1] - rows[4*j+1];
                spread = spread.min((x*x + y*y) / gap.max(1.0).powi(2));
            }
            // Vary the order across visits, strongly prefer different parts of
            // the screen, and only reuse a busy target when space is scarce.
            let score = row[3] + 1.6 * spread - row[2];
            if score > best { best = score; chosen[k] = i; }
        }
    }
    for (i,&id) in chosen[..count].iter().enumerate() { rows[i] = id as f64; }
    count
}

#[no_mangle]
pub extern "C" fn demo_targets(nodes: usize, requested: usize, gap: f64) -> usize {
    let mut n = 0;
    floats(|buf| {
        if let Some(data) = buf.get_mut(..nodes.saturating_mul(4)) {
            n = sample_visible(data, requested, gap);
        }
    });
    n
}

#[test]
fn demo_uses_visible_distinct_endpoints_before_busy_ones() {
    let mut pts = [0., 0., 0., 0.9, 2., 0., 0., 0.8, 80., 0., 0., 0.6,
        0., 80., 0., 0.4, 150., 50., 4., 0.99];
    assert_eq!(sample_visible(&mut pts, 3, 60.), 3);
    assert_eq!(pts[..3], [0., 2., 3.]);
    assert_eq!(sample_visible(&mut pts[..8], 5, 60.), 2);
    assert_ne!(pts[0], pts[1]);
    assert_eq!(sample_visible(&mut [], 5, 60.), 0);
}

// The caller supplies every real note in this graph, never a pre-cut camera list.
// Rows are x, y, offered, contact confirmed, occupied, random. On lock, an
// earlier unlocked offer does not count as a visit. Distance affects order only.
fn route(data:&mut [f64],requested:usize,locked:bool,x:f64,y:f64,width:f64,height:f64)->usize{
    let eligible=|r:&[f64]| r[0].is_finite() && r[1].is_finite() &&
        if locked {r[3]==0.}else{r[2]==0. && r[0]>=6. && r[1]>=6. && r[0]<=width-6. && r[1]<=height-6.};
    let mut ids=data.chunks_exact(6).enumerate().filter_map(|(i,r)|eligible(r).then_some(i)).collect::<Vec<_>>();
    let count=demo_batch_size(ids.len(),requested);
    if count==0{return 0;}
    if !locked{
        let mut samples=Vec::with_capacity(ids.len()*4);
        for &i in &ids{
            let r=&data[6*i..];
            samples.extend_from_slice(&[r[0],r[1],r[4],r[5]]);
        }
        let num=sample_visible(&mut samples,count,width.min(height)*0.26);
        for (out,idx) in data.iter_mut().zip(samples.iter().take(num)){*out=ids[*idx as usize] as f64;}
        return num;
    }
    // A tight group can be inspected from a single stop. A distant or
    // isolated note always has a stop of its own, even outside the viewport.
    let dist=|id:usize,x:f64,y:f64| (data[6*id]-x).hypot(data[6*id+1]-y);
    let lead=*ids.iter().min_by(|&&a,&&b|dist(a,x,y).total_cmp(&dist(b,x,y))).unwrap();
    let (cx,cy)=(data[6*lead],data[6*lead+1]);
    let radius=width.min(height)*0.42;
    ids.retain(|&id|dist(id,cx,cy)<=radius);
    let num=count.min(ids.len());
    if ids.len()>num{
        ids.select_nth_unstable_by(num,|&a,&b|dist(a,cx,cy).total_cmp(&dist(b,cx,cy)));
    }
    ids.truncate(num);
    ids.sort_by(|&a,&b|dist(a,cx,cy).total_cmp(&dist(b,cx,cy)));
    for (out,id) in data.iter_mut().zip(ids){*out=id as f64;}
    num
}

#[no_mangle]
pub extern "C" fn demo_route(n:usize,count:usize,locked:bool,x:f64,y:f64,w:f64,h:f64)->usize{
    floats(|v|route(&mut v[..6*n],count,locked,x,y,w,h))
}

#[test]
fn lock_after_inline_start_covers_the_entire_graph_once() {
    let mut records = [[180.,180.,0.,0.,0.,0.],[230.,185.,0.,0.,0.,0.],
        [-900.,-130.,0.,0.,0.,0.],[1800.,310.,0.,0.,0.,0.],
        [2350.,-150.,0.,0.,0.,0.],[810.,1200.,0.,0.,0.,0.]];
    let mut next=records;
    assert_eq!(route(next.as_flattened_mut(),5,false,400.,300.,800.,600.),2);
    // One visible offer never made contact. A lock must not lose it either.
    records[0][2]=1.;records[0][3]=1.;records[1][2]=1.;
    let mut seen=vec![0];
    for _ in 0..records.len(){
        let mut scratch=records;
        let buf=scratch.as_flattened_mut();
        let n=route(buf,5,true,400.,300.,800.,600.);
        if n==0{break}
        for &i in &buf[..n]{
            let k=i as usize;
            assert!(!seen.contains(&k));
            seen.push(k);records[k][3]=1.;
        }
    }
    seen.sort_unstable();
    assert_eq!(seen,(0..records.len()).collect::<Vec<_>>());
    assert_eq!(route(records.as_flattened_mut(),5,true,400.,300.,800.,600.),0);
}
