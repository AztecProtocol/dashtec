// propose() of the rollup versions that predate the shared Propose ABIs: the first rollup (0x603b…)
// and V4 (0xae20…). Each version changed ProposeArgs, so each has its own selector.

/** selector 0x48aeda19 */
export const ProposeFirstRollupABI = [{
  "name": "propose",
  "type": "function",
  "inputs": [
    {
      "name": "_args",
      "type": "tuple",
      "components": [
        {
          "name": "archive",
          "type": "bytes32",
          "internalType": "bytes32"
        },
        {
          "name": "stateReference",
          "type": "tuple",
          "components": [
            {
              "name": "l1ToL2MessageTree",
              "type": "tuple",
              "components": [
                {
                  "name": "root",
                  "type": "bytes32",
                  "internalType": "bytes32"
                },
                {
                  "name": "nextAvailableLeafIndex",
                  "type": "uint32",
                  "internalType": "uint32"
                }
              ],
              "internalType": "struct AppendOnlyTreeSnapshot"
            },
            {
              "name": "partialStateReference",
              "type": "tuple",
              "components": [
                {
                  "name": "noteHashTree",
                  "type": "tuple",
                  "components": [
                    {
                      "name": "root",
                      "type": "bytes32",
                      "internalType": "bytes32"
                    },
                    {
                      "name": "nextAvailableLeafIndex",
                      "type": "uint32",
                      "internalType": "uint32"
                    }
                  ],
                  "internalType": "struct AppendOnlyTreeSnapshot"
                },
                {
                  "name": "nullifierTree",
                  "type": "tuple",
                  "components": [
                    {
                      "name": "root",
                      "type": "bytes32",
                      "internalType": "bytes32"
                    },
                    {
                      "name": "nextAvailableLeafIndex",
                      "type": "uint32",
                      "internalType": "uint32"
                    }
                  ],
                  "internalType": "struct AppendOnlyTreeSnapshot"
                },
                {
                  "name": "publicDataTree",
                  "type": "tuple",
                  "components": [
                    {
                      "name": "root",
                      "type": "bytes32",
                      "internalType": "bytes32"
                    },
                    {
                      "name": "nextAvailableLeafIndex",
                      "type": "uint32",
                      "internalType": "uint32"
                    }
                  ],
                  "internalType": "struct AppendOnlyTreeSnapshot"
                }
              ],
              "internalType": "struct PartialStateReference"
            }
          ],
          "internalType": "struct StateReference"
        },
        {
          "name": "oracleInput",
          "type": "tuple",
          "components": [
            {
              "name": "feeAssetPriceModifier",
              "type": "int256",
              "internalType": "int256"
            }
          ],
          "internalType": "struct OracleInput"
        },
        {
          "name": "header",
          "type": "tuple",
          "components": [
            {
              "name": "lastArchiveRoot",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "contentCommitment",
              "type": "tuple",
              "components": [
                {
                  "name": "blobsHash",
                  "type": "bytes32",
                  "internalType": "bytes32"
                },
                {
                  "name": "inHash",
                  "type": "bytes32",
                  "internalType": "bytes32"
                },
                {
                  "name": "outHash",
                  "type": "bytes32",
                  "internalType": "bytes32"
                }
              ],
              "internalType": "struct ContentCommitment"
            },
            {
              "name": "slotNumber",
              "type": "uint256",
              "internalType": "Slot"
            },
            {
              "name": "timestamp",
              "type": "uint256",
              "internalType": "Timestamp"
            },
            {
              "name": "coinbase",
              "type": "address",
              "internalType": "address"
            },
            {
              "name": "feeRecipient",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "gasFees",
              "type": "tuple",
              "components": [
                {
                  "name": "feePerDaGas",
                  "type": "uint128",
                  "internalType": "uint128"
                },
                {
                  "name": "feePerL2Gas",
                  "type": "uint128",
                  "internalType": "uint128"
                }
              ],
              "internalType": "struct GasFees"
            },
            {
              "name": "totalManaUsed",
              "type": "uint256",
              "internalType": "uint256"
            }
          ],
          "internalType": "struct ProposedHeader"
        }
      ],
      "internalType": "struct ProposeArgs"
    },
    {
      "name": "_attestations",
      "type": "tuple",
      "components": [
        {
          "name": "signatureIndices",
          "type": "bytes",
          "internalType": "bytes"
        },
        {
          "name": "signaturesOrAddresses",
          "type": "bytes",
          "internalType": "bytes"
        }
      ],
      "internalType": "struct CommitteeAttestations"
    },
    {
      "name": "_signers",
      "type": "address[]",
      "internalType": "address[]"
    },
    {
      "name": "_attestationsAndSignersSignature",
      "type": "tuple",
      "components": [
        {
          "name": "v",
          "type": "uint8",
          "internalType": "uint8"
        },
        {
          "name": "r",
          "type": "bytes32",
          "internalType": "bytes32"
        },
        {
          "name": "s",
          "type": "bytes32",
          "internalType": "bytes32"
        }
      ],
      "internalType": "struct Signature"
    },
    {
      "name": "_blobInput",
      "type": "bytes",
      "internalType": "bytes"
    }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
}] as const;

/** selector 0x85b98fd8 */
export const ProposeV4ABI = [{
  "name": "propose",
  "type": "function",
  "inputs": [
    {
      "name": "_args",
      "type": "tuple",
      "components": [
        {
          "name": "archive",
          "type": "bytes32",
          "internalType": "bytes32"
        },
        {
          "name": "oracleInput",
          "type": "tuple",
          "components": [
            {
              "name": "feeAssetPriceModifier",
              "type": "int256",
              "internalType": "int256"
            }
          ],
          "internalType": "struct OracleInput"
        },
        {
          "name": "header",
          "type": "tuple",
          "components": [
            {
              "name": "lastArchiveRoot",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "blockHeadersHash",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "blobsHash",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "inHash",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "outHash",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "slotNumber",
              "type": "uint256",
              "internalType": "Slot"
            },
            {
              "name": "timestamp",
              "type": "uint256",
              "internalType": "Timestamp"
            },
            {
              "name": "coinbase",
              "type": "address",
              "internalType": "address"
            },
            {
              "name": "feeRecipient",
              "type": "bytes32",
              "internalType": "bytes32"
            },
            {
              "name": "gasFees",
              "type": "tuple",
              "components": [
                {
                  "name": "feePerDaGas",
                  "type": "uint128",
                  "internalType": "uint128"
                },
                {
                  "name": "feePerL2Gas",
                  "type": "uint128",
                  "internalType": "uint128"
                }
              ],
              "internalType": "struct GasFees"
            },
            {
              "name": "totalManaUsed",
              "type": "uint256",
              "internalType": "uint256"
            }
          ],
          "internalType": "struct ProposedHeader"
        }
      ],
      "internalType": "struct ProposeArgs"
    },
    {
      "name": "_attestations",
      "type": "tuple",
      "components": [
        {
          "name": "signatureIndices",
          "type": "bytes",
          "internalType": "bytes"
        },
        {
          "name": "signaturesOrAddresses",
          "type": "bytes",
          "internalType": "bytes"
        }
      ],
      "internalType": "struct CommitteeAttestations"
    },
    {
      "name": "_signers",
      "type": "address[]",
      "internalType": "address[]"
    },
    {
      "name": "_attestationsAndSignersSignature",
      "type": "tuple",
      "components": [
        {
          "name": "v",
          "type": "uint8",
          "internalType": "uint8"
        },
        {
          "name": "r",
          "type": "bytes32",
          "internalType": "bytes32"
        },
        {
          "name": "s",
          "type": "bytes32",
          "internalType": "bytes32"
        }
      ],
      "internalType": "struct Signature"
    },
    {
      "name": "_blobInput",
      "type": "bytes",
      "internalType": "bytes"
    }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
}] as const;
