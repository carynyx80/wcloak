# Verify the Qcloak contracts on Blockscout

Blockscout's API for Robinhood Chain sits behind a Cloudflare challenge that blocks automated tools, so verification is done in a browser. Each upload takes about a minute.

For every contract below:

1. Open its link, go to the **Contract** tab, and press **Verify & publish**.
2. Pick **Solidity (Standard JSON input)**.
3. Set the fields from the table:
   - **Compiler**: `v0.8.26+commit.8a97fa7a`
   - **License**: MIT
   - **Contract name**: the name in the table
4. Upload the matching `*.standard-input.json` file from this folder.
5. If the contract has constructor arguments, paste them, or tick "try to fetch constructor arguments automatically".
6. Submit.

Each file was rebuilt with solc 0.8.26 and reproduces the deployed bytecode byte for byte. Settings: optimizer on, 10000 runs, EVM `shanghai`, no viaIR.

| Contract | Address | File | Constructor arguments |
|---|---|---|---|
| WotsVerifier | [0x7b01198C83Bc5790510489413Fa134B3Abfe40dB](https://robinhoodchain.blockscout.com/address/0x7b01198C83Bc5790510489413Fa134B3Abfe40dB?tab=contract) | WotsVerifier.standard-input.json | none |
| EcdsaVerifier | [0x09170D6364644b6ac024747a999a5932d8e4e60b](https://robinhoodchain.blockscout.com/address/0x09170D6364644b6ac024747a999a5932d8e4e60b?tab=contract) | EcdsaVerifier.standard-input.json | none |
| QcloakVerifierRouter | [0xe442D649352D11BBf8C0487FeE670C85A48012DC](https://robinhoodchain.blockscout.com/address/0xe442D649352D11BBf8C0487FeE670C85A48012DC?tab=contract) | QcloakVerifierRouter.standard-input.json | see below |
| QcloakVault | [0x50a9B0dbd75C5b0c680710dd75A8EB408E59D059](https://robinhoodchain.blockscout.com/address/0x50a9B0dbd75C5b0c680710dd75A8EB408E59D059?tab=contract) | QcloakVault.standard-input.json | see below |
| QcloakKeys | [0x5E1Fa075Bf399BBAaAEB6D1743acd2B43Ce27e5D](https://robinhoodchain.blockscout.com/address/0x5E1Fa075Bf399BBAaAEB6D1743acd2B43Ce27e5D?tab=contract) | QcloakKeys.standard-input.json | none |

QcloakVerifierRouter constructor arguments (admin, schemes [1,2], impls [EcdsaVerifier, WotsVerifier]):

```
00000000000000000000000054d6a3c2ced47946cd7659c9adc28e6239370d16000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000c0000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000200000000000000000000000009170d6364644b6ac024747a999a5932d8e4e60b0000000000000000000000007b01198c83bc5790510489413fa134b3abfe40db
```

QcloakVault constructor arguments (verifier WotsVerifier, owner):

```
0000000000000000000000007b01198c83bc5790510489413fa134b3abfe40db00000000000000000000000054d6a3c2ced47946cd7659c9adc28e6239370d16
```
