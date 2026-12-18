// Box-allocated tree (malloc/free, no refcount) -- idiomatic Rust ownership.
struct Node { l: Option<Box<Node>>, r: Option<Box<Node>> }
fn create(d: i32) -> Box<Node> { if d == 0 { Box::new(Node { l: None, r: None }) } else { Box::new(Node { l: Some(create(d - 1)), r: Some(create(d - 1)) }) } }
fn check(n: &Node) -> i32 { match (&n.l, &n.r) { (Some(l), Some(r)) => 1 + check(l) + check(r), _ => 1 } }
fn main() {
    let n: i32 = std::env::args().nth(1).map(|s| s.parse().unwrap()).unwrap_or(18);
    let max_d = if n < 6 { 6 } else { n };
    let st = max_d + 1;
    println!("stretch tree of depth {}\t check: {}", st, check(&create(st)));
    let ll = create(max_d);
    let mut d = 4;
    while d <= max_d {
        let it = 1 << (max_d - d + 4);
        let mut chk = 0;
        for _ in 0..it { chk += check(&create(d)); }
        println!("{}\t trees of depth {}\t check: {}", it, d, chk);
        d += 2;
    }
    println!("long lived tree of depth {}\t check: {}", max_d, check(&ll));
}
