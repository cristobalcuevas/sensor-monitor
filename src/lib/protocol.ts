export type UartFormat = "8N1" | "8E1" | "8O1" | "8N2" | "7E1" | "7O1" | "7N2";
export type FrameTerminator = "none" | "lf" | "cr" | "crlf";
export type UartConfig = {
  baudRate: number;
  dataBits: 7 | 8;
  parity: "none" | "even" | "odd";
  stopBits: 1 | 2;
};

export type MeasurementField = {
  name: "voltage" | "temperature" | "level";
  label: string;
  raw: string;
  value: number;
};

export type SensorReading = {
  address: number;
  addressText: string;
  raw: string;
  timestamp: number;
  voltage: MeasurementField;
  temperature: MeasurementField;
  level: MeasurementField;
};

// Explicit lookup from the supplied table. Address 19 is intentionally special.
const COMMAND_BY_ADDRESS: Record<number, string> = {
  1: "LE32",
  2: "LE33",
  3: "LE34",
  4: "LE35",
  5: "LE36",
  6: "LE37",
  7: "LE38",
  8: "LE39",
  9: "LE3A",
  10: "LE32",
  11: "LE33",
  12: "LE34",
  13: "LE35",
  14: "LE36",
  15: "LE37",
  16: "LE38",
  17: "LE39",
  18: "LE3A",
  19: "LEA017",
  20: "LE33",
  21: "LE34",
  22: "LE35",
  23: "LE36",
  24: "LE37",
  25: "LE38",
  26: "LE39",
  27: "LE3A",
  28: "LE3B",
  29: "LE3C",
};

const FRAME_TERMINATOR_BYTES: Record<FrameTerminator, string> = {
  none: "",
  lf: "\n",
  cr: "\r",
  crlf: "\r\n",
};

export function parseUartFormat(format: UartFormat, baudRate: number): UartConfig {
  const match = /^(7|8)(N|E|O)(1|2)$/.exec(format);
  if (!match) throw new Error(`Formato UART no válido: ${format}`);
  return {
    baudRate,
    dataBits: Number(match[1]) as 7 | 8,
    parity: match[2] === "N" ? "none" : match[2] === "E" ? "even" : "odd",
    stopBits: Number(match[3]) as 1 | 2,
  };
}

export function buildRequest(address: number, terminator: FrameTerminator = "none"): string {
  if (!Number.isInteger(address) || address < 1 || address > 29) {
    throw new Error("Selecciona una dirección entre 01 y 29.");
  }
  const terminatorBytes = FRAME_TERMINATOR_BYTES[terminator];
  if (terminatorBytes === undefined) {
    throw new Error(`Terminador de trama no válido: ${terminator}`);
  }
  const addressText = String(address).padStart(2, "0");
  return `@${addressText}${COMMAND_BY_ADDRESS[address]}*${terminatorBytes}`;
}

export function buildReadingsCsv(readings: SensorReading[]): string {
  const rows: (string | number)[][] = [
    [
      "timestamp",
      "address",
      "voltage_hex",
      "voltage_v",
      "temperature_hex",
      "temperature_c",
      "level_hex",
      "level_value",
    ],
    ...readings.map((reading) => [
      new Date(reading.timestamp).toISOString(),
      reading.addressText,
      reading.voltage.raw,
      reading.voltage.value.toFixed(3),
      reading.temperature.raw,
      reading.temperature.value,
      reading.level.raw,
      reading.level.value,
    ]),
  ];

  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = String(value);
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(","),
    )
    .join("\r\n");
}

export function decodeResponse(rawInput: string, expectedAddress?: number): SensorReading {
  const raw = rawInput.trim();
  if (!raw.startsWith("@") || !raw.endsWith("*")) {
    throw new Error("La respuesta debe comenzar con @ y terminar con *.");
  }
  const body = raw.slice(1, -1);
  if (body.length !== 11) {
    throw new Error(`Longitud de respuesta incorrecta: se esperaban 11 caracteres y se recibieron ${body.length}.`);
  }

  const addressText = body.slice(0, 2);
  const voltageRaw = body.slice(2, 5).toUpperCase();
  const temperatureRaw = body.slice(5, 8).toUpperCase();
  const levelRaw = body.slice(8, 11).toUpperCase();

  if (!/^\d{2}$/.test(addressText) || Number(addressText) < 1 || Number(addressText) > 29) {
    throw new Error("La dirección recibida no es válida (01–29).");
  }
  for (const [label, value] of [
    ["voltaje", voltageRaw],
    ["temperatura", temperatureRaw],
    ["nivel", levelRaw],
  ] as const) {
    if (!/^[0-9A-F]{3}$/.test(value)) {
      throw new Error(`El campo de ${label} debe contener 3 caracteres HEX.`);
    }
  }

  const address = Number(addressText);
  if (expectedAddress !== undefined && address !== expectedAddress) {
    throw new Error(`La respuesta es de la dirección ${addressText}, no de ${String(expectedAddress).padStart(2, "0")}.`);
  }

  const field = (
    name: MeasurementField["name"],
    label: string,
    value: string,
    divisor = 1,
  ): MeasurementField => ({
    name,
    label,
    raw: value,
    value: Number.parseInt(value, 16) / divisor,
  });

  return {
    address,
    addressText,
    raw,
    timestamp: Date.now(),
    voltage: field("voltage", "Voltaje", voltageRaw, 1000),
    temperature: field("temperature", "Temperatura", temperatureRaw, 10),
    level: field("level", "Nivel", levelRaw),
  };
}
