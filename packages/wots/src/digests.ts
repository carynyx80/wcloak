import { encodeAbiParameters, keccak256 as viemKeccak, stringToHex, type Address, type Hex as ViemHex } from 'viem';
import { toBytes, toHex, type BytesLike, type Hex } from './bytes';

/** keccak256("qcloak/v1/withdraw") etc. (§6). */
export const WITHDRAW_TAG: Hex = viemKeccak(stringToHex('qcloak/v1/withdraw'));
export const ROTATE_TAG: Hex = viemKeccak(stringToHex('qcloak/v1/rotate'));
export const CANCEL_TAG: Hex = viemKeccak(stringToHex('qcloak/v1/cancel'));

export const NATIVE_TOKEN: Address = '0x0000000000000000000000000000000000000000';

const b32 = (x: BytesLike): ViemHex => toHex(toBytes(x, 32));

export interface WithdrawDigestInput {
  chainId: number | bigint;
  vault: Address;
  account: Address;
  root: BytesLike;
  /** NATIVE_TOKEN (address(0)) for ETH. */
  token: Address;
  to: Address;
  amount: bigint;
  leaf: number | bigint;
}

/** keccak256(abi.encode(WITHDRAW_TAG, chainid, vault, account, root, token, to, amount, uint256(leaf))) */
export function withdrawDigest(i: WithdrawDigestInput): Hex {
  return viemKeccak(
    encodeAbiParameters(
      [
        { type: 'bytes32' },
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'bytes32' },
        { type: 'address' },
        { type: 'address' },
        { type: 'uint256' },
        { type: 'uint256' },
      ],
      [WITHDRAW_TAG, BigInt(i.chainId), i.vault, i.account, b32(i.root), i.token, i.to, i.amount, BigInt(i.leaf)],
    ),
  ) as Hex;
}

export interface RotateDigestInput {
  chainId: number | bigint;
  vault: Address;
  account: Address;
  oldRoot: BytesLike;
  newRoot: BytesLike;
}

/** keccak256(abi.encode(ROTATE_TAG, chainid, vault, account, oldRoot, newRoot)) */
export function rotateDigest(i: RotateDigestInput): Hex {
  return viemKeccak(
    encodeAbiParameters(
      [
        { type: 'bytes32' },
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'bytes32' },
        { type: 'bytes32' },
      ],
      [ROTATE_TAG, BigInt(i.chainId), i.vault, i.account, b32(i.oldRoot), b32(i.newRoot)],
    ),
  ) as Hex;
}

export interface CancelDigestInput {
  chainId: number | bigint;
  vault: Address;
  account: Address;
  root: BytesLike;
  exitNonce: number | bigint;
}

/** keccak256(abi.encode(CANCEL_TAG, chainid, vault, account, root, uint256(exitNonce))) */
export function cancelDigest(i: CancelDigestInput): Hex {
  return viemKeccak(
    encodeAbiParameters(
      [
        { type: 'bytes32' },
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'bytes32' },
        { type: 'uint256' },
      ],
      [CANCEL_TAG, BigInt(i.chainId), i.vault, i.account, b32(i.root), BigInt(i.exitNonce)],
    ),
  ) as Hex;
}
