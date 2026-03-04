import winston from "winston";

const REDACT_PATTERNS = [
  { key: /apiKey|api_key|secret|passphrase|private_key|password/i, replacement: "[REDACTED]" },
  { key: /0x[a-fA-F0-9]{64}/g, replacement: (match: string) => match.slice(0, 10) + "..." + match.slice(-4) },
];

function redactSensitive(info: winston.Logform.TransformableInfo): winston.Logform.TransformableInfo {
  const msg = typeof info.message === "string" ? info.message : JSON.stringify(info.message);
  let redacted = msg;
  for (const pattern of REDACT_PATTERNS) {
    if (pattern.key instanceof RegExp && typeof pattern.replacement === "function") {
      redacted = redacted.replace(pattern.key, pattern.replacement as (substring: string) => string);
    }
  }
  return { ...info, message: redacted };
}

const redactionFormat = winston.format((info) => redactSensitive(info));

export function createLogger(level: string = "info"): winston.Logger {
  return winston.createLogger({
    level,
    format: winston.format.combine(
      redactionFormat(),
      winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
      winston.format.errors({ stack: true }),
      winston.format.printf(({ timestamp, level, message, ...meta }) => {
        const metaStr = Object.keys(meta).length ? " " + JSON.stringify(meta) : "";
        return `${timestamp} [${level.toUpperCase().padEnd(5)}] ${message}${metaStr}`;
      })
    ),
    transports: [
      new winston.transports.Console(),
      new winston.transports.File({
        filename: "data/copytrader.log",
        maxsize: 10 * 1024 * 1024,
        maxFiles: 5,
      }),
    ],
  });
}

export const log = createLogger(process.env.LOG_LEVEL || "info");
