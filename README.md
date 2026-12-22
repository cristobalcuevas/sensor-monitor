# Monitor de Sensor Serie

Aplicación web para consultar y graficar un sensor serie, un sensor por vez. Está construida con Astro, React, Tailwind CSS y Recharts. La comunicación se realiza desde el navegador mediante Web Serial; la aplicación no envía lecturas a un servidor.

## Requisitos

- Node.js `>=22.23.4`
- Chrome o Edge de escritorio con Web Serial
- HTTPS o `localhost`
- Adaptador serie conectado al sensor

## Desarrollo y pruebas

```sh
pnpm install
pnpm dev
```

En otra terminal:

```sh
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

## Uso

1. Configura velocidad y formato UART.
2. Pulsa **Conectar puerto serie** y selecciona el adaptador.
3. Selecciona una dirección `01`–`29`, el intervalo entre consultas y el terminador que se enviará después de `*`.
4. Revisa la trama que se enviará e inicia la lectura.
5. Detén la lectura antes de desconectar o cambiar de dispositivo.

Las consultas se envían una por vez; el intervalo se espera después de cada respuesta o timeout. Las gráficas mantienen como máximo 1200 muestras por sensor para acotar el consumo de memoria.

## Consultas por dirección

La aplicación utiliza explícitamente la tabla proporcionada. Ejemplos:

- `01` → `@01LE32*`
- `08` → `@08LE39*`
- `19` → `@19LEA017*`
- `29` → `@29LE3C*`

El terminador posterior a `*` se puede configurar como ninguno (opción predeterminada), LF (`\n`), CR (`\r`) o CRLF (`\r\n`). La vista previa muestra estos caracteres de control con sus escapes.

## Respuesta esperada

```text
@ + dirección (2 dígitos) + voltaje HEX (3) + temperatura HEX (3) + nivel HEX (3) + *
```

Se muestran los caracteres HEX originales y el entero que representan. No se aplican unidades o escalas físicas porque aún no están definidas. Las respuestas con dirección distinta, marcadores incorrectos, longitud errónea o campos HEX inválidos se rechazan.
