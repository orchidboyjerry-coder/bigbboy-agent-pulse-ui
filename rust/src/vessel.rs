use crate::{
    bridge::floats,
    motion::{out, peak, unit},
};
use std::{
    cell::RefCell,
    f64::consts::{PI, TAU},
};

fn wave(x: f64, c: f64, s: f64) -> f64 {
    let d = (x - c).abs();
    peak(d.min(1.0 - d), s)
}

#[no_mangle]
pub extern "C" fn blood(u: f64, phase: f64, inward: bool) -> f64 {
    let pos = unit(u);
    let c = (phase % 1.0 + 1.0) % 1.0;
    let (a, b, k) = if !inward {
        (
            wave(pos, c, 0.075),
            0.48 * wave(pos, (c - 0.18 + 1.0) % 1.0, 0.095),
            0.45,
        )
    } else {
        (
            wave(pos, 1.0 - c, 0.135),
            0.52 * wave(pos, (1.0 - c + 0.5) % 1.0, 0.16),
            0.5,
        )
    };
    unit(a + b * (1.0 - a * k))
}

/// Minimum distance on the interactive part of a polyline. Keep the ends
/// reserved for dragging the eye and the original note.
#[no_mangle]
pub extern "C" fn curve_distance(n: usize, x: f64, y: f64, limit: f64, lo: f64, hi: f64) -> f64 {
    floats(|p| {
        let mut best = limit;
        for i in 0..n.saturating_sub(1) {
            let (a, b) = (i as f64 / (n - 1) as f64, (i + 1) as f64 / (n - 1) as f64);
            if b < lo || a > hi {
                continue;
            }
            let (ax, ay) = (p[i * 2], p[i * 2 + 1]);
            let (dx, dy) = (p[i * 2 + 2] - ax, p[i * 2 + 3] - ay);
            let norm = dx * dx + dy * dy;
            let mut u = if norm < 1e-6 {
                0.0
            } else {
                unit(((x - ax) * dx + (y - ay) * dy) / norm)
            };
            let t = a + u * (b - a);
            if t < lo || t > hi {
                u = unit(((if t < lo { lo } else { hi }) - a) / (b - a).max(1e-6));
            }
            best = best.min((x - (ax + dx * u)).hypot(y - (ay + dy * u)));
        }
        if best < limit {
            best
        } else {
            -1.0
        }
    })
}

#[no_mangle]
pub extern "C" fn charge(u: f64, phase: f64, surge: f64, packets: u32) -> f64 {
    let mut best = 0_f64;
    for p in 0..if packets == 2 { 2 } else { 1 } {
        let mut d = (phase + p as f64 * 0.5) % 1.0 - u;
        if d < -0.5 {
            d += 1.0
        } else if d > 0.5 {
            d -= 1.0
        }
        best = best.max(peak(d, if d >= 0.0 { 0.095 } else { 0.022 }));
    }
    let k = unit(surge);
    (best * (0.85 + 0.45 * k) + k * 0.22).min(1.0)
}

// These are immutable, public sphere vertices. Reuse the static mesh instead
// of crossing the JS boundary for every electrode and every line segment.
thread_local! {static SPHERE:RefCell<Vec<f64>>=const{RefCell::new(Vec::new())};}
#[no_mangle]
pub extern "C" fn set_sphere(count: usize) {
    floats(|v| {
        SPHERE.with_borrow_mut(|mesh| {
            mesh.clear();
            mesh.extend_from_slice(&v[..count * 5]);
        })
    });
}
#[no_mangle]
pub extern "C" fn sphere_frame(gx: f64, gy: f64, time: f64, surge: f64, packets: u32) {
    let d = gx.hypot(gy);
    let (ux, uy) = (gx / d, gy / d);
    let s = d.min(0.96);
    let c = (1.0 - s * s).max(0.01).sqrt();
    SPHERE.with_borrow(|mesh| {
        floats(|v| {
            for (input, row) in mesh.chunks_exact(5).zip(v.chunks_exact_mut(4)) {
                let (x, y, z) = (input[0], input[1], input[2]);
                if d < 1e-6 {
                    row[..3].copy_from_slice(&input[..3]);
                } else {
                    let along = x * ux + y * uy;
                    let across = -x * uy + y * ux;
                    let len = along * c + z * s;
                    row[0] = len * ux - across * uy;
                    row[1] = len * uy + across * ux;
                    row[2] = -along * s + z * c;
                }
                row[3] = charge(input[3], (time + input[4]) % 1.0, surge, packets);
            }
        })
    })
}

