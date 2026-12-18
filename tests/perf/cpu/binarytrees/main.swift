// final class tree nodes: Swift ARC (atomic refcounting), the closest analogue to Zan.
final class Node { let l: Node?; let r: Node?; init(_ l: Node?, _ r: Node?) { self.l = l; self.r = r } }
func create(_ d: Int) -> Node { d == 0 ? Node(nil, nil) : Node(create(d - 1), create(d - 1)) }
func check(_ n: Node) -> Int { if let l = n.l, let r = n.r { return 1 + check(l) + check(r) }; return 1 }
let n = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 18
let maxD = n < 6 ? 6 : n, st = maxD + 1
print("stretch tree of depth \(st)\t check: \(check(create(st)))")
let ll = create(maxD)
var d = 4
while d <= maxD {
    let it = 1 << (maxD - d + 4)
    var chk = 0
    for _ in 0..<it { chk += check(create(d)) }
    print("\(it)\t trees of depth \(d)\t check: \(chk)")
    d += 2
}
print("long lived tree of depth \(maxD)\t check: \(check(ll))")
