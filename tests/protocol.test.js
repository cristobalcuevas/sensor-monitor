import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRequest,
  decodeResponse,
  parseUartFormat,
} from "../src/lib/protocol.ts";

test("usa las consultas exactas de la tabla para direcciones normales y especiales", () => {
  assert.equal(buildRequest(1), "@01LE32*");
  assert.equal(buildRequest(8), "@08LE39*");
  assert.equal(buildRequest(19), "@19LEA017*");
  assert.equal(buildRequest(29), "@29LE3C*");
  assert.throws(() => buildRequest(0), /01 y 29/);
  assert.throws(() => buildRequest(30), /01 y 29/);
});

test("agrega el terminador seleccionado después del asterisco", () => {
  assert.equal(buildRequest(1, "none"), "@01LE32*");
  assert.equal(buildRequest(1, "lf"), "@01LE32*\n");
  assert.equal(buildRequest(1, "cr"), "@01LE32*\r");
  assert.equal(buildRequest(1, "crlf"), "@01LE32*\r\n");
});

test("incluye los 29 comandos transcritos de la tabla", () => {
  const commands = [
    "LE32", "LE33", "LE34", "LE35", "LE36", "LE37", "LE38", "LE39", "LE3A",
    "LE32", "LE33", "LE34", "LE35", "LE36", "LE37", "LE38", "LE39", "LE3A",
    "LEA017", "LE33", "LE34", "LE35", "LE36", "LE37", "LE38", "LE39", "LE3A", "LE3B", "LE3C",
  ];
  for (const [index, command] of commands.entries()) {
    const address = String(index + 1).padStart(2, "0");
    assert.equal(buildRequest(index + 1), `@${address}${command}*`);
  }
});

test("decodifica los campos HEX y conserva los datos raw", () => {
  const reading = decodeResponse("@08ABC123FFF*", 8);
  assert.equal(reading.addressText, "08");
  assert.equal(reading.voltage.raw, "ABC");
  assert.equal(reading.voltage.value, 2.748);
  assert.equal(reading.temperature.value, 29.1);
  assert.equal(reading.level.value, 4095);
  assert.equal(reading.raw, "@08ABC123FFF*");
});

test("convierte voltaje HEX desde milivoltios a voltios", () => {
  const reading = decodeResponse("@0844D123FFF*", 8);
  assert.equal(reading.voltage.raw, "44D");
  assert.equal(reading.voltage.value, 1.101);
});

test("convierte temperatura HEX a grados Celsius dividiendo el entero entre 10", () => {
  const reading = decodeResponse("@08ABC101FFF*", 8);
  assert.equal(reading.temperature.raw, "101");
  assert.equal(reading.temperature.value, 25.7);
});

test("valida longitud, marcadores, valores HEX y dirección recibida", () => {
  assert.throws(() => decodeResponse("08ABC123FFF*", 8), /comenzar con @/);
  assert.throws(() => decodeResponse("@08AB123FFF*"), /Longitud/);
  assert.throws(() => decodeResponse("@08ABZ123FFF*"), /voltaje/);
  assert.throws(() => decodeResponse("@09ABC123FFF*", 8), /dirección 09/);
});

test("interpreta configuraciones UART comunes", () => {
  assert.deepEqual(parseUartFormat("8E1", 19200), {
    baudRate: 19200,
    dataBits: 8,
    parity: "even",
    stopBits: 1,
  });
});