#[no_mangle]
pub extern "C" fn vessel_width(r: f64) -> f64 {
    (r * 0.13).clamp(2.4, 5.5)
}
#[no_mangle]
pub extern "C" fn growth(u: f64) -> f64 {
    let t = 1.0 - unit(u);
    1.0 - t * t
}
#[no_mangle]
pub extern "C" fn shrink(u: f64) -> f64 {
    let t = unit(u);
    1.0 - t * t * (3.0 - 2.0 * t)
}
#[no_mangle]
pub extern "C" fn fade(u: f64) -> f64 {
    let t = unit(u);
    if t <= 0.8 {
        1.0
    } else {
        (1.0 - t) / 0.2
    }
}
#[no_mangle]
pub extern "C" fn reach(i: f64, n: f64, extend: f64, retract: f64, held: f64) {
    if retract >= 0.0 {
        let u = (retract - (n - 1.0 - i).max(0.0) * 30.0) / 220.0;
        out(&[held * shrink(u), fade(u)]);
    } else {
        out(&[growth((extend - i * 30.0) / 180.0), 1.0]);
    }
}

#[no_mangle]
pub extern "C" fn vessel_curve(
    ax: f64,
    ay: f64,
    bx: f64,
    by: f64,
    kind: u32,
    now: f64,
    seed: f64,
    reach: f64,
    segs: f64,
) -> usize {
    let (dx, dy) = (bx - ax, by - ay);
    let len = dx.hypot(dy);
    let len = if len == 0.0 { 1.0 } else { len };
    let (nx, ny) = (-dy / len, dx / len);
    let side = if seed % 2.0 == 0.0 { 1.0 } else { -1.0 };
    let phase = now / 3000.0 * TAU;
    let sway = (phase + seed * 1.3).sin();
    let amp = match kind {
        1 => (len * 0.05).min(6.0),
        2 => (len * 0.06).min(8.0),
        _ => (len * 0.14).min(22.),
    };
    let radius = unit(reach);
    let n = (segs * radius).round().max(2.0) as usize;
    floats(|v| {
        for i in 0..=n {
            let u = i as f64 / n as f64 * radius;
            let env = (u * PI).sin();
            let mut offset = side * amp * (0.75 + 0.25 * sway) * env;
            if kind != 1 {
                offset += (u * TAU - phase + seed).sin() * amp * 0.55 * env
            }
            v[2 * i] = ax + dx * u + nx * offset;
            v[2 * i + 1] = ay + dy * u + ny * offset;
        }
    });
    n + 1
}

#[no_mangle]
pub extern "C" fn vessel_profile(
    n: usize, width:f64, alpha:f64, kind:u32, phase:f64, reach:f64, power:f64,
) {
    let strength=unit(power);
    let inward=kind==1||kind==4;
    let gain=match kind{0=>1.12,1=>0.91,4=>0.70,_=>1.};
    floats(|v| {
        for (i,row) in v.chunks_exact_mut(7).take(n).enumerate(){
            let u=(i as f64+0.5)/n as f64*reach;
            // Writing has a narrow leading beat and a softer echo. Reading
            // flows back in a broad wave. Search uses a chain of short dashes.
            let beat=blood(u,phase,inward);
            let pulse=beat*strength;
            let opacity=alpha*if kind==4 && i%4==3 {0.24}else{1.};
            let taper=if kind==3{1.-0.25*(u-0.5).abs()*2.}else{1.-0.52*u};
            let w=(width*gain*taper*(1.+0.52*pulse)).max(0.9);
            row.copy_from_slice(&[
                w,(0.12+0.19*pulse)*opacity,(0.76+0.20*pulse)*opacity,
                (0.3+0.68*pulse)*opacity,(w*(0.28+0.31*pulse)).max(0.60),
                ((pulse-0.35)*0.76).max(0.)*opacity,(w*0.18).max(0.48)
            ]);
        }
    });
}
#[no_mangle]
pub extern "C" fn trim(ax: f64, ay: f64, bx: f64, by: f64, a: f64, b: f64, gap: f64) -> bool {
    let d = (bx - ax).hypot(by - ay);
    if d <= a + b + gap {
        return false;
    }
    let (x, y) = ((bx - ax) / d, (by - ay) / d);
    out(&[ax + x * a, ay + y * a, bx - x * b, by - y * b]);
    true
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pulses() {
        assert!(blood(0.25, 0.25, false) > 0.99);
        assert!(blood(0.75, 0.25, true) > 0.99);
        assert_eq!(
            (growth(0.), growth(1.), shrink(0.), shrink(1.)),
            (0., 1., 1., 0.)
        );
    }
}

