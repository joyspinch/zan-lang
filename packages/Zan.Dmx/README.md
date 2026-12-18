# Zan.Dmx

Cross-platform DMX512 stage/lighting control and Art-Net 4 UDP protocol library for Zan.

## Features
- **DMX512 Universe**: `DmxUniverse` with 512 1-indexed channels, `SetRgb`, `SetRange`, `Blackout`, `FullOn`, and linear scene cross-fade (`DmxUniverse.Lerp`).
- **Art-Net 4 Codec**: `ArtNetPacket` binary encode/decode for `ArtDmx` (`0x5000`) and `ArtPoll` (`0x2000`) over UDP port 6454.
- **Native UDP Transport**: `UdpArtNetTransport` with POSIX UDP FFI and broadcast support.
- **Multi-Universe Controller**: `DmxController` with automatic sequence numbering and `BlackoutAll`.
- **Testing**: `Zan.Dmx.Testing.MockDmxTransport` for deterministic packet inspection.
