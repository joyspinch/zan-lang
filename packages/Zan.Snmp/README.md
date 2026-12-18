# Zan.Snmp

Pure-Zan SNMP v1/v2c protocol library with ASN.1 BER TLV codec, MIB client, native UDP transport, and mock agent.

## Features
- **ASN.1 BER Codec**: Full TLV encode/decode (`SnmpPacket`, `SnmpOid` base-128 VLQ, `SnmpValue` Integer/OctetString/Null/Oid/Counter32/Gauge32/TimeTicks/EndOfMibView).
- **SNMP Operations**: `SnmpClient` supporting `Get`, `GetMany`, `GetNext`, `Set`, and subtree `Walk`.
- **Native Transport**: `UdpSnmpTransport` using POSIX UDP socket FFI.
- **Testing**: `Zan.Snmp.Testing.MockSnmpAgent` implementing a full BER round-trip in-memory MIB agent.
