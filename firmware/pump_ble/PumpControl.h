#pragma once
#include <stdint.h>

// The board owns the time limit, even if the browser freezes or disappears.
struct PumpControl {
  static constexpr uint32_t minDurationMs = 100;
  static constexpr uint32_t maxDurationMs = 60000;
  static constexpr uint32_t leaseMs = 1000;
  uint32_t durationMs = 2000;
  bool running = false;
  bool wireless = false;
  uint32_t started = 0;
  uint32_t lastHeartbeat = 0;

  bool start(uint32_t now, bool fromBluetooth, uint32_t requestedMs = 2000) {
    if (running || requestedMs < minDurationMs || requestedMs > maxDurationMs) return false;
    durationMs = requestedMs; // Repeated commands cannot extend an active run.
    running = true;
    wireless = fromBluetooth;
    started = lastHeartbeat = now;
    return true;
  }
  void heartbeat(uint32_t now) {
    if (running && wireless) lastHeartbeat = now;
  }
  bool expired(uint32_t now) const {
    return running && ((uint32_t)(now - started) >= durationMs ||
      (wireless && (uint32_t)(now - lastHeartbeat) >= leaseMs));
  }
  void stop() { running = false; wireless = false; }
};

// Motor speed, as a percentage of full power, for a gentler juice stream.
// Applied as PWM duty on the TB6612FNG's PWM input. 100% = the original
// full-on behavior. Below about 10% the motor may not turn at all.
struct PumpSpeed {
  static constexpr uint8_t minPercent = 10;
  static constexpr uint8_t maxPercent = 100;
  static bool valid(uint8_t percent) { return percent >= minPercent && percent <= maxPercent; }
  // 8-bit analogWrite value for a percentage (rounded).
  static uint8_t duty(uint8_t percent) { return (uint8_t)((percent * 255u + 50u) / 100u); }
};
