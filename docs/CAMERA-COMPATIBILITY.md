# FRAMVIX Lens — Camera Compatibility Matrix

Preferred connection modes: Wi-Fi/FTP and USB/OTG. Capability is per camera body and per transfer workflow; do not make a generic compatibility claim.

| Camera | Initial wireless path to validate | USB/OTG path to validate | Key caveat |
|---|---|---|---|
| Nikon Z5II | Native Wi-Fi FTP auto-transfer | USB transfer/tethering | Strong first FTP integration candidate; confirm file types and capture-to-upload settings. |
| Nikon Z50 | SnapBridge or supported Wi-Fi import | USB import/tethering | Bluetooth auto-transfer may produce reduced-size JPEGs; validate full-resolution delivery separately. |
| Panasonic LUMIX S5 | LUMIX Sync / supported Wi-Fi transfer | LUMIX Tether / USB import | Separate smartphone workflow from a direct FTP receiver. |
| Nikon D7200 | Built-in Wi-Fi selected-photo workflow; optional WT-7 FTP | USB/PTP import | Do not assume direct FTP without compatible transmitter/accessory. |

## Adapter strategy

1. Implement a common upload job model.
2. Start with Nikon Z5II FTP receiver as the first real hardware prototype.
3. Validate Android foreground/background transfer and storage permissions.
4. Add USB/OTG import through Android Media Transfer/PTP support where the camera exposes it.
5. Implement and test the remaining bodies independently.
6. Publish a capability badge for each body: Experimental, Tested or Supported.

## Required real-device test record

For each camera + connection combination, record:
- camera firmware
- transfer protocol/app/adapter
- JPEG/RAW/video support
- original file dimensions and byte size
- capture-to-receive latency
- interruption recovery
- duplicate handling
- Android device and Android version
- battery and thermal impact

Never mark a route Supported until a repeatable real-device test passes.