#[no_mangle]
pub extern "C" fn graph_visible(x: f64, y: f64, w: f64, h: f64) -> bool {
    x.is_finite() && y.is_finite() && (0.0..w).contains(&x) && (0.0..h).contains(&y)
}

// Lane offsets curve only the interior. Both ends follow their real bodies.
#[no_mangle]
pub extern "C" fn note_route(
    x: f64,
    y: f64,
    tx: f64,
    ty: f64,
    eye: f64,
    body: f64,
    lane: u32,
) -> bool {
    let (dx, dy) = (tx - x, ty - y);
    let d = dx.hypot(dy);
    if !d.is_finite() || d <= eye + body {
        return false;
    }
    let (ux, uy) = (dx / d, dy / d);
    let k = if lane % 2 == 0 { -1. } else { 1. } * f64::from(lane.div_ceil(2));
    let offset = (k * 22.).clamp(-d * 0.35, d * 0.35);
    let rim = (body - 0.65).max(0.);
    floats(|v| {
        v[..7].copy_from_slice(&[
            x + ux * eye * 0.78,
            y + uy * eye * 0.78,
            tx - ux * rim,
            ty - uy * rim,
            -uy * offset,
            ux * offset,
            f64::from(lane),
        ])
    });
    true
}

// One clock per view, shared by the eye, avatar and native channel links.
// Impulses are supplied by events, never by the frame rate.
#[no_mangle]
pub extern "C" fn flow_step(phase:f64,energy:f64,dt_ms:f64,events:f64,active:bool,reduced:bool) {
    let dt=dt_ms.clamp(0.,100.)*0.001;
    let level=energy*(-dt/2.8).exp();
    let level=1.-(1.-level)*(-events.clamp(0.,12.)*0.27).exp();
    let power=if reduced {0.}else if active{0.30+0.7*level}else{0.055+level*0.305};
    let hz=if reduced {0.}else{0.13+power*1.14};
    out(&[(phase+dt*hz).rem_euclid(1.),level,power,hz]);
}

// Stable smooth out-and-back travel for a real host icon. Coordinates are
// sampled from exactly the same polyline as its vessel.
fn actor_progress(age:f64,slot:usize,reduced:bool)->f64{
    if reduced { return 1. }
    let t=((age-95.*(slot%5)as f64).max(0.)/3200.).fract();
    let u=if t<0.38 {t/0.38}else if t<0.66{1.}else{(1.-t)/0.34};
    u*u*(3.-2.*u)
}

#[no_mangle]
pub extern "C" fn actor_position(n:usize,age:f64,slot:usize,reduced:bool,phase:f64,inward:bool){
    let progress=actor_progress(age,slot,reduced);
    let f=(n-1) as f64*progress;
    let k=(f.floor() as usize).min(n-2);
    floats(|v|{
        let lerp=|j:usize| v[k*2+j]+(v[k*2+j+2]-v[k*2+j])*(f-k as f64);
        let (x,y)=(lerp(0),lerp(1));
        let at=(phase+slot as f64*0.19).fract();
        let u=if inward{1.-at}else{at};
        let k=((n-1) as f64*u).floor().min((n-2) as f64) as usize;
        let flash=blood(u,at,inward)*((std::f64::consts::PI*u).sin()).max(0.);
        v[..5].copy_from_slice(&[x,y,progress,k as f64,flash]);
    });
}
