// Compiles the address finder. Without a C compiler the site still runs; new coins just get ordinary addresses.
import { execFileSync } from "node:child_process";
for (const cc of ["cc", "gcc", "clang"]) {
  try { execFileSync(cc, ["-O3", "-march=x86-64-v2", "native/grind.c", "-o", "native/grind"], { stdio: "inherit" }); console.log(`address finder built with ${cc}`); process.exit(0); } catch { /* try the next one */ }
}
console.warn("No C compiler found, so vanity addresses are off.");
