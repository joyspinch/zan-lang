package main

import (
	"fmt"
	"os"
	"strconv"
)

func main() {
	n := 100000
	if len(os.Args) > 1 {
		n, _ = strconv.Atoi(os.Args[1])
	}
	m := map[int64]int64{}
	x := uint32(2463534242)
	for i := 0; i < n; i++ {
		x ^= x << 13
		x ^= x >> 17
		x ^= x << 5
		key := int64(x % uint32(n*2))
		m[key] += int64(i)
	}
	var sum, hits int64
	for k := int64(0); k < int64(n*2); k++ {
		if v, ok := m[k]; ok {
			sum += v
			hits++
		}
	}
	for k := int64(0); k < int64(n*2); k += 2 {
		delete(m, k)
	}
	fmt.Println(len(m), hits, sum)
}
