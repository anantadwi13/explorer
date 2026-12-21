package auth

import "crypto/rand"

// passwordAlphabet has 32 symbols: lowercase letters and digits without
// 0, 1, l and o, so a random byte maps onto it with `b & 31` and no bias.
const passwordAlphabet = "23456789abcdefghijkmnpqrstuvwxyz"

// GeneratePassword returns a new random password: 12 characters from a
// 32-symbol alphabet (60 bits), formatted xxxx-xxxx-xxxx.
func GeneratePassword() string {
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err != nil {
		panic("auth: crypto/rand failed: " + err.Error())
	}
	out := make([]byte, 0, 14)
	for i, b := range raw {
		if i > 0 && i%4 == 0 {
			out = append(out, '-')
		}
		out = append(out, passwordAlphabet[b&31])
	}
	return string(out)
}
