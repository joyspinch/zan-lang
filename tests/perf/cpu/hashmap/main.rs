// std HashMap (default SipHash, as shipped).
use std::collections::HashMap;
fn main() {
    let n: i64 = std::env::args().nth(1).map(|s| s.parse().unwrap()).unwrap_or(100000);
    let mut map: HashMap<i64, i64> = HashMap::new();
    let mut x: u32 = 2463534242;
    for i in 0..n {
        x ^= x << 13; x ^= x >> 17; x ^= x << 5;
        let key = (x % (n * 2) as u32) as i64;
        *map.entry(key).or_insert(0) += i;
    }
    let (mut sum, mut hits) = (0i64, 0i64);
    for k in 0..n * 2 { if let Some(v) = map.get(&k) { sum += v; hits += 1; } }
    let mut k = 0; while k < n * 2 { map.remove(&k); k += 2; }
    println!("{} {} {}", map.len(), hits, sum);
}
