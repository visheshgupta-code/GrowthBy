import { spawn } from "node:child_process";
import { resolve } from "node:path";

const [mode, port = "3182", ...rest] = process.argv.slice(2);
if (
  !["dev", "start"].includes(mode) ||
  !/^[1-9][0-9]{3,4}$/.test(port) ||
  +port > 65535 ||
  rest.length ||
  !process.env.IMPLIEDBY_NSE_CONFIG
) {
  console.error(
    "Set IMPLIEDBY_NSE_CONFIG to your private config file, then run npm run dev:nse [port] or npm run start:nse [port].",
  );
  process.exit(1);
}

const child = spawn(
  process.execPath,
  [
    resolve("node_modules/next/dist/bin/next"),
    mode,
    "--hostname",
    "127.0.0.1",
    "--port",
    port,
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      IMPLIEDBY_NSE_LOCAL_ORIGIN: "http://127.0.0.1:" + Number(port),
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
