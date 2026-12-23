import { useEffect, useRef, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildReadingsCsv,
  buildRequest,
  decodeResponse,
  parseUartFormat,
  type FrameTerminator,
  type SensorReading,
  type UartFormat,
} from "../lib/protocol";

type SerialPortLike = {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: SerialOptions): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
};

type WebSerial = {
  requestPort(): Promise<SerialPortLike>;
};
type NavigatorWithSerial = Navigator & { serial?: WebSerial };

type PendingReply = {
  address: number;
  sentAt: number;
  resolve: (reading: SensorReading) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400];
const UART_FORMATS: UartFormat[] = ["8N1", "8E1", "8O1", "8N2", "7E1", "7O1", "7N2"];
const FRAME_TERMINATORS: { value: FrameTerminator; label: string }[] = [
  { value: "none", label: "Ninguno (sin terminador)" },
  { value: "lf", label: "LF · salto de línea (\\n)" },
  { value: "cr", label: "CR · retorno de carro (\\r)" },
  { value: "crlf", label: "CRLF · retorno + salto (\\r\\n)" },
];
const INTERVALS = [
  { value: 250, label: "250 ms" },
  { value: 500, label: "500 ms" },
  { value: 1000, label: "1 segundo" },
  { value: 2000, label: "2 segundos" },
  { value: 5000, label: "5 segundos" },
  { value: 10000, label: "10 segundos" },
];
const MAX_SAMPLES = 1200;
const RESPONSE_TIMEOUT_MS = 1500;

const selectClass =
  "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-sky-700 focus:ring-2 focus:ring-sky-100 disabled:cursor-not-allowed disabled:bg-slate-100";
const primaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-sky-800 bg-sky-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50";

function timeLabel(timestamp: number): string {
  return new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(timestamp);
}

