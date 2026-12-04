//! Network adapter details, active TCP/UDP connections, and user-initiated ICMP/DNS/traceroute diagnostics.

use crate::models::{PingDiagnosticResult, TracerouteHop};
use crate::win_api::icmp_ping_ipv4;
use std::net::{IpAddr, Ipv4Addr, ToSocketAddrs};
use std::time::Instant;

pub fn validate_target_host(raw: &str) -> Result<String, String> {
    let target = raw.trim();
    if target.is_empty() || target.len() > 253 {
        return Err("Target host must be 1..253 characters".into());
    }
    if !target
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':'))
    {
        return Err("Target host contains invalid characters".into());
    }
    Ok(target.to_string())
}

pub fn run_ping_diagnostic(raw_target: &str, count: u32) -> PingDiagnosticResult {
    let target = match validate_target_host(raw_target) {
        Ok(t) => t,
        Err(e) => {
            return PingDiagnosticResult {
                target: raw_target.to_string(),
                resolved_ip: None,
                sent: 0,
                received: 0,
                packet_loss_pct: 100.0,
                min_ms: None,
                avg_ms: None,
                max_ms: None,
                jitter_ms: None,
                samples_ms: Vec::new(),
                dns_lookup_ms: None,
                error: Some(e),
            };
        }
    };

    let count = count.clamp(1, 10);
    let dns_start = Instant::now();
    let resolved: Option<Ipv4Addr> = if let Ok(v4) = target.parse::<Ipv4Addr>() {
        Some(v4)
    } else {
        match format!("{target}:80").to_socket_addrs() {
            Ok(addrs) => addrs.filter_map(|a| match a.ip() {
                IpAddr::V4(v4) => Some(v4),
                IpAddr::V6(_) => None,
            }).next(),
            Err(e) => {
                return PingDiagnosticResult {
                    target,
                    resolved_ip: None,
                    sent: 0,
                    received: 0,
                    packet_loss_pct: 100.0,
                    min_ms: None,
                    avg_ms: None,
                    max_ms: None,
                    jitter_ms: None,
                    samples_ms: Vec::new(),
                    dns_lookup_ms: None,
                    error: Some(format!("DNS resolution failed: {e}")),
                };
            }
        }
    };
    let dns_ms = (dns_start.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;

    let Some(ip) = resolved else {
        return PingDiagnosticResult {
            target,
            resolved_ip: None,
            sent: 0,
            received: 0,
            packet_loss_pct: 100.0,
            min_ms: None,
            avg_ms: None,
            max_ms: None,
            jitter_ms: None,
            samples_ms: Vec::new(),
            dns_lookup_ms: Some(dns_ms),
            error: Some("No IPv4 address resolved for target".into()),
        };
    };

    let mut samples_ms = Vec::with_capacity(count as usize);
    let mut ok_vals = Vec::new();
    for i in 0..count {
        match icmp_ping_ipv4(ip, 1500, None) {
            Ok((rtt, _)) => {
                samples_ms.push(Some(rtt));
                ok_vals.push(rtt);
            }
            Err(_) => samples_ms.push(None),
        }
        if i + 1 < count {
            std::thread::sleep(std::time::Duration::from_millis(180));
        }
    }

    let received = ok_vals.len() as u32;
    let loss = (((count - received) as f64) / (count as f64)) * 100.0;
    let min_ms = ok_vals.iter().copied().reduce(f64::min);
    let max_ms = ok_vals.iter().copied().reduce(f64::max);
    let avg_ms = if !ok_vals.is_empty() {
        Some(ok_vals.iter().sum::<f64>() / ok_vals.len() as f64)
    } else {
        None
    };
    let jitter_ms = if ok_vals.len() >= 2 {
        let diffs: f64 = ok_vals.windows(2).map(|w| (w[1] - w[0]).abs()).sum();
        Some(diffs / ((ok_vals.len() - 1) as f64))
    } else {
        None
    };

    PingDiagnosticResult {
        target,
        resolved_ip: Some(ip.to_string()),
        sent: count,
        received,
        packet_loss_pct: loss,
        min_ms,
        avg_ms,
        max_ms,
        jitter_ms,
        samples_ms,
        dns_lookup_ms: Some(dns_ms),
        error: None,
    }
}

pub fn run_traceroute_diagnostic(raw_target: &str, max_hops: u8) -> Result<Vec<TracerouteHop>, String> {
    let target = validate_target_host(raw_target)?;
    let ip: Ipv4Addr = if let Ok(v4) = target.parse::<Ipv4Addr>() {
        v4
    } else {
        format!("{target}:80")
            .to_socket_addrs()
            .map_err(|e| format!("DNS resolution failed: {e}"))?
            .filter_map(|a| match a.ip() {
                IpAddr::V4(v4) => Some(v4),
                IpAddr::V6(_) => None,
            })
            .next()
            .ok_or_else(|| "No IPv4 address resolved".to_string())?
    };

    let hops_limit = max_hops.clamp(1, 24);
    let mut hops = Vec::new();
    for ttl in 1..=hops_limit {
        match icmp_ping_ipv4(ip, 1000, Some(ttl)) {
            Ok((rtt, responder)) => {
                let rip = responder.map(|r| r.to_string());
                let reached = responder == Some(ip);
                hops.push(TracerouteHop {
                    hop: ttl,
                    ip: rip,
                    rtt_ms: Some(rtt),
                    status: if reached { "Destination reached".into() } else { "Transit".into() },
                });
                if reached {
                    break;
                }
            }
            Err(_) => {
                hops.push(TracerouteHop {
                    hop: ttl,
                    ip: None,
                    rtt_ms: None,
                    status: "Timeout".into(),
                });
            }
        }
    }
    Ok(hops)
}
