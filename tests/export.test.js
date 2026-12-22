import test from "node:test";
import assert from "node:assert/strict";
import { buildReadingsCsv, decodeResponse } from "../src/lib/protocol.ts";

test("exporta las mediciones como CSV con hora ISO y temperatura escalada", () => {
  const reading = decodeResponse("@08ABC101FFF*", 8);
  reading.timestamp = Date.UTC(2026, 0, 2, 3, 4, 5);

  assert.equal(
    buildReadingsCsv([reading]),
    [
      "timestamp,address,voltage_hex,voltage_value,temperature_hex,temperature_c,level_hex,level_value",
      "2026-01-02T03:04:05.000Z,08,ABC,2748,101,25.7,FFF,4095",
    ].join("\r\n"),
  );
});