function dateTimeLabel(timestamp: number): string {
  return new Intl.DateTimeFormat("es-CL", {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(timestamp);
}

function durationLabel(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function measurementLabel(value: number, field: "voltage" | "temperature" | "level"): string {
  const decimalPlaces = field === "voltage" ? 3 : field === "temperature" ? 1 : 0;
  const formatted = value.toLocaleString("es-CL", {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  });
  const unit = field === "voltage" ? " V" : field === "temperature" ? " °C" : "";
  return `${formatted}${unit}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function framePreview(frame: string): string {
  return frame.replace(/\r/g, "\\r").replace(/\n/g, "\\n");
}

function MetricChart({
  title,
  color,
  readings,
  field,
}: {
  title: string;
  color: string;
  readings: SensorReading[];
  field: "voltage" | "temperature" | "level";
}) {
  const data = readings.map((reading) => ({
    time: reading.timestamp,
    value: reading[field].value,
    raw: reading[field].raw,
  }));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-950">{title}</h3>
          <p className="mt-1 text-xs text-slate-600">
            {field === "voltage"
              ? "HEX interpretado como mV y convertido a V"
              : field === "temperature"
                ? "Valor convertido desde HEX y dividido entre 10"
                : "Valor bruto convertido desde HEX"}
          </p>
        </div>
        <span className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      </div>
      {data.length ? (
        <div className="h-64 w-full" role="img" aria-label={`Gráfico temporal de ${title}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
              <XAxis
                dataKey="time"
                tickFormatter={timeLabel}
                minTickGap={32}
                tick={{ fill: "#475569", fontSize: 11 }}
                axisLine={{ stroke: "#94a3b8" }}
                tickLine={{ stroke: "#94a3b8" }}
              />
              <YAxis
                domain={["auto", "auto"]}
                tickFormatter={field === "voltage" ? (value) => Number(value).toFixed(3) : undefined}
                tick={{ fill: "#475569", fontSize: 11 }}
                axisLine={{ stroke: "#94a3b8" }}
                tickLine={{ stroke: "#94a3b8" }}
              />
              <Tooltip
                labelFormatter={(label) => timeLabel(Number(label))}
                formatter={(value, _name, item) => [
                  `${measurementLabel(Number(value), field)} · HEX ${String(item.payload.raw)}`,
                  title,
                ]}
                contentStyle={{
                  borderRadius: 10,
                  borderColor: "#cbd5e1",
                  color: "#0f172a",
                  fontSize: 12,
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                name={title}
                stroke={color}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, fill: "#fff" }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-sm text-slate-600">
          Inicia la lectura para ver el historial de {title.toLowerCase()}.
        </div>
      )}
      <p className="mt-2 text-xs text-slate-600">
        Muestras conservadas: {data.length.toLocaleString("es-CL")} / {MAX_SAMPLES}
      </p>
    </section>
  );
}

export default function SensorMonitor() {
  const [supported, setSupported] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [connectionStartedAt, setConnectionStartedAt] = useState<number | null>(null);
  const [connectionDurationMs, setConnectionDurationMs] = useState(0);
  const [baudRate, setBaudRate] = useState(9600);
  const [uartFormat, setUartFormat] = useState<UartFormat>("8N1");
  const [frameTerminator, setFrameTerminator] = useState<FrameTerminator>("none");
  const [address, setAddress] = useState(1);
  const [intervalMs, setIntervalMs] = useState(1000);
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const [sampleCount, setSampleCount] = useState(0);
  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);
  const [latest, setLatest] = useState<SensorReading | null>(null);
  const [lastRaw, setLastRaw] = useState("");
  const [message, setMessage] = useState("Selecciona el puerto serie para comenzar.");
  const [errorCount, setErrorCount] = useState(0);

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const readerTaskRef = useRef<Promise<void> | null>(null);
  const pendingReplyRef = useRef<PendingReply | null>(null);
  const frameBufferRef = useRef("");
  const frameStartedAtRef = useRef(0);
  const capturingFrameRef = useRef(false);
  const pollRunRef = useRef(0);
  const pollingRef = useRef(false);
  const intervalRef = useRef(intervalMs);
  const closingRef = useRef(false);

  useEffect(() => {
    setSupported(
      typeof navigator !== "undefined" &&
        "serial" in navigator &&
        Boolean((navigator as NavigatorWithSerial).serial),
    );
  }, []);

  useEffect(() => {
    intervalRef.current = intervalMs;
  }, [intervalMs]);

  useEffect(() => {
    if (connectionStartedAt === null) {
      setConnectionDurationMs(0);
      return;
    }

    const updateDuration = () => setConnectionDurationMs(Date.now() - connectionStartedAt);
    updateDuration();
    const timer = setInterval(updateDuration, 1000);
    return () => clearInterval(timer);
  }, [connectionStartedAt]);

  function processFrame(raw: string, startedAt: number) {
    setLastRaw(raw);
    const pending = pendingReplyRef.current;
    if (!pending) {
      setMessage(`Trama recibida sin una consulta pendiente: ${raw}`);
      return;
    }
    if (startedAt < pending.sentAt) {
      setMessage("Se descartó una respuesta que ya estaba en curso antes de la consulta actual.");
      return;
    }
    try {
      const reading = decodeResponse(raw, pending.address);
      clearTimeout(pending.timeout);
      pendingReplyRef.current = null;
      pending.resolve(reading);
    } catch (error) {
      setMessage(`Respuesta no válida: ${errorMessage(error)}`);
    }
  }

  function consumeChunk(chunk: Uint8Array) {
    for (const byte of chunk) {
      if (byte === 0x40) {
        capturingFrameRef.current = true;
        frameBufferRef.current = "@";
        frameStartedAtRef.current = performance.now();
        continue;
      }
      if (!capturingFrameRef.current) continue;
      if (byte < 0x20 || byte > 0x7e) {
        capturingFrameRef.current = false;
        frameBufferRef.current = "";
        continue;
      }
      frameBufferRef.current += String.fromCharCode(byte);
      if (byte === 0x2a) {
        processFrame(frameBufferRef.current, frameStartedAtRef.current);
        capturingFrameRef.current = false;
        frameBufferRef.current = "";
      } else if (frameBufferRef.current.length > 128) {
        capturingFrameRef.current = false;
        frameBufferRef.current = "";
        setMessage("Se descartó una trama serie demasiado larga.");
      }
    }
  }

  async function readPort(port: SerialPortLike) {
    if (!port.readable) throw new Error("El puerto serie no está disponible para lectura.");
    const reader = port.readable.getReader();
    readerRef.current = reader;
    try {
      while (!closingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value?.length) consumeChunk(value);
      }
    } catch (error) {
      if (!closingRef.current) {
        setMessage(`Error de recepción: ${errorMessage(error)}`);
        setErrorCount((count) => count + 1);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // The port may already have released the stream.
      }
      if (readerRef.current === reader) readerRef.current = null;
      if (!closingRef.current) {
        pollRunRef.current += 1;
        pollingRef.current = false;
        setPolling(false);
        setConnected(false);
        setConnectionStartedAt(null);
        portRef.current = null;
        rejectPending("Se perdió la conexión con el puerto serie.");
        setMessage("El puerto serie se desconectó.");
      }
    }
  }

  async function connectPort() {
    if (connecting || connected) return;
    setConnecting(true);
    try {
      const serial = (navigator as NavigatorWithSerial).serial;
      if (!serial) throw new Error("Web Serial no está disponible en este navegador.");
      const port = (portRef.current ?? (await serial.requestPort())) as unknown as SerialPortLike;
      const config = parseUartFormat(uartFormat, baudRate);
      closingRef.current = false;
      await port.open({
        ...config,
        flowControl: "none",
        bufferSize: 4096,
      });
      portRef.current = port;
      setConnected(true);
      setConnectionStartedAt(Date.now());
      const info = port.getInfo?.();
      const usbLabel =
        info?.usbVendorId !== undefined
          ? ` · VID ${info.usbVendorId.toString(16).padStart(4, "0").toUpperCase()}`
          : "";
      setMessage(`Conectado a ${baudRate} ${uartFormat}${usbLabel}.`);
      const task = readPort(port);
      readerTaskRef.current = task;
      void task.finally(() => {
        if (readerTaskRef.current === task) readerTaskRef.current = null;
      });
    } catch (error) {
      setMessage(`No se pudo conectar: ${errorMessage(error)}`);
      setErrorCount((count) => count + 1);
    } finally {
      setConnecting(false);
    }
  }

  function rejectPending(messageText: string) {
    const pending = pendingReplyRef.current;
    if (!pending) return;
    clearTimeout(pending.timeout);
    pendingReplyRef.current = null;
    pending.reject(new Error(messageText));
  }

  async function disconnectPort() {
    pollRunRef.current += 1;
    pollingRef.current = false;
    setPolling(false);
    rejectPending("Lectura detenida.");
    closingRef.current = true;
    try {
      if (readerRef.current) await readerRef.current.cancel();
      if (readerTaskRef.current) await readerTaskRef.current;
      if (portRef.current && (portRef.current.readable || portRef.current.writable)) {
        await portRef.current.close();
      }
    } catch (error) {
      setMessage(`Puerto cerrado con aviso: ${errorMessage(error)}`);
    } finally {
      portRef.current = null;
      readerRef.current = null;
      readerTaskRef.current = null;
      closingRef.current = false;
      setConnected(false);
      setConnectionStartedAt(null);
      setMessage("Puerto serie desconectado.");
    }
  }

  function requestReading(targetAddress: number): Promise<SensorReading> {
    const port = portRef.current;
    if (!port?.writable) return Promise.reject(new Error("Conecta el puerto serie antes de consultar."));
    if (pendingReplyRef.current) return Promise.reject(new Error("Ya hay una consulta pendiente."));
    const request = buildRequest(targetAddress, frameTerminator);

    return new Promise<SensorReading>((resolve, reject) => {
      const pending: PendingReply = {
        address: targetAddress,
        sentAt: Number.POSITIVE_INFINITY,
        resolve,
        reject,
        timeout: setTimeout(() => {
          if (pendingReplyRef.current === pending) {
            pendingReplyRef.current = null;
            reject(new Error(`Sin respuesta del sensor ${String(targetAddress).padStart(2, "0")} (timeout).`));
          }
        }, RESPONSE_TIMEOUT_MS),
      };
      pendingReplyRef.current = pending;

      void (async () => {
        const writer = port.writable!.getWriter();
        try {
          pending.sentAt = performance.now();
          await writer.write(new TextEncoder().encode(request));
          setMessage(`Consulta enviada: ${framePreview(request)} · esperando respuesta…`);
        } catch (error) {
          if (pendingReplyRef.current === pending) {
            clearTimeout(pending.timeout);
            pendingReplyRef.current = null;
          }
          reject(new Error(`No se pudo enviar la consulta: ${errorMessage(error)}`));
        } finally {
          writer.releaseLock();
        }
      })();
    });
  }

  async function startPolling() {
    if (!connected || pollingRef.current) return;
    const run = ++pollRunRef.current;
    pollingRef.current = true;
    setPolling(true);
    setSessionStartedAt((startedAt) => startedAt ?? Date.now());
    setMessage(`Lectura continua del sensor ${String(address).padStart(2, "0")} iniciada.`);

    while (pollRunRef.current === run && portRef.current) {
      try {
        const reading = await requestReading(address);
        if (pollRunRef.current !== run) break;
        setLatest(reading);
        setReadings((current) => [...current, reading].slice(-MAX_SAMPLES));
        setSampleCount((count) => count + 1);
        setMessage(`Respuesta válida de ${reading.addressText} recibida a las ${timeLabel(reading.timestamp)}.`);
      } catch (error) {
        if (pollRunRef.current !== run) break;
        setMessage(errorMessage(error));
        setErrorCount((count) => count + 1);
      }
      if (pollRunRef.current !== run) break;
      await new Promise<void>((resolve) => setTimeout(resolve, intervalRef.current));
    }

    if (pollRunRef.current === run) {
      pollingRef.current = false;
      setPolling(false);
      setMessage("Lectura detenida.");
    }
  }

  function stopPolling() {
    pollRunRef.current += 1;
    pollingRef.current = false;
    rejectPending("Lectura detenida.");
    setPolling(false);
    setMessage("Lectura detenida.");
  }

  function clearHistory() {
    setReadings([]);
    setLatest(null);
    setLastRaw("");
    setSampleCount(0);
    setSessionStartedAt(pollingRef.current ? Date.now() : null);
    setMessage("Historial de mediciones limpiado.");
  }

  function exportReadings() {
    if (!readings.length) return;

    const blob = new Blob([`\uFEFF${buildReadingsCsv(readings)}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mediciones-sensor-${String(address).padStart(2, "0")}-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  useEffect(
    () => () => {
      pollRunRef.current += 1;
      closingRef.current = true;
      rejectPending("La página se cerró.");
      void readerRef.current?.cancel();
      const port = portRef.current;
      if (port) void port.close().catch(() => {});
    },
    [],
  );

  const request = buildRequest(address, frameTerminator);
  const currentStats = latest
    ? [
        { label: "Voltaje", value: latest.voltage, field: "voltage" as const },
        { label: "Temperatura", value: latest.temperature, field: "temperature" as const },
        { label: "Nivel", value: latest.level, field: "level" as const },
      ]
    : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-sky-900">
            <span className={`size-2 rounded-full ${connected ? "bg-emerald-500" : "bg-slate-400"}`} />
            Monitor de Sensor Serie
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
            Lectura del sensor
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-700">
            Conecta por UART, consulta una dirección y observa voltaje, temperatura y nivel en tiempo real.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Estado</div>
          <div className={`mt-1 font-bold ${connected ? "text-emerald-800" : "text-slate-800"}`}>
            {connected ? (polling ? "Leyendo sensor" : "Conectado") : "Desconectado"}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Tiempo conectado: {connected ? durationLabel(connectionDurationMs) : "00:00:00"}
          </div>
        </div>
      </header>

      {!supported && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          Web Serial requiere Chrome o Edge de escritorio y un contexto seguro (HTTPS o localhost).
        </div>
      )}

      <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-950">Conexión y consulta</h2>
            <p className="mt-1 text-sm text-slate-600">Configura el puerto, la dirección y el intervalo de lectura.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-slate-800">
              Velocidad (baud)
              <select
                className={`${selectClass} mt-1.5`}
                value={baudRate}
                onChange={(event) => setBaudRate(Number(event.target.value))}
                disabled={connected || connecting}
              >
                {BAUD_RATES.map((rate) => (
                  <option key={rate} value={rate}>{rate.toLocaleString("es-CL")}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              Formato UART
              <select
                className={`${selectClass} mt-1.5`}
                value={uartFormat}
                onChange={(event) => setUartFormat(event.target.value as UartFormat)}
                disabled={connected || connecting}
              >
                {UART_FORMATS.map((format) => <option key={format}>{format}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              Dirección del sensor
              <select
                className={`${selectClass} mt-1.5`}
                value={address}
                onChange={(event) => {
                  setAddress(Number(event.target.value));
                  setReadings([]);
                  setSampleCount(0);
                  setSessionStartedAt(null);
                  setLatest(null);
                  setLastRaw("");
                }}
                disabled={polling}
              >
                {Array.from({ length: 29 }, (_, index) => index + 1).map((value) => (
                  <option key={value} value={value}>{String(value).padStart(2, "0")}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              Tiempo entre consultas
              <select
                className={`${selectClass} mt-1.5`}
                value={intervalMs}
                onChange={(event) => setIntervalMs(Number(event.target.value))}
                disabled={polling}
              >
                {INTERVALS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              Terminador después de *
              <select
                className={`${selectClass} mt-1.5`}
                value={frameTerminator}
                onChange={(event) => setFrameTerminator(event.target.value as FrameTerminator)}
                disabled={polling}
              >
                {FRAME_TERMINATORS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Consulta automática</div>
            <code className="mt-1 block break-all font-mono text-lg font-bold tracking-wider text-slate-950">{framePreview(request)}</code>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            {!connected ? (
              <button className={primaryButtonClass} onClick={() => void connectPort()} disabled={!supported || connecting}>
                {connecting ? "Conectando…" : "Conectar puerto serie"}
              </button>
            ) : (
              <button className={secondaryButtonClass} onClick={() => void disconnectPort()} disabled={polling}>
                Desconectar
              </button>
            )}
            {connected && !polling && (
              <button className={primaryButtonClass} onClick={() => void startPolling()}>
                Iniciar lectura
              </button>
            )}
            {polling && (
              <button className="inline-flex min-h-11 items-center justify-center rounded-lg border border-rose-700 bg-rose-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-800" onClick={stopPolling}>
                Detener lectura
              </button>
            )}
          </div>

          <div className="mt-4 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800" role="status" aria-live="polite">
            {message}
          </div>
          {connected && (
            <p className="mt-3 text-xs leading-5 text-slate-600">
              No inicies otra aplicación que use el mismo puerto serie mientras el monitor está conectado.
            </p>
          )}
        </div>

        <aside className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-300">Última trama recibida</div>
              <h2 className="mt-1 text-lg font-bold">Respuesta del sensor</h2>
            </div>
            <span className="rounded-full border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200">
              Dirección {String(address).padStart(2, "0")}
            </span>
          </div>
          <code className="mt-4 block min-h-12 break-all rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-sm text-emerald-300">
            {lastRaw || "Esperando respuesta…"}
          </code>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-700 bg-slate-800/70 p-3">
              <div className="text-xs text-slate-300">Muestras válidas</div>
              <div className="mt-1 text-2xl font-bold text-white">{sampleCount.toLocaleString("es-CL")}</div>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/70 p-3">
              <div className="text-xs text-slate-300">Errores / timeouts</div>
              <div className="mt-1 text-2xl font-bold text-amber-300">{errorCount.toLocaleString("es-CL")}</div>
            </div>
          </div>
          {latest && (
            <div className="mt-4 grid gap-2">
              {currentStats.map(({ label, value, field }) => (
                <div key={label} className="flex items-center justify-between gap-3 border-b border-slate-700 py-2 last:border-0">
                  <span className="text-sm text-slate-200">{label}</span>
                  <span className="font-mono text-sm font-bold text-white">
                    {measurementLabel(value.value, field)}{" "}
                    <span className="text-slate-300">· HEX {value.raw}</span>
                  </span>
                </div>
              ))}
              <p className="mt-1 text-xs leading-5 text-slate-300">
                Voltaje: HEX convertido desde mV y mostrado en V; temperatura: HEX dividido entre 10.
              </p>
            </div>
          )}
        </aside>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-950">Historial de mediciones</h2>
            <p className="mt-1 text-sm text-slate-600">
              Evolución del sensor {String(address).padStart(2, "0")}. Voltaje en V con tres decimales.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {sessionStartedAt
                ? `Sesión iniciada: ${dateTimeLabel(sessionStartedAt)}`
                : "La sesión comenzará al iniciar la lectura."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-slate-600">
              {readings.length.toLocaleString("es-CL")} muestras · máximo {MAX_SAMPLES}
            </span>
            <button
              className={secondaryButtonClass}
              onClick={exportReadings}
              disabled={!readings.length}
            >
              Exportar CSV
            </button>
            <button
              className={secondaryButtonClass}
              onClick={clearHistory}
              disabled={!readings.length && !latest && sampleCount === 0}
            >
              Limpiar historial
            </button>
          </div>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <MetricChart title="Voltaje (V)" color="#0284c7" readings={readings} field="voltage" />
          <MetricChart title="Temperatura (°C)" color="#e11d48" readings={readings} field="temperature" />
          <MetricChart title="Nivel" color="#059669" readings={readings} field="level" />
        </div>
      </section>

      <footer className="border-t border-slate-200 pt-4 text-xs leading-5 text-slate-600">
        Web Serial necesita un navegador compatible y conexión por HTTPS o localhost. La aplicación no envía datos a un servidor.
      </footer>
    </div>
  );
}
