# Long-form post to go with the film (X / @qcloakx)

Your wallet key is showing.

Every time you send a transaction, your public key goes onchain for good. Today that is fine. The math that protects it, elliptic curve cryptography, is safe against every computer that exists right now.

But it is not safe against a large enough quantum computer. Shor's algorithm can take a public key and work backwards to the private key. Nobody knows exactly when a machine that size arrives. What we do know is that every public key already onchain will still be there when it does.

So we built Qcloak.

Qcloak is a non-custodial vault on Robinhood Chain that puts a second lock on your funds, one that does not rely on elliptic curves at all.

Here is how it works.

1. One-time keys, made on your device
When you open a vault, your browser generates 1,024 one-time signing keys using WOTS+, a signature scheme built only on hash functions. Quantum computers have no shortcut against hashes the way they do against elliptic curves. Your keys never leave your device.

2. One commitment onchain
All 1,024 public keys are folded into a single Merkle root. That one 32-byte value is all the vault stores. It is your second lock.

3. Two keys to move anything
Every withdrawal needs both your normal wallet signature and a fresh one-time signature that the vault checks against your root. Each one-time key works exactly once. Try to reuse it and the contract rejects it.

Steal the wallet key alone and you still cannot move funds. That is the point.

4. A safety exit if you lose your key file
Lost your one-time keys? Your wallet alone can request an exit. The funds unlock after 14 days, and the request is visible onchain the whole time. If the request is not yours, a single one-time signature cancels it. Your real keys always beat a stolen wallet.

5. No custody, no fee, no admin over your balance
Nobody but you can move your funds. The vault takes no fee and has no switch that lets anyone touch your balance.

It is live on Robinhood Chain mainnet now. We ran every core flow with real ETH: deposit, signed withdrawal, rejected key reuse, exit request, exit cancel. Every transaction is public.

What it is not, yet: audited. Qcloak is open source and unaudited software. Read the code, check the contracts, and only put in what you are comfortable with.

Watch the film. Then pull a cloak over your keys.

qcloak.xyz
Source: github.com/carynyx80/wcloak
