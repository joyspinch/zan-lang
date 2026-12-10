package main

import (
	"fmt"
	"os"
	"strconv"
)

type Node struct{ l, r *Node }

func create(d int) *Node {
	if d == 0 {
		return &Node{}
	}
	return &Node{create(d - 1), create(d - 1)}
}
func check(n *Node) int {
	if n.l == nil {
		return 1
	}
	return 1 + check(n.l) + check(n.r)
}
func main() {
	n := 18
	if len(os.Args) > 1 {
		n, _ = strconv.Atoi(os.Args[1])
	}
	maxD := n
	if maxD < 6 {
		maxD = 6
	}
	st := maxD + 1
	fmt.Printf("stretch tree of depth %d\t check: %d\n", st, check(create(st)))
	ll := create(maxD)
	for d := 4; d <= maxD; d += 2 {
		it := 1 << (maxD - d + 4)
		chk := 0
		for i := 0; i < it; i++ {
			chk += check(create(d))
		}
		fmt.Printf("%d\t trees of depth %d\t check: %d\n", it, d, chk)
	}
	fmt.Printf("long lived tree of depth %d\t check: %d\n", maxD, check(ll))
}
