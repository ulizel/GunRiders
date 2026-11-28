// Drives a vehicle from this device's input (keyboard / touch / gamepad).
// Controllers all share one interface: update(dt, vehicle, game) fills vehicle.controls.
// A future RemoteController (WebRTC peer) will fill controls from received input packets.

export class LocalController {
  constructor(input) {
    this.input = input;
    this.isLocal = true;
  }

  update(dt, v) {
    Object.assign(v.controls, this.input.update(v.body));
  }
}
